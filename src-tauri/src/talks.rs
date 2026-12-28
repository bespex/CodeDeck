//! The conversations this process follows (docs/GESPRAECH.md): one connection to each holder
//! (`codedeck talk`, [`crate::talk`]) of a session, kept for the process and shared by its windows.
//! What a holder tells goes to the windows of the session's project as an event, and is kept so
//! that a window can ask for all of it; what a window says goes to the holder.

use std::collections::{HashMap, HashSet};
use std::io::{BufRead, BufReader, Write};
use std::os::unix::net::UnixStream;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};

use crate::harness::conversation::{Said, Told};
use crate::Locked;

/// The event a window gets for what a session tells: `{ session, n, told }`; `n` is its place in the
/// conversation, `null` for a piece of streamed text.
pub const TOLD: &str = "talk_told";
/// A session is held from now on, or no longer: `{ session, open }`. The window reads it anew.
pub const CHANGED: &str = "talk_changed";

/// A conversation as far as it is known here.
#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct Heard {
    /// Everything told and kept, in its order
    pub told: Vec<Told>,
    /// A holder runs: the session can be talked to
    pub open: bool,
    /// The tool that is led, as the holder names it; empty without a holder
    pub harness: String,
    /// Its holder takes a message into a running turn (a holder of an older CodeDeck does not)
    pub interject: bool,
}

impl Heard {
    /// Takes in a line of the holder; what it tells and at which place, if it tells something.
    fn take(&mut self, line: &str) -> Option<(Option<usize>, Told)> {
        let line: Value = serde_json::from_str(line).ok()?;
        if let Some(hello) = line.get("hello") {
            self.harness = hello["harness"].as_str().unwrap_or_default().to_string();
            self.interject = hello["interjects"].as_bool().unwrap_or(false);
            return None;
        }
        let told: Told = serde_json::from_value(line["told"].clone()).ok()?;
        let n = line["n"].as_u64().map(|n| n as usize);
        if let Some(n) = n {
            // In its order; a place heard before (a line sent again) is not doubled
            match n.cmp(&self.told.len()) {
                std::cmp::Ordering::Less => self.told[n] = told.clone(),
                _ => self.told.push(told.clone()),
            }
        }
        Some((n, told))
    }
}

struct Link {
    to: Mutex<UnixStream>,
    heard: Mutex<Heard>,
    /// The folder the session runs in, as its holder says: its windows are those of the projects around it
    folder: Mutex<PathBuf>,
    /// The holder's process id, as its `hello` said
    pid: Mutex<Option<u32>>,
    /// The account folder the session was started in, if known
    account: Mutex<Option<String>>,
    /// Whether the tool uses the holder's session id (`true`) or assigns its own via `Told::Bound` (`false`)
    keeps_id: Mutex<bool>,
    /// The tool's own conversation id (`Told::Bound`), when it differs from the holder's socket id
    bound: Mutex<Option<String>>,
}

impl Link {
    fn ids(&self, session: &str) -> Vec<String> {
        let mut ids = vec![session.to_string()];
        if let Some(b) = self.bound.locked().clone().filter(|b| b != session) {
            ids.push(b);
        }
        ids
    }

    /// The session id to register in bridges and announce to windows: the tool's own bound id once
    /// known, else the holder's id when the tool keeps it; `None` while still waiting for `Told::Bound`.
    fn primary_id(&self, session: &str) -> Option<String> {
        if let Some(b) = self.bound.locked().clone() {
            return Some(b);
        }
        (*self.keeps_id.locked()).then(|| session.to_string())
    }
}

/// The sessions followed right now, for what has no handle of the app at hand ([`is_held`]).
static HELD: Mutex<Option<HashSet<String>>> = Mutex::new(None);

/// Whether the session is led from CodeDeck right now: a holder runs and this process follows it.
pub fn is_held(session: &str) -> bool {
    HELD.locked().as_ref().is_some_and(|held| held.contains(session))
}

#[derive(Default)]
pub struct Talks {
    links: Mutex<HashMap<String, Arc<Link>>>,
    /// The windows that read a session's conversation, by label: the overview shows sessions of every
    /// project, so it is told of these although it shows none of them itself
    readers: Mutex<HashMap<String, HashSet<String>>>,
}

impl Talks {
    /// Whether the holder of the session, under either of its ids, says its turn is not over (it works, or
    /// asks). A tool may end a turn for its hooks and keep it open for its holder while a command it
    /// started runs on (Antigravity): the holder is right. `false` without a holder.
    pub fn is_open(&self, session: &str) -> bool {
        let Some(link) = self.links.locked().get(session).cloned() else { return false };
        let heard = link.heard.locked();
        crate::talk::now_in(heard.told.iter().cloned()) != crate::talk::Now::Idle
    }

    /// The window reads this conversation: from now on it is told what is said in it.
    pub fn read_by(&self, session: &str, window: &str) {
        self.readers.locked().entry(session.to_string()).or_default().insert(window.to_string());
    }

    /// The window is closed: nothing is told to it any more.
    pub fn left_by(&self, window: &str) {
        self.readers.locked().retain(|_, windows| {
            windows.remove(window);
            !windows.is_empty()
        });
    }

    /// Follows the session's holder from now on, if one runs; whether it is followed.
    pub fn follow(&self, app: &AppHandle, session: &str) -> bool {
        let mut links = self.links.locked();
        if links.contains_key(session) {
            return true;
        }
        let socket = crate::talk::socket_of(session);
        // Resolve bound-id symlinks to the holder's canonical socket id so we never open two links to the same holder
        let canonical = std::fs::canonicalize(&socket).unwrap_or_else(|_| socket.clone());
        let session_owned = canonical
            .file_stem()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or(session)
            .to_string();
        if links.contains_key(&session_owned) {
            if session_owned != session
                && let Some(link) = links.get(&session_owned).cloned()
            {
                links.insert(session.to_string(), link);
                HELD.locked().get_or_insert_with(Default::default).insert(session.to_string());
            }
            return true;
        }
        let stream = match UnixStream::connect(&canonical) {
            Ok(stream) => stream,
            Err(e) => {
                // Its holder was killed and could not take its socket along: nobody answers there any more
                if e.kind() == std::io::ErrorKind::ConnectionRefused {
                    let _ = std::fs::remove_file(&socket);
                }
                return false;
            }
        };
        let Ok(to) = stream.try_clone() else { return false };
        let link = Arc::new(Link {
            to: Mutex::new(to),
            heard: Mutex::new(Heard { open: true, ..Default::default() }),
            folder: Mutex::new(PathBuf::new()),
            pid: Mutex::new(None),
            account: Mutex::new(None),
            keeps_id: Mutex::new(true),
            bound: Mutex::new(None),
        });
        links.insert(session_owned.clone(), link.clone());
        HELD.locked().get_or_insert_with(Default::default).insert(session_owned.clone());
        if session_owned != session {
            links.insert(session.to_string(), link.clone());
            HELD.locked().get_or_insert_with(Default::default).insert(session.to_string());
        }
        drop(links);
        let (app, session) = (app.clone(), session_owned);
        std::thread::spawn(move || {
            // What the holder kept from before comes first, all at once: taken in quietly, and the
            // windows told once at its end (they read it whole), not with an event for each line
            let mut quiet: Option<u64> = None;
            let mut announced = false;
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                if let Some(hello) = serde_json::from_str::<Value>(&line).ok().filter(|l| l.get("hello").is_some()) {
                    let h = &hello["hello"];
                    if let Some(folder) = h["folder"].as_str() {
                        *link.folder.locked() = PathBuf::from(folder);
                    }
                    *link.pid.locked() = h["pid"].as_u64().map(|p| p as u32);
                    *link.account.locked() = h["account"].as_str().filter(|s| !s.is_empty()).map(String::from);
                    if let Some(keeps) = h["keeps_id"].as_bool() {
                        *link.keeps_id.locked() = keeps;
                    }
                    link.heard.locked().take(&line);
                    // A holder of an earlier build says nothing about it: every line is news
                    quiet = Some(hello["kept"].as_u64().unwrap_or(0));
                    if quiet == Some(0) && link.primary_id(&session).is_some() {
                        caught_up(&app, &link, &session);
                        announced = true;
                    }
                    continue;
                }
                let told = link.heard.locked().take(&line);
                if let Some((_, Told::Bound { id })) = &told {
                    let newly_bound = register_bound(&app, &link, &session, id);
                    if newly_bound && !quiet.is_some_and(|n| n > 0) {
                        caught_up_id(&app, &link, &session, id);
                        poll_usage(&app, &link, &session);
                        announced = true;
                    }
                }
                if let Some(left) = quiet.filter(|&n| n > 0) {
                    quiet = Some(left - 1);
                    if left == 1 && link.primary_id(&session).is_some() {
                        caught_up(&app, &link, &session);
                        announced = true;
                    }
                    continue;
                }
                // A tool whose handshake failed before binding its own id: surface it under the
                // holder's id so the window can show the error instead of staying on "Starting…"
                if !announced && matches!(&told, Some((_, Told::Trouble { .. }))) {
                    caught_up_id(&app, &link, &session, &session);
                    announced = true;
                }
                if let Some((_, Told::Measured { limits, context })) = told {
                    for id in link.ids(&session) {
                        measured(&app, &id, limits.clone(), context);
                    }
                    // While a session works and emits context updates without limits (e.g. `agy acp`),
                    // refresh account quota at most every 30 s so the meter moves live during long turns
                    if limits.is_empty() {
                        poll_usage_throttled(&app, &link, &session, std::time::Duration::from_secs(30));
                    }
                    continue;
                }
                if let Some((n, told)) = told {
                    let turns = matches!(
                        told,
                        Told::Asked { .. }
                            | Told::Request { .. }
                            | Told::Settled { .. }
                            | Told::TurnDone { .. }
                            | Told::Facts { .. }
                            | Told::State { model: Some(_), .. }
                    );
                    let turn_done = matches!(told, Told::TurnDone { .. });
                    for id in link.ids(&session) {
                        tell(&app, &link, TOLD, json!({ "session": id, "n": n, "told": told }));
                        if turns {
                            report(&app, &link, &id);
                        }
                    }
                    if turn_done {
                        poll_usage(&app, &link, &session);
                    }
                }
            }
            // The holder is gone: what it told stays readable from its log
            let all_ids = link.ids(&session);
            let mut removed = Vec::new();
            let talks = app.state::<Talks>();
            let mut links = talks.links.locked();
            for id in &all_ids {
                if links.get(id).is_some_and(|l| Arc::ptr_eq(l, &link)) {
                    links.remove(id);
                    if let Some(held) = HELD.locked().as_mut() {
                        held.remove(id);
                    }
                    removed.push(id.clone());
                }
            }
            drop(links);
            for id in &removed {
                tell(&app, &link, CHANGED, json!({ "session": id, "open": false }));
                ended_in_bridges(&app, id);
            }
        });
        true
    }

    /// Follows every holder that runs: those started before this process, or by another one.
    pub fn follow_all(&self, app: &AppHandle) {
        for session in crate::talk::held() {
            self.follow(app, &session);
        }
    }

    /// The conversation of a session: from its holder, else what an earlier holder kept.
    pub fn heard(&self, app: &AppHandle, session: &str) -> Heard {
        self.follow(app, session);
        let link = self.links.locked().get(session).cloned();
        match link {
            Some(link) => link.heard.locked().clone(),
            None => Heard { told: crate::talk::kept(session), ..Default::default() },
        }
    }

    /// The sessions held right now (deduplicated across bound-id aliases, under each session's
    /// primary id): id, folder, tool, what they do, whether a message can go into a running turn,
    /// and when they last worked.
    pub fn held(&self) -> Vec<(String, PathBuf, String, crate::talk::Now, bool, Option<u64>)> {
        let entries: Vec<(String, Arc<Link>)> = {
            let links = self.links.locked();
            let mut seen: Vec<(*const Link, String, Arc<Link>)> = Vec::new();
            for (key, link) in links.iter() {
                let ptr = Arc::as_ptr(link);
                let is_bound = link.bound.locked().as_deref() == Some(key.as_str());
                if !is_bound && !seen.iter().any(|(p, _, _)| *p == ptr) {
                    seen.push((ptr, key.clone(), link.clone()));
                }
            }
            seen.into_iter().filter_map(|(_, holder_id, link)| Some((link.primary_id(&holder_id)?, link))).collect()
        };
        entries
            .into_iter()
            .map(|(session, link)| {
                let heard = link.heard.locked();
                let now = crate::talk::now_in(heard.told.iter().cloned());
                (session, link.folder.locked().clone(), heard.harness.clone(), now, heard.interject, crate::talk::worked_at(&heard.told))
            })
            .collect()
    }

    /// Registers every currently followed holder with a newly opened bridge (e.g. a second window or
    /// a project opened after the holder was already connected).
    pub fn sync_bridge(&self, app: &AppHandle, bridge: &crate::bridge::Bridge) {
        let entries: Vec<(String, Arc<Link>)> = {
            let links = self.links.locked();
            let mut seen: Vec<(*const Link, String, Arc<Link>)> = Vec::new();
            for (key, link) in links.iter() {
                let ptr = Arc::as_ptr(link);
                // Prefer the holder's own socket key (not the bound alias) as `holder_id`
                let is_bound = link.bound.locked().as_deref() == Some(key.as_str());
                if !is_bound && !seen.iter().any(|(p, _, _)| *p == ptr) {
                    seen.push((ptr, key.clone(), link.clone()));
                }
            }
            seen.into_iter().map(|(_, k, l)| (k, l)).collect()
        };
        for (holder_id, link) in entries {
            if let Some(id) = link.primary_id(&holder_id) {
                register_in_bridge(app, bridge, &link, &holder_id, &id);
            }
        }
    }

    /// Says something to a session.
    pub fn say(&self, app: &AppHandle, session: &str, said: &Said) -> Result<(), String> {
        self.follow(app, session);
        let link = self.links.locked().get(session).cloned().ok_or("This session is not led from CodeDeck right now.")?;
        // A holder of an older CodeDeck does not know the word and would drop it: there it waits like a prompt
        let plain;
        let said = match said {
            Said::Interject { text, images } if !link.heard.locked().interject => {
                plain = Said::Prompt { text: text.clone(), images: images.clone() };
                &plain
            }
            _ => said,
        };
        let line = serde_json::to_string(said).map_err(|e| e.to_string())?;
        let mut to = link.to.locked();
        writeln!(to, "{line}").and_then(|_| to.flush()).map_err(|e| e.to_string())
    }
}

/// Connects to a holder that was just started in tmux as soon as its socket appears, rather than
/// waiting for the next 3-second poll tick.
pub fn follow_soon(app: &AppHandle, session: String) {
    let app = app.clone();
    std::thread::spawn(move || {
        for _ in 0..30 {
            if app.state::<Talks>().follow(&app, &session) {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
        }
    });
}

/// Registers a tool's own conversation id (`Told::Bound`) as an alias for `link`, so hooks,
/// windows and `talk_heard`/`talk_say` find the holder under both ids.
fn register_bound(app: &AppHandle, link: &Arc<Link>, session: &str, bound_id: &str) -> bool {
    if bound_id.is_empty() || bound_id == session {
        return false;
    }
    let mut slot = link.bound.locked();
    if slot.as_deref() == Some(bound_id) {
        return false;
    }
    *slot = Some(bound_id.to_string());
    drop(slot);
    app.state::<Talks>().links.locked().insert(bound_id.to_string(), link.clone());
    HELD.locked().get_or_insert_with(Default::default).insert(bound_id.to_string());
    true
}

/// What was kept is taken in: the project's bridges learn of the session, the windows read the
/// conversation whole, and the project hears what it does.
fn caught_up(app: &AppHandle, link: &Link, session: &str) {
    if let Some(id) = link.primary_id(session) {
        caught_up_id(app, link, session, &id);
    }
    poll_usage(app, link, session);
}

/// Last time each harness's allowance was polled, so live refreshes do not spawn `agy usage` on
/// every single step.
static LAST_POLL: Mutex<Option<HashMap<String, std::time::Instant>>> = Mutex::new(None);

fn poll_due(harness_id: &str, min_gap: std::time::Duration) -> bool {
    let mut map = LAST_POLL.locked();
    let map = map.get_or_insert_with(HashMap::new);
    let now = std::time::Instant::now();
    if map.get(harness_id).is_some_and(|t| now.duration_since(*t) < min_gap) {
        return false;
    }
    map.insert(harness_id.to_string(), now);
    true
}

/// Refreshes account quota asynchronously for harnesses that expose it via CLI (`Allowance::poll`)
/// rather than in-band conversation events (e.g. `agy usage --json`).
fn poll_usage(app: &AppHandle, link: &Link, session: &str) {
    poll_usage_throttled(app, link, session, std::time::Duration::from_secs(5));
}

fn poll_usage_throttled(app: &AppHandle, link: &Link, session: &str, min_gap: std::time::Duration) {
    let harness_id = link.heard.locked().harness.clone();
    let Some(tool) = crate::harness::by_id(Some(&harness_id)) else { return };
    let Some(allowance) = tool.allowance() else { return };
    if !poll_due(&harness_id, min_gap) {
        return;
    }
    let bridges = app.state::<crate::windows::Bridges>().all();
    let account = link
        .ids(session)
        .into_iter()
        .find_map(|id| bridges.iter().find(|b| b.knows(&id)).and_then(|b| b.account_of(&id)));
    let app = app.clone();
    std::thread::spawn(move || {
        if let Some(usage) = allowance.poll(account.as_deref())
            && crate::usage::take(usage)
        {
            for b in app.state::<crate::windows::Bridges>().all() {
                b.usage_changed(&app);
            }
            crate::windows::overview_changed(&app);
        }
    });
}

/// Polls account quota for every installed harness that implements `Allowance::poll` (e.g. `agy`),
/// so CodeDeck knows the quota right from startup and keeps it current even between sessions.
pub fn poll_all_usage(app: &AppHandle, min_gap: std::time::Duration) {
    for tool in crate::harness::all() {
        let Some(allowance) = tool.allowance() else { continue };
        if tool.installed().is_none() || !poll_due(tool.id(), min_gap) {
            continue;
        }
        let app = app.clone();
        std::thread::spawn(move || {
            if let Some(usage) = allowance.poll(None)
                && crate::usage::take(usage)
            {
                for b in app.state::<crate::windows::Bridges>().all() {
                    b.usage_changed(&app);
                }
                crate::windows::overview_changed(&app);
            }
        });
    }
}

fn caught_up_id(app: &AppHandle, link: &Link, holder_id: &str, id: &str) {
    // Register in bridges first so the session exists in `AssistantState` before the window opens it
    ensure_in_bridges(app, link, holder_id, id);
    tell(app, link, CHANGED, json!({ "session": id, "open": true }));
    report(app, link, id);
}

/// Makes sure every bridge concerned with this held session knows it, even before any hook fires
/// (e.g. `agy acp` emits no `SessionStart` hook on `session/new`, and unconnected accounts fire none).
fn ensure_in_bridges(app: &AppHandle, link: &Link, holder_id: &str, id: &str) {
    let bridges = app.state::<crate::windows::Bridges>().all();
    for bridge in bridges {
        register_in_bridge(app, &bridge, link, holder_id, id);
    }
}

fn register_in_bridge(app: &AppHandle, bridge: &crate::bridge::Bridge, link: &Link, holder_id: &str, id: &str) {
    let folder = link.folder.locked().clone();
    if folder.as_os_str().is_empty() {
        return;
    }
    let pid = *link.pid.locked();
    let account = link.account.locked().clone();
    let (harness, now, stopped, first_prompt, last_prompt, last_report, model) = snapshot_of(link);
    let pane = pid.and_then(|p| crate::place::tmux_panes().into_iter().find(|t| t.pid == p));
    let place = crate::harness::Place {
        pid,
        since: pid.and_then(crate::place::started_at),
        tmux: pane.map(|t| crate::harness::Tmux { pane: t.pane, session: Some(t.session) }),
        launched: Some(holder_id.to_string()),
        remote: None,
        background: None,
    };
    let held = crate::bridge::HeldSession {
        id,
        launched: holder_id,
        harness: &harness,
        folder: &folder,
        account: account.as_deref(),
        model: model.as_deref(),
        place,
        now: &now,
        stopped,
        first_prompt: first_prompt.as_deref(),
        last_prompt: last_prompt.as_deref(),
        last_report: last_report.as_deref(),
    };
    bridge.take_held(app, &held);
}

/// The holder ended: bridges that know the session mark it ended (tools like `agy` emit no
/// `SessionEnd` hook, so without this the card would stay idle until the process vanishes).
fn ended_in_bridges(app: &AppHandle, session: &str) {
    for bridge in app.state::<crate::windows::Bridges>().all().iter().filter(|b| b.knows(session)) {
        bridge.held_ended(app, session);
    }
}

/// The session's current model from what its holder told: its choice's label when known (e.g. the
/// display name instead of `"default"` or a raw model id), else its id.
fn model_in(told: &[Told]) -> Option<String> {
    let mut models: &[crate::harness::conversation::Choice] = &[];
    let mut current: Option<&str> = None;
    for t in told {
        match t {
            Told::Facts { models: offered, model, .. } => {
                models = offered;
                if let Some(id) = model.as_deref().filter(|s| !s.is_empty()) {
                    current = Some(id);
                }
            }
            Told::State { model: Some(id), .. } if !id.is_empty() => current = Some(id),
            _ => {}
        }
    }
    current.map(|id| {
        models
            .iter()
            .find(|c| c.id == id)
            .map(|c| c.label.as_str())
            .filter(|l| !l.is_empty())
            .unwrap_or(id)
            .to_string()
    })
}

/// Extracts what a bridge needs from the holder's conversation so far: harness, current activity,
/// whether the last turn was stopped, first/latest prompt, latest assistant answer, and current model.
fn snapshot_of(link: &Link) -> (String, crate::talk::Now, bool, Option<String>, Option<String>, Option<String>, Option<String>) {
    let heard = link.heard.locked();
    let now = crate::talk::now_in(heard.told.iter().cloned());
    let stopped = heard
        .told
        .iter()
        .rev()
        .find_map(|t| match t {
            Told::TurnDone { stopped, .. } => Some(*stopped),
            _ => None,
        })
        .unwrap_or(false);
    let first_prompt = heard.told.iter().find_map(|t| match t {
        Told::Asked { text, .. } if !text.trim().is_empty() => Some(text.clone()),
        _ => None,
    });
    let last_prompt = heard.told.iter().rev().find_map(|t| match t {
        Told::Asked { text, .. } if !text.trim().is_empty() => Some(text.clone()),
        _ => None,
    });
    let mut last_report = None;
    for t in heard.told.iter().rev() {
        match t {
            Told::Text { text, parent: None } if !text.trim().is_empty() => {
                last_report = Some(text.clone());
                break;
            }
            Told::Asked { .. } => break,
            _ => {}
        }
    }
    let model = model_in(&heard.told);
    (heard.harness.clone(), now, stopped, first_prompt, last_prompt, last_report, model)
}

/// Tells the projects that know the session what it does now, as its holder says: the sure word on
/// asking and working. A tool led over its interface for programs need not tell its hooks when it
/// asks (and none tells them a turn the user stopped).
fn report(app: &AppHandle, link: &Link, session: &str) {
    let (_, now, stopped, first_prompt, last_prompt, last_report, model) = snapshot_of(link);
    for bridge in app.state::<crate::windows::Bridges>().all().iter().filter(|b| b.knows(session)) {
        bridge.held_now(app, session, &now, stopped, first_prompt.as_deref(), last_prompt.as_deref(), last_report.as_deref(), model.as_deref());
    }
}

/// The tool said how much of its account's limits is used and how full the context is: taken in as
/// from a status line, for every window and the web view.
fn measured(app: &AppHandle, session: &str, limits: Vec<crate::usage::Window>, context: Option<crate::harness::Context>) {
    let bridges = app.state::<crate::windows::Bridges>().all();
    let Some(bridge) = bridges.iter().find(|b| b.knows(session)) else { return };
    if let Some(context) = context {
        bridge.take_context(app, session, context);
    }
    let Some(account) = bridge.account_of(session) else { return };
    if let Some(usage) = crate::usage::Usage::of(account, limits)
        && crate::usage::take(usage)
    {
        bridges.iter().for_each(|b| b.usage_changed(app));
        crate::windows::overview_changed(app);
    }
}

/// Sends an event to the windows that show a project the session's folder is in, and to those that
/// read its conversation.
fn tell(app: &AppHandle, link: &Link, event: &str, payload: Value) {
    crate::web::told(event, &payload);
    let folder = link.folder.locked().clone();
    let shown = app.state::<crate::windows::Windows>().all().into_iter().map(|w| (w.label.clone(), w.current.get().root.clone())).collect::<Vec<_>>();
    let readers = payload["session"].as_str().and_then(|s| app.state::<Talks>().readers.locked().get(s).cloned()).unwrap_or_default();
    for label in listeners(&shown, &folder, readers) {
        let _ = app.emit_to(label.as_str(), event, payload.clone());
    }
}

/// The labels of the windows to tell, each once: twice would add a piece of streamed text twice.
fn listeners(shown: &[(String, PathBuf)], folder: &Path, readers: HashSet<String>) -> HashSet<String> {
    let mut labels = readers;
    labels.extend(shown.iter().filter(|(_, root)| concerns(root, folder)).map(|(label, _)| label.clone()));
    labels
}

/// A session in a folder of the project, or in the project's folder, is the project's.
fn concerns(root: &Path, folder: &Path) -> bool {
    folder.starts_with(root)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(text: &str) -> Told {
        Told::Text { text: text.into(), parent: None }
    }

    #[test]
    fn what_is_told_is_kept_in_its_order_and_pieces_are_not() {
        let mut heard = Heard::default();
        assert_eq!(heard.take(r#"{"hello":{"session":"s1","harness":"fake","folder":"/p"},"busy":false}"#), None);
        assert_eq!(heard.harness, "fake");
        let line = |n: Option<usize>, told: &Told| json!({ "n": n, "told": told }).to_string();
        assert_eq!(heard.take(&line(Some(0), &text("a"))), Some((Some(0), text("a"))));
        let piece = Told::Piece { text: "b".into(), parent: None };
        assert_eq!(heard.take(&line(None, &piece)), Some((None, piece)));
        heard.take(&line(Some(1), &text("b")));
        // Sent again: replaced, not doubled
        heard.take(&line(Some(1), &text("b")));
        assert_eq!(heard.told, [text("a"), text("b")]);
        assert_eq!(heard.take("neither"), None);
        assert_eq!(heard.take(r#"{"n":2,"told":{"kind":"from-a-newer-holder"}}"#), None);
    }

    #[test]
    fn a_session_in_a_folder_of_the_project_is_the_projects() {
        assert!(concerns(Path::new("/p"), Path::new("/p")) && concerns(Path::new("/p"), Path::new("/p/docs")));
        assert!(!concerns(Path::new("/p"), Path::new("/pq")) && !concerns(Path::new("/p/docs"), Path::new("/p")));
    }

    #[test]
    fn a_window_that_reads_a_conversation_is_told_once_whatever_project_it_shows() {
        let shown = [("w1".to_string(), PathBuf::from("/p")), ("w2".to_string(), PathBuf::from("/q"))];
        let talks = Talks::default();
        talks.read_by("s1", "overview");
        talks.read_by("s1", "w1");
        let readers = || talks.readers.locked().get("s1").cloned().unwrap_or_default();
        let told = |readers| {
            let mut l: Vec<_> = listeners(&shown, Path::new("/p/docs"), readers).into_iter().collect();
            l.sort();
            l
        };
        assert_eq!(told(readers()), ["overview", "w1"]);
        talks.left_by("overview");
        talks.left_by("w1");
        // Its project's window hears it without having read it
        assert_eq!(told(readers()), ["w1"]);
        assert!(talks.readers.locked().is_empty());
    }

    #[test]
    fn resolves_current_model_to_its_display_label() {
        use crate::harness::conversation::Choice;
        let models = vec![
            Choice { id: "model-a-high".into(), label: "Model A (High)".into(), more: false, kind: None, standard: false },
            Choice { id: "model-b-high".into(), label: "Model B (High)".into(), more: false, kind: None, standard: false },
        ];
        let mut told = vec![Told::Facts { models, modes: vec![], model: Some("model-a-high".into()), mode: None, commands: vec![], at: None }];
        assert_eq!(model_in(&told).as_deref(), Some("Model A (High)"));
        told.push(Told::State { model: Some("model-b-high".into()), mode: None });
        assert_eq!(model_in(&told).as_deref(), Some("Model B (High)"));
        // Mode-only state keeps the current model
        told.push(Told::State { model: None, mode: Some("auto".into()) });
        assert_eq!(model_in(&told).as_deref(), Some("Model B (High)"));
        // Unknown id falls back to the id itself
        told.push(Told::State { model: Some("custom-model".into()), mode: None });
        assert_eq!(model_in(&told).as_deref(), Some("custom-model"));
    }
}
