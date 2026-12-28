//! The adapter for Google's Antigravity CLI (`agy`). Everything CodeDeck knows about it is here and
//! nowhere else (checked with agy 1.5.30 on 2026-12-16, probe in `docs/NOTIZEN.md`):
//!
//! - its hooks: one named entry (`codedeck`) in the machine's `~/.gemini/config/hooks.json`. They run
//!   in the session's own process (`sh -c` below `agy`), so where it runs is seen as with Claude Code.
//!   They say nothing when the session waits for a permission, nothing when a turn is stopped (Esc, a
//!   permission declined) and nothing when it ends;
//! - its window title command (`"title"` in `~/.gemini/antigravity-cli/settings.json`): agy runs it on
//!   every change of its state with what it knows (the conversation, `agent_state`,
//!   `tool_confirmation_pending`, quota, context). CodeDeck sits there too (`codedeck hook --harness
//!   agy --title`): it makes the missing events from the changes of that state, hears the allowance,
//!   and prints the terminal's title (a title command of the user's is chained and keeps its say);
//! - one account: the folder `~/.gemini` (agy keeps one sign-in per home folder);
//! - Remote Control (`--remote-control`, on for the sessions CodeDeck starts): the link to a session
//!   is in no hook message, only in the log agy writes its output to (`log/cli-<time>.log`, found
//!   through the process: `/proc/<pid>/fd/2`), as `[remote-control-<id>] Connection status: …`;
//! - its logs: `~/.gemini/antigravity-cli/brain/<id>/.system_generated/logs/transcript_full.jsonl`, and
//!   which conversation ran in which folder (`history.jsonl`, `cache/last_conversations.json`).

use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::Duration;

use serde_json::{Value, json};

use super::common::{detail_of, iso_ms, shell_outputs};
use super::{Background, Capabilities, Connection, Context, Event, EventKind, Harness, Launch, Launched, SessionInfo};
use crate::usage::{Usage, Window};

pub struct Agy;

const ID: &str = "agy";

/// The name of CodeDeck's entry in `hooks.json` (agy merges named entries).
const ENTRY: &str = "codedeck";
/// The hook events CodeDeck listens to; the tools' ones go through a matcher of all tools.
const EVENTS: &[&str] = &["SessionStart", "PreInvocation", "PreToolUse", "PostToolUse", "Stop"];
const TOOL_EVENTS: &[&str] = &["PreToolUse", "PostToolUse"];
/// Seconds agy waits for the hook; before a write a snapshot of a large tree takes a moment.
const HOOK_TIMEOUT: u64 = 30;
const SHORT_TIMEOUT: u64 = 10;
/// The tools that change files, as agy names them in its hooks (from the probe and the program).
const WRITE_TOOLS: &[&str] = &[
    "write_file",
    "write_to_file",
    "create_file",
    "edit_file",
    "replace_file_content",
    "multi_replace_file_content",
    "apply_patch",
    "delete_file",
    "rename_file",
    "delete_directory",
    "edit_notebook",
];
const SHELL: &str = "run_command";
/// Only the end of a log is read for a turn's facts.
const TAIL: u64 = 512 * 1024;
const REPORT_MAX: usize = 6000;
/// Logs not written to for this long are no longer of interest.
const RECENT: Duration = Duration::from_secs(24 * 3600);
/// The end of the terminal's title while the session waits for its next prompt (`waits_for_prompt`).
const TITLE_END: &str = " · agy";

impl Harness for Agy {
    fn id(&self) -> &'static str {
        ID
    }

    fn name(&self) -> &'static str {
        "Antigravity CLI"
    }

    fn short_name(&self) -> &'static str {
        "Antigravity"
    }

    fn icons(&self) -> &'static [&'static str] {
        &[
            // A block hovering above the ground, held up by lift: the name, drawn
            r#"<rect x="7" y="3" width="10" height="8" rx="1.5"/><path d="M9 14.5v2"/><path d="M12 14v4"/><path d="M15 14.5v2"/><path d="M4 21h16"/>"#,
            // An arrow up out of a dish
            r#"<path d="M12 15V3"/><path d="m7 8 5-5 5 5"/><path d="M4 15a8 6 0 0 0 16 0"/>"#,
        ]
    }

    fn homepage(&self) -> Option<&'static str> {
        Some("https://antigravity.google/docs/cli")
    }

    fn installed(&self) -> Option<String> {
        crate::platform::find_program("agy")
    }

    fn declared(&self) -> Capabilities {
        Capabilities {
            live_status: true,
            before_write: true,
            // `injectSteps` of `SessionStart` reaches the model (tried)
            start_rules: true,
            past_sessions: true,
            usage: false,
            desktop_profiles: false,
            launch: false,
            background: false,
            desktop: false,
            // Plan mode reads and refuses to write (tried with `-p`)
            read_only: true,
            report: true,
            converse: false,
            interject: false,
        }
    }

    fn launcher(&self) -> Option<&dyn super::Launcher> {
        Some(self)
    }

    fn allowance(&self) -> Option<&dyn super::Allowance> {
        Some(self)
    }

    fn conversation(&self) -> Option<&dyn super::Conversation> {
        Some(self)
    }

    /// Its one account lives in `~/.gemini`, the Gemini CLI's folder: named after that, it would
    /// pass for the other tool.
    fn account_name(&self, _dir: &Path) -> Option<String> {
        Some(self.short_name().to_string())
    }

    fn connections(&self) -> Vec<Connection> {
        let root = root();
        if !root.is_dir() {
            return Vec::new();
        }
        vec![status_of(&root)]
    }

    fn connect_also(&self) -> Option<&'static str> {
        Some("It also sets the terminal's title command in settings.json (a title command of yours keeps running): through it CodeDeck hears when a session waits for you, when a turn was stopped, and the account's allowance.")
    }

    fn connect(&self, account: &str, on: bool) -> Result<(), String> {
        let root = root();
        if account != root.display().to_string() {
            return Err(format!("{account}: not the Antigravity folder CodeDeck knows"));
        }
        set_hooks(&root, on)?;
        set_title(&root, on)
    }

    fn follow_program(&self) -> Vec<String> {
        let Ok(current) = crate::hook::own_exe() else { return Vec::new() };
        let root = root();
        let ours = read_entry(&root).map(|e| commands_of(&e)).unwrap_or_default();
        let gone = !ours.is_empty() && ours.iter().all(|c| !program_of(c).is_file()) && ours.iter().any(|c| program_of(c) != current);
        if gone && set_hooks(&root, true).is_ok() && set_title(&root, true).is_ok() { vec![root.display().to_string()] } else { Vec::new() }
    }

    fn translate(&self, raw: &Value) -> Option<Event> {
        if raw["hookEventName"].is_string() {
            from_hook(raw)
        } else if raw["agent_state"].is_string() {
            let told = told(raw)?;
            let before = remember(&told.session, Some(told.doing));
            from_state(raw, &told, before)
        } else {
            None
        }
    }

    /// agy reads what a hook prints as JSON: what is handed goes in as a system message at the start
    /// of a session or of a turn; else an empty object (nothing at all is logged as a broken hook).
    fn reply(&self, event: &Event, handed: &[String]) -> Option<String> {
        let speaks = matches!(event.kind, EventKind::SessionStarted | EventKind::PromptSubmitted) && !event.resumed;
        if speaks && !handed.is_empty() {
            return Some(json!({ "injectSteps": [{ "systemMessage": { "systemMessage": handed.join("\n\n") } }] }).to_string());
        }
        Some("{}".to_string())
    }

    fn quiet_reply(&self) -> Option<&'static str> {
        Some("{}")
    }

    fn title(&self, raw: &Value) -> Option<String> {
        let state = raw["agent_state"].as_str()?;
        let folder = raw["workspace"]["project_dir"].as_str().or(raw["cwd"].as_str()).and_then(|d| Path::new(d).file_name()).map(|n| n.to_string_lossy().into_owned());
        let name = raw["conversation_title"].as_str().filter(|t| !t.trim().is_empty()).map(String::from).or(folder).unwrap_or_else(|| "Antigravity".into());
        let mark = match doing_of(state, raw["tool_confirmation_pending"].as_bool() == Some(true)) {
            Some(Doing::Asking) => "? ",
            Some(Doing::Busy) => "● ",
            Some(Doing::Idle) => "",
            None => "… ",
        };
        Some(format!("{mark}{name}{TITLE_END}"))
    }

    #[cfg(test)]
    fn says_when_it_ends(&self) -> bool {
        false
    }

    fn past_sessions(&self, project: &Path) -> Vec<SessionInfo> {
        recent(project)
    }

    fn read_log(&self, log: &Path) -> Option<SessionInfo> {
        read(log)
    }

    fn prompts(&self, log: &Path) -> Vec<(u64, String)> {
        let Ok(text) = std::fs::read_to_string(log) else { return Vec::new() };
        steps(&text).filter(is_prompt).filter_map(|s| Some((at(&s), request(s["content"].as_str()?)?))).collect()
    }

    /// Stopped by Esc or a declined permission: the answer it was giving is marked `CANCELED`.
    fn cut_short(&self, log: &Path, since: u64) -> bool {
        let Some(text) = tail(log) else { return false };
        steps(&text).filter(|s| at(s) >= since.saturating_sub(1000) && s["type"] == "PLANNER_RESPONSE").last().is_some_and(|s| s["status"] == "CANCELED")
    }

    fn is_own_file(&self, path: &Path) -> bool {
        path.starts_with(root())
    }

    fn instruction_files(&self) -> &'static [&'static str] {
        &["GEMINI.md", "AGENTS.md"]
    }

    /// While Remote Control is connected: the link agy shows for the session's conversation.
    fn remote_link(&self, var: &dyn Fn(&str) -> Option<String>, pid: Option<u32>) -> Option<String> {
        let log = std::fs::read_link(format!("/proc/{}/fd/2", pid?)).ok()?;
        if !log.starts_with(root().join("antigravity-cli/log")) {
            return None;
        }
        let text = tail(&log)?;
        // The title command and a session that has had no prompt yet do not name the conversation:
        // then the one the process last created. Without it the link opens the instance's start
        // page, where a prompt starts a conversation without the workspace (user, 2026-12-16)
        let conversation = var("ANTIGRAVITY_CONVERSATION_ID").or_else(|| created_in(&text));
        remote_in(&text, conversation.as_deref())
    }

    #[cfg(test)]
    fn samples(&self) -> Vec<Value> {
        tests::RECORDED.iter().filter_map(|r| serde_json::from_str(r).ok()).collect()
    }
}

impl super::Conversation for Agy {
    /// Runs `agy acp` over stdio JSON-RPC 2.0. New sessions get their id from `session/new`
    /// (`Told::Bound`); resumed ones load the existing id via `session/load`.
    fn command(&self, launch: &Launch) -> Launched {
        Launched { argv: vec!["agy".into(), "acp".into()], env: Vec::new(), keeps_id: launch.resume }
    }

    fn waits_until_ready(&self) -> bool {
        true
    }

    fn greeting(&self, launch: &Launch, memory: &mut Value) -> Vec<String> {
        super::acp::greeting(launch, memory)
    }

    fn read(&self, line: &str, memory: &mut Value) -> super::conversation::Out {
        super::acp::read(line, memory)
    }

    fn write(&self, said: &super::conversation::Said, memory: &mut Value) -> super::conversation::Out {
        super::acp::write(said, memory)
    }

    /// Live-probed against `agy acp` 1.6.1: a second `session/prompt` sent while a turn runs
    /// supersedes the active prompt RPC and steers the running turn at the next step or mid-stream.
    fn interjects(&self) -> super::conversation::Interject {
        super::conversation::Interject::Anytime
    }

    #[cfg(test)]
    fn samples(&self) -> Vec<(&'static str, Vec<super::conversation::Told>)> {
        super::acp::samples()
    }
}

impl super::Launcher for Agy {
    /// `agy` in the project, a conversation continued with `--conversation <id>`; the first prompt
    /// with `-i` (it stays interactive). agy chooses a new conversation's id itself: CodeDeck knows
    /// the session by `CODEDECK_SESSION` until it reports. One account: nothing to set.
    fn launch(&self, launch: &Launch) -> Launched {
        let mut argv: Vec<String> = vec!["agy".into()];
        if launch.report {
            // Through to its answer, which it prints; plan mode refuses writes (probe 2026-12-16)
            argv.extend(["--mode".into(), "plan".into()]);
            if let Some(model) = launch.model {
                argv.extend(["--model".into(), model.into()]);
            }
            argv.extend(["-p".into(), launch.prompt.unwrap_or_default().into()]);
            return Launched { argv, env: Vec::new(), keeps_id: false };
        }
        // Reachable from the phone and the browser, as CodeDeck starts Claude Code. Not with the first
        // prompt of a new conversation: agy 1.5.32 runs it, then turns Remote Control on in a new
        // empty conversation and shows that one (probe 2026-12-16). `/remote-control` turns it on later
        if launch.resume || launch.prompt.is_none() {
            argv.push("--remote-control".into());
        }
        if launch.resume {
            argv.extend(["--conversation".into(), launch.id.into()]);
        }
        if launch.read_only {
            argv.extend(["--mode".into(), "plan".into()]);
        }
        if let Some(model) = launch.model {
            argv.extend(["--model".into(), model.into()]);
        }
        if let Some(prompt) = launch.prompt {
            argv.extend(["-i".into(), prompt.into()]);
        }
        Launched { argv, env: Vec::new(), keeps_id: launch.resume }
    }

    /// A new session has no conversation (and says nothing) before its first prompt; CodeDeck's title
    /// then shows it idle.
    fn waits_for_prompt(&self, title: &str) -> bool {
        title.ends_with(TITLE_END) && !["? ", "● ", "… "].iter().any(|m| title.starts_with(m))
    }
}

/// The allowance comes with the title command, which connecting sets up with the hooks.
impl super::Allowance for Agy {
    fn source(&self) -> super::UsageFrom {
        super::UsageFrom::Hooks
    }

    fn from_status_line(&self, raw: &Value) -> Option<Usage> {
        usage_from(&raw["quota"], root().display().to_string())
    }

    fn context_from_status_line(&self, raw: &Value) -> Option<(String, Context)> {
        let id = raw["conversation_id"].as_str().filter(|s| !s.is_empty())?;
        let context = &raw["context_window"];
        let now = &context["current_usage"];
        let used = ["input_tokens", "cache_creation_input_tokens", "cache_read_input_tokens"].iter().map(|k| now[*k].as_u64()).sum::<Option<u64>>()?;
        Some((id.to_string(), Context { used, window: context["context_window_size"].as_u64().filter(|w| *w > 0) }))
    }

    /// Queries account quota via `agy usage --json` (used by in-deck ACP sessions where `--title`
    /// does not run).
    fn poll(&self, account: Option<&str>) -> Option<Usage> {
        let out = std::process::Command::new("agy").args(["usage", "--json"]).output().ok()?;
        if !out.status.success() {
            return None;
        }
        let raw: Value = serde_json::from_slice(&out.stdout).ok()?;
        let account = account.map(String::from).unwrap_or_else(|| root().display().to_string());
        usage_from_cli(&raw, account)
    }
}

/* ── Hooks ────────────────────────────────────────────────────────────────── */

/// A hook's message as an event. A subagent's hooks run too, under its own conversation: only what
/// it writes counts, for the session it works for.
fn from_hook(raw: &Value) -> Option<Event> {
    let name = raw["hookEventName"].as_str()?;
    let own = raw["conversationId"].as_str().filter(|s| !s.is_empty())?;
    let session = raw["rootConversationId"].as_str().filter(|s| !s.is_empty()).unwrap_or(own);
    let helper = session != own;
    let call = &raw["toolCall"];
    let tool = call["name"].as_str();
    let args = &call["args"];
    let kind = match name {
        "SessionStart" if !helper => EventKind::SessionStarted,
        "PreInvocation" if !helper && raw["invocationNum"].as_u64() == Some(0) => EventKind::PromptSubmitted,
        "PreToolUse" | "PostToolUse" if tool.is_some_and(|t| t == SHELL || WRITE_TOOLS.contains(&t)) => {
            if name == "PreToolUse" { EventKind::BeforeWrite } else { EventKind::AfterWrite }
        }
        "Stop" if !helper => EventKind::TurnDone,
        _ => return None,
    };
    // Its own words mark where the turn is: a title command later in the same state says nothing new
    match kind {
        EventKind::PromptSubmitted => {
            remember(session, Some(Doing::Busy));
        }
        EventKind::TurnDone => {
            remember(session, Some(Doing::Idle));
        }
        _ => {}
    }
    let command = args["CommandLine"].as_str().filter(|_| tool == Some(SHELL));
    let log = raw["transcriptPath"].as_str().map(String::from);
    // What agy does not say in the hook, its transcript does: what still runs when a turn ends, and that
    // the end of such a task, not the user, began this one (the hook then repeats the user's old prompt)
    let told = log.as_deref().filter(|_| matches!(kind, EventKind::TurnDone | EventKind::PromptSubmitted)).and_then(|l| tail(Path::new(l)));
    let task_ended = told.as_deref().filter(|_| kind == EventKind::PromptSubmitted).and_then(|t| {
        woken_by(t, raw["lastUserInput"].as_str().unwrap_or_default(), || log.as_deref().and_then(|l| std::fs::read_to_string(l).ok()))
    });
    let background = (kind == EventKind::TurnDone).then(|| told.as_deref().map(still_running)).flatten();
    let cut = |v: &Value, n: usize| v.as_str().map(|s| s.chars().take(n).collect::<String>());
    Some(Event {
        harness: ID.to_string(),
        session: session.to_string(),
        kind,
        cwd: cut(&raw["cwd"], usize::MAX),
        home: None,
        file: file_of(args).filter(|_| tool != Some(SHELL)),
        tool: tool.map(String::from),
        detail: command.map(detail_of),
        prompt: match &task_ended {
            Some(_) => Some("Background task finished".to_string()),
            None => cut(&raw["lastUserInput"], 300).filter(|_| kind == EventKind::PromptSubmitted),
        },
        message: None,
        report: if kind == EventKind::TurnDone { log.as_deref().and_then(|l| last_words(Path::new(l))) } else { None },
        log: log.filter(|_| !helper),
        writes: command.map(shell_outputs).unwrap_or_default(),
        resumed: false,
        background,
        task_ended,
        account: Some(root().display().to_string()),
        model: cut(&raw["modelName"], 200),
        place: None,
    })
}

/// The file a tool writes, from its arguments: the first absolute path under a name that says so.
fn file_of(args: &Value) -> Option<String> {
    let names = ["Path", "TargetFile", "AbsolutePath", "FilePath", "File", "path", "file_path", "target_file"];
    names.iter().filter_map(|n| args[*n].as_str()).map(|p| p.trim_matches('"')).find(|p| p.starts_with('/')).map(String::from)
}

/* ── The state its title command is told ──────────────────────────────────── */

/// What a session is doing, as the title command is told.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Doing {
    Idle,
    Busy,
    Asking,
}

// Only the note between processes uses the words, and tests note nothing
#[cfg_attr(test, allow(dead_code))]
impl Doing {
    fn word(self) -> &'static str {
        match self {
            Doing::Idle => "idle",
            Doing::Busy => "busy",
            Doing::Asking => "asking",
        }
    }

    fn from_word(word: &str) -> Option<Self> {
        [Doing::Idle, Doing::Busy, Doing::Asking].into_iter().find(|d| d.word() == word)
    }
}

/// `agent_state` as one of the three; `None` while it starts (signing in, loading, asking to trust the folder).
fn doing_of(state: &str, confirmation: bool) -> Option<Doing> {
    if confirmation {
        return Some(Doing::Asking);
    }
    match state {
        "idle" | "error" => Some(Doing::Idle),
        "working" | "tool_use" | "reviewing" => Some(Doing::Busy),
        _ => None,
    }
}

struct Told {
    session: String,
    doing: Doing,
}

fn told(raw: &Value) -> Option<Told> {
    let session = raw["conversation_id"].as_str().filter(|s| !s.is_empty())?.to_string();
    let doing = doing_of(raw["agent_state"].as_str()?, raw["tool_confirmation_pending"].as_bool() == Some(true))?;
    Some(Told { session, doing })
}

/// What a change of the state means; `before` is the state last seen in this process of agy.
fn step(before: Option<Doing>, now: Doing) -> Option<EventKind> {
    match (before, now) {
        // First seen: a conversation that was loaded, or one made with `/new`, before its first prompt
        (None, Doing::Idle | Doing::Busy) => Some(EventKind::SessionStarted),
        (b, Doing::Asking) if b != Some(Doing::Asking) => Some(EventKind::Waiting),
        // Over without `Stop`: Esc, or a permission declined
        (Some(Doing::Busy | Doing::Asking), Doing::Idle) => Some(EventKind::TurnDone),
        _ => None,
    }
}

fn from_state(raw: &Value, told: &Told, before: Option<Doing>) -> Option<Event> {
    let kind = step(before, told.doing)?;
    let log = transcript(&told.session).filter(|p| p.is_file()).map(|p| p.display().to_string());
    Some(Event {
        harness: ID.to_string(),
        session: told.session.clone(),
        kind,
        cwd: raw["cwd"].as_str().map(String::from),
        home: None,
        file: None,
        tool: None,
        detail: None,
        prompt: None,
        message: (kind == EventKind::Waiting).then(|| "Antigravity asks for your permission".to_string()),
        report: None,
        log,
        writes: Vec::new(),
        // Here nothing reaches the session: the start rules come with its `SessionStart` hook
        resumed: true,
        background: None,
        task_ended: None,
        account: Some(root().display().to_string()),
        model: None,
        place: None,
    })
}

/// Notes what a session is doing in this process of agy and gives back what was noted before. Each
/// title command and hook is a process of its own: the note lies in CodeDeck's runtime folder, one
/// small file per conversation, with agy's process id (a new process knows nothing yet).
#[cfg(not(test))]
fn remember(session: &str, now: Option<Doing>) -> Option<Doing> {
    if !session.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
        return None;
    }
    let dir = crate::hook::socket_dir().join("agy");
    let path = dir.join(session);
    let tool = tool_pid().unwrap_or(0).to_string();
    let before = std::fs::read_to_string(&path).ok().and_then(|t| {
        let (pid, word) = t.trim().split_once(' ')?;
        (pid == tool).then(|| Doing::from_word(word)).flatten()
    });
    if let Some(now) = now.filter(|n| Some(*n) != before) {
        let _ = crate::hook::ensure_socket_dir();
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::fs::write(&path, format!("{tool} {}", now.word()));
    }
    before
}

/// In tests nothing is noted: every state is seen for the first time.
#[cfg(test)]
fn remember(_session: &str, _now: Option<Doing>) -> Option<Doing> {
    None
}

/// agy's process: the hook runs as `sh -c` below it.
#[cfg(not(test))]
fn tool_pid() -> Option<u32> {
    let shell = std::os::unix::process::parent_id();
    let stat = std::fs::read_to_string(format!("/proc/{shell}/stat")).ok()?;
    stat.rsplit_once(')')?.1.split_whitespace().nth(1)?.parse().ok()
}

/// The length of a bucket by its name (`weekly`, `5h`, `gemini-weekly` …); `None` when its name
/// does not tell (no guessing).
fn minutes_of(name: &str) -> Option<u64> {
    let name = name.to_lowercase();
    Some(if name.contains("week") {
        crate::usage::WEEK
    } else if name.contains("day") || name.contains("daily") {
        24 * 60
    } else if name.contains("5h") || name.contains("five") || name.contains("hour") {
        crate::usage::FIVE_HOURS
    } else if name.contains("month") {
        30 * 24 * 60
    } else {
        return None;
    })
}

/// The group of models a bucket belongs to, by its id: `gemini-weekly` → `gemini`, `3p-5h` → `3p`.
/// The same in both sources, so that the names `agy usage` tells stay with the status line's figures.
fn group_of(bucket_id: &str) -> Option<String> {
    bucket_id.split_once('-').map(|(group, _)| group.to_string()).filter(|g| !g.is_empty())
}

/// A bucket as a neutral limit. A bucket without a reset time is one nothing is used of yet (agy names
/// none then): kept with 0, so that its group still shows.
fn window_of(minutes: u64, bucket: &Value, group: Option<String>) -> Option<Window> {
    let left = bucket["remaining_fraction"].as_f64()?;
    let resets_at = bucket["reset_time"].as_str().and_then(iso_ms).map_or(0, |ms| ms / 1000);
    Some(Window { group, ..Window::new(minutes, ((1.0 - left) * 100.0).max(0.0), resets_at) })
}

/// The allowance as agy states it to the status line: buckets like `gemini-weekly`, each with the
/// share left and when it starts over, per group of models (`gemini`, `3p`).
fn usage_from(quota: &Value, account: String) -> Option<Usage> {
    let limits = quota
        .as_object()?
        .iter()
        .filter(|(_, b)| b["disabled"].as_bool() != Some(true))
        .filter_map(|(name, b)| window_of(minutes_of(name)?, b, group_of(name)))
        .collect();
    Usage::of(account, limits)
}

/// Parses `agy usage --json`: groups of models (Gemini, Claude and GPT …), each with its own buckets
/// (`window`: `"5h"`, `"weekly"`, …). Every group keeps its own limits, with its name and models.
fn usage_from_cli(raw: &Value, account: String) -> Option<Usage> {
    let mut limits = Vec::new();
    let mut named = Vec::new();
    for (i, g) in raw["command"]["data"]["groups"].as_array()?.iter().enumerate() {
        let buckets = g["buckets"].as_array().map(Vec::as_slice).unwrap_or_default();
        // Its id from its buckets, as the status line names them; else its place in the list
        let id = buckets.iter().find_map(|b| b["id"].as_str().and_then(group_of)).unwrap_or_else(|| format!("group-{i}"));
        for bucket in buckets {
            if bucket["disabled"].as_bool() == Some(true) {
                continue;
            }
            let Some(minutes) = bucket["window"].as_str().or_else(|| bucket["id"].as_str()).and_then(minutes_of) else { continue };
            limits.extend(window_of(minutes, bucket, Some(id.clone())));
        }
        named.push(crate::usage::Group { name: g["name"].as_str().unwrap_or(&id).to_string(), models: models_in(g["description"].as_str().unwrap_or_default()), id });
    }
    let mut usage = Usage::of(account, limits)?;
    usage.groups = named;
    Some(usage)
}

/// The models of a group as agy lists them: `Models within this group: Gemini Neon, Gemini Carbon`.
fn models_in(description: &str) -> Vec<String> {
    let Some((_, list)) = description.split_once(':') else { return Vec::new() };
    list.split(',').map(|m| m.trim().trim_end_matches('.').to_string()).filter(|m| !m.is_empty()).collect()
}

/* ── Account and settings ─────────────────────────────────────────────────── */

fn home() -> PathBuf {
    std::env::home_dir().unwrap_or_default()
}

/// agy's folder: its one account.
fn root() -> PathBuf {
    home().join(".gemini")
}

fn hooks_path(root: &Path) -> PathBuf {
    root.join("config").join("hooks.json")
}

fn settings_path(root: &Path) -> PathBuf {
    root.join("antigravity-cli").join("settings.json")
}

fn hook_command() -> String {
    crate::hook::command_for(ID)
}

/// The title command for this CodeDeck; `then` is the user's own, which keeps printing the title.
fn title_command(then: Option<&str>) -> String {
    match then {
        Some(then) => format!("{} --title --then {}", hook_command(), crate::hook::quote(then)),
        None => format!("{} --title", hook_command()),
    }
}

fn is_ours(command: &str) -> bool {
    command.to_lowercase().contains("codedeck") && command.contains(&format!(" hook --harness {ID}"))
}

fn program_of(command: &str) -> PathBuf {
    let cut = command.find(&format!(" hook --harness {ID}")).map_or(command, |i| &command[..i + format!(" hook --harness {ID}").len()]);
    super::common::program_in(cut, &format!(" hook --harness {ID}"))
}

/// The user's title command a title command of ours runs after it.
fn chained(command: &str) -> Option<String> {
    let then = command.split_once(" --then ")?.1.trim();
    let inner = then.strip_prefix('\'').and_then(|t| t.strip_suffix('\''))?;
    Some(inner.replace(r"'\''", "'"))
}

fn read_entry(root: &Path) -> Option<Value> {
    let hooks = super::common::read_json(&hooks_path(root)).ok()?;
    hooks.get(ENTRY).cloned()
}

/// Every command in a named entry of `hooks.json`.
fn commands_of(entry: &Value) -> Vec<String> {
    let mut found = Vec::new();
    for event in EVENTS {
        for handler in entry[*event].as_array().into_iter().flatten() {
            let inner = handler["hooks"].as_array().cloned().unwrap_or_else(|| vec![handler.clone()]);
            found.extend(inner.iter().filter_map(|h| h["command"].as_str().map(String::from)));
        }
    }
    found
}

fn status_of(root: &Path) -> Connection {
    let command = hook_command();
    let found: Vec<String> = read_entry(root).map(|e| commands_of(&e)).unwrap_or_default().into_iter().filter(|c| is_ours(c)).collect();
    let title = super::common::read_json(&settings_path(root)).ok().and_then(|s| s["title"]["command"].as_str().map(String::from));
    let installed = found.len() == EVENTS.len() && title.as_deref().is_some_and(is_ours);
    Connection {
        harness: ID,
        dir: root.display().to_string(),
        settings: hooks_path(root).display().to_string(),
        installed,
        other: found.iter().find(|c| **c != command).cloned(),
        command,
        usage: installed,
        usage_from: super::UsageFrom::Hooks,
        usage_keeps: None,
        // agy runs global hooks as soon as they are there (tried)
        review: None,
    }
}

/// CodeDeck's entry in `hooks.json` for `command`.
fn entry_for(command: &str) -> Value {
    let mut entry = serde_json::Map::new();
    for event in EVENTS {
        let timeout = if *event == "PreToolUse" { HOOK_TIMEOUT } else { SHORT_TIMEOUT };
        let handler = json!({ "type": "command", "command": command, "timeout": timeout });
        let list = if TOOL_EVENTS.contains(event) { json!([{ "matcher": "*", "hooks": [handler] }]) } else { json!([handler]) };
        entry.insert(event.to_string(), list);
    }
    Value::Object(entry)
}

/// Puts CodeDeck's entry into `hooks.json`, or takes it out; the user's entries stay as they are.
fn set_hooks(root: &Path, on: bool) -> Result<(), String> {
    let path = hooks_path(root);
    let before = std::fs::read_to_string(&path).ok();
    let mut hooks = super::common::read_json(&path)?;
    let Some(map) = hooks.as_object_mut() else { return Err(format!("{}: not a JSON object; left alone", path.display())) };
    if on {
        map.insert(ENTRY.to_string(), entry_for(&hook_command()));
    } else {
        map.remove(ENTRY);
    }
    let theirs = before.as_deref().and_then(|b| serde_json::from_str::<Value>(b).ok()).is_some_and(|v| v.as_object().is_some_and(|m| m.keys().any(|k| k != ENTRY)));
    if !on && map.is_empty() && before.is_some() {
        // Nothing but ours was in it: gone again, as it was before CodeDeck
        return std::fs::remove_file(&path).map_err(|e| format!("{}: {e}", path.display()));
    }
    super::common::write_json(&root.join("config"), &path, before.as_deref(), &hooks, theirs)
}

/// Sets the title command to CodeDeck's (the user's own chained), or puts the user's back.
fn set_title(root: &Path, on: bool) -> Result<(), String> {
    let path = settings_path(root);
    let before = std::fs::read_to_string(&path).ok();
    let mut settings = super::common::read_json(&path)?;
    let changed = with_title(&mut settings, on, &title_command)?;
    if !changed {
        return Ok(());
    }
    super::common::write_json(&root.join("antigravity-cli"), &path, before.as_deref(), &settings, true)
}

/// The settings with CodeDeck's title command or without it; `false`: nothing to change.
fn with_title(settings: &mut Value, on: bool, command: &dyn Fn(Option<&str>) -> String) -> Result<bool, String> {
    let Some(map) = settings.as_object_mut() else { return Err("settings.json is no JSON object; left alone".into()) };
    let current = map.get("title").and_then(|t| t["command"].as_str()).map(String::from);
    let users = match current.as_deref() {
        Some(c) if is_ours(c) => chained(c),
        other => other.map(String::from),
    };
    let wanted: Option<Value> = match (on, &users) {
        (true, _) => Some(json!({ "type": "command", "command": command(users.as_deref()) })),
        (false, Some(theirs)) => Some(json!({ "type": "command", "command": theirs })),
        (false, None) => None,
    };
    let before = map.get("title").cloned();
    match &wanted {
        Some(w) => {
            // Keep what else the user set there (`enabled`)
            let mut title = before.clone().filter(Value::is_object).unwrap_or_else(|| json!({}));
            title["type"] = w["type"].clone();
            title["command"] = w["command"].clone();
            map.insert("title".into(), title);
        }
        None => {
            map.remove("title");
        }
    }
    Ok(map.get("title") != before.as_ref())
}

/* ── Remote Control ───────────────────────────────────────────────────────── */

/// The link of a connected Remote Control in agy's log, for `conversation` if known: the latest
/// connection's status counts. The address is the one agy prints (`/r/<id>`, the conversation as
/// `?p=c/<conversation>`).
fn remote_in(log: &str, conversation: Option<&str>) -> Option<String> {
    // What ends a connection (agy shutting down, Remote Control turned off) counts like a status:
    // its link then opens "Instance unavailable" (user, 2026-12-16).
    const GONE: [&str; 4] = ["Connection ended", "Connection loop exited", "Deleted session instance", "Remote control disabled"];
    let (id, status) = log.lines().rev().find_map(|line| {
        if GONE.iter().any(|g| line.contains(g)) {
            return Some(("", "Gone"));
        }
        let rest = line.split_once("[remote-control-")?.1;
        let (id, after) = rest.split_once(']')?;
        let status = after.split_once("Connection status:")?.1.trim();
        Some((id, status))
    })?;
    let plain = |s: &str| !s.is_empty() && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if status != "Connected" || !plain(id) {
        return None;
    }
    Some(match conversation.filter(|c| plain(c)) {
        Some(c) => format!("https://antigravity.google.com/r/{id}?p=c%2F{c}"),
        None => format!("https://antigravity.google.com/r/{id}"),
    })
}

/// The conversation agy's process created last, from its log (`Created conversation <id>`): the
/// one in its terminal. One started from the browser is not created there.
fn created_in(log: &str) -> Option<String> {
    log.lines().rev().find_map(|line| line.split_once("] Created conversation ")?.1.split_whitespace().next().map(String::from))
}

/* ── Logs ─────────────────────────────────────────────────────────────────── */

/// A conversation's log, where the hooks name it.
fn transcript(id: &str) -> Option<PathBuf> {
    id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-').then(|| root().join("antigravity-cli/brain").join(id).join(".system_generated/logs/transcript_full.jsonl"))
}

/// The conversation of a log: `brain/<id>/.system_generated/logs/…`.
fn id_of_log(log: &Path) -> Option<String> {
    let generated = log.ancestors().find(|d| d.file_name().is_some_and(|n| n == ".system_generated"))?;
    generated.parent()?.file_name()?.to_str().map(String::from)
}

fn tail(path: &Path) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let len = file.metadata().ok()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(TAIL))).ok()?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    // A cut first line is no step
    Some(if len > TAIL { text.split_once('\n').map_or(String::new(), |(_, rest)| rest.to_string()) } else { text.into_owned() })
}

fn steps(text: &str) -> impl Iterator<Item = Value> + '_ {
    text.lines().filter_map(|l| serde_json::from_str::<Value>(l).ok())
}

fn at(step: &Value) -> u64 {
    step["created_at"].as_str().and_then(iso_ms).unwrap_or(0)
}

/// The task a message of agy's own tells the end of: `Task id "<id>" finished …` or `… was canceled …`.
fn task_over(step: &Value) -> Option<(&str, bool)> {
    let text = step["content"].as_str().filter(|_| step["type"] == "SYSTEM_MESSAGE")?;
    let (id, after) = text.split_once("content=Task id \"")?.1.split_once('"')?;
    let finished = after.starts_with(" finished");
    (finished || after.starts_with(" was canceled")).then_some((id, finished))
}

/// The commands that still run in the background at the end of the transcript. agy moves a command there
/// after a few seconds, and ends its turn meanwhile.
fn still_running(text: &str) -> Vec<Background> {
    let mut running: Vec<Background> = Vec::new();
    for step in steps(text) {
        let content = step["content"].as_str().unwrap_or_default();
        if step["status"] == "RUNNING" {
            let after = |mark: &str| content.split_once(mark).map(|(_, rest)| rest.lines().next().unwrap_or_default().trim());
            if let Some(id) = after("background task with task id: ") {
                let text = detail_of(after("Task Description: ").unwrap_or_default()).chars().take(120).collect();
                running.push(Background { id: id.to_string(), kind: "shell".to_string(), text });
            }
        } else if let Some((id, _)) = task_over(&step) {
            running.retain(|t| t.id != id);
        } else if step["type"] == "SYSTEM_MESSAGE" && content.contains("background tasks have been stopped") {
            // agy was started again
            running.clear();
        }
    }
    running
}

/// The task whose end woke the session, not a prompt of the user's. Its end is the last thing in the
/// transcript (a cancelled one wakes nobody), but mostly agy writes that only after the hook (seen
/// 2026-12-28): then a task still runs as far as the transcript knows, and the prompt the hook names is the
/// one the user gave before. `whole` reads all of it, for a turn so long that its prompt is not in `text`.
fn woken_by(text: &str, prompt: &str, whole: impl FnOnce() -> Option<String>) -> Option<String> {
    let last = text.lines().rev().find(|l| !l.trim().is_empty())?;
    let step: Value = serde_json::from_str(last).ok()?;
    if let Some((id, true)) = task_over(&step) {
        return Some(id.to_string());
    }
    let running = still_running(text).into_iter().next()?;
    let latest = |t: &str| steps(t).filter(is_prompt).last().and_then(|s| request(s["content"].as_str()?));
    let before = latest(text).or_else(|| latest(&whole()?))?;
    (!prompt.trim().is_empty() && before == prompt.trim()).then_some(running.id)
}

fn is_prompt(step: &Value) -> bool {
    step["type"] == "USER_INPUT" && step["source"] == "USER_EXPLICIT"
}

/// What the user asked, without what agy wraps around it (`<USER_REQUEST>`, metadata).
fn request(content: &str) -> Option<String> {
    let inner = match content.split_once("<USER_REQUEST>") {
        Some((_, rest)) => rest.split_once("</USER_REQUEST>").map_or(rest, |(r, _)| r),
        None => content,
    };
    let text = inner.trim();
    (!text.is_empty()).then(|| text.to_string())
}

/// What the assistant said last in a log, since the latest prompt.
fn last_words(log: &Path) -> Option<String> {
    parse(&tail(log)?).report
}

fn parse(text: &str) -> SessionInfo {
    let mut seen = SessionInfo::default();
    for s in steps(text) {
        seen.last = seen.last.max(at(&s));
        if is_prompt(&s) {
            if let Some(asked) = s["content"].as_str().and_then(request) {
                seen.title.get_or_insert_with(|| asked.lines().next().unwrap_or_default().chars().take(80).collect());
                seen.prompt = Some(asked);
                seen.report = None;
            }
            continue;
        }
        if s["type"] != "PLANNER_RESPONSE" {
            continue;
        }
        if let Some(model) = s["model"].as_str() {
            seen.model = Some(model.to_string());
        }
        if let Some(input) = s["input_tokens"].as_u64() {
            seen.context = Some(Context { used: input + s["cache_read_tokens"].as_u64().unwrap_or(0), window: None });
        }
        if let Some(words) = s["content"].as_str().filter(|c| !c.trim().is_empty()) {
            seen.report = Some(words.chars().take(REPORT_MAX).collect());
        }
        for call in s["tool_calls"].as_array().into_iter().flatten() {
            if call["name"].as_str().is_some_and(|n| WRITE_TOOLS.contains(&n))
                && let Some(file) = file_of(&call["args"])
            {
                seen.writes.push((PathBuf::from(file), at(&s)));
            }
        }
    }
    seen
}

fn read(log: &Path) -> Option<SessionInfo> {
    let mut seen = parse(&tail(log)?);
    seen.id = id_of_log(log)?;
    seen.account = Some(root().display().to_string());
    (seen.last > 0).then_some(seen)
}

/// The conversations of the last day in or around the project: which ran where, from agy's own
/// lists (the prompt history and the last conversation per folder), each read from its log.
fn recent(project: &Path) -> Vec<SessionInfo> {
    let cli = root().join("antigravity-cli");
    let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_millis() as u64);
    let mut places: Vec<(String, PathBuf)> = Vec::new();
    let history = cli.join("history.jsonl");
    for entry in tail(&history).as_deref().map(steps).into_iter().flatten() {
        let fresh = entry["timestamp"].as_u64().is_some_and(|t| now.saturating_sub(t) < RECENT.as_millis() as u64);
        if let (true, Some(id), Some(folder)) = (fresh, entry["conversationId"].as_str(), entry["workspace"].as_str()) {
            places.push((id.to_string(), PathBuf::from(folder)));
        }
    }
    if let Ok(Value::Object(last)) = super::common::read_json(&cli.join("cache/last_conversations.json")) {
        places.extend(last.iter().filter_map(|(folder, id)| Some((id.as_str()?.to_string(), PathBuf::from(folder)))));
    }
    let mut found: Vec<SessionInfo> = Vec::new();
    for (id, folder) in places {
        if found.iter().any(|s| s.id == id) || !(folder.starts_with(project) || project.starts_with(&folder)) {
            continue;
        }
        let Some(log) = transcript(&id) else { continue };
        let fresh = std::fs::metadata(&log).and_then(|m| m.modified()).is_ok_and(|t| t.elapsed().is_ok_and(|e| e < RECENT));
        if let Some(seen) = read(&log).filter(|_| fresh) {
            found.push(SessionInfo { cwd: Some(folder), ..seen });
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Messages as agy 1.5.30 sent them in the probe (2026-12-16), shortened: hooks, then title commands.
    pub const RECORDED: &[&str] = &[
        r#"{"artifactDirectoryPath":"/h/.gemini/antigravity-cli/brain/da7b","conversationId":"da7b","cwd":"/p","hookEventName":"SessionStart","lastUserInput":"Create b.txt","modelName":"gemini-4-hydrogen-high","rootConversationId":"da7b","transcriptPath":"/h/.gemini/antigravity-cli/brain/da7b/.system_generated/logs/transcript_full.jsonl","workspacePaths":["/p"]}"#,
        r#"{"conversationId":"da7b","cwd":"/p","hookEventName":"PreInvocation","initialNumSteps":0,"invocationNum":0,"lastUserInput":"Create b.txt","rootConversationId":"da7b","transcriptPath":"/t.jsonl"}"#,
        r#"{"conversationId":"da7b","cwd":"/p","hookEventName":"PreInvocation","invocationNum":1,"lastUserInput":"Create b.txt","rootConversationId":"da7b"}"#,
        r#"{"conversationId":"da7b","cwd":"/p","hookEventName":"PreToolUse","rootConversationId":"da7b","stepIdx":4,"toolCall":{"args":{"Content":"probe\n","Path":"/p/b.txt"},"id":"call_1","name":"write_file"}}"#,
        r#"{"conversationId":"da7b","cwd":"/p","hookEventName":"PostToolUse","rootConversationId":"da7b","stepIdx":4,"toolCall":{"args":{"Content":"probe\n","Path":"/p/b.txt"},"id":"call_1","name":"write_file"}}"#,
        r#"{"conversationId":"da7b","cwd":"/p","hookEventName":"PreToolUse","rootConversationId":"da7b","toolCall":{"args":{"CommandLine":"rm b.txt","WaitMsBeforeAsync":5000,"toolSummary":"Remove b.txt"},"id":"call_2","name":"run_command"}}"#,
        r#"{"conversationId":"da7b","cwd":"/p","hookEventName":"PreToolUse","rootConversationId":"da7b","toolCall":{"args":{"Path":"/p/a.txt"},"id":"call_3","name":"read_file"}}"#,
        r#"{"conversationId":"da7b","cwd":"/p","hookEventName":"Stop","continuationActive":false,"error":"","executionNum":0,"fullyIdle":true,"rootConversationId":"da7b","terminationReason":"NO_TOOL_CALL"}"#,
        r#"{"cwd":"/p","session_id":"da7b","conversation_id":"da7b","agent_state":"tool_use","tool_confirmation_pending":true,"workspace":{"current_dir":"/p","project_dir":"/p"}}"#,
        r#"{"cwd":"/p","session_id":"da7b","conversation_id":"da7b","conversation_title":"File Creation","agent_state":"idle","workspace":{"current_dir":"/p","project_dir":"/p"},"context_window":{"context_window_size":1048576,"current_usage":{"input_tokens":2229,"output_tokens":160,"cache_creation_input_tokens":0,"cache_read_input_tokens":9175}},"quota":{"gemini-weekly":{"remaining_fraction":0.75,"reset_time":"2026-12-21T19:21:31Z","reset_in_seconds":444589}}}"#,
        r#"{"cwd":"/p","session_id":"","conversation_id":"","agent_state":"initializing"}"#,
        r#"{"conversationId":"sub1","cwd":"/p","hookEventName":"PreInvocation","invocationNum":0,"lastUserInput":"helper task","rootConversationId":"da7b"}"#,
    ];

    fn raw(i: usize) -> Value {
        serde_json::from_str(RECORDED[i]).unwrap()
    }

    fn event(i: usize) -> Option<Event> {
        Agy.translate(&raw(i))
    }

    #[test]
    fn translates_what_agy_sends() {
        use EventKind::*;
        let kinds: Vec<Option<EventKind>> = (0..RECORDED.len()).map(|i| event(i).map(|e| e.kind)).collect();
        // The title command's idle, first seen, is a conversation that is there
        assert_eq!(kinds, [Some(SessionStarted), Some(PromptSubmitted), None, Some(BeforeWrite), Some(AfterWrite), Some(BeforeWrite), None, Some(TurnDone), Some(Waiting), Some(SessionStarted), None, None]);
        assert_eq!(event(0).unwrap().log.as_deref(), Some("/h/.gemini/antigravity-cli/brain/da7b/.system_generated/logs/transcript_full.jsonl"));
        assert_eq!(event(0).unwrap().model.as_deref(), Some("gemini-4-hydrogen-high"));
        assert_eq!(event(1).unwrap().prompt.as_deref(), Some("Create b.txt"));
        assert_eq!(event(3).unwrap().file.as_deref(), Some("/p/b.txt"));
        let shell = event(5).unwrap();
        assert_eq!((shell.file, shell.detail.as_deref()), (None, Some("rm b.txt")));
        // A state seen first can hand nothing over: no start rules there
        assert!(event(9).unwrap().resumed);
    }

    /// Steps as agy wrote them on 2026-12-28, shortened: tests that ran on after the turn, twice.
    #[test]
    fn knows_what_still_runs_and_what_woke_it() {
        let started = |n: u32| json!({ "source": "MODEL", "type": "GENERIC", "status": "RUNNING", "content": format!("Created At: x\nTool is running as a background task with task id: b43/task-{n}\nTask Description: ./play.sh -- auto\nTask logs are available at: file:///x\nLog output:\n") }).to_string();
        let over = |n: u32, how: &str| json!({ "source": "SYSTEM", "type": "SYSTEM_MESSAGE", "status": "DONE", "content": format!("The following is a <SYSTEM_MESSAGE> …\n[Message] timestamp=x sender=b43/task-{n} priority=MESSAGE_PRIORITY_HIGH content=Task id \"b43/task-{n}\" {how} result:\nDuration: 51s") }).to_string();
        let says = json!({ "source": "MODEL", "type": "PLANNER_RESPONSE", "status": "DONE", "content": "The tests run now." }).to_string();
        let left = |lines: &[&String]| still_running(&lines.iter().map(|l| l.as_str()).collect::<Vec<_>>().join("\n")).into_iter().map(|t| (t.id, t.text)).collect::<Vec<_>>();
        let (one, two, end) = (started(178), started(184), over(178, "finished with"));
        assert_eq!(left(&[&one, &says]), [("b43/task-178".to_string(), "./play.sh -- auto".to_string())]);
        assert_eq!(left(&[&one, &says, &end, &two, &says]).len(), 1);
        assert!(left(&[&one, &end, &says]).is_empty());
        let stopped = over(178, "was canceled with");
        assert!(left(&[&one, &stopped]).is_empty());
        let restarted = json!({ "source": "SYSTEM", "type": "SYSTEM_MESSAGE", "status": "DONE", "content": "content=[Notice] All your subagents and background tasks have been stopped due to server restart." }).to_string();
        assert!(left(&[&one, &two, &restarted]).is_empty());

        let user = json!({ "source": "USER_EXPLICIT", "type": "USER_INPUT", "status": "DONE", "content": "<USER_REQUEST>\nMake them longer\n</USER_REQUEST>\n<META>x</META>" }).to_string();
        let woken = |lines: &[&String], prompt: &str| woken_by(&lines.iter().map(|l| l.as_str()).collect::<Vec<_>>().join("\n"), prompt, || Some(user.clone()));
        assert_eq!(woken(&[&one, &says, &end], "x").as_deref(), Some("b43/task-178"));
        assert_eq!(woken(&[&one, &end, &says], "Make them longer"), None);
        assert_eq!(woken(&[&one, &stopped], "Make them longer"), None);
        // The end is not written yet: the hook repeats the old prompt while the task counts as running
        assert_eq!(woken(&[&user, &one, &says], "Make them longer").as_deref(), Some("b43/task-178"));
        assert_eq!(woken(&[&user, &one, &says], "And thicker"), None);
        // The prompt is further back than what is read of a long transcript
        assert_eq!(woken(&[&one, &says], "Make them longer").as_deref(), Some("b43/task-178"));

        // Through the hook: the end of the turn names what runs, the wake-up is no prompt of the user's
        let file = std::env::temp_dir().join(format!("codedeck-agy-tasks-{}.jsonl", std::process::id()));
        let hook = |name: &str| Agy.translate(&json!({ "conversationId": "b43", "rootConversationId": "b43", "cwd": "/p", "hookEventName": name, "invocationNum": 0, "lastUserInput": "Make them longer", "transcriptPath": file })).unwrap();
        std::fs::write(&file, format!("{one}\n{says}\n")).unwrap();
        assert_eq!(hook("Stop").background.unwrap().len(), 1);
        let typed = hook("PreInvocation");
        assert_eq!((typed.prompt.as_deref(), typed.task_ended), (Some("Make them longer"), None));
        std::fs::write(&file, format!("{one}\n{says}\n{end}\n")).unwrap();
        let woken = hook("PreInvocation");
        assert_eq!((woken.prompt.as_deref(), woken.task_ended.as_deref()), (Some("Background task finished"), Some("b43/task-178")));
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn a_change_of_state_is_an_event_once() {
        use Doing::*;
        use EventKind::*;
        assert_eq!(step(None, Idle), Some(SessionStarted));
        assert_eq!(step(Some(Busy), Asking), Some(Waiting));
        assert_eq!(step(Some(Asking), Asking), None);
        // Declined or Esc: over without `Stop`
        assert_eq!(step(Some(Asking), Idle), Some(TurnDone));
        assert_eq!(step(Some(Busy), Idle), Some(TurnDone));
        // After `Stop` (noted as idle) the title's idle says nothing
        assert_eq!(step(Some(Idle), Idle), None);
        assert_eq!(step(Some(Asking), Busy), None);
        assert_eq!(doing_of("authenticating", false), None);
    }

    #[test]
    fn replies_as_json_and_hands_over_as_a_system_message() {
        let prompt = event(1).unwrap();
        let reply: Value = serde_json::from_str(&Agy.reply(&prompt, &["Look at x".into()]).unwrap()).unwrap();
        assert_eq!(reply["injectSteps"][0]["systemMessage"]["systemMessage"], "Look at x");
        assert_eq!(Agy.reply(&event(3).unwrap(), &["x".into()]).as_deref(), Some("{}"));
        assert_eq!(Agy.reply(&prompt, &[]).as_deref(), Some("{}"));
    }

    #[test]
    fn titles_the_terminal_and_tells_when_it_waits_for_a_prompt() {
        let idle = Agy.title(&raw(9)).unwrap();
        assert_eq!(idle, "File Creation · agy");
        assert!(super::super::Launcher::waits_for_prompt(&Agy, &idle));
        let asking = Agy.title(&raw(8)).unwrap();
        assert_eq!(asking, "? p · agy");
        assert!(!super::super::Launcher::waits_for_prompt(&Agy, &asking));
        assert!(!super::super::Launcher::waits_for_prompt(&Agy, &Agy.title(&raw(10)).unwrap()));
    }

    #[test]
    fn hears_the_allowance_and_the_context_from_the_title_command() {
        let usage = super::super::Allowance::from_status_line(&Agy, &raw(9)).unwrap();
        assert_eq!(usage.limits.len(), 1);
        assert_eq!((usage.limits[0].minutes, usage.limits[0].used, usage.limits[0].group.as_deref()), (crate::usage::WEEK, 25.0, Some("gemini")));
        let (id, context) = super::super::Allowance::context_from_status_line(&Agy, &raw(9)).unwrap();
        assert_eq!((id.as_str(), context), ("da7b", Context { used: 11404, window: Some(1048576) }));
        // A bucket of unknown length is left out
        assert!(usage_from(&json!({ "gemini-pro": { "remaining_fraction": 0.5, "reset_time": "2026-12-21T19:21:31Z" } }), "/h".into()).is_none());
    }

    #[test]
    fn its_account_is_not_named_after_the_gemini_folder() {
        assert_eq!(Agy.account_name(Path::new("/h/.gemini")).as_deref(), Some("Antigravity"));
    }

    #[test]
    fn starts_continues_and_reports() {
        use super::super::Launcher;
        assert_eq!(Agy.launch(&Launch { id: "x", ..Default::default() }).argv, ["agy", "--remote-control"]);
        // A new conversation with its first prompt: without (agy would move to another conversation)
        assert_eq!(Agy.launch(&Launch { id: "x", prompt: Some("go"), ..Default::default() }).argv, ["agy", "-i", "go"]);
        let again = Agy.launch(&Launch { id: "da7b", resume: true, model: Some("m"), prompt: Some("go on"), ..Default::default() });
        assert_eq!((again.argv.join(" "), again.keeps_id), ("agy --remote-control --conversation da7b --model m -i go on".to_string(), true));
        let report = Agy.launch(&Launch { report: true, prompt: Some("Review it"), ..Default::default() });
        assert_eq!((report.argv.join(" "), report.keeps_id), ("agy --mode plan -p Review it".to_string(), false));
    }

    #[test]
    fn finds_the_remote_link_in_its_log() {
        // As agy 1.5.32 logs it (probe 2026-12-16), shortened
        let log = "I1216 17:29:51.536355     241 server.go:9734] Remote control enabled, starting connection\n\
            I1216 17:29:51.536458     518 remote_control_v2.go:2445] [remote-control-2e3c38bd-f88c-v2] Starting V2 remote control connection to: https://jetski-webchannel.googleapis.com:443\n\
            I1216 17:29:51.643402     518 remote_control_v2.go:2654] [remote-control-2e3c38bd-f88c-v2] Connection status: Connected\n";
        assert_eq!(remote_in(log, Some("4286-49f1")).as_deref(), Some("https://antigravity.google.com/r/2e3c38bd-f88c-v2?p=c%2F4286-49f1"));
        assert_eq!(remote_in(log, None).as_deref(), Some("https://antigravity.google.com/r/2e3c38bd-f88c-v2"));
        // Down again, or never on
        let down = format!("{log}I1216 18:00:00.000000     518 remote_control_v2.go:2654] [remote-control-2e3c38bd-f88c-v2] Connection status: Disconnected\n");
        assert_eq!(remote_in(&down, None), None);
        // agy shut down (as logged 2026-12-16): the instance is deleted
        let ended = format!("{log}I1216 17:50:51.828197    1140 server.go:10282] Remote control disabled, stopping connection\n\
            I1216 17:50:51.858120     601 remote_control_v2.go:2809] [remote-control-2e3c38bd-f88c-v2] Connection ended. Retrying immediately...\n\
            I1216 17:50:53.909276     601 server.go:10024] [RemoteControl] Deleted session instance 2e3c38bd-f88c-v2\n");
        assert_eq!(remote_in(&ended, None), None);
        // Connected again after a dropped connection
        let back = format!("{ended}I1216 17:51:00.000000     601 remote_control_v2.go:2654] [remote-control-2e3c38bd-f88c-v2] Connection status: Connected\n");
        assert!(remote_in(&back, None).is_some());
        // The conversation the process created, for the link without one named
        let created = "I1216 18:03:53.418689     275 server.go:1502] Created conversation 07a9f6dd-1dcc (backend=BACKEND_TYPE_UNSPECIFIED)\n\
            I1216 18:03:53.420835     275 conversation_manager.go:1950] Streaming conversation 07a9f6dd-1dcc\n";
        assert_eq!(created_in(&format!("{created}{log}")).as_deref(), Some("07a9f6dd-1dcc"));
        assert_eq!(created_in(log), None);
        assert_eq!(remote_in("I1216 server.go] Remote control is not enabled", None), None);
    }

    #[test]
    fn reads_a_transcript() {
        let log = [
            r#"{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-16T15:54:26Z","content":"<USER_REQUEST>\nFix the test\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: x\n</ADDITIONAL_METADATA>"}"#,
            r#"{"step_index":1,"source":"SYSTEM_SDK","type":"SYSTEM_MESSAGE","status":"DONE","created_at":"2026-12-16T15:54:26Z","content":"rules"}"#,
            r#"{"step_index":2,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-16T15:54:30Z","model":"gemini-4-hydrogen-high","input_tokens":10000,"cache_read_tokens":500,"output_tokens":126,"tool_calls":[{"name":"write_file","args":{"Path":"/p/a.rs","Content":"x"}}]}"#,
            r#"{"step_index":3,"source":"MODEL","type":"PLANNER_RESPONSE","status":"DONE","created_at":"2026-12-16T15:54:40Z","model":"gemini-4-hydrogen-high","content":"Fixed."}"#,
            r#"{"step_index":4,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2026-12-16T15:55:00Z","content":"<USER_REQUEST>\nWrite an essay\n</USER_REQUEST>"}"#,
            r#"{"step_index":5,"source":"MODEL","type":"PLANNER_RESPONSE","status":"CANCELED","created_at":"2026-12-16T15:55:01Z","model":"gemini-4-hydrogen-high"}"#,
        ]
        .join("\n");
        let done = parse(&log.lines().take(4).collect::<Vec<_>>().join("\n"));
        assert_eq!((done.title.as_deref(), done.prompt.as_deref(), done.report.as_deref()), (Some("Fix the test"), Some("Fix the test"), Some("Fixed.")));
        assert_eq!(done.model.as_deref(), Some("gemini-4-hydrogen-high"));
        assert_eq!(done.writes.iter().map(|(p, _)| p.display().to_string()).collect::<Vec<_>>(), ["/p/a.rs"]);
        let seen = parse(&log);
        assert_eq!((seen.prompt.as_deref(), seen.report), (Some("Write an essay"), None));
        // Cut short: the latest answer was canceled
        let dir = std::env::temp_dir().join(format!("codedeck-agy-{}", std::process::id()));
        let path = dir.join("brain/da7b/.system_generated/logs/transcript_full.jsonl");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(&path, &log).unwrap();
        assert!(Agy.cut_short(&path, iso_ms("2026-12-16T15:55:00Z").unwrap()));
        assert_eq!(Agy.prompts(&path).iter().map(|(_, p)| p.as_str()).collect::<Vec<_>>(), ["Fix the test", "Write an essay"]);
        assert_eq!(id_of_log(&path).as_deref(), Some("da7b"));
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn sets_its_title_command_and_gives_the_users_back() {
        let ours = |then: Option<&str>| match then {
            Some(t) => format!("/opt/codedeck hook --harness agy --title --then {}", crate::hook::quote(t)),
            None => "/opt/codedeck hook --harness agy --title".to_string(),
        };
        // None before: ours, and taken off, none again
        let mut settings = json!({ "trustedWorkspaces": ["/p"] });
        assert!(with_title(&mut settings, true, &ours).unwrap());
        assert_eq!(settings["title"]["command"], "/opt/codedeck hook --harness agy --title");
        assert!(!with_title(&mut settings, true, &ours).unwrap());
        assert!(with_title(&mut settings, false, &ours).unwrap());
        assert_eq!(settings, json!({ "trustedWorkspaces": ["/p"] }));
        // The user's own keeps running behind ours, and comes back as it was
        let mut settings = json!({ "title": { "type": "command", "command": "~/it's.sh", "enabled": true } });
        with_title(&mut settings, true, &ours).unwrap();
        assert_eq!(chained(settings["title"]["command"].as_str().unwrap()).as_deref(), Some("~/it's.sh"));
        assert_eq!(settings["title"]["enabled"], true);
        with_title(&mut settings, false, &ours).unwrap();
        assert_eq!(settings, json!({ "title": { "type": "command", "command": "~/it's.sh", "enabled": true } }));
        assert_eq!(program_of("'/a b/codedeck' hook --harness agy --title --then 'x'"), PathBuf::from("/a b/codedeck"));
    }

    #[test]
    fn its_hooks_are_one_named_entry() {
        let entry = entry_for("/opt/codedeck hook --harness agy");
        assert_eq!(commands_of(&entry).len(), EVENTS.len());
        assert!(commands_of(&entry).iter().all(|c| is_ours(c)));
        assert_eq!(entry["PreToolUse"][0]["matcher"], "*");
        assert_eq!(entry["Stop"][0]["timeout"], SHORT_TIMEOUT);
        assert_eq!(request("plain").as_deref(), Some("plain"));
    }

    #[test]
    fn parses_quota_from_agy_usage_json() {
        let raw = json!({
            "command": {
                "name": "usage",
                "data": {
                    "groups": [
                        {
                            "name": "Gemini Models",
                            "buckets": [
                                { "id": "gemini-weekly", "window": "weekly", "remaining_fraction": 0.96, "reset_time": "2026-12-27T19:30:52Z" },
                                { "id": "gemini-5h", "window": "5h", "remaining_fraction": 0.85, "reset_time": "2026-12-21T00:30:52Z" }
                            ]
                        },
                        {
                            "name": "Claude and GPT models",
                            "description": "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
                            "buckets": [
                                { "id": "3p-weekly", "window": "weekly", "remaining_fraction": 1.0 },
                                { "id": "3p-5h", "window": "5h", "remaining_fraction": 1.0 },
                                { "id": "3p-daily", "window": "daily", "disabled": true, "remaining_fraction": 0.0 }
                            ]
                        }
                    ]
                }
            }
        });
        let usage = usage_from_cli(&raw, "/home/u/.gemini".into()).expect("usage parsed");
        // Every group keeps its own limits: Gemini's figures do not hide the others', nor the other way round
        let of = |g: &str| usage.limits.iter().filter(|w| w.group.as_deref() == Some(g)).map(|w| (w.minutes, (w.used * 100.0).round() / 100.0, w.resets_at > 0)).collect::<Vec<_>>();
        assert_eq!(of("gemini"), [(crate::usage::FIVE_HOURS, 15.0, true), (crate::usage::WEEK, 4.0, true)]);
        // Nothing used yet: no reset time, kept at 0 so that the group shows
        assert_eq!(of("3p"), [(crate::usage::FIVE_HOURS, 0.0, false), (crate::usage::WEEK, 0.0, false)]);
        assert_eq!(usage.groups.iter().map(|g| (g.id.as_str(), g.name.as_str())).collect::<Vec<_>>(), [("gemini", "Gemini Models"), ("3p", "Claude and GPT models")]);
        assert_eq!(usage.groups[1].models, ["Claude Opus 5.5", "Claude Sonnet 5.5"]);
        assert!(usage.groups[0].models.is_empty(), "no description, no models");
    }
}
