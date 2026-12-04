//! The adapter for OpenAI's Codex CLI. Everything CodeDeck knows about it is here and nowhere else
//! (checked with Codex 0.172 on 2026-11-29, `docs/ARBEITSMODI.md` 8.1):
//!
//! - its hooks: the events, the fields of their messages, and how CodeDeck's entries are put into
//!   (and taken out of) an account's `hooks.json`. Codex runs a hook only once the user trusted it
//!   (`/hooks`), and again after its command changed;
//! - its accounts: one folder per account, `~/.codex` or what `CODEX_HOME` names (`~/.codex-*`);
//! - its session logs (`<account>/sessions/YYYY/MM/DD/rollout-…-<id>.jsonl`), read for sessions that
//!   ran before CodeDeck heard of them, the closing words of a turn and the account's allowance. The
//!   format is Codex's own and is changing (legacy and "paginated" lines): what is not understood is
//!   skipped.
//!
//! Codex hands the sessions of its terminals to a shared daemon by default, which runs the hooks:
//! they know nothing of the terminal or tmux. CodeDeck finds the terminal by the title Codex gives
//! it: started by CodeDeck, the title carries the session's id (`tui.terminal_title` with
//! `thread-id`), and tmux keeps it per pane (`locate`, `running`). The daemon stays, so Remote
//! Control reaches these sessions too (D28, 2026-11-29). A session started by hand is found the same
//! way when the user's own title shows the id; else only its events are known.

use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{Value, json};

use super::common::{detail_of, iso_ms, shell_outputs};
use super::{AccountKind, Attach, Capabilities, Connection, Context, Event, EventKind, Harness, Launch, Launched, Place, SessionInfo, Tmux};
use crate::usage::{Usage, Window};

pub struct Codex;

const ID: &str = "codex";

/// Tools that change files: the shell, and `apply_patch`, whose input is the patch.
const WRITE_TOOLS: &str = "^(Bash|apply_patch)$";

/// The hook events CodeDeck listens to, for which tools (a regular expression), and what they mean.
const EVENTS: &[(&str, Option<&str>, EventKind)] = &[
    ("SessionStart", None, EventKind::SessionStarted),
    ("UserPromptSubmit", None, EventKind::PromptSubmitted),
    ("PreToolUse", Some(WRITE_TOOLS), EventKind::BeforeWrite),
    // Also after a shell command: it clears a permission question that was answered with yes
    ("PostToolUse", Some(WRITE_TOOLS), EventKind::AfterWrite),
    // Codex asks before it runs something the sandbox does not allow; there is no other "waits"
    ("PermissionRequest", None, EventKind::Waiting),
    ("Stop", None, EventKind::TurnDone),
    // Esc during a turn: no `Stop` follows
    ("Interrupt", None, EventKind::TurnDone),
    ("SessionEnd", None, EventKind::SessionEnded),
];

/// Seconds Codex waits for the hook at most; a snapshot of a large tree takes a moment.
const HOOK_TIMEOUT: u64 = 30;
/// Codex allows the hooks at the end of a turn by Esc and of a session no more (and warns).
const SHORT_TIMEOUT: u64 = 3;
/// Shown by Codex while the hook runs: says whose hook it is (its review shows only the command).
const STATUS: &str = "CodeDeck";
/// What Codex shows in the terminal's title (`tui.terminal_title` in the account's `config.toml`):
/// its default, and the session's id (shortened by Codex to 29 characters and `...`), by which
/// CodeDeck finds the pane. In the file, not as `-c` at the start: any `-c` makes Codex run
/// without its shared daemon, and with it without Remote Control (D28).
const TITLE: [&str; 4] = ["activity", "thread-name", "project-name", "thread-id"];
const TITLE_ID: &str = "thread-id";
/// The shortest piece of an id in a title that counts: the time part and some of the random one.
const ID_PART_MIN: usize = 20;
/// Only the end of a log is read for a turn's facts and the allowance.
const TAIL: u64 = 256 * 1024;
/// A turn's closing words are kept up to this many characters.
const REPORT_MAX: usize = 6000;
/// Logs not written to for this long are no longer of interest.
const RECENT: Duration = Duration::from_secs(24 * 3600);

impl Harness for Codex {
    fn id(&self) -> &'static str {
        ID
    }

    fn name(&self) -> &'static str {
        "Codex CLI"
    }

    fn short_name(&self) -> &'static str {
        "Codex"
    }
    fn icons(&self) -> &'static [&'static str] {
        &[
            // A prompt in a cloud, as the tool shows itself; the prompt large enough for a small mark
            r#"<path d="M7 19A5 5 0 0 1 5.73 9.16A6.8 6.8 0 0 1 19.22 9.52A5 5 0 0 1 17 19Z"/><path d="m8 10.5 3 3-3 3"/><path d="M13 16.5h3.5"/>"#,
            // A knot of three loops: a nod to its maker's knot, but a Celtic one, not that logo
            r#"<path d="M12 3A8 8 0 0 1 12 16A8 8 0 0 1 12 3M20.66 18A8 8 0 0 1 9.4 11.5A8 8 0 0 1 20.66 18M3.34 18A8 8 0 0 1 14.6 11.5A8 8 0 0 1 3.34 18"/>"#,
        ]
    }

    fn homepage(&self) -> Option<&'static str> {
        Some("https://developers.openai.com/codex/cli")
    }

    fn installed(&self) -> Option<String> {
        crate::platform::find_program("codex")
    }

    fn declared(&self) -> Capabilities {
        Capabilities {
            live_status: true,
            before_write: true,
            attach: Attach::WithNextPrompt,
            // What the `SessionStart` hook prints is added to the session's context (tried)
            start_rules: true,
            past_sessions: true,
            // The rest follows from its parts
            usage: false,
            desktop_profiles: false,
            launch: false,
            background: false,
            desktop: false,
            read_only: true,
            report: true,
        }
    }

    fn launcher(&self) -> Option<&dyn super::Launcher> {
        Some(self)
    }

    fn allowance(&self) -> Option<&dyn super::Allowance> {
        Some(self)
    }

    fn connections(&self) -> Vec<Connection> {
        account_dirs().iter().map(|d| status_of(d)).collect()
    }

    /// Codex runs a new or changed hook only after the user approved it in `/hooks`.
    fn hook_review(&self) -> Option<&'static str> {
        Some("/hooks")
    }

    /// The hooks, and the session's id in the terminal's title. Taken off, the title stays: it may
    /// have been the user's before, and it does no harm.
    fn connect_also(&self) -> Option<&'static str> {
        Some("It also adds the session's id to the terminal's title in config.toml (tui.terminal_title, kept as it was otherwise), by which CodeDeck finds the terminal a session runs in.")
    }

    fn connect(&self, account: &str, on: bool) -> Result<(), String> {
        let dir = known(account)?;
        set_hooks(&dir, on)?;
        if on { set_title(&dir) } else { Ok(()) }
    }


    fn follow_program(&self) -> Vec<String> {
        let Ok(current) = std::env::current_exe() else { return Vec::new() };
        account_dirs()
            .into_iter()
            .filter(|d| {
                let ours = read_hooks(&d.join("hooks.json")).map(|h| commands(&h).into_iter().filter(|c| is_ours(c)).collect::<Vec<_>>()).unwrap_or_default();
                // Only a program that is gone: another installation that still exists is left alone
                !ours.is_empty() && ours.iter().all(|c| program_of(c) == current || !program_of(c).is_file()) && ours.iter().any(|c| program_of(c) != current)
            })
            .filter(|d| set_hooks(d, true).is_ok())
            .map(|d| d.display().to_string())
            .collect()
    }

    fn translate(&self, raw: &Value) -> Option<Event> {
        let name = raw["hook_event_name"].as_str()?;
        let kind = EVENTS.iter().find(|(event, ..)| *event == name)?.2;
        let input = &raw["tool_input"];
        let tool = raw["tool_name"].as_str();
        let cwd = raw["cwd"].as_str().map(PathBuf::from);
        let cut = |v: &Value, n: usize| v.as_str().map(|s| s.chars().take(n).collect::<String>());
        let command = input["command"].as_str();
        // A patch names its files; a shell command at most its output
        let patched = if tool == Some("apply_patch") { command.map(|c| patch_files(c, cwd.as_deref())).unwrap_or_default() } else { Vec::new() };
        let writes = match tool {
            Some("apply_patch") => patched.clone(),
            Some("Bash") => command.map(shell_outputs).unwrap_or_default(),
            _ => Vec::new(),
        };
        let message = (kind == EventKind::Waiting).then(|| {
            cut(&input["description"], 300).unwrap_or_else(|| format!("Codex needs your permission to use {}", tool.unwrap_or("a tool")))
        });
        Some(Event {
            harness: ID.to_string(),
            session: raw["session_id"].as_str().unwrap_or_default().to_string(),
            kind,
            cwd: cut(&raw["cwd"], usize::MAX),
            file: (patched.len() == 1).then(|| patched[0].clone()),
            tool: tool.map(String::from),
            // A patch is no command to show: its first line is `*** Begin Patch`
            detail: command.filter(|_| tool != Some("apply_patch")).map(detail_of),
            prompt: cut(&raw["prompt"], 300),
            message,
            report: cut(&raw["last_assistant_message"], REPORT_MAX).filter(|_| name == "Stop"),
            log: cut(&raw["transcript_path"], usize::MAX),
            writes,
            // `startup`, `resume`, `clear`, `compact`, `fork`: only a resumed one still knows the rules
            resumed: kind == EventKind::SessionStarted && raw["source"] == "resume",
            background: None,
            task_ended: None,
            account: raw["transcript_path"].as_str().and_then(account_from_log),
            place: None,
        })
    }


    /// Codex adds what the `UserPromptSubmit` and `SessionStart` hooks print as plain text to the
    /// session's context (tried with the start rules, 2026-11-29). Other hooks must print nothing.
    fn reply(&self, event: &Event, handed: &[String]) -> Option<String> {
        let speaks = matches!(event.kind, EventKind::PromptSubmitted | EventKind::SessionStarted);
        (speaks && !handed.is_empty()).then(|| handed.join("\n\n"))
    }

    fn past_sessions(&self, project: &Path) -> Vec<SessionInfo> {
        recent(project)
    }

    fn prompts(&self, log: &Path) -> Vec<(u64, String)> {
        prompts_in(log)
    }

    fn read_log(&self, log: &Path) -> Option<SessionInfo> {
        read(log)
    }

    /// Everything in an account's folder: settings, logs, memory.
    fn is_own_file(&self, path: &Path) -> bool {
        account_dirs().iter().any(|dir| path.starts_with(dir))
    }

    fn instruction_files(&self) -> &'static [&'static str] {
        &["AGENTS.md", "AGENTS.override.md"]
    }

    /// An account with session logs is in use; one without, named like a copy, is a backup.
    fn account_kind(&self, dir: &Path) -> AccountKind {
        if std::fs::read_dir(dir.join("sessions")).into_iter().flatten().flatten().next().is_some() {
            return AccountKind::Used;
        }
        let name = dir.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
        let named = ["backup", "bak", "copy", "old", "kopie"].iter().any(|w| name.contains(w));
        if named && dir != home().join(".codex") { AccountKind::Backup } else { AccountKind::Unused }
    }


    /// The tmux pane whose title names the session, and the Codex process in it.
    fn locate(&self, session: &str) -> Option<Place> {
        let pane = crate::place::tmux_panes().into_iter().find(|p| id_part(&p.title).is_some_and(|part| session.starts_with(part)))?;
        Some(place_of(pane))
    }


    /// A session in the shared daemon (`codex app-server`, the default for a terminal started by
    /// hand) has its hooks run by the daemon: nothing about the process says where the session is.
    fn own_process(&self, cmdline: &[String]) -> bool {
        !cmdline.iter().any(|a| a == "app-server")
    }

    #[cfg(test)]
    fn samples(&self) -> Vec<Value> {
        tests::RECORDED.iter().filter_map(|r| serde_json::from_str(r).ok()).collect()
    }
}

impl super::Launcher for Codex {
    /// `codex` in the project (the session's id in the terminal's title comes from the account's
    /// `config.toml`), a conversation continued with `codex resume <id>`. Codex chooses a new session's id itself (it has no option for it):
    /// CodeDeck knows the session by `CODEDECK_SESSION` until it reports. The account is the folder
    /// (`CODEX_HOME`).
    fn launch(&self, launch: &Launch) -> Launched {
        let env = launch.account.map(|dir| ("CODEX_HOME".to_string(), dir.to_string())).into_iter().collect();
        // A report: `codex exec` in its read-only sandbox, through to its last message (probe
        // 2026-12-04, docs/NOTIZEN.md). Its progress shows readable in the terminal; it chooses its id
        if launch.report {
            let mut argv: Vec<String> = ["codex", "exec", "-s", "read-only"].iter().map(|a| a.to_string()).collect();
            if let Some(model) = launch.model {
                argv.extend(["-m".into(), model.into()]);
            }
            argv.extend(launch.prompt.map(String::from));
            return Launched { argv, env, keeps_id: false };
        }
        let mut argv: Vec<String> = vec!["codex".into()];
        if launch.resume {
            argv.extend(["resume".into(), launch.id.into()]);
        }
        // Unlike `-c`, these keep Codex's daemon (tried 2026-11-29)
        if launch.read_only {
            argv.extend(["-s".into(), "read-only".into()]);
        }
        if let Some(model) = launch.model {
            argv.extend(["-m".into(), model.into()]);
        }
        argv.extend(launch.prompt.map(String::from));
        // A continued conversation keeps its id; a new one gets an id from Codex
        Launched { argv, env, keeps_id: launch.resume }
    }

    /// Codex says nothing (no `SessionStart`) before the first prompt; its title has the session's
    /// id once its conversation is ready, not while it still asks whether to trust the folder.
    fn waits_for_prompt(&self, title: &str) -> bool {
        id_part(title).is_some()
    }

    /// The project's sessions in a tmux pane whose title names them; the full id comes from the logs.
    fn running(&self, project: &Path) -> Vec<(String, Place)> {
        let panes: Vec<(String, crate::place::Pane)> = crate::place::tmux_panes().into_iter().filter_map(|p| Some((id_part(&p.title)?.to_string(), p))).collect();
        if panes.is_empty() {
            return Vec::new();
        }
        let logs: Vec<(String, PathBuf)> = account_dirs()
            .iter()
            .flat_map(|a| day_folders(&a.join("sessions")))
            .flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten())
            .filter_map(|e| Some((id_of_log(&e.path())?, e.path())))
            .collect();
        panes
            .into_iter()
            .filter_map(|(part, pane)| {
                let (id, log) = logs.iter().find(|(id, _)| id.starts_with(&part))?;
                let cwd = first_line(log).and_then(|l| serde_json::from_str::<Value>(&l).ok()).and_then(|v| v["payload"]["cwd"].as_str().map(PathBuf::from))?;
                cwd.starts_with(project).then(|| (id.clone(), place_of(pane)))
            })
            .collect()
    }
}

/// The allowance comes with the hooks: nothing else to set up.
impl super::Allowance for Codex {
    fn source(&self) -> super::UsageFrom {
        super::UsageFrom::Hooks
    }

    /// Codex writes the allowance into the session's log with every answer; at the start of a
    /// session and the end of a turn it is read from there.
    fn with_event(&self, event: &Event) -> Option<Usage> {
        if !matches!(event.kind, EventKind::SessionStarted | EventKind::TurnDone) {
            return None;
        }
        let log = PathBuf::from(event.log.as_deref()?);
        let limits = last_limits(&log)?;
        usage_from(&limits, account_from_log(&log.display().to_string())?)
    }
}

/* ── Patches ──────────────────────────────────────────────────────────────── */

/// The files a patch of `apply_patch` changes, absolute: `*** Add File: <path>`, `*** Update File:`,
/// `*** Delete File:` and the target of `*** Move to:`; relative paths are the session's folder's.
fn patch_files(patch: &str, cwd: Option<&Path>) -> Vec<String> {
    let mut found = Vec::new();
    for line in patch.lines() {
        let Some(path) = ["*** Add File:", "*** Update File:", "*** Delete File:", "*** Move to:"].iter().find_map(|p| line.strip_prefix(p)) else { continue };
        let path = Path::new(path.trim());
        let full = if path.is_absolute() {
            path.to_path_buf()
        } else {
            match cwd {
                Some(cwd) => cwd.join(path),
                None => continue,
            }
        };
        let full = full.display().to_string();
        if !found.contains(&full) {
            found.push(full);
        }
    }
    found
}

/* ── Terminals ────────────────────────────────────────────────────────────── */

/// The piece of a session id in a terminal's title: a word like `01a227b1-7bc5-7392-92b9-5ed1b...`
/// (Codex shortens it), without the dots.
fn id_part(title: &str) -> Option<&str> {
    title
        .split(|c: char| c.is_whitespace() || c == '|')
        .map(|w| w.trim_end_matches("...").trim_end_matches('…'))
        .find(|w| w.len() >= ID_PART_MIN && w.as_bytes()[8] == b'-' && w.chars().all(|c| c.is_ascii_hexdigit() || c == '-'))
}

/// Where the session in this pane runs: the pane, and the Codex process in it (the pane's own
/// process is the user's shell when Codex was started by hand). Started by CodeDeck, the process's
/// environment says so.
fn place_of(pane: crate::place::Pane) -> Place {
    let process = crate::place::process_below(pane.pid, &|words| {
        words.iter().take(2).any(|w| w == "codex" || w.ends_with("/codex") || w.ends_with("/codex.js")) && !words.iter().any(|w| w == "app-server")
    });
    Place {
        pid: process.map(|p| p.0),
        since: process.map(|p| p.1),
        tmux: Some(Tmux { pane: pane.pane, session: Some(pane.session) }),
        launched: process.and_then(|(pid, _)| crate::place::launched_by(pid)),
        remote: None,
        background: None,
    }
}

/// The session id in a log's name: `rollout-<date>T<time>-<id>.jsonl`.
fn id_of_log(path: &Path) -> Option<String> {
    let name = path.file_name()?.to_str()?.strip_suffix(".jsonl")?.strip_prefix("rollout-")?;
    // Date and time are five groups between dashes: `2026-11-29T14-53-51`
    let id = name.splitn(6, '-').nth(5)?;
    (id.len() >= ID_PART_MIN).then(|| id.to_string())
}

/* ── Accounts and hooks ───────────────────────────────────────────────────── */

fn home() -> PathBuf {
    std::env::home_dir().unwrap_or_default()
}

/// Every Codex account on this machine: `~/.codex`, the folder `CODEX_HOME` names, and other
/// `~/.codex-*` folders that are one (signed in, or with settings or logs). A CodeDeck started from
/// the desktop menu does not see the variable, so all are looked for.
fn account_dirs() -> Vec<PathBuf> {
    let is_account = |d: &Path| d.join("auth.json").is_file() || d.join("config.toml").is_file() || d.join("sessions").is_dir();
    let mut dirs: Vec<PathBuf> = Vec::new();
    let default = home().join(".codex");
    if default.is_dir() {
        dirs.push(default);
    }
    if let Some(dir) = std::env::var_os("CODEX_HOME").filter(|d| !d.is_empty()) {
        dirs.push(PathBuf::from(dir));
    }
    let mut others: Vec<PathBuf> = std::fs::read_dir(home())
        .into_iter()
        .flatten()
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.starts_with(".codex-")) && p.is_dir() && is_account(p))
        .collect();
    others.sort();
    dirs.extend(others);
    let mut seen = std::collections::HashSet::new();
    dirs.retain(|d| seen.insert(d.canonicalize().unwrap_or_else(|_| d.clone())));
    dirs
}

fn known(account: &str) -> Result<PathBuf, String> {
    account_dirs().into_iter().find(|d| d.display().to_string() == account).ok_or_else(|| format!("{account}: not a Codex account CodeDeck knows"))
}

/// The account folder a session's log lies in: `<account>/sessions/YYYY/MM/DD/rollout-….jsonl`.
fn account_from_log(log: &str) -> Option<String> {
    Path::new(log).ancestors().find(|d| d.file_name().is_some_and(|n| n == "sessions")).and_then(Path::parent).map(|d| d.display().to_string())
}

/// What Codex runs to report to this CodeDeck.
fn command() -> String {
    crate::hook::command_for(ID)
}

/// A hook command CodeDeck put there, from this or another installation.
fn is_ours(command: &str) -> bool {
    command.to_lowercase().contains("codedeck") && command.trim_end().ends_with(&format!(" hook --harness {ID}"))
}

/// The program a hook command of ours runs, without its arguments and the quotes `hook` may add.
fn program_of(command: &str) -> PathBuf {
    let program = command.trim_end().strip_suffix(&format!(" hook --harness {ID}")).unwrap_or(command).trim();
    let unquoted = program.strip_prefix('\'').and_then(|p| p.strip_suffix('\'')).map(|p| p.replace(r"'\''", "'")).unwrap_or_else(|| program.to_string());
    PathBuf::from(unquoted)
}

fn status_of(dir: &Path) -> Connection {
    let path = dir.join("hooks.json");
    let hooks = read_hooks(&path).unwrap_or(Value::Null);
    let command = command();
    let found: Vec<String> = commands(&hooks).into_iter().filter(|c| is_ours(c)).collect();
    // Without the id in the title CodeDeck would not know where a session runs: connect again
    let installed = !found.is_empty() && title_shows_id(dir);
    Connection {
        harness: ID,
        dir: dir.display().to_string(),
        settings: path.display().to_string(),
        installed,
        other: found.iter().find(|c| **c != command).cloned(),
        command,
        // The allowance comes with the hooks
        usage: installed,
        usage_from: super::UsageFrom::Hooks,
        usage_keeps: None,
        review: installed.then(|| review_of(&path, &hooks, &std::fs::read_to_string(dir.join("config.toml")).unwrap_or_default())),
    }
}

/// How many of CodeDeck's hooks the user approved under `/hooks`. Codex notes each approved hook
/// in `config.toml` as `[hooks.state."<hooks.json>:<event>:<group>:<hook>"]`, by its place in the
/// file (whether the noted hash still fits the hook is not checked: Codex asks again if not).
fn review_of(file: &Path, hooks: &Value, config: &str) -> super::Review {
    let doc = config.parse::<toml_edit::Document>().ok();
    let state = doc.as_ref().and_then(|d| d.get("hooks")).and_then(|h| h.get("state")).and_then(|s| s.as_table_like());
    let approved = EVENTS
        .iter()
        .filter(|(event, ..)| {
            let groups = hooks["hooks"][*event].as_array().cloned().unwrap_or_default();
            let place = groups.iter().enumerate().find_map(|(g, group)| {
                let inner = group["hooks"].as_array()?;
                inner.iter().position(|h| h["command"].as_str().is_some_and(is_ours)).map(|h| (g, h))
            });
            place.is_some_and(|(g, h)| state.is_some_and(|s| s.contains_key(&format!("{}:{}:{g}:{h}", file.display(), snake(event)))))
        })
        .count();
    super::Review { approved, of: EVENTS.len() }
}

/// `UserPromptSubmit` → `user_prompt_submit`, as Codex names an event in its notes.
fn snake(name: &str) -> String {
    let mut out = String::new();
    for (i, c) in name.chars().enumerate() {
        if c.is_ascii_uppercase() && i > 0 {
            out.push('_');
        }
        out.push(c.to_ascii_lowercase());
    }
    out
}

/// Every hook command in a `hooks.json`.
fn commands(hooks: &Value) -> Vec<String> {
    hooks["hooks"]
        .as_object()
        .into_iter()
        .flat_map(|events| events.values())
        .flat_map(|groups| groups.as_array().into_iter().flatten())
        .flat_map(|group| group["hooks"].as_array().into_iter().flatten())
        .filter_map(|h| h["command"].as_str().map(String::from))
        .collect()
}

fn read_hooks(path: &Path) -> Result<Value, String> {
    match std::fs::read_to_string(path) {
        Ok(text) if text.trim().is_empty() => Ok(json!({})),
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("{}: not valid JSON ({e}); left alone", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(json!({})),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

/// Puts CodeDeck's hooks into an account's `hooks.json`, or takes them out. The user's own hooks
/// stay as they are; the file as it was is kept next to it once.
fn set_hooks(dir: &Path, install: bool) -> Result<(), String> {
    let path = dir.join("hooks.json");
    let before = std::fs::read_to_string(&path).ok();
    let mut hooks = read_hooks(&path)?;
    if !hooks.is_object() {
        return Err(format!("{}: not a JSON object; left alone", path.display()));
    }
    change_hooks(&mut hooks, install.then(command).as_deref());
    let text = serde_json::to_string_pretty(&hooks).map_err(|e| e.to_string())? + "\n";
    if before.as_deref() == Some(text.as_str()) {
        return Ok(());
    }
    if !dir.is_dir() {
        return Err(format!("{}: no such folder", dir.display()));
    }
    // Only the user's own state is worth keeping: not a file with nothing but CodeDeck's hooks in it
    let mine_only = before.as_deref().and_then(|b| serde_json::from_str::<Value>(b).ok()).is_some_and(|v| commands(&v).iter().all(|c| is_ours(c)));
    if let Some(before) = before.as_ref().filter(|_| !mine_only) {
        let backup = path.with_extension("json.before-codedeck");
        if !backup.exists() {
            std::fs::write(&backup, before).map_err(|e| format!("{}: {e}", backup.display()))?;
        }
    }
    let tmp = path.with_extension("json.codedeck-tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("{}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("{}: {e}", path.display()))
}

/// Removes every CodeDeck hook, then adds ours for `command` if given. Ours go last in each event,
/// so that the user's hooks keep their places (Codex keeps its trust per place).
fn change_hooks(hooks: &mut Value, command: Option<&str>) {
    let Some(root) = hooks.as_object_mut() else { return };
    let events = root.entry("hooks").or_insert_with(|| json!({}));
    if !events.is_object() {
        *events = json!({});
    }
    let events = events.as_object_mut().expect("an object");
    for (event, matcher, _) in EVENTS {
        let groups = events.entry(*event).or_insert_with(|| json!([]));
        if let Some(list) = groups.as_array_mut() {
            for group in list.iter_mut() {
                if let Some(inner) = group.get_mut("hooks").and_then(Value::as_array_mut) {
                    inner.retain(|h| !h["command"].as_str().is_some_and(is_ours));
                }
            }
            list.retain(|g| g["hooks"].as_array().is_none_or(|h| !h.is_empty()));
            if let Some(command) = command {
                let timeout = if matches!(*event, "Interrupt" | "SessionEnd") { SHORT_TIMEOUT } else { HOOK_TIMEOUT };
                let hook = json!({ "type": "command", "command": command, "timeout": timeout, "statusMessage": STATUS });
                list.push(match matcher {
                    Some(m) => json!({ "matcher": m, "hooks": [hook] }),
                    None => json!({ "hooks": [hook] }),
                });
            }
        }
        if groups.as_array().is_some_and(Vec::is_empty) {
            events.remove(*event);
        }
    }
    if events.is_empty() {
        root.remove("hooks");
    }
}

/// Does the account's `config.toml` put the session's id into the terminal's title?
fn title_shows_id(dir: &Path) -> bool {
    let text = std::fs::read_to_string(dir.join("config.toml")).unwrap_or_default();
    with_id_in_title(&text).is_ok_and(|changed| changed.is_none())
}

/// The account's `config.toml` with the session's id in the terminal's title: a title of the
/// user's gets the id at its end, none gets Codex's default with it. Everything else stays as it
/// was, comments and order too; the file as it was is kept next to it once.
fn set_title(dir: &Path) -> Result<(), String> {
    let path = dir.join("config.toml");
    let before = match std::fs::read_to_string(&path) {
        Ok(text) => Some(text),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => None,
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    let Some(text) = with_id_in_title(before.as_deref().unwrap_or_default()).map_err(|e| format!("{}: {e}", path.display()))? else {
        return Ok(());
    };
    if let Some(before) = &before {
        let backup = path.with_extension("toml.before-codedeck");
        if !backup.exists() {
            std::fs::write(&backup, before).map_err(|e| format!("{}: {e}", backup.display()))?;
        }
    }
    let tmp = path.with_extension("toml.codedeck-tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("{}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, &path).map_err(|e| format!("{}: {e}", path.display()))
}

/// `config.toml` changed to show the id in the title, or `None` if it does already.
fn with_id_in_title(text: &str) -> Result<Option<String>, String> {
    let mut doc = text.parse::<toml_edit::Document>().map_err(|e| format!("not valid TOML ({e}); left alone"))?;
    if !doc.contains_key("tui") {
        doc["tui"] = toml_edit::table();
    }
    let Some(tui) = doc["tui"].as_table_like_mut() else { return Err("`tui` is no table; left alone".into()) };
    match tui.get_mut("terminal_title").map(|t| t.as_array_mut()) {
        Some(Some(parts)) if parts.iter().any(|p| p.as_str() == Some(TITLE_ID)) => return Ok(None),
        Some(Some(parts)) => parts.push(TITLE_ID),
        Some(None) => return Err("`tui.terminal_title` is no list; left alone".into()),
        None => {
            tui.insert("terminal_title", toml_edit::value(TITLE.iter().copied().collect::<toml_edit::Array>()));
        }
    }
    Ok(Some(doc.to_string()))
}

/* ── Session logs ─────────────────────────────────────────────────────────── */

/// Sessions of the last day whose folder is the project, lies inside it, or contains it, from
/// every account. Logs lie by day; today's and yesterday's folders hold the last day's.
fn recent(root: &Path) -> Vec<SessionInfo> {
    let mut found = Vec::new();
    for account in account_dirs() {
        for log in day_folders(&account.join("sessions")).into_iter().flat_map(|d| std::fs::read_dir(d).into_iter().flatten().flatten()) {
            let path = log.path();
            let fresh = log.metadata().and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|e| e < RECENT));
            if !(fresh && path.extension().is_some_and(|e| e == "jsonl")) {
                continue;
            }
            // The first line says where it runs: cheap, and most logs are another project's
            let Some(cwd) = first_line(&path).and_then(|l| serde_json::from_str::<Value>(&l).ok()).and_then(|v| v["payload"]["cwd"].as_str().map(PathBuf::from)) else {
                continue;
            };
            if !(cwd.starts_with(root) || root.starts_with(&cwd)) {
                continue;
            }
            if let Some(seen) = read(&path) {
                found.push(SessionInfo { cwd: seen.cwd.clone().or(Some(cwd)), ..seen });
            }
        }
    }
    found
}

/// The newest two day folders (`YYYY/MM/DD`): a session of the last 24 hours wrote into one of them
/// last, or into an older one it was started in (its log stays where it began).
fn day_folders(sessions: &Path) -> Vec<PathBuf> {
    let sorted = |dir: &Path| -> Vec<PathBuf> {
        let mut all: Vec<PathBuf> = std::fs::read_dir(dir).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        all.sort();
        all.reverse();
        all
    };
    let mut days = Vec::new();
    'out: for year in sorted(sessions) {
        for month in sorted(&year) {
            for day in sorted(&month) {
                days.push(day);
                // A few, for a session started days ago that still runs
                if days.len() >= 7 {
                    break 'out;
                }
            }
        }
    }
    days
}

fn first_line(path: &Path) -> Option<String> {
    let mut line = String::new();
    BufReader::new(File::open(path).ok()?).take(64 * 1024).read_line(&mut line).ok()?;
    Some(line)
}

/// The end of a log, as lines; the first one is dropped when it was cut.
fn tail(path: &Path) -> Option<Vec<String>> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(TAIL))).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    Some(text.lines().skip(usize::from(len > TAIL)).map(String::from).collect())
}

/// Reads one log; `None` when it says nothing usable.
fn read(path: &Path) -> Option<SessionInfo> {
    let mut lines = tail(path)?;
    // The head says which session and where; a long log's tail no longer has it
    if let Some(first) = first_line(path) {
        lines.insert(0, first);
    }
    let mut seen = parse(lines.iter().map(String::as_str));
    if seen.id.is_empty() {
        seen.id = id_of_log(path)?;
    }
    seen.account = path.to_str().and_then(account_from_log);
    // The name Codex gave it, as its own lists show it; else its first prompt (set by `parse`)
    if let Some(name) = path.to_str().and_then(account_from_log).and_then(|account| thread_name(Path::new(&account), &seen.id)) {
        seen.title = Some(name);
    }
    (seen.last > 0).then_some(seen)
}

/// The name Codex keeps for a session in the account's `session_index.jsonl` (one line per
/// naming, the last one counts).
fn thread_name(account: &Path, id: &str) -> Option<String> {
    let text = std::fs::read_to_string(account.join("session_index.jsonl")).ok()?;
    name_in_index(&text, id)
}

fn name_in_index(text: &str, id: &str) -> Option<String> {
    text.lines()
        .rev()
        .filter(|l| l.contains(id))
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .find(|v| v["id"] == id)
        .and_then(|v| v["thread_name"].as_str().map(str::trim).filter(|n| !n.is_empty()).map(String::from))
}

/// The user's prompts in a whole log, in the newer form (`item_completed` of a `UserMessage`) or the
/// older one (`user_message`); a log has one of them, never both.
fn prompts_in(path: &Path) -> Vec<(u64, String)> {
    let Ok(text) = std::fs::read_to_string(path) else { return Vec::new() };
    prompts_of(&text)
}

fn prompts_of(text: &str) -> Vec<(u64, String)> {
    let mut newer = Vec::new();
    let mut older = Vec::new();
    for entry in text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok()) {
        let at = entry["timestamp"].as_str().and_then(iso_ms).unwrap_or(0);
        let payload = &entry["payload"];
        if entry["type"] != "event_msg" {
            continue;
        }
        if payload["type"] == "item_completed" && payload["item"]["type"] == "UserMessage" {
            newer.extend(text_of(&payload["item"]).map(|t| (at, t)));
        } else if payload["type"] == "user_message" {
            older.extend(payload["message"].as_str().filter(|m| !m.trim().is_empty()).map(|m| (at, m.to_string())));
        }
    }
    if newer.is_empty() { older } else { newer }
}

/// The text of a message item: `content` as a list of `{text}` parts.
fn text_of(item: &Value) -> Option<String> {
    let text: String = item["content"].as_array()?.iter().filter_map(|p| p["text"].as_str()).collect::<Vec<_>>().join("\n");
    (!text.trim().is_empty()).then_some(text)
}

fn parse<'a>(lines: impl Iterator<Item = &'a str>) -> SessionInfo {
    let mut seen = SessionInfo::default();
    for line in lines {
        let Ok(entry) = serde_json::from_str::<Value>(line) else { continue };
        if let Some(at) = entry["timestamp"].as_str().and_then(iso_ms) {
            seen.last = seen.last.max(at);
        }
        let payload = &entry["payload"];
        match (entry["type"].as_str().unwrap_or_default(), payload["type"].as_str().unwrap_or_default()) {
            ("session_meta", _) => {
                if let Some(id) = payload["id"].as_str() {
                    seen.id = id.to_string();
                }
                if let Some(cwd) = payload["cwd"].as_str() {
                    seen.cwd = Some(PathBuf::from(cwd));
                }
            }
            ("turn_context", _) => {
                if let Some(model) = payload["model"].as_str() {
                    seen.model = Some(model.to_string());
                }
            }
            // Newer logs: every finished item, the user's prompt and the assistant's words among them
            ("event_msg", "item_completed") => {
                let item = &payload["item"];
                match item["type"].as_str() {
                    Some("UserMessage") => {
                        if let Some(text) = text_of(item) {
                            seen.title.get_or_insert_with(|| name_from_prompt(&text));
                            seen.prompt = Some(text);
                            seen.report = None;
                        }
                    }
                    Some("AgentMessage") => {
                        if let Some(text) = text_of(item) {
                            seen.report = Some(text.chars().take(REPORT_MAX).collect());
                        }
                    }
                    _ => {}
                }
            }
            // Older logs say the same in their own lines
            ("event_msg", "user_message") => {
                if let Some(text) = payload["message"].as_str() {
                    seen.title.get_or_insert_with(|| name_from_prompt(text));
                    seen.prompt = Some(text.to_string());
                    seen.report = None;
                }
            }
            ("event_msg", "agent_message") => {
                if let Some(text) = payload["message"].as_str() {
                    seen.report = Some(text.chars().take(REPORT_MAX).collect());
                }
            }
            ("event_msg", "task_complete") => {
                if let Some(text) = payload["last_agent_message"].as_str().filter(|t| !t.trim().is_empty()) {
                    seen.report = Some(text.chars().take(REPORT_MAX).collect());
                }
            }
            // How full the context is: what the latest request carried, and the model's window (docs/ARBEITSMODI.md 8.2)
            ("event_msg", "token_count") => {
                let info = &payload["info"];
                if let Some(used) = info["last_token_usage"]["total_tokens"].as_u64() {
                    seen.context = Some(Context { used, window: info["model_context_window"].as_u64().filter(|w| *w > 0) });
                }
            }
            _ => {}
        }
    }
    seen
}

/// A prompt as a session's name: its first line that says something, not too long.
fn name_from_prompt(text: &str) -> String {
    let line = text.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or_default();
    line.chars().take(80).collect()
}

/// The latest `rate_limits` a log noted.
fn last_limits(log: &Path) -> Option<Value> {
    tail(log)?.iter().rev().find_map(|line| {
        let entry: Value = serde_json::from_str(line).ok()?;
        let payload = &entry["payload"];
        (entry["type"] == "event_msg" && payload["type"] == "token_count" && payload["rate_limits"].is_object()).then(|| payload["rate_limits"].clone())
    })
}

/// The allowance as Codex states it: `primary` and `secondary`, each with its length in minutes
/// (on the plan "go" one limit of 30 days, elsewhere five hours and a week).
fn usage_from(limits: &Value, account: String) -> Option<Usage> {
    let found = ["primary", "secondary"]
        .iter()
        .filter_map(|key| {
            let w = &limits[*key];
            Some(Window { minutes: w["window_minutes"].as_u64()?, used: w["used_percent"].as_f64()?, resets_at: w["resets_at"].as_u64()? })
        })
        .collect();
    Usage::of(account, found)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Messages as Codex 0.172 sent them in the probe (2026-11-29), shortened.
    pub const RECORDED: &[&str] = &[
        r#"{"hook_event_name":"SessionStart","session_id":"01a22795-649c","cwd":"/p","transcript_path":"/h/.codex/sessions/2026/11/29/rollout-2026-11-29T14-53-51-01a22795-649c.jsonl","model":"gpt-6-luna","permission_mode":"default","source":"startup"}"#,
        r#"{"hook_event_name":"UserPromptSubmit","session_id":"01a22795-649c","cwd":"/p","turn_id":"t1","transcript_path":"/h/.codex/sessions/2026/11/29/rollout-2026-11-29T14-53-51-01a22795-649c.jsonl","model":"gpt-6-luna","permission_mode":"default","prompt":"Lege hello.txt an"}"#,
        r#"{"hook_event_name":"PreToolUse","session_id":"01a22795-649c","cwd":"/p","turn_id":"t1","transcript_path":null,"model":"gpt-6-luna","permission_mode":"default","tool_name":"Bash","tool_input":{"command":"touch hello.txt"},"tool_use_id":"exec-1"}"#,
        r#"{"hook_event_name":"PostToolUse","session_id":"01a22795-649c","cwd":"/p","turn_id":"t1","transcript_path":null,"model":"gpt-6-luna","permission_mode":"default","tool_name":"Bash","tool_input":{"command":"touch hello.txt"},"tool_response":"","tool_use_id":"exec-1"}"#,
        r#"{"hook_event_name":"PreToolUse","session_id":"01a22795-649c","cwd":"/p","turn_id":"t1","transcript_path":null,"model":"gpt-6-luna","permission_mode":"default","tool_name":"apply_patch","tool_input":{"command":"*** Begin Patch\n*** Update File: README.md\n@@\n-# Probe\n+# Hallo\n*** End Patch\n"},"tool_use_id":"p-1"}"#,
        r#"{"hook_event_name":"PermissionRequest","session_id":"01a22797-2cb6","cwd":"/p","turn_id":"t2","transcript_path":null,"model":"gpt-6-luna","permission_mode":"default","tool_name":"Bash","tool_input":{"command":"touch test2.txt","description":"Darf ich test2.txt im aktuellen Projektordner anlegen?"}}"#,
        r#"{"hook_event_name":"Stop","session_id":"01a22795-649c","cwd":"/p","turn_id":"t1","transcript_path":null,"model":"gpt-6-luna","permission_mode":"default","stop_hook_active":false,"last_assistant_message":"Erledigt: hello.txt enthält hallo."}"#,
        r#"{"hook_event_name":"Interrupt","session_id":"01a22795-649c","cwd":"/p","turn_id":"t3","transcript_path":null,"model":"gpt-6-luna","permission_mode":"default"}"#,
        r#"{"hook_event_name":"SessionEnd","session_id":"01a22795-649c","cwd":"/p","transcript_path":null,"reason":"other"}"#,
        r#"{"hook_event_name":"PreModelRequest","session_id":"01a22795-649c","cwd":"/p","turn_id":"t1","kind":"sampling"}"#,
    ];

    fn event(i: usize) -> Option<Event> {
        Codex.translate(&serde_json::from_str(RECORDED[i]).unwrap())
    }

    #[test]
    fn translates_what_codex_sends() {
        use EventKind::*;
        let kinds: Vec<Option<EventKind>> = (0..RECORDED.len()).map(|i| event(i).map(|e| e.kind)).collect();
        assert_eq!(
            kinds,
            [Some(SessionStarted), Some(PromptSubmitted), Some(BeforeWrite), Some(AfterWrite), Some(BeforeWrite), Some(Waiting), Some(TurnDone), Some(TurnDone), Some(SessionEnded), None]
        );
        let start = event(0).unwrap();
        assert_eq!(start.account.as_deref(), Some("/h/.codex"));
        assert!(!start.resumed);
        // A shell command is shown; a patch names its file
        assert_eq!((event(2).unwrap().detail.as_deref(), event(2).unwrap().file), (Some("touch hello.txt"), None));
        let patch = event(4).unwrap();
        assert_eq!((patch.file.as_deref(), patch.detail), (Some("/p/README.md"), None));
        // The question as Codex put it
        assert_eq!(event(5).unwrap().message.as_deref(), Some("Darf ich test2.txt im aktuellen Projektordner anlegen?"));
        assert_eq!(event(6).unwrap().report.as_deref(), Some("Erledigt: hello.txt enthält hallo."));
        // Only the start rules and handed text are printed
        assert!(Codex.reply(&event(2).unwrap(), &["x".into()]).is_none());
        assert_eq!(Codex.reply(&start, &["rules".into()]).as_deref(), Some("rules"));
    }

    #[test]
    fn reads_the_files_of_a_patch() {
        let patch = "*** Begin Patch\n*** Add File: a.txt\n+x\n*** Update File: /abs/b.rs\n*** Move to: c.rs\n*** Delete File: a.txt\n*** End Patch";
        assert_eq!(patch_files(patch, Some(Path::new("/p"))), ["/p/a.txt", "/abs/b.rs", "/p/c.rs"]);
        assert!(patch_files(patch, None).iter().all(|p| p == "/abs/b.rs"));
    }

    #[test]
    fn the_allowance_keeps_a_limit_of_any_length() {
        let limits = json!({ "limit_id": "codex", "primary": { "used_percent": 12.5, "window_minutes": 43200, "resets_at": 1798552468 }, "secondary": null, "plan_type": "go" });
        let usage = usage_from(&limits, "/h/.codex".into()).unwrap();
        assert_eq!(usage.limits, [Window { minutes: 43200, used: 12.5, resets_at: 1798552468 }]);
        // Shortest first, whatever order Codex gives
        let two = json!({ "primary": { "used_percent": 9.0, "window_minutes": 10080, "resets_at": 2 }, "secondary": { "used_percent": 40.0, "window_minutes": 300, "resets_at": 1 } });
        let usage = usage_from(&two, "/h/.codex".into()).unwrap();
        assert_eq!(usage.limits.iter().map(|w| (w.minutes, w.used)).collect::<Vec<_>>(), [(300, 40.0), (10080, 9.0)]);
        assert!(usage_from(&json!({ "primary": null }), "/h".into()).is_none());
    }

    #[test]
    fn reads_how_full_the_context_is() {
        // As Codex CLI 0.172 writes it (probe 2026-11-30): the latest request's use and the model's window
        let lines = [
            r#"{"timestamp":"2026-11-30T07:30:00.000Z","type":"event_msg","payload":{"type":"token_count","info":null,"rate_limits":{}}}"#,
            r#"{"timestamp":"2026-11-30T07:31:00.000Z","type":"event_msg","payload":{"type":"token_count","info":{"total_token_usage":{"total_tokens":229312},"last_token_usage":{"input_tokens":56549,"cached_input_tokens":54656,"output_tokens":772,"total_tokens":57321},"model_context_window":258400}}}"#,
        ];
        assert_eq!(parse(lines.into_iter()).context, Some(Context { used: 57321, window: Some(258400) }));
        assert_eq!(parse(lines[..1].iter().copied()).context, None);
    }

    #[test]
    fn reads_a_log_in_the_new_and_the_old_form() {
        let lines = [
            r#"{"timestamp":"2026-11-29T13:54:25.368Z","type":"session_meta","payload":{"id":"01a22795-649c","cwd":"/p","originator":"codex-tui"}}"#,
            r#"{"timestamp":"2026-11-29T13:54:26.007Z","type":"turn_context","payload":{"cwd":"/p","model":"gpt-6-luna"}}"#,
            r#"{"timestamp":"2026-11-29T13:54:26.203Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","content":[{"type":"text","text":"Lege hello.txt an"}]}}}"#,
            r#"{"timestamp":"2026-11-29T13:54:27.008Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","content":[{"type":"Text","text":"Ich lese kurz die README"}],"phase":"commentary"}}}"#,
            r#"{"timestamp":"2026-11-29T13:54:42.900Z","type":"event_msg","payload":{"type":"task_complete","last_agent_message":"Erledigt."}}"#,
            r#"{"timestamp":"2026-11-29T13:55:00.000Z","type":"event_msg","payload":{"type":"user_message","message":"Und jetzt?"}}"#,
            "not json",
        ];
        let seen = parse(lines.into_iter());
        assert_eq!(seen.id, "01a22795-649c");
        assert_eq!(seen.cwd.as_deref(), Some(Path::new("/p")));
        assert_eq!(seen.model.as_deref(), Some("gpt-6-luna"));
        // The latest prompt, and nothing said since
        assert_eq!((seen.prompt.as_deref(), seen.report), (Some("Und jetzt?"), None));
        assert_eq!(seen.last, iso_ms("2026-11-29T13:55:00.000Z").unwrap());
        let done = parse(lines[..5].iter().copied());
        assert_eq!(done.report.as_deref(), Some("Erledigt."));
    }

    #[test]
    fn puts_its_hooks_last_and_takes_only_its_own_out() {
        let mut hooks = json!({ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "/u/mine.sh" }] }] } });
        change_hooks(&mut hooks, Some("/opt/codedeck hook --harness codex"));
        let stop = hooks["hooks"]["Stop"].as_array().unwrap();
        assert_eq!((stop.len(), stop[0]["hooks"][0]["command"].as_str()), (2, Some("/u/mine.sh")));
        assert_eq!(stop[1]["hooks"][0]["statusMessage"], "CodeDeck");
        // Codex allows 3 seconds at most at the end by Esc and of a session
        assert_eq!((stop[1]["hooks"][0]["timeout"].as_u64(), hooks["hooks"]["SessionEnd"][0]["hooks"][0]["timeout"].as_u64()), (Some(HOOK_TIMEOUT), Some(SHORT_TIMEOUT)));
        assert_eq!(hooks["hooks"]["PreToolUse"][0]["matcher"], WRITE_TOOLS);
        assert_eq!(commands(&hooks).iter().filter(|c| is_ours(c)).count(), EVENTS.len());
        // Again: still one of ours per event
        change_hooks(&mut hooks, Some("/opt/codedeck hook --harness codex"));
        assert_eq!(commands(&hooks).iter().filter(|c| is_ours(c)).count(), EVENTS.len());
        change_hooks(&mut hooks, None);
        assert_eq!(hooks, json!({ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "/u/mine.sh" }] }] } }));
        assert_eq!(program_of("'/a b/codedeck' hook --harness codex"), PathBuf::from("/a b/codedeck"));
    }

    #[test]
    fn starts_with_its_id_in_the_title_in_the_account() {
        let new = crate::harness::Launcher::launch(&Codex, &Launch { id: "x", resume: false, name: "p", account: Some("/h/.codex-work"), ..Default::default() });
        // No `-c`: it would switch off Codex's daemon
        assert_eq!(new.argv, ["codex"]);
        assert_eq!(new.env, [("CODEX_HOME".to_string(), "/h/.codex-work".to_string())]);
        assert!(!new.keeps_id);
        let again = crate::harness::Launcher::launch(&Codex, &Launch { id: "01a2", resume: true, name: "p", account: None, ..Default::default() });
        // A reviewer: only reading, a model, and the first prompt last
        let review = crate::harness::Launcher::launch(&Codex, &Launch { read_only: true, model: Some("gpt-x"), prompt: Some("Review it"), ..Default::default() });
        assert_eq!(review.argv, ["codex", "-s", "read-only", "-m", "gpt-x", "Review it"]);
        // A report: `exec` in the read-only sandbox, through to its answer
        let report = crate::harness::Launcher::launch(&Codex, &Launch { report: true, account: Some("/h/.codex"), prompt: Some("Review it"), ..Default::default() });
        assert_eq!((report.argv, report.keeps_id, report.env.len()), (vec!["codex", "exec", "-s", "read-only", "Review it"].into_iter().map(String::from).collect::<Vec<_>>(), false, 1));
        assert_eq!((again.argv[..3].join(" "), again.env.len(), again.keeps_id), ("codex resume 01a2".to_string(), 0, true));
    }

    #[test]
    fn puts_the_id_into_the_title_and_leaves_the_rest_of_the_settings() {
        // No title yet: Codex's default with the id, in the `tui` table there is, comments kept
        let mine = "# mine\nmodel = \"x\"\n\n[tui]\nscreen_reader_detection_done = true\n\n[projects.\"/p\"]\ntrust_level = \"trusted\"\n";
        let new = with_id_in_title(mine).unwrap().unwrap();
        assert!(new.starts_with("# mine\nmodel = \"x\"\n\n[tui]\nscreen_reader_detection_done = true\nterminal_title = [\"activity\", \"thread-name\", \"project-name\", \"thread-id\"]\n"), "{new}");
        assert!(new.ends_with("[projects.\"/p\"]\ntrust_level = \"trusted\"\n"));
        assert_eq!(with_id_in_title(&new).unwrap(), None);
        // A title of the user's keeps its parts, the id goes last; no file at all gets a table
        assert_eq!(with_id_in_title("[tui]\nterminal_title = [\"spinner\"]\n").unwrap().unwrap(), "[tui]\nterminal_title = [\"spinner\", \"thread-id\"]\n");
        assert!(with_id_in_title("").unwrap().unwrap().contains("[tui]\nterminal_title = ["));
        // Not understood: left alone
        assert!(with_id_in_title("[tui]\nterminal_title = \"x\"\n").is_err());
        assert!(with_id_in_title("tui = [").is_err());
    }

    #[test]
    fn names_a_session_as_codex_does_or_after_its_first_prompt() {
        let index = "{\"id\":\"a1\",\"thread_name\":\"Old\"}\n{\"id\":\"b2\",\"thread_name\":\"Other\"}\n{\"id\":\"a1\",\"thread_name\":\"Sage Ich bin 1\"}\n";
        assert_eq!(name_in_index(index, "a1").as_deref(), Some("Sage Ich bin 1"));
        assert_eq!(name_in_index(index, "c3"), None);
        let log = [
            r#"{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","content":[{"type":"text","text":"\n  First ask\nmore"}]}}}"#,
            r#"{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","content":[{"type":"text","text":"Second"}]}}}"#,
        ];
        let seen = parse(log.into_iter());
        assert_eq!((seen.title.as_deref(), seen.prompt.as_deref()), (Some("First ask"), Some("Second")));
    }

    #[test]
    fn counts_the_hooks_the_user_approved() {
        let mut hooks = json!({ "hooks": { "Stop": [{ "hooks": [{ "type": "command", "command": "/u/mine.sh" }] }] } });
        change_hooks(&mut hooks, Some("/opt/codedeck hook --harness codex"));
        let file = Path::new("/h/.codex/hooks.json");
        assert_eq!(review_of(file, &hooks, ""), crate::harness::Review { approved: 0, of: EVENTS.len() });
        // Ours in `Stop` is the second group; the user's own hook there does not count
        let config = "[hooks.state]\n\n[hooks.state.\"/h/.codex/hooks.json:stop:0:0\"]\ntrusted_hash = \"x\"\n\n[hooks.state.\"/h/.codex/hooks.json:stop:1:0\"]\ntrusted_hash = \"y\"\n\n[hooks.state.\"/h/.codex/hooks.json:user_prompt_submit:0:0\"]\ntrusted_hash = \"z\"\n";
        assert_eq!(review_of(file, &hooks, config).approved, 2);
        assert_eq!(snake("UserPromptSubmit"), "user_prompt_submit");
    }

    #[test]
    fn lists_the_users_prompts_word_for_word() {
        let newer = [
            r#"{"timestamp":"2026-11-29T10:00:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","content":[{"type":"text","text":"Build it\nwith care"}]}}}"#,
            r#"{"timestamp":"2026-11-29T10:01:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"AgentMessage","content":[{"type":"Text","text":"Done"}]}}}"#,
            r#"{"timestamp":"2026-11-29T10:02:00.000Z","type":"event_msg","payload":{"type":"item_completed","item":{"type":"UserMessage","content":[{"type":"text","text":"Go on"}]}}}"#,
        ]
        .join("\n");
        let found = prompts_of(&newer);
        assert_eq!(found.iter().map(|(_, t)| t.as_str()).collect::<Vec<_>>(), ["Build it\nwith care", "Go on"]);
        assert!(found[0].0 < found[1].0);
        let older = r#"{"timestamp":"2026-11-29T10:00:00.000Z","type":"event_msg","payload":{"type":"user_message","message":"Old style"}}"#;
        assert_eq!(prompts_of(older), [(found[0].0, "Old style".to_string())]);
    }

    #[test]
    fn finds_the_session_id_in_a_terminal_title() {
        assert_eq!(id_part("CodeDeck | 01a227b1-3b9e-7621-bb41-cf417..."), Some("01a227b1-3b9e-7621-bb41-cf417"));
        assert_eq!(id_part("⠋ Working | Fix it | CodeDeck | 01a227b1-7bc5-7392-92b9-5ed1b…"), Some("01a227b1-7bc5-7392-92b9-5ed1b"));
        // A short hex word or a plain title is none
        assert_eq!(id_part("CodeDeck | deadbeef"), None);
        assert_eq!(id_part("BertsLaptop"), None);
        assert_eq!(id_of_log(Path::new("/h/.codex/sessions/2026/11/29/rollout-2026-11-29T14-53-51-01a22795-649c-7b43-9b06-305253aef22c.jsonl")).as_deref(), Some("01a22795-649c-7b43-9b06-305253aef22c"));
    }

    #[test]
    fn a_hook_in_the_daemon_is_not_the_sessions_process() {
        let words = |s: &str| s.split(' ').map(String::from).collect::<Vec<_>>();
        assert!(!Codex.own_process(&words("/h/.codex/packages/bin/codex app-server --listen unix:// --managed-daemon")));
        assert!(Codex.own_process(&words("/usr/bin/codex --no-daemon")));
    }

    #[test]
    fn knows_the_account_of_a_log() {
        assert_eq!(account_from_log("/h/.codex-work/sessions/2026/11/29/rollout-x.jsonl").as_deref(), Some("/h/.codex-work"));
        assert_eq!(account_from_log("/elsewhere/x.jsonl"), None);
    }
}
