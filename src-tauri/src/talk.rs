//! `codedeck talk`: holds one session that is led from CodeDeck (docs/GESPRAECH.md). A small
//! process of its own, so that a turn outlives the windows: it runs the tool as the adapter says
//! ([`Conversation::command`]), translates through the adapter, and serves a socket the windows
//! connect to. Like `codedeck hook` it is only transport: it knows no tool.
//!
//! On the socket (`talk/<session>.sock` in the folder of the hub's), one JSON per line. To a window: first
//! `{"hello": …}` (session, tool, the folder it runs in), then everything told so far, then what is told from now on, each as
//! `{"n": <place>, "told": <Told>}`; a piece of streamed text has no place and is not kept. From a
//! window: a [`Said`] per line. What is told is also kept in the state folder
//! (`talk/<session>.jsonl`), so that a session continued later still shows what was said.

use std::collections::{HashSet, VecDeque};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::fs::PermissionsExt;
use std::os::unix::net::{UnixListener, UnixStream};
use std::os::unix::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde_json::{Value, json};

use crate::Locked;
use crate::harness::conversation::{Interject, Said, Told};
use crate::harness::{Conversation, Launch};

/// Names a file the tool's own lines are written to, for diagnosis.
const RAW_LOG: &str = "CODEDECK_TALK_RAW";

/// Where the holders' sockets are: a folder of their own. `codedeck hook` sends every event to each
/// socket beside the hub's and waits for its answer; a holder's socket there held every hook of
/// every session for 20 s (measured 2026-12-17).
fn socket_dir() -> PathBuf {
    crate::hook::socket_dir().join("talk")
}

/// The socket of the holder of a session.
pub fn socket_of(session: &str) -> PathBuf {
    socket_dir().join(format!("{session}.sock"))
}

/// Maps a tool's own conversation id (`Told::Bound`) back to the holder's session id, so logs and
/// status lookups work under both ids even after the holder ended.
fn aliases_file() -> Option<PathBuf> {
    Some(crate::journal::state_dir()?.join("talk").join("aliases.json"))
}

fn remember_alias(bound: &str, holder: &str) {
    if bound.is_empty() || bound == holder {
        return;
    }
    let Some(file) = aliases_file() else { return };
    let _ = crate::store::update(&file, |all: &mut std::collections::BTreeMap<String, String>| {
        all.insert(bound.to_string(), holder.to_string());
        Ok(())
    });
}

/// Resolves a tool's own id to the holder's session id if an alias exists.
pub(crate) fn resolve(session: &str) -> String {
    let aliases: std::collections::BTreeMap<String, String> = aliases_file().map(|f| crate::store::read(&f)).unwrap_or_default();
    aliases.get(session).cloned().unwrap_or_else(|| session.to_string())
}

/// Where what a session told is kept.
fn log_of(session: &str) -> Option<PathBuf> {
    let dir = crate::journal::state_dir()?.join("talk");
    let direct = dir.join(format!("{session}.jsonl"));
    if direct.exists() {
        return Some(direct);
    }
    let resolved = resolve(session);
    Some(dir.join(format!("{resolved}.jsonl")))
}

/// How much of `.scratch/` is looked through at the end of a turn, at most: a copied repository or
/// a build there must not hold up the turn's end.
const SCRATCH_FILES: usize = 5000;
const SCRATCH_DEPTH: usize = 8;

/// What changed in `<folder>/.scratch/` since `since` (Unix ms), as [`Told::Scratched`]; `None`
/// if nothing did. Folders of tools (`.git`, `node_modules`) are left out. The scratch folders of the
/// folders right below count too: in a folder of several projects a session lays out a draft about one
/// of them in its `.scratch/` (`Maillet/.scratch/…`).
fn scratched(folder: &Path, since: u64) -> Option<Told> {
    // A second of slack: some file systems keep coarse times
    let since = std::time::UNIX_EPOCH + Duration::from_millis(since.saturating_sub(1000));
    let below = std::fs::read_dir(folder).into_iter().flatten().flatten();
    let below = below.filter(|e| e.file_type().is_ok_and(|k| k.is_dir()) && !e.file_name().to_string_lossy().starts_with('.') && e.file_name() != "node_modules");
    let mut roots: Vec<PathBuf> = below.map(|e| e.path().join(".scratch")).filter(|r| r.is_dir()).collect();
    roots.sort();
    roots.insert(0, folder.join(".scratch"));
    let mut seen = 0;
    let (mut changed, mut beside) = (Vec::new(), Vec::new());
    for root in &roots {
        let (c, b) = scratched_in(root, since, &mut seen);
        changed.extend(c);
        beside.extend(b);
    }
    if changed.is_empty() {
        return None;
    }
    Some(Told::Scratched { changed, beside })
}

/// What changed in one scratch folder, and the tops of drafts changed only further down;
/// `seen` counts the entries looked at across all of them.
fn scratched_in(root: &Path, since: std::time::SystemTime, seen: &mut usize) -> (Vec<String>, Vec<String>) {
    let mut changed = Vec::new();
    let mut todo = vec![(root.to_path_buf(), 0)];
    while let Some((dir, depth)) = todo.pop() {
        for entry in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
            *seen += 1;
            if *seen > SCRATCH_FILES {
                break;
            }
            let path = entry.path();
            let Ok(kind) = entry.file_type() else { continue };
            if kind.is_dir() {
                let name = entry.file_name();
                if depth < SCRATCH_DEPTH && name != ".git" && name != "node_modules" {
                    todo.push((path, depth + 1));
                }
            } else if kind.is_file() && entry.metadata().and_then(|m| m.modified()).is_ok_and(|m| m >= since) {
                changed.push(path);
            }
        }
    }
    // A folder right below `.scratch/` where only something further down changed: its top, to know the draft by
    let below = |p: &Path| p.strip_prefix(root).ok().map(|r| r.components().count());
    let mut deep: Vec<PathBuf> = changed.iter().filter(|p| below(p).is_some_and(|n| n > 2)).filter_map(|p| p.strip_prefix(root).ok()?.components().next().map(|c| root.join(c))).collect();
    deep.sort();
    deep.dedup();
    let top_changed = |d: &Path| changed.iter().any(|p| p.parent() == Some(d));
    let mut beside: Vec<String> = deep
        .iter()
        .filter(|d| !top_changed(d))
        .flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten().filter(|e| e.file_type().is_ok_and(|k| k.is_file())).map(|e| e.path()))
        .map(|p| p.to_string_lossy().into_owned())
        .collect();
    beside.sort();
    let mut changed: Vec<String> = changed.iter().map(|p| p.to_string_lossy().into_owned()).collect();
    changed.sort();
    (changed, beside)
}

/// The sessions that are held right now, by their sockets (skipping symlinks created for bound tool ids).
pub fn held() -> Vec<String> {
    let sockets = std::fs::read_dir(socket_dir()).into_iter().flatten().flatten();
    sockets
        .filter(|e| e.file_type().is_ok_and(|t| !t.is_symlink()))
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "sock"))
        .filter_map(|p| Some(p.file_stem()?.to_str()?.to_string()))
        .collect()
}

/// What the holders of a session kept of its conversation, for reading it without a holder.
/// Closed as a new holder would close it: one that was killed (Stop at the card ends its tmux
/// session) left its last turn open, and no window may wait for it.
pub fn kept(session: &str) -> Vec<Told> {
    let lines = log_of(session).map(|log| kept_before(&log)).unwrap_or_default();
    lines.iter().filter_map(|l| serde_json::from_str(l).ok()).collect()
}

/// What a held session is doing, as its holder kept it. A tool led over its interface for programs
/// may keep no record of a running session that CodeDeck could look at, so after CodeDeck restarted
/// this is how it knows the session again before it reports.
#[derive(Debug, PartialEq)]
pub enum Now {
    Working,
    /// What it asks, in a few words
    Asking(String),
    Idle,
}

/// The first prompt a session was asked in the deck: what names it when nothing else does.
pub fn first_prompt(session: &str) -> Option<String> {
    kept(session).into_iter().find_map(|t| match t {
        Told::Asked { text, .. } if !text.trim().is_empty() => Some(text),
        _ => None,
    })
}

pub fn now_of(session: &str) -> Now {
    let text = log_of(session).and_then(|log| std::fs::read_to_string(log).ok()).unwrap_or_default();
    now_in(text.lines().filter_map(|l| serde_json::from_str::<Told>(l).ok()))
}

/// What a session does after what it told, in its order: the holder's word on it, surer than the
/// hooks of a tool that is led over its interface for programs.
pub fn now_in(told: impl Iterator<Item = Told>) -> Now {
    let mut now = Now::Idle;
    let mut open: Vec<(String, String)> = Vec::new();
    for told in told {
        match told {
            Told::Asked { .. } => now = Now::Working,
            Told::Request { id, ask, .. } => {
                let what = match ask {
                    crate::harness::conversation::Ask::Permission { text, .. } => text,
                    crate::harness::conversation::Ask::Question { questions } => questions.into_iter().next().map(|q| q.text).unwrap_or_default(),
                    crate::harness::conversation::Ask::Plan { .. } => "A plan to approve".into(),
                };
                open.push((id, what));
            }
            Told::Settled { id } => open.retain(|(r, _)| *r != id),
            Told::TurnDone { .. } | Told::Ended { .. } => {
                now = Now::Idle;
                open.clear();
            }
            _ => {}
        }
    }
    match open.pop() {
        Some((_, what)) => Now::Asking(what),
        None => now,
    }
}

/// When a session last worked, by the times in its conversation (Unix ms). Unlike the bridge's `last`
/// it survives a restart of CodeDeck, which hears of every held session anew.
pub fn worked_at(told: &[Told]) -> Option<u64> {
    told.iter().rev().find_map(|t| match t {
        Told::Asked { at, .. } | Told::Interjected { at, .. } | Told::Request { at, .. } | Told::TurnDone { at, .. } => *at,
        _ => None,
    })
}

/// How big the kept conversation of a session is, in bytes; `None` when none is kept.
pub fn log_size(session: &str) -> Option<u64> {
    std::fs::metadata(log_of(session)?).ok().map(|m| m.len())
}

/// Deletes the kept conversation of a session that is not held (cleaning up, user 2026-12-17). Continued
/// later it goes on in the terminal, as a session never led from CodeDeck.
pub fn forget(session: &str) -> Result<(), String> {
    if held().iter().any(|s| s == session) {
        return Err("The session still runs: end it first.".into());
    }
    let Some(log) = log_of(session) else { return Ok(()) };
    match std::fs::remove_file(&log) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(format!("{}: {e}", log.display())),
        _ => Ok(()),
    }
}

/// Whether the session was led from CodeDeck when it last ran: it goes on the same way.
pub fn was_held(session: &str) -> bool {
    log_of(session).is_some_and(|log| log.exists())
}

/// Whether a holder of this session runs: its socket is there. A fact from before the tool starts
/// (the holder listens first), unlike following it, which comes a moment later (user, 2026-12-18:
/// a new session showed "Terminal" until then).
pub fn holds(session: &str) -> bool {
    socket_of(session).exists()
}

/// Where each session was started last, kept when CodeDeck starts it (`tmux::start`): in the deck
/// or in its terminal. Not guessed afterwards from what runs.
fn places_file() -> Option<PathBuf> {
    Some(crate::journal::state_dir()?.join("talk").join("places.json"))
}

/// Where a session was started last, if it is known. Asked for every session each time the state is told:
/// the file is read again only when it changed.
fn place_kept(session: &str) -> Option<String> {
    type Places = std::collections::BTreeMap<String, String>;
    type Stamp = (PathBuf, std::time::SystemTime, u64);
    static LAST: std::sync::Mutex<Option<(Stamp, Places)>> = std::sync::Mutex::new(None);
    let file = places_file()?;
    let meta = std::fs::metadata(&file).ok()?;
    let stamp = (file, meta.modified().ok()?, meta.len());
    let mut last = LAST.locked();
    if last.as_ref().is_none_or(|(of, _)| *of != stamp) {
        let places = crate::store::read(&stamp.0);
        *last = Some((stamp, places));
    }
    last.as_ref()?.1.get(session).cloned()
}

/// Remembers where a session was started now: led from the deck or in its terminal.
pub fn remember_place(session: &str, deck: bool) {
    let Some(file) = places_file() else { return };
    let _ = crate::store::update(&file, |all: &mut std::collections::BTreeMap<String, String>| {
        all.insert(session.to_string(), if deck { "deck" } else { "terminal" }.to_string());
        Ok(())
    });
}

/// Whether a session last ran led from the deck: as CodeDeck started it, else (started before
/// CodeDeck kept the place) whether a holder ever kept its conversation.
pub fn in_deck_last(session: &str) -> bool {
    place_kept(session).map_or_else(|| was_held(session), |place| place == "deck")
}

/// `codedeck talk --harness <id> --session <id> [--resume] [--account <dir>] [--model <name>]
/// [--read-only] [--mode <mode>] [--prompt-file <file>] [--from-terminal]`, run in the project's folder. The file holds a first
/// prompt and is removed once read. Returns the exit code: the tool's, 2 for a wrong call.
pub fn main(args: &[String]) -> i32 {
    let value = |name: &str| args.iter().position(|a| a == name).and_then(|at| args.get(at + 1)).map(String::as_str);
    let flag = |name: &str| args.iter().any(|a| a == name);
    let Some(harness) = crate::harness::by_id(value("--harness")) else {
        eprintln!("codedeck talk: unknown tool");
        return 2;
    };
    let Some(talk) = harness.conversation() else {
        eprintln!("codedeck talk: {} cannot be led from CodeDeck", harness.name());
        return 2;
    };
    // The id becomes part of file names
    let Some(session) = value("--session").filter(|s| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')) else {
        eprintln!("codedeck talk: --session <id> is missing or not an id");
        return 2;
    };
    // A session that never got a prompt in the deck has no conversation at the tool yet — unless it
    // was moved here from its terminal (`--from-terminal`), where the tool already has it.
    let from_terminal = flag("--from-terminal");
    let asked = kept(session).iter().any(|t| matches!(t, Told::Asked { .. }));
    let launch = Launch { id: session, resume: flag("--resume") && (asked || from_terminal), account: value("--account"), model: value("--model"), read_only: flag("--read-only"), ..Default::default() };
    // Private to the user like the folder above it
    use std::os::unix::fs::DirBuilderExt;
    if let Err(e) = crate::hook::ensure_socket_dir().and_then(|_| std::fs::DirBuilder::new().recursive(true).mode(0o700).create(socket_dir())) {
        eprintln!("codedeck talk: {e}");
        return 2;
    }
    let first = value("--prompt-file").and_then(|file| {
        let text = std::fs::read_to_string(file).ok();
        let _ = std::fs::remove_file(file);
        text.filter(|t| !t.trim().is_empty())
    });
    let mode = value("--mode").map(String::from);
    // Moved here from its terminal: said where its conversation in the deck goes on, kept with it
    if from_terminal
        && let Some(log) = log_of(session)
        && let Ok(line) = serde_json::to_string(&Told::Arrived { at: crate::now_ms() })
    {
        let _ = log.parent().map(std::fs::create_dir_all);
        let _ = std::fs::OpenOptions::new().create(true).append(true).open(&log).and_then(|mut f| writeln!(f, "{line}"));
    }
    match run(talk, harness.id(), &launch, &socket_of(session), log_of(session).as_deref(), mode, first) {
        Ok(code) => code,
        Err(e) => {
            eprintln!("codedeck talk: {e}");
            2
        }
    }
}

struct Holder {
    talk: &'static dyn Conversation,
    /// The session id this holder was started under (socket & log name)
    session: String,
    /// Path to this holder's socket, for creating/removing a bound-id symlink
    socket: PathBuf,
    /// The model it was started with (`--model`), else none: its default
    model: Option<String>,
    inner: Mutex<Inner>,
}

struct Inner {
    /// The adapter's own, between the tool's lines and what is written to it
    memory: Value,
    tool: Option<ChildStdin>,
    /// Everything told and kept, each as the JSON of its [`Told`]; its place is its index
    told: Vec<String>,
    log: Option<std::fs::File>,
    windows: Vec<UnixStream>,
    /// Whether the tool's startup handshake is done and it accepts prompts/settings
    ready: bool,
    /// Messages received before the handshake finished, replayed in order once `ready` is true
    before_ready: VecDeque<Said>,
    /// A tool's own id symlink created beside `socket` (`Told::Bound`), removed on exit
    bound_socket: Option<PathBuf>,
    /// A turn runs: a further prompt waits
    busy: bool,
    queue: VecDeque<(String, Said)>,
    queued: u64,
    /// Steps of the running turn not done yet: an interjection written now is read when one is done
    steps: HashSet<String>,
    /// Interjections waiting for a step to open (written without one, the tool would make each a turn of its own)
    held: VecDeque<(String, Said)>,
    /// What was interjected since the last prompt: should the tool still begin a turn of its own with it
    /// (written just as its step ended), that turn is known by it
    loose: Vec<(String, usize)>,
    /// When the running turn began (Unix ms): what changed in `.scratch/` since then is told at its end
    began: Option<u64>,
}

impl Holder {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        // A thread that panicked while holding it must not silence the session for good
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Tells the windows, and keeps what a later window must still hear.
    fn tell(&self, inner: &mut Inner, told: Told) {
        let Ok(text) = serde_json::to_string(&told) else { return };
        let line = if told.kept() {
            if let Some(log) = &mut inner.log {
                let _ = writeln!(log, "{text}");
            }
            inner.told.push(text);
            wire(inner.told.len() - 1, &inner.told[inner.told.len() - 1])
        } else {
            format!(r#"{{"n":null,"told":{text}}}"#)
        };
        // A window that is gone or does not take it in time is dropped: it connects again and hears all.
        // Shut, not only forgotten: `serve` holds the same socket, and the window must see it closed
        inner.windows.retain_mut(|w| {
            let ok = writeln!(w, "{line}").is_ok();
            if !ok {
                let _ = w.shutdown(std::net::Shutdown::Both);
            }
            ok
        });
    }

    fn write(&self, inner: &mut Inner, lines: Vec<String>) {
        if let Some(tool) = &mut inner.tool {
            for line in lines {
                let _ = writeln!(tool, "{line}");
            }
            let _ = tool.flush();
        }
    }

    /// A prompt goes to the session: a turn begins.
    fn ask(&self, inner: &mut Inner, said: &Said) {
        let Said::Prompt { text, images } = said else { return };
        let out = self.talk.write(said, &mut inner.memory);
        if out.send.is_empty() && out.told.is_empty() {
            return;
        }
        inner.busy = true;
        inner.loose.clear();
        inner.began = Some(crate::now_ms());
        self.tell(inner, Told::Asked { text: text.clone(), images: images.len(), at: inner.began });
        for t in out.told {
            self.tell(inner, t);
        }
        self.write(inner, out.send);
    }

    /// What a window says.
    fn hear(&self, said: Said) {
        let inner = &mut *self.lock();
        self.hear_locked(inner, said);
    }

    /// A message goes into the running turn: the tool reads it when its open step is done (or at once).
    fn interject(&self, inner: &mut Inner, said: &Said) {
        let Said::Interject { text, images } = said else { return };
        let out = self.talk.write(said, &mut inner.memory);
        if out.send.is_empty() && out.told.is_empty() {
            return;
        }
        inner.loose.push((text.clone(), images.len()));
        self.tell(inner, Told::Interjected { text: text.clone(), images: images.len(), at: Some(crate::now_ms()) });
        for t in out.told {
            self.tell(inner, t);
        }
        self.write(inner, out.send);
    }

    fn hear_locked(&self, inner: &mut Inner, said: Said) {
        if !inner.ready && matches!(said, Said::Prompt { .. } | Said::Interject { .. } | Said::Mode { .. } | Said::Model { .. }) {
            inner.before_ready.push_back(said);
            return;
        }
        match &said {
            Said::Prompt { text, .. } if inner.busy => {
                inner.queued += 1;
                let id = format!("q{}", inner.queued);
                self.tell(inner, Told::Queued { id: id.clone(), text: text.clone(), now: false });
                inner.queue.push_back((id, said));
            }
            Said::Prompt { .. } => self.ask(inner, &said),
            // Between turns, or to a tool that cannot take it into a turn, an interjection is a prompt
            Said::Interject { text, images } if !inner.busy || self.talk.interjects() == Interject::None => {
                self.hear_locked(inner, Said::Prompt { text: text.clone(), images: images.clone() })
            }
            Said::Interject { .. } if self.talk.interjects() == Interject::Anytime || !inner.steps.is_empty() => self.interject(inner, &said),
            Said::Interject { text, .. } => {
                inner.queued += 1;
                let id = format!("q{}", inner.queued);
                self.tell(inner, Told::Queued { id: id.clone(), text: text.clone(), now: true });
                inner.held.push_back((id, said));
            }
            Said::Unqueue { id, discard } => {
                let mut found = false;
                for waiting in [&mut inner.queue, &mut inner.held] {
                    if let Some(at) = waiting.iter().position(|(q, _)| q == id) {
                        waiting.remove(at);
                        found = true;
                    }
                }
                if found {
                    self.tell(inner, Told::Unqueued { id: id.clone(), back: !discard });
                }
            }
            // Between turns there is nothing to stop; sent anyway, it would hit the next turn
            Said::Stop if !inner.busy => {}
            Said::Answer { request, .. } => {
                // Two windows may answer the same request: the first counts, the adapter knows it as answered
                let out = self.talk.write(&said, &mut inner.memory);
                if !out.send.is_empty() || !out.told.is_empty() {
                    self.write(inner, out.send);
                    for t in out.told {
                        self.tell(inner, t);
                    }
                    self.tell(inner, Told::Settled { id: request.clone() });
                }
            }
            _ => {
                let out = self.talk.write(&said, &mut inner.memory);
                for t in out.told {
                    self.tell(inner, t);
                }
                self.write(inner, out.send);
            }
        }
    }

    /// A line of the tool.
    fn read(&self, line: &str) {
        let inner = &mut *self.lock();
        let out = self.talk.read(line, &mut inner.memory);
        if !out.send.is_empty() {
            self.write(inner, out.send);
        }
        for mut told in out.told {
            if let Told::Bound { id } = &told
                && id != &self.session
                && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
            {
                remember_place(id, true);
                remember_alias(id, &self.session);
                if let Some(dir) = self.socket.parent() {
                    let link = dir.join(format!("{id}.sock"));
                    let _ = std::fs::remove_file(&link);
                    if std::os::unix::fs::symlink(&self.socket, &link).is_ok() {
                        inner.bound_socket = Some(link);
                    }
                }
            }
            if let Told::Facts { at, .. } | Told::TurnDone { at, .. } | Told::Request { at, .. } = &mut told {
                *at = Some(crate::now_ms());
            }
            // A tool that names its model only once a turn begins: until then it runs the one it was
            // started with, else its default (user, 2026-12-19: "Model" told nobody what runs)
            if let Told::Facts { model: model @ None, models, .. } = &mut told {
                *model = self.model.clone().or_else(|| models.iter().find(|m| m.standard).map(|m| m.id.clone()));
            }
            // The tool began a turn nobody asked for: an interjection came too late for the turn it was
            // meant for. That turn is known by what was interjected
            let in_turn = matches!(told, Told::Piece { .. } | Told::Text { .. } | Told::Step { .. } | Told::Request { .. } | Told::TurnDone { .. });
            if in_turn && !inner.busy && !inner.loose.is_empty() {
                let loose = std::mem::take(&mut inner.loose);
                let text = loose.iter().map(|(t, _)| t.as_str()).collect::<Vec<_>>().join("\n\n");
                inner.busy = true;
                inner.began = Some(crate::now_ms());
                self.tell(inner, Told::Asked { text, images: loose.iter().map(|(_, n)| n).sum(), at: inner.began });
            }
            let done = match &told {
                Told::TurnDone { stopped, .. } => Some(*stopped),
                _ => None,
            };
            let opened = match &told {
                Told::Step { id, .. } => Some(id.clone()),
                Told::StepDone { id, .. } => {
                    inner.steps.remove(id);
                    None
                }
                _ => None,
            };
            // A draft changed by a command has no step that says so: the files' times do
            if let Some(since) = if done.is_some() { inner.began.take() } else { None } {
                let folder = std::env::current_dir().unwrap_or_default();
                if let Some(scratched) = scratched(&folder, since) {
                    self.tell(inner, scratched);
                }
            }
            self.tell(inner, told);
            if let Some(id) = opened {
                inner.steps.insert(id);
                // A step runs: what waited to go into this turn can go now
                while let Some((id, said)) = inner.held.pop_front() {
                    self.tell(inner, Told::Unqueued { id, back: false });
                    self.interject(inner, &said);
                }
            }
            if done.is_some() {
                inner.steps.clear();
            }
            match done {
                // Stopped: what waited goes back to the field, it was meant to follow what was stopped
                Some(true) => {
                    inner.busy = false;
                    while let Some((id, _)) = inner.held.pop_front().or_else(|| inner.queue.pop_front()) {
                        self.tell(inner, Told::Unqueued { id, back: true });
                    }
                }
                Some(false) => {
                    inner.busy = false;
                    // What was meant for the turn and found no step in it comes first: as the next prompt
                    while let Some((id, said)) = inner.held.pop_back() {
                        let Said::Interject { text, images } = said else { continue };
                        inner.queue.push_front((id, Said::Prompt { text, images }));
                    }
                    if let Some((id, next)) = inner.queue.pop_front() {
                        self.tell(inner, Told::Unqueued { id, back: false });
                        self.ask(inner, &next);
                    }
                }
                None => {}
            }
        }
        if out.ready && !inner.ready {
            inner.ready = true;
            while let Some(said) = inner.before_ready.pop_front() {
                self.hear_locked(inner, said);
            }
        }
    }

    /// A window connected: it hears everything so far, then what comes; what it says is heard.
    fn serve(&self, stream: UnixStream, hello: &Value) {
        let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
        let Ok(mut out) = stream.try_clone() else { return };
        // Build the replay snapshot under the lock, then write without holding it so large logs
        // never stall the tool reader or other windows.
        let (all, mut sent_up_to) = {
            let inner = &*self.lock();
            let mut all = json!({ "hello": hello, "busy": inner.busy, "kept": inner.told.len() }).to_string();
            for (n, told) in inner.told.iter().enumerate() {
                all.push('\n');
                all.push_str(&wire(n, told));
            }
            all.push('\n');
            (all, inner.told.len())
        };
        if out.write_all(all.as_bytes()).is_err() {
            return;
        }
        {
            let inner = &mut *self.lock();
            // Send anything that arrived while writing the snapshot, still before joining `windows`
            let mut catchup = String::new();
            while sent_up_to < inner.told.len() {
                catchup.push_str(&wire(sent_up_to, &inner.told[sent_up_to]));
                catchup.push('\n');
                sent_up_to += 1;
            }
            if !catchup.is_empty() && out.write_all(catchup.as_bytes()).is_err() {
                return;
            }
            inner.windows.push(out);
        }
        for line in BufReader::new(&stream).lines().map_while(Result::ok) {
            if let Ok(said) = serde_json::from_str::<Said>(&line) {
                self.hear(said);
            }
        }
        // It stopped talking: it is gone, or was never a window. Closed for good, so that whoever
        // is at the other end does not wait, and the next thing told drops it from the list
        let _ = stream.shutdown(std::net::Shutdown::Both);
    }
}

/// One kept message as a window gets it.
fn wire(n: usize, told: &str) -> String {
    format!(r#"{{"n":{n},"told":{told}}}"#)
}

/// What an earlier holder of this session kept. One that did not end it properly (killed, the
/// computer went down) left a turn or a request open: closed here, so that no window waits for it.
fn kept_before(log: &Path) -> Vec<String> {
    let mut told: Vec<String> = std::fs::read_to_string(log).unwrap_or_default().lines().filter(|l| serde_json::from_str::<Told>(l).is_ok()).map(String::from).collect();
    let ended = told.last().is_none_or(|last| matches!(serde_json::from_str(last), Ok(Told::Ended { .. })));
    if !ended {
        told.extend(serde_json::to_string(&Told::Ended { error: None }));
    }
    told
}

/// Runs the session until its tool ends; the tool's exit code. `harness` is told to the windows.
pub fn run(talk: &'static dyn Conversation, harness: &str, launch: &Launch, socket: &Path, log: Option<&Path>, mode: Option<String>, first: Option<String>) -> std::io::Result<i32> {
    // Ended from outside (Stop at the card kills its tmux session: SIGHUP; the system: SIGTERM): taken
    // by a thread of its own, which ends the tool, so that the holder ends as after any end, with
    // the conversation closed and its socket gone. Blocked before any thread starts, all inherit it
    let signals = unsafe {
        let mut set: libc::sigset_t = std::mem::zeroed();
        libc::sigemptyset(&mut set);
        for signal in [libc::SIGHUP, libc::SIGTERM, libc::SIGINT] {
            libc::sigaddset(&mut set, signal);
        }
        libc::pthread_sigmask(libc::SIG_BLOCK, &set, std::ptr::null_mut());
        set
    };
    // One holder per session: two would both write to its conversation
    if UnixStream::connect(socket).is_ok() {
        return Err(std::io::Error::new(std::io::ErrorKind::AlreadyExists, "this session is held already"));
    }
    let _ = std::fs::remove_file(socket);
    let listener = UnixListener::bind(socket)?;
    std::fs::set_permissions(socket, std::fs::Permissions::from_mode(0o600))?;

    let told = log.map(kept_before).unwrap_or_default();
    // The tool's own id of the conversation, where it chose one: continued under it
    let own = told.iter().rev().find_map(|t| match serde_json::from_str(t) {
        Ok(Told::Bound { id }) => Some(id),
        _ => None,
    });
    let launch = &Launch { own_id: own.as_deref().filter(|_| launch.resume), ..*launch };
    let log = log.and_then(|path| {
        std::fs::create_dir_all(path.parent()?).ok()?;
        // Written anew with what counts from before: the closing entry, and no line that was unreadable
        std::fs::write(path, told.iter().map(|t| format!("{t}\n")).collect::<String>()).ok()?;
        std::fs::OpenOptions::new().append(true).open(path).ok()
    });

    let started = talk.command(launch);
    let Some((program, arguments)) = started.argv.split_first() else {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidInput, "the tool has no command"));
    };
    let mut command = Command::new(program);
    command.args(arguments).envs(started.env).env(crate::place::LAUNCHED, launch.id).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    // The tool goes when its holder goes, however that ends: a session nobody holds could only be killed by hand
    unsafe {
        command.pre_exec(move || {
            // The tool must hear these signals itself, the blocking is the holder's
            libc::sigprocmask(libc::SIG_UNBLOCK, &signals, std::ptr::null_mut());
            libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGTERM);
            Ok(())
        });
    }
    let mut child = command.spawn().inspect_err(|_| {
        let _ = std::fs::remove_file(socket);
    })?;
    let out = child.stdout.take().expect("piped");
    // What the tool says when it fails (not signed in, a conversation it cannot find) is the only
    // explanation there is: its last lines go with the end, and to the holder's terminal as before
    let complaints = Arc::new(Mutex::new(VecDeque::<String>::new()));
    if let Some(err) = child.stderr.take() {
        let complaints = complaints.clone();
        std::thread::spawn(move || {
            for line in BufReader::new(err).lines().map_while(Result::ok) {
                eprintln!("{line}");
                let mut kept = complaints.lock().unwrap_or_else(|e| e.into_inner());
                kept.push_back(line);
                if kept.len() > 6 {
                    kept.pop_front();
                }
            }
        });
    }
    let pid = child.id() as libc::pid_t;
    let from_outside = Arc::new(std::sync::atomic::AtomicBool::new(false));
    let reaped = Arc::new(std::sync::atomic::AtomicBool::new(false));
    {
        let (from_outside, reaped) = (from_outside.clone(), reaped.clone());
        std::thread::spawn(move || {
            use std::sync::atomic::Ordering::SeqCst;
            let mut got = 0;
            if unsafe { libc::sigwait(&signals, &mut got) } != 0 {
                return;
            }
            from_outside.store(true, SeqCst);
            unsafe { libc::kill(pid, libc::SIGTERM) };
            // A tool that does not end on request ends anyway; never a process that took its id after it
            std::thread::sleep(Duration::from_secs(3));
            if !reaped.load(SeqCst) {
                unsafe { libc::kill(pid, libc::SIGKILL) };
            }
        });
    }
    let holder = Arc::new(Holder {
        talk,
        session: launch.id.to_string(),
        socket: socket.to_path_buf(),
        model: launch.model.map(String::from),
        inner: Mutex::new(Inner {
            memory: Value::Null,
            tool: child.stdin.take(),
            told,
            log,
            windows: Vec::new(),
            ready: !talk.waits_until_ready(),
            before_ready: VecDeque::new(),
            bound_socket: None,
            busy: false,
            queue: VecDeque::new(),
            queued: 0,
            steps: HashSet::new(),
            held: VecDeque::new(),
            loose: Vec::new(),
            began: None,
        }),
    });
    {
        let inner = &mut *holder.lock();
        let greeting = talk.greeting(launch, &mut inner.memory);
        holder.write(inner, greeting);
    }
    // The mode it works in, before its first prompt: in the order written, the tool takes it first
    if let Some(mode) = mode {
        holder.hear(Said::Mode { mode });
    }
    // The prompt the session was started with: asked before any window is there
    if let Some(text) = first {
        holder.hear(Said::Prompt { text, images: Vec::new() });
    }

    // The folder tells the windows whose project the session is
    // `interjects`: this holder takes a message into a running turn; an older one does not know the word
    // `keeps_id`: false when the tool chooses its own conversation id (reported via `Told::Bound`)
    let hello = json!({
        "session": launch.id,
        "harness": harness,
        "pid": std::process::id(),
        "folder": std::env::current_dir().ok(),
        "account": launch.account,
        "keeps_id": started.keeps_id,
        "interjects": talk.interjects() != Interject::None,
    });
    let serving = holder.clone();
    std::thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let (holder, hello) = (serving.clone(), hello.clone());
            std::thread::spawn(move || holder.serve(stream, &hello));
        }
    });

    // For finding out what a newer version of a tool says: its lines as they come, off by default
    // (they hold the whole conversation)
    let mut raw = std::env::var_os(RAW_LOG).and_then(|path| std::fs::OpenOptions::new().create(true).append(true).open(path).ok());
    for line in BufReader::new(out).lines().map_while(Result::ok) {
        if let Some(raw) = &mut raw {
            let _ = writeln!(raw, "{line}");
        }
        holder.read(&line);
    }
    let status = child.wait()?;
    reaped.store(true, std::sync::atomic::Ordering::SeqCst);
    let code = status.code().unwrap_or(1);
    // Its last words may still be on their way
    std::thread::sleep(Duration::from_millis(100));
    {
        let inner = &mut *holder.lock();
        inner.tool = None;
        // Ended from outside on purpose: no failure, whatever the tool's status says
        let failed = !status.success() && !from_outside.load(std::sync::atomic::Ordering::SeqCst);
        let said = complaints.lock().unwrap_or_else(|e| e.into_inner()).iter().cloned().collect::<Vec<_>>().join("\n");
        let error = failed.then(|| if said.trim().is_empty() { format!("The tool ended with {status}.") } else { format!("The tool ended with {status}:\n{said}") });
        holder.tell(inner, Told::Ended { error });
        if let Some(link) = inner.bound_socket.take() {
            let _ = std::fs::remove_file(link);
        }
    }
    let _ = std::fs::remove_file(socket);
    Ok(code)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::conversation::{Ask, Reply};
    use crate::harness::fake::Starter;

    /// A holder of the made-up tool in a folder of its own; the thread ends with the tool.
    struct Held {
        dir: PathBuf,
        socket: PathBuf,
        running: Option<std::thread::JoinHandle<std::io::Result<i32>>>,
    }

    #[test]
    fn a_turn_tells_what_changed_in_scratch_with_the_top_of_a_draft_changed_only_further_down() {
        let dir = std::env::temp_dir().join(format!("codedeck-scratched-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let scratch = dir.join(".scratch");
        for d in ["dummy/assets", "new", "repo/.git"] {
            std::fs::create_dir_all(scratch.join(d)).unwrap();
        }
        std::fs::write(scratch.join("dummy/index.html"), "old").unwrap();
        let old = std::time::SystemTime::now() - Duration::from_secs(3600);
        std::fs::File::options().write(true).open(scratch.join("dummy/index.html")).unwrap().set_modified(old).unwrap();
        let since = crate::now_ms() + 2000;
        assert_eq!(scratched(&dir, since), None, "nothing changed since");
        // Changed "now": the slack of a second covers it
        let now = crate::now_ms();
        for f in ["dummy/assets/app.js", "new/index.html", "repo/.git/HEAD"] {
            std::fs::write(scratch.join(f), "x").unwrap();
        }
        let s = |f: &str| scratch.join(f).to_string_lossy().into_owned();
        assert_eq!(scratched(&dir, now), Some(Told::Scratched { changed: vec![s("dummy/assets/app.js"), s("new/index.html")], beside: vec![s("dummy/index.html")] }));
        // The scratch folder of a project right below counts too (a folder of several projects)
        let inner = dir.join("Maillet/.scratch/plan");
        std::fs::create_dir_all(&inner).unwrap();
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::write(inner.join("index.html"), "x").unwrap();
        let Some(Told::Scratched { changed, .. }) = scratched(&dir, now) else { panic!("nothing told") };
        assert_eq!(changed.last(), Some(&inner.join("index.html").to_string_lossy().into_owned()));
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn hold(name: &str) -> Held {
        let dir = std::env::temp_dir().join(format!("codedeck-talk-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let mut held = Held { socket: dir.join("talk.sock"), dir, running: None };
        held.start();
        held
    }

    impl Held {
        fn start(&mut self) {
            let (socket, log) = (self.socket.clone(), self.dir.join("talk.jsonl"));
            self.running = Some(std::thread::spawn(move || run(&Starter, "starter", &Launch { id: "s1", ..Default::default() }, &socket, Some(&log), None, None)));
            // Until it listens
            for _ in 0..200 {
                if UnixStream::connect(&self.socket).is_ok() {
                    return;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            panic!("the holder does not listen");
        }

        fn window(&self) -> Window {
            let stream = UnixStream::connect(&self.socket).unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
            Window { lines: BufReader::new(stream.try_clone().unwrap()), stream }
        }

        fn ended(&mut self) -> i32 {
            self.running.take().unwrap().join().unwrap().unwrap()
        }
    }

    impl Drop for Held {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    struct Window {
        stream: UnixStream,
        lines: BufReader<UnixStream>,
    }

    impl Window {
        fn say(&mut self, said: Said) {
            writeln!(self.stream, "{}", serde_json::to_string(&said).unwrap()).unwrap();
        }

        fn prompt(&mut self, text: &str) {
            self.say(Said::Prompt { text: text.into(), images: Vec::new() });
        }

        fn line(&mut self) -> Value {
            let mut line = String::new();
            self.lines.read_line(&mut line).expect("a line in time");
            serde_json::from_str(&line).unwrap_or_else(|_| panic!("JSON, got {line:?}"))
        }

        /// What is told up to and including the first that `last` accepts, with its place.
        fn until(&mut self, last: fn(&Told) -> bool) -> Vec<(Option<u64>, Told)> {
            let mut heard = Vec::new();
            loop {
                let line = self.line();
                if line.get("hello").is_some() {
                    continue;
                }
                let told: Told = serde_json::from_value(line["told"].clone()).unwrap();
                let end = last(&told);
                heard.push((line["n"].as_u64(), told));
                if end {
                    return heard;
                }
            }
        }
    }

    /// What was told, without the time a prompt went out (it differs from run to run).
    fn told(heard: Vec<(Option<u64>, Told)>) -> Vec<Told> {
        heard
            .into_iter()
            .map(|(_, t)| match t {
                Told::Asked { text, images, .. } => Told::Asked { text, images, at: None },
                Told::Interjected { text, images, .. } => Told::Interjected { text, images, at: None },
                Told::TurnDone { ok, stopped, error, .. } => Told::TurnDone { ok, stopped, error, at: None },
                Told::Request { id, step, ask, .. } => Told::Request { id, step, ask, at: None },
                t => t,
            })
            .collect()
    }

    fn done() -> Told {
        Told::TurnDone { ok: true, stopped: false, error: None, at: None }
    }

    fn text(text: &str) -> Told {
        Told::Text { text: text.into(), parent: None }
    }

    #[test]
    fn a_turn_is_told_live_and_to_a_window_that_comes_later() {
        let held = hold("turn");
        let mut first = held.window();
        assert_eq!(first.line()["hello"]["session"], "s1");
        let mut heard = first.until(|t| matches!(t, Told::Facts { .. }));
        first.prompt("say hi");
        heard.extend(first.until(|t| matches!(t, Told::TurnDone { .. })));
        assert!(matches!(heard[0].1, Told::Facts { .. }));
        assert_eq!(told(heard.clone())[1..], [Told::Asked { text: "say hi".into(), images: 0, at: None }, Told::Piece { text: "hi".into(), parent: None }, text("hi"), done()]);
        // The piece has no place, the others count on
        assert_eq!(heard.iter().map(|(n, _)| *n).collect::<Vec<_>>(), [Some(0), Some(1), None, Some(2), Some(3)]);

        let mut later = held.window();
        let again = later.until(|t| matches!(t, Told::TurnDone { .. }));
        assert_eq!(again.iter().map(|(n, _)| *n).collect::<Vec<_>>(), [Some(0), Some(1), Some(2), Some(3)]);
        // And both hear what comes
        later.prompt("say more");
        assert_eq!(told(first.until(|t| matches!(t, Told::TurnDone { .. }))).last(), Some(&done()));
        assert!(told(later.until(|t| matches!(t, Told::TurnDone { .. }))).contains(&text("more")));
    }

    #[test]
    fn what_a_held_session_does_is_read_from_what_it_told() {
        let asked = || Told::Asked { text: "go".into(), images: 0, at: None };
        let request = Told::Request { at: None, id: "r1".into(), step: None, ask: Ask::Permission { title: "Bash".into(), text: "cargo test".into(), file: None, reason: None, offers: Vec::new(), no_reason: false } };
        assert_eq!(now_in(std::iter::empty()), Now::Idle);
        assert_eq!(worked_at(&[]), None);
        let ended = Told::TurnDone { ok: true, stopped: false, error: None, at: Some(7) };
        assert_eq!(worked_at(&[Told::Asked { text: "a".into(), images: 0, at: Some(5) }, ended, Told::Ended { error: None }]), Some(7));
        assert_eq!(now_in([asked()].into_iter()), Now::Working);
        assert_eq!(now_in([asked(), request.clone()].into_iter()), Now::Asking("cargo test".into()));
        assert_eq!(now_in([asked(), request.clone(), Told::Settled { id: "r1".into() }].into_iter()), Now::Working);
        assert_eq!(now_in([asked(), request, done()].into_iter()), Now::Idle);
    }

    #[test]
    fn a_stopped_turn_gives_back_what_waited_and_a_stop_between_turns_is_not_sent() {
        let held = hold("stop");
        let mut window = held.window();
        window.prompt("ask it");
        window.until(|t| matches!(t, Told::Request { .. }));
        window.prompt("say after");
        window.until(|t| matches!(t, Told::Queued { .. }));
        window.say(Said::Stop);
        let heard = told(window.until(|t| matches!(t, Told::Unqueued { .. })));
        assert_eq!(heard[heard.len() - 2..], [Told::TurnDone { ok: true, stopped: true, error: None, at: None }, Told::Unqueued { id: "q1".into(), back: true }]);
        // Nothing runs: a stop now would end the next turn at once
        window.say(Said::Stop);
        window.prompt("say next");
        assert_eq!(told(window.until(|t| matches!(t, Told::TurnDone { .. }))).last(), Some(&done()));
    }

    #[test]
    fn a_prompt_during_a_turn_waits_and_an_answer_settles_the_request() {
        let held = hold("queue");
        let mut window = held.window();
        window.prompt("ask it");
        let asked = told(window.until(|t| matches!(t, Told::Request { .. })));
        assert!(matches!(asked.last(), Some(Told::Request { id, ask: Ask::Permission { text, .. }, .. }) if id == "r1" && text == "it"));
        window.prompt("say later");
        window.prompt("say never");
        let waiting = told(window.until(|t| matches!(t, Told::Queued { id, .. } if id == "q2")));
        assert_eq!(waiting, [Told::Queued { id: "q1".into(), text: "say later".into(), now: false }, Told::Queued { id: "q2".into(), text: "say never".into(), now: false }]);
        window.prompt("say nothing");
        window.say(Said::Unqueue { id: "q2".into(), discard: false });
        window.say(Said::Unqueue { id: "q3".into(), discard: true });
        window.say(Said::Answer { request: "r1".into(), reply: Reply::Allow { offer: None } });
        // Answered twice (a second window): only the first counts
        window.say(Said::Answer { request: "r1".into(), reply: Reply::Deny { why: None } });
        let rest = told(window.until(|t| matches!(t, Told::Text { text, .. } if text == "later")));
        assert_eq!(
            rest,
            [Told::Queued { id: "q3".into(), text: "say nothing".into(), now: false }, Told::Unqueued { id: "q2".into(), back: true }, Told::Unqueued { id: "q3".into(), back: false }, Told::Settled { id: "r1".into() }, text("allowed"), done(), Told::Unqueued { id: "q1".into(), back: false }, Told::Asked { text: "say later".into(), images: 0, at: None }, Told::Piece { text: "later".into(), parent: None }, text("later")]
        );
    }

    #[test]
    fn an_interjection_goes_into_the_running_turn_while_a_step_is_open_and_is_the_next_prompt_otherwise() {
        let held = hold("interject");
        let mut window = held.window();
        let into = |text: &str| Said::Interject { text: text.into(), images: Vec::new() };
        let asked = |text: &str| Told::Asked { text: text.into(), images: 0, at: None };
        let interjected = |text: &str| Told::Interjected { text: text.into(), images: 0, at: None };
        let step_done = Told::StepDone { id: "w1".into(), output: None, failed: false };
        // Between turns it is a prompt
        window.say(into("say hi"));
        assert!(told(window.until(|t| matches!(t, Told::TurnDone { .. }))).contains(&asked("say hi")));
        // A step runs: it goes in at once
        window.prompt("work it");
        window.until(|t| matches!(t, Told::Step { .. }));
        window.say(into("now"));
        assert_eq!(told(window.until(|t| matches!(t, Told::Text { .. }))), [interjected("now"), text("also now")]);
        window.until(|t| matches!(t, Told::TurnDone { .. }));
        // No step yet: it waits for one, then goes in
        window.prompt("ask it");
        window.until(|t| matches!(t, Told::Request { .. }));
        window.say(into("say soon"));
        window.until(|t| matches!(t, Told::Queued { now: true, .. }));
        window.say(Said::Answer { request: "r1".into(), reply: Reply::Allow { offer: None } });
        window.until(|t| matches!(t, Told::TurnDone { .. }));
        // ... the turn ended without a step: it is the next prompt
        let next = told(window.until(|t| matches!(t, Told::Asked { .. })));
        assert_eq!(next[next.len() - 2..], [Told::Unqueued { id: "q1".into(), back: false }, asked("say soon")]);
        window.until(|t| matches!(t, Told::TurnDone { .. }));
        window.prompt("work again");
        window.until(|t| matches!(t, Told::Step { .. }));
        window.say(into("late"));
        // Too late for its turn: the tool begins one of its own, known by what was interjected
        let late = told(window.until(|t| matches!(t, Told::Text { text, .. } if text == "late")));
        assert_eq!(late, [interjected("late"), step_done, done(), asked("late"), text("late")]);
    }

    #[test]
    fn the_end_of_the_tool_is_told_and_what_was_said_is_there_when_it_is_continued() {
        let mut held = hold("end");
        let mut window = held.window();
        window.prompt("say first");
        window.until(|t| matches!(t, Told::TurnDone { .. }));
        // A second holder of the same session is refused while this one runs
        let second = run(&Starter, "starter", &Launch { id: "s1", ..Default::default() }, &held.socket, None, None, None);
        assert_eq!(second.map_err(|e| e.kind()), Err(std::io::ErrorKind::AlreadyExists));
        window.prompt("leave");
        let end = told(window.until(|t| matches!(t, Told::Ended { .. })));
        assert!(matches!(end.last(), Some(Told::Ended { error: Some(_) })));
        assert_eq!(held.ended(), 3);
        assert!(!held.socket.exists());

        held.start();
        let mut window = held.window();
        let before = told(window.until(|t| matches!(t, Told::Ended { .. })));
        assert!(before.contains(&text("first")) && before.contains(&Told::Asked { text: "leave".into(), images: 0, at: None }));
        // The new holder's own facts follow what was kept
        assert!(matches!(told(window.until(|t| matches!(t, Told::Facts { .. }))).last(), Some(Told::Facts { .. })));
    }

    /// What `codedeck hook` does with every socket it finds: one message, then it waits for the
    /// answer. Nobody may wait here for long.
    #[test]
    fn a_caller_that_is_no_window_is_let_go_at_once() {
        use std::io::Read;
        let held = hold("stray");
        let mut stray = UnixStream::connect(&held.socket).unwrap();
        stray.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        stray.write_all(br#"{"harness":"fake","session":"a1","kind":"turn_done"}"#).unwrap();
        stray.shutdown(std::net::Shutdown::Write).unwrap();
        let mut all = String::new();
        let began = std::time::Instant::now();
        stray.read_to_string(&mut all).expect("the end, not a timeout");
        assert!(began.elapsed() < Duration::from_secs(2) && all.contains("hello"));
        // And the holder goes on
        let mut window = held.window();
        window.prompt("say on");
        assert!(told(window.until(|t| matches!(t, Told::TurnDone { .. }))).contains(&text("on")));
    }

    /// A tool that chose the id of its conversation itself is continued under that id, which only the
    /// conversation kept.
    #[test]
    fn a_continued_conversation_goes_on_under_the_tools_own_id() {
        let dir = std::env::temp_dir().join(format!("codedeck-talk-bound-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (socket, log) = (dir.join("talk.sock"), dir.join("talk.jsonl"));
        let kept = [Told::Asked { text: "x".into(), images: 0, at: None }, Told::Bound { id: "t-7".into() }, done(), Told::Ended { error: None }];
        std::fs::write(&log, kept.iter().map(|t| serde_json::to_string(t).unwrap() + "\n").collect::<String>()).unwrap();
        let (s, l) = (socket.clone(), log.clone());
        let running = std::thread::spawn(move || run(&Starter, "starter", &Launch { id: "s1", resume: true, ..Default::default() }, &s, Some(&l), None, None));
        let mut window = (0..200)
            .find_map(|_| {
                std::thread::sleep(Duration::from_millis(10));
                UnixStream::connect(&socket).ok()
            })
            .map(|stream| {
                stream.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
                Window { lines: BufReader::new(stream.try_clone().unwrap()), stream }
            })
            .expect("the holder listens");
        let hello = window.line();
        // What was kept, and what the new holder told before this window came
        assert!(hello["kept"].as_u64().is_some_and(|n| n >= 4), "what was kept is announced");
        let heard = told(window.until(|t| matches!(t, Told::Bound { id } if id != "t-7")));
        assert_eq!(heard.last(), Some(&Told::Bound { id: "again-t-7".into() }));
        window.prompt("leave");
        let _ = running.join();
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_log_that_ends_in_the_middle_of_a_turn_is_closed() {
        let dir = std::env::temp_dir().join(format!("codedeck-talk-cut-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let log = dir.join("talk.jsonl");
        let asked = serde_json::to_string(&Told::Asked { text: "x".into(), images: 0, at: None }).unwrap();
        std::fs::write(&log, format!("{asked}\nnot a line of it\n")).unwrap();
        let kept: Vec<Told> = kept_before(&log).iter().map(|l| serde_json::from_str(l).unwrap()).collect();
        assert_eq!(kept, [Told::Asked { text: "x".into(), images: 0, at: None }, Told::Ended { error: None }]);
        assert!(kept_before(&dir.join("none.jsonl")).is_empty());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_multi_step_handshake_buffers_mode_and_first_prompt_until_ready() {
        use crate::harness::conversation::Out;
        struct Handshake;
        impl Conversation for Handshake {
            fn command(&self, _: &Launch) -> crate::harness::Launched {
                let script = r#"while read -r line; do case "$line" in
                  init) echo "init-ok";;
                  open) echo "open-ok";;
                  mode\ *) echo "mode-ok ${line#mode }";;
                  prompt\ *) echo "reply ${line#prompt }"; echo "done"; exit 0;;
                esac; done"#;
                crate::harness::Launched { argv: vec!["sh".into(), "-c".into(), script.into()], env: Vec::new(), keeps_id: false }
            }
            fn waits_until_ready(&self) -> bool {
                true
            }
            fn greeting(&self, _: &Launch, _: &mut Value) -> Vec<String> {
                vec!["init".into()]
            }
            fn read(&self, line: &str, _: &mut Value) -> Out {
                match line.split_once(' ').unwrap_or((line, "")) {
                    ("init-ok", _) => Out::send(vec!["open".into()]),
                    ("open-ok", _) => Out { told: vec![Told::Bound { id: "hs-9".into() }], send: Vec::new(), ready: true },
                    ("mode-ok", m) => Out::told(vec![Told::State { model: None, mode: Some(m.into()) }]),
                    ("reply", r) => Out::told(vec![Told::Text { text: r.into(), parent: None }]),
                    ("done", _) => Out::told(vec![Told::TurnDone { ok: true, stopped: false, error: None, at: None }]),
                    _ => Out::default(),
                }
            }
            fn write(&self, said: &Said, _: &mut Value) -> Out {
                match said {
                    Said::Mode { mode } => Out::send(vec![format!("mode {mode}")]),
                    Said::Prompt { text, .. } => Out::send(vec![format!("prompt {text}")]),
                    _ => Out::default(),
                }
            }
            fn samples(&self) -> Vec<(&'static str, Vec<Told>)> {
                Vec::new()
            }
        }
        static HS: Handshake = Handshake;
        let dir = std::env::temp_dir().join(format!("codedeck-talk-hs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let (socket, log) = (dir.join("hs.sock"), dir.join("hs.jsonl"));
        let code = run(&HS, "hs", &Launch { id: "s-hs", ..Default::default() }, &socket, Some(&log), Some("plan".into()), Some("hello".into())).unwrap();
        assert_eq!(code, 0);
        let kept: Vec<Told> = kept_before(&log).iter().filter_map(|l| serde_json::from_str(l).ok()).collect();
        assert!(kept.contains(&Told::Bound { id: "hs-9".into() }));
        assert!(kept.contains(&Told::State { model: None, mode: Some("plan".into()) }));
        assert!(kept.contains(&Told::Text { text: "hello".into(), parent: None }));
        assert!(kept.iter().any(|t| matches!(t, Told::TurnDone { ok: true, .. })));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
