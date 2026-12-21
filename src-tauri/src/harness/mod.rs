//! The seam between CodeDeck and the coding tools it watches. The core (bridge, trail, snapshots,
//! handovers, interface) knows no tool: it sees neutral [`Event`]s coming in and asks a
//! [`Harness`] for everything it does on its own. Each tool is one adapter in this folder,
//! compiled in; nothing outside an adapter names a tool, its files or its message fields.

mod acp;
mod agy;
mod claude;
mod claude_talk;
mod codex;
mod common;
pub mod conversation;
#[cfg(test)]
pub mod fake;

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use serde_json::Value;

pub use conversation::Conversation;

/// One coding tool, as far as CodeDeck needs it.
pub trait Harness: Send + Sync {
    /// Stable name for the wire and for `codedeck hook --harness <id>`.
    fn id(&self) -> &'static str;
    /// The tool's name in texts, e.g. "Connecting adds hooks to …".
    fn name(&self) -> &'static str;
    /// Its name where space is short: buttons, the status bar.
    fn short_name(&self) -> &'static str;
    /// Its signs among the icons for project and account marks, the first the main one: each the
    /// inside of a 24×24 SVG drawn with round strokes of width 2, like a Lucide icon. CodeDeck's own
    /// drawing in the spirit of the tool, never the vendor's logo (user, 2026-11-30).
    fn icons(&self) -> &'static [&'static str] {
        &[]
    }
    /// The tool's web page, linked from its name in the welcome.
    fn homepage(&self) -> Option<&'static str> {
        None
    }
    /// Where the tool is installed on this computer; `None`: not found (the welcome says so).
    fn installed(&self) -> Option<String> {
        None
    }
    /// What it can do as far as only the adapter knows it: how it reports and what it takes. What its
    /// optional parts give (starting, the desktop app, the background, the usage) need not be set
    /// here: [`Self::capabilities`] works it out from the parts it has.
    fn declared(&self) -> Capabilities;
    /// What it can do: the declared abilities, and those of its parts. A tool without a part cannot
    /// do what it is for, whatever it declares.
    fn capabilities(&self) -> Capabilities {
        let desktop = self.desktop();
        Capabilities {
            launch: self.launcher().is_some(),
            background: self.background().is_some(),
            desktop: desktop.is_some(),
            desktop_profiles: desktop.is_some_and(|d| d.new_profile("probe").is_some()),
            usage: self.allowance().is_some(),
            converse: self.conversation().is_some(),
            interject: self.conversation().is_some_and(|c| c.interjects() != conversation::Interject::None),
            ..self.declared()
        }
    }

    /* Optional parts: what a tool has beyond reporting. `None`: it has nothing of the kind. */

    /// Starting and continuing its sessions (in tmux), and seeing which run.
    fn launcher(&self) -> Option<&dyn Launcher> {
        None
    }
    /// Its desktop app: showing a session there, and its profiles per account.
    fn desktop(&self) -> Option<&dyn Desktop> {
        None
    }
    /// Sessions it keeps running in the background, without a terminal.
    fn background(&self) -> Option<&dyn BackgroundJobs> {
        None
    }
    /// How much of an account's allowance is used, as it tells it.
    fn allowance(&self) -> Option<&dyn Allowance> {
        None
    }
    /// Leading a session from CodeDeck over the tool's interface for programs (docs/GESPRAECH.md).
    fn conversation(&self) -> Option<&dyn Conversation> {
        None
    }

    /* What every tool has: how it is connected, what it reports, its logs and files. */

    /// Whether the tool reports to CodeDeck, per account.
    fn connections(&self) -> Vec<Connection>;
    /// The name of an account the user has not named; `None`: its folder's name without the dot
    /// (`~/.claude-private` is "claude-private"). For a tool whose folder is named after another
    /// one (agy keeps its accounts in `~/.gemini`, the folder of the Gemini CLI).
    fn account_name(&self, _dir: &Path) -> Option<String> {
        None
    }
    /// Where in the tool the user approves new hooks, for a tool that runs a hook only once the
    /// user trusted it (e.g. a command typed there); `None`: hooks run as soon as they are set.
    fn hook_review(&self) -> Option<&'static str> {
        None
    }
    /// What connecting changes besides the hooks, in a sentence for the settings (English, the key
    /// of its translation); `None`: nothing.
    fn connect_also(&self) -> Option<&'static str> {
        None
    }
    /// Makes the tool of one account report to CodeDeck, or stops that.
    fn connect(&self, account: &str, on: bool) -> Result<(), String>;
    /// At start: connections this installation made earlier but that point to a program that is
    /// gone or was renamed are moved to the running one. Returns the accounts that changed.
    fn follow_program(&self) -> Vec<String> {
        Vec::new()
    }
    /// A raw message of the tool as a neutral event; `None` for what CodeDeck does not use.
    fn translate(&self, raw: &Value) -> Option<Event>;
    /// What `codedeck hook` prints for the tool after the windows answered: how text handed
    /// over (with a prompt) or the start rules (with the start of a session) reach the session.
    fn reply(&self, event: &Event, handed: &[String]) -> Option<String>;
    /// What `codedeck hook` prints when CodeDeck has nothing to say to a message, for a tool that
    /// reads every hook's output (e.g. as JSON); `None`: nothing at all.
    fn quiet_reply(&self) -> Option<&'static str> {
        None
    }
    /// For a tool that runs a command of CodeDeck's as its terminal's title command
    /// (`codedeck hook --title`): the title, from what the tool told that command; `None`: no title.
    fn title(&self, _raw: &Value) -> Option<String> {
        None
    }
    /// Whether the tool reports the end of a session. One that does not leaves it to its process:
    /// gone, the session is over (`place::alive`).
    #[cfg(test)]
    fn says_when_it_ends(&self) -> bool {
        true
    }
    /// Sessions of the last day in or around the project, from the tool's logs.
    fn past_sessions(&self, project: &Path) -> Vec<SessionInfo>;
    /// What one log says about its session.
    fn read_log(&self, log: &Path) -> Option<SessionInfo>;
    /// The user's prompts in one log, oldest first, each with its time (Unix milliseconds) and
    /// word for word: what a session was asked to do, e.g. for its reviewer. Empty where the log
    /// does not keep them.
    fn prompts(&self, _log: &Path) -> Vec<(u64, String)> {
        Vec::new()
    }
    /// The user stopped the running turn after `since` (Unix milliseconds). A tool does not say
    /// so with an event, but its log may: without this a session stays "working" or "waiting"
    /// until the next prompt.
    fn cut_short(&self, _log: &Path, _since: u64) -> bool {
        false
    }
    /// When the account's limit cut off the turn the log ends with (Unix milliseconds); `None` when the log
    /// ends otherwise, e.g. with a prompt after it. Its work is not done: "finished" would be wrong.
    fn cut_by_limit(&self, _log: &Path) -> Option<u64> {
        None
    }
    /// The tool's own files (memory, settings, its logs): written outside the project, they are
    /// no finding.
    fn is_own_file(&self, _path: &Path) -> bool {
        false
    }
    /// The files the tool reads as standing instructions (U8.2, "guide files" of the role
    /// `instructions`): a name counts in every folder of the project, a path with `/` only there.
    fn instruction_files(&self) -> &'static [&'static str] {
        &[]
    }
    /// Hosts of the tool's maker where sessions publish pages; a link there at the end of a turn
    /// is kept as a published page.
    fn page_hosts(&self) -> &'static [&'static str] {
        &[]
    }
    /// What a configuration folder of this tool is (step 3.2): in use (it has sessions), not used yet,
    /// or what looks like a backup copy of one, which may be deleted after asking.
    fn account_kind(&self, _dir: &Path) -> AccountKind {
        AccountKind::Used
    }
    /// A link that reaches the session from another device or the browser, read from the
    /// environment its hooks run in (`var` looks a variable up) or from what its process (`pid`, the
    /// tool's) shows; `None` while there is none.
    fn remote_link(&self, _var: &dyn Fn(&str) -> Option<String>, _pid: Option<u32>) -> Option<String> {
        None
    }
    /// The folder the session was started in, read like [`Self::remote_link`]. Unlike an event's
    /// `cwd` it does not follow a `cd`; `None`: the tool does not tell.
    fn start_folder(&self, _var: &dyn Fn(&str) -> Option<String>) -> Option<String> {
        None
    }
    /// Whether the process a hook runs under is the session's own, judged by its command line. A
    /// tool that runs its sessions in a shared server runs the hooks there: that process outlives
    /// the session, and its environment and terminal are not the session's.
    fn own_process(&self, _cmdline: &[String]) -> bool {
        true
    }
    /// Where a session runs, for a tool whose hooks do not run in the session's process (see
    /// [`Self::own_process`]): found another way, e.g. in what the tool shows in its terminal.
    /// `None`: not found, the place known before stays.
    fn locate(&self, _session: &str) -> Option<Place> {
        None
    }
    /// Raw messages as the tool sends them, one or more per kind of event it reports: the
    /// conformance test checks that [`Self::translate`] makes each into an event.
    #[cfg(test)]
    fn samples(&self) -> Vec<Value> {
        Vec::new()
    }
}

/// Starting sessions of a tool (docs/SITZUNGEN.md B2), see [`Harness::launcher`].
pub trait Launcher: Send + Sync {
    /// How to start a session: the command and the environment it needs.
    fn launch(&self, launch: &Launch) -> Launched;
    /// The sessions of the project whose process runs right now, with where it runs, as far as the
    /// tool keeps a record of it. A log alone cannot tell a quiet running session from one whose
    /// window was closed; after a restart of CodeDeck this can, before the session says anything.
    fn running(&self, _project: &Path) -> Vec<(String, Place)> {
        Vec::new()
    }
    /// For a tool that reports only with the first prompt: whether the title of the terminal it
    /// runs in shows it started and waits for that prompt (not for an answer to a question).
    fn waits_for_prompt(&self, _title: &str) -> bool {
        false
    }
}

/// A tool's desktop app, see [`Harness::desktop`].
pub trait Desktop: Send + Sync {
    /// The command that shows a session in the app, from its remote link (see
    /// [`Harness::remote_link`]); `profile` is the app's data folder for the session's account, if the
    /// user set one. `None`: this link is none the app opens.
    fn command(&self, remote: &str, profile: Option<&str>) -> Option<Vec<String>>;
    /// The app's data folders found on this computer, for choosing the one an account belongs to.
    fn profiles(&self) -> Vec<String> {
        Vec::new()
    }
    /// A new profile for an account called `name`: the folder it will use and the command that
    /// starts the app with it. The app creates the folder on its first start, so the user signs in
    /// there. `None`: the app has no profiles.
    fn new_profile(&self, _name: &str) -> Option<(String, Vec<String>)> {
        None
    }
}

/// Sessions a tool runs in the background, hosted by itself without a terminal, see
/// [`Harness::background`].
pub trait BackgroundJobs: Send + Sync {
    /// The handle of a session running in the background, read from the environment its hooks run
    /// in (`var` looks a variable up); `None` for a session in a terminal.
    fn job(&self, var: &dyn Fn(&str) -> Option<String>) -> Option<String>;
    /// The project's sessions the tool keeps in the background, running or not.
    fn parked(&self, project: &Path) -> Vec<Parked>;
    /// How to open a session that runs in the background in a terminal, from its handle.
    fn attach(&self, job: &str, account: Option<&str>) -> Launched;
}

/// How a tool tells the usage of an account, see [`Harness::allowance`]: to a status line CodeDeck
/// sits on ([`Self::from_status_line`], set up with [`Self::connect_status_line`]), or in what its
/// hooks can read ([`Self::with_event`]).
pub trait Allowance: Send + Sync {
    fn source(&self) -> UsageFrom;
    /// What the tool states about the account's allowance, from the raw message its status line
    /// gets; `None` when it states nothing (no figures yet, an account without limits).
    fn from_status_line(&self, _raw: &Value) -> Option<crate::usage::Usage> {
        None
    }
    /// Puts CodeDeck on the tool's status line of one account, or takes it off again. A status line
    /// the user has stays in use, and comes back untouched when it is taken off.
    fn connect_status_line(&self, _account: &str, _on: bool) -> Result<(), String> {
        Err("this tool has no status line for CodeDeck".to_string())
    }
    /// What the tool states at the time of one of its events, for a tool that tells it in its log;
    /// `None` when there is nothing new.
    fn with_event(&self, _event: &Event) -> Option<crate::usage::Usage> {
        None
    }
    /// How full one session's context is, from the raw message its status line gets: the session's
    /// id and its context; `None` when the message does not say (docs/ARBEITSMODI.md 8.2).
    fn context_from_status_line(&self, _raw: &Value) -> Option<(String, Context)> {
        None
    }
    /// Queries the account's allowance directly from the tool (e.g. `agy usage --json`), for tools
    /// whose in-deck conversation interface does not emit rate-limit events on its own.
    fn poll(&self, _account: Option<&str>) -> Option<crate::usage::Usage> {
        None
    }
}

/// How full a session's context is, as its tool last said (docs/ARBEITSMODI.md 4.2 and 8.2).
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Context {
    /// Tokens in the context with the latest answer
    pub used: u64,
    /// The size of its model's context window, where the tool says it; `None`: not known, and then
    /// no share is shown (never a guessed one)
    pub window: Option<u64>,
}

/// What a tool, or one of its sessions, lets CodeDeck do. The interface offers only what is here.
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    /// It reports each step as it happens, so working / waiting / done is known
    pub live_status: bool,
    /// It reports before it writes, so a snapshot can be taken first
    pub before_write: bool,
    /// Text can be given to a session when it starts
    pub start_rules: bool,
    /// Its logs tell of sessions CodeDeck did not hear from
    pub past_sessions: bool,
    /// It tells how much of the account's allowance is used
    pub usage: bool,
    /// Its desktop app keeps separate profiles, one can be started and made (see
    /// [`Harness::new_desktop_profile`]); without this CodeDeck does not offer profiles at all
    pub desktop_profiles: bool,
    /// CodeDeck can start and continue its sessions (in tmux). Follows from [`Harness::launch`]
    pub launch: bool,
    /// Sessions it keeps in the background can be joined in a terminal. Follows from
    /// [`Harness::attach`]
    pub background: bool,
    /// A session reachable remotely can be shown in its desktop app ([`Harness::desktop_command`])
    pub desktop: bool,
    /// A session can be started so that it only reads ([`Launch::read_only`])
    pub read_only: bool,
    /// A session can run as a report: without anyone at it, only reading, to its end, with its
    /// answer as its last message ([`Launch::report`]; the second opinion "as a report")
    pub report: bool,
    /// A session can be led from CodeDeck: prompts, answers and its questions in the deck, without
    /// its terminal. Follows from [`Harness::conversation`]
    pub converse: bool,
    /// While a turn of a session led from CodeDeck runs, a message can go into that turn, read at
    /// its next step, rather than wait for its end. Follows from [`Conversation::interjects`]
    pub interject: bool,
}

impl Capabilities {
    /// For a session known from its log only (e.g. one whose tool sent no event): whatever
    /// needs the session to report is not possible with it.
    pub fn from_log_only(self) -> Self {
        Self { live_status: false, before_write: false, start_rules: false, ..self }
    }
}

/// What happened in a session.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum EventKind {
    SessionStarted,
    PromptSubmitted,
    /// About to change files: `file` if it is one file, else anything in the project
    BeforeWrite,
    AfterWrite,
    /// For an answer or a permission; `message` says which
    Waiting,
    TurnDone,
    SessionEnded,
}

/// One event as `codedeck hook` sends it to the windows: only what CodeDeck uses, no file
/// contents, no tool output.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Event {
    /// [`Harness::id`] of the tool it comes from
    pub harness: String,
    pub session: String,
    pub kind: EventKind,
    pub cwd: Option<String>,
    /// The folder the session was started in, where its hooks tell. The adapter leaves it empty,
    /// the transport fills it in, see [`Harness::start_folder`]
    #[serde(default)]
    pub home: Option<String>,
    /// The file written, absolute
    pub file: Option<String>,
    /// What writes, in the tool's own words; shown with the snapshot, never interpreted
    pub tool: Option<String>,
    /// What the tool is about to do, in its own words (a shell command), shortened: shown while
    /// the session asks for permission to do it, never interpreted
    #[serde(default)]
    pub detail: Option<String>,
    pub prompt: Option<String>,
    pub message: Option<String>,
    /// With the end of a turn: what the assistant said last, kept with the turn
    #[serde(default)]
    pub report: Option<String>,
    /// The tool's log of the session
    pub log: Option<String>,
    /// Before a shell command: files it names as its output, absolute; a guess from its text,
    /// for files left outside the project
    #[serde(default)]
    pub writes: Vec<String>,
    /// With the start of a session: it goes on from before and still knows what it was told,
    /// so it needs no start rules again
    #[serde(default)]
    pub resumed: bool,
    /// With the end of a turn, when the tool says it: what still runs in the background (a shell,
    /// a helper, a monitor); empty if nothing does. The turn is over, but the session may start the
    /// next one by itself when one of them ends
    #[serde(default)]
    pub background: Option<Vec<Background>>,
    /// With a prompt the tool made itself: the background task whose end it announces
    #[serde(default)]
    pub task_ended: Option<String>,
    /// The tool's account the session runs in (for Claude Code its configuration folder), where
    /// the tool tells
    #[serde(default)]
    pub account: Option<String>,
    /// The model the session runs with, where a hook names it (e.g. `SessionStart`)
    #[serde(default)]
    pub model: Option<String>,
    /// Where the session runs, as `codedeck hook` saw it from inside the tool's process tree; every
    /// message brings all of it. The adapter leaves it empty, the transport fills it in
    #[serde(default)]
    pub place: Option<Place>,
}

/// What a configuration folder is, see [`Harness::account_kind`].
#[derive(Serialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum AccountKind {
    Used,
    Unused,
    Backup,
}

/// A session CodeDeck starts.
#[derive(Default, Clone, Copy)]
pub struct Launch<'a> {
    /// The session's id, chosen by CodeDeck (a UUID), or the one of the conversation to continue.
    /// A tool may choose the id of a new session itself (see [`Launched::keeps_id`]): this one is then
    /// only in the session's environment (`CODEDECK_SESSION`, [`Place::launched`]), and CodeDeck
    /// knows the session by it until it reports under its own
    pub id: &'a str,
    /// Continue the conversation `id` instead of starting a new one under that id
    pub resume: bool,
    /// The name it shows under, also in the tool's other surfaces
    pub name: &'a str,
    /// The tool's account (for Claude Code its configuration folder); `None`: the default
    pub account: Option<&'a str>,
    /// Only reading: it may look, not write (a reviewer). Only asked of a tool that can
    /// ([`Capabilities::read_only`])
    pub read_only: bool,
    /// The model, as the tool names it; `None`: the account's own choice
    pub model: Option<&'a str>,
    /// The first prompt: the session begins working at once
    pub prompt: Option<&'a str>,
    /// Continuing a conversation led from CodeDeck whose tool chose its id itself: that id, as the
    /// tool told it ([`conversation::Told::Bound`]); `id` stays CodeDeck's
    pub own_id: Option<&'a str>,
    /// As a report ([`Capabilities::report`]): it works through the first prompt only reading, asks
    /// nobody and ends; its answer is its last message. Only asked of a tool that can, with a prompt
    pub report: bool,
}

/// What starts it: the program and its arguments, and environment variables to set.
pub struct Launched {
    pub argv: Vec<String>,
    pub env: Vec<(String, String)>,
    /// The session reports under the id it was given ([`Launch::id`]); `false`: the tool chooses one
    /// for a new session itself
    pub keeps_id: bool,
}

/// Where a session runs: what is needed to find it, to tell whether it is still alive, and to reach
/// it from elsewhere. Only observed, never acted on here.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
pub struct Place {
    /// The tool's process
    pub pid: Option<u32>,
    /// When that process started, in clock ticks since boot: a later process with the same id is
    /// not it
    pub since: Option<u64>,
    pub tmux: Option<Tmux>,
    /// The id CodeDeck gave the session when it started it itself; `None` for any other start
    pub launched: Option<String>,
    /// A link that reaches the session from another device or the browser, while it is reachable
    /// there; `None` when the tool offers none or the connection is down
    pub remote: Option<String>,
    /// It runs in the background, hosted by the tool itself without a terminal: the handle to join
    /// it with (see [`Harness::attach`]); `None` for a session in a terminal
    #[serde(default)]
    pub background: Option<String>,
}

/// A session the tool keeps in the background (see [`Place::background`]), as the tool records
/// it: also one whose process is gone, e.g. after the machine was shut down.
#[derive(Clone, Debug, PartialEq, Default)]
pub struct Parked {
    pub id: String,
    /// The handle to join it with
    pub job: String,
    /// It waits for the answer to this question
    pub question: Option<String>,
    /// The session it was split off from when that one was sent to the background
    pub continues: Option<String>,
}

/// The tmux pane a session runs in.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Tmux {
    /// Stable for the life of the pane, e.g. `%3`
    pub pane: String,
    /// The tmux session's name; asked only now and then, see [`crate::place::here`]
    pub session: Option<String>,
}

/// Something that goes on after the turn that started it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Background {
    pub id: String,
    /// In the tool's words: `shell`, `subagent`, `monitor`, …
    pub kind: String,
    /// What it is, shortened
    pub text: String,
}

/// What a log tells about its session.
#[derive(Debug, Default, PartialEq)]
pub struct SessionInfo {
    pub id: String,
    pub cwd: Option<PathBuf>,
    /// Unix milliseconds of the latest entry
    pub last: u64,
    pub title: Option<String>,
    /// As it is shown
    pub model: Option<String>,
    /// The account whose folder holds the log: known for a session that never reported, too
    pub account: Option<String>,
    /// How full its context was with its latest answer
    pub context: Option<Context>,
    pub prompt: Option<String>,
    /// Absolute paths the session wrote, with the time, oldest first
    pub writes: Vec<(PathBuf, u64)>,
    /// What the assistant said last since the latest prompt
    pub report: Option<String>,
    /// The link that reaches it from elsewhere, as the log noted it when Remote Control connected:
    /// known before the first prompt, unlike the hooks' (they say nothing until then)
    pub remote: Option<String>,
}

/// Whether one account's tool reports to CodeDeck.
#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Connection {
    pub harness: &'static str,
    /// The account's configuration directory
    pub dir: String,
    /// The file the connection is written into
    pub settings: String,
    pub installed: bool,
    /// It reports to another CodeDeck than this one (e.g. a development build)
    pub other: Option<String>,
    /// What the tool runs to report, for this CodeDeck
    pub command: String,
    /// CodeDeck hears the account's usage (see `usage_from`)
    pub usage: bool,
    /// How the usage reaches CodeDeck
    pub usage_from: UsageFrom,
    /// With `UsageFrom::StatusLine`: the status line of the user's that stays in use alongside;
    /// `None`: there is none
    pub usage_keeps: Option<String>,
    /// For a tool that runs new hooks only once the user approved them ([`Harness::hook_review`]):
    /// how many of CodeDeck's hooks are approved; `None` for one that needs no approval
    pub review: Option<Review>,
}

/// How many of CodeDeck's hooks the user approved in the tool.
#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
pub struct Review {
    pub approved: usize,
    pub of: usize,
}

/// How a tool tells CodeDeck the usage of an account.
#[derive(Serialize, Debug, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum UsageFrom {
    /// CodeDeck sits on the tool's status line, set up on its own ([`Harness::connect_usage`])
    StatusLine,
    /// It comes with the hooks: connecting sets it up, and it is not taken off alone
    Hooks,
    /// The tool does not tell it
    #[allow(dead_code)] // no adapter of this kind yet
    None,
}

/// A tool as the interface needs it.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct HarnessInfo {
    pub id: &'static str,
    pub name: &'static str,
    pub short_name: &'static str,
    pub capabilities: Capabilities,
    /// See [`Harness::hook_review`]
    pub hook_review: Option<&'static str>,
    /// See [`Harness::connect_also`]
    pub connect_also: Option<&'static str>,
    /// See [`Harness::icons`]
    pub icons: &'static [&'static str],
}

impl HarnessInfo {
    pub fn of(harness: &dyn Harness) -> Self {
        Self { id: harness.id(), name: harness.name(), short_name: harness.short_name(), capabilities: harness.capabilities(), hook_review: harness.hook_review(), connect_also: harness.connect_also(), icons: harness.icons() }
    }
}

/// Every tool CodeDeck supports; the first is the one it expects by default.
pub fn all() -> &'static [&'static dyn Harness] {
    &[&claude::Claude, &codex::Codex, &agy::Agy]
}

/// The tool of that id; without one, the default.
pub fn by_id(id: Option<&str>) -> Option<&'static dyn Harness> {
    match id {
        None => all().first().copied(),
        Some(id) => all().iter().copied().find(|h| h.id() == id),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Every adapter, the test one included: what the interface is told must match what the
    /// adapter does (docs/SITZUNGEN-PRUEFUNG.md K7).
    fn adapters() -> Vec<&'static dyn Harness> {
        all().iter().copied().chain([&fake::Fake as &'static dyn Harness]).collect()
    }

    #[test]
    fn capabilities_match_what_the_adapter_does() {
        for h in adapters() {
            let c = h.capabilities();
            assert_eq!(
                (c.launch, c.background, c.desktop, c.usage),
                (h.launcher().is_some(), h.background().is_some(), h.desktop().is_some(), h.allowance().is_some()),
                "{}",
                h.id()
            );
            if !c.desktop_profiles {
                assert!(h.desktop().is_none_or(|d| d.new_profile("x").is_none()), "{}: desktop profiles", h.id());
            }
            // From its log only it can still be continued: that is the tool's doing, not the session's
            let log = c.from_log_only();
            assert_eq!((log.launch, log.background, log.desktop), (c.launch, c.background, c.desktop), "{}", h.id());
        }
    }

    /// A tool that reports live must report every kind of event, and say whose session it is.
    #[test]
    fn translate_gives_every_kind_of_event() {
        use EventKind::*;
        for h in adapters() {
            let c = h.capabilities();
            let events: Vec<Event> = h.samples().iter().filter_map(|raw| h.translate(raw)).collect();
            for e in &events {
                assert_eq!(e.harness, h.id(), "{}: harness", h.id());
                assert!(!e.session.is_empty(), "{}: session", h.id());
            }
            let has = |kind: EventKind| events.iter().any(|e| e.kind == kind);
            if c.live_status {
                for kind in [SessionStarted, PromptSubmitted, Waiting, TurnDone] {
                    assert!(has(kind), "{}: no sample becomes {kind:?}", h.id());
                }
                assert_eq!(has(SessionEnded), h.says_when_it_ends(), "{}: the end of a session", h.id());
            }
            if c.before_write {
                assert!(has(BeforeWrite) && has(AfterWrite), "{}: writes", h.id());
            }
            // Something it does not use is no event, not an error
            assert!(h.translate(&serde_json::json!({ "nothing": true })).is_none(), "{}: unknown message", h.id());
        }
    }

    /// A sign goes into an `<svg>` the interface makes: only its inside, drawn, no colours of its own.
    /// A tool that can be led must tell the turn and its end, and take a prompt, a stop and the
    /// answer to what it asked; what it does not understand it leaves out.
    #[test]
    fn a_conversation_tells_what_its_samples_say() {
        use conversation::{Reply, Said, Told};
        let mut led = 0;
        // The startable test tool is the one that talks
        for h in adapters().into_iter().chain([&fake::Starter as &'static dyn Harness]) {
            let Some(talk) = h.conversation() else { continue };
            led += 1;
            assert!(h.capabilities().converse, "{}", h.id());
            assert!(!talk.command(&Launch { id: "s1", ..Default::default() }).argv.is_empty(), "{}", h.id());
            let mut memory = Value::Null;
            let _ = talk.greeting(&Launch { id: "s1", ..Default::default() }, &mut memory);
            let mut told = Vec::new();
            for (line, expected) in talk.samples() {
                let got = talk.read(line, &mut memory).told;
                assert_eq!(got, expected, "{}: {line}", h.id());
                told.extend(got);
            }
            let has = |what: fn(&Told) -> bool| told.iter().any(what);
            assert!(has(|t| matches!(t, Told::Facts { .. })), "{}: facts", h.id());
            assert!(has(|t| matches!(t, Told::Piece { .. })) && has(|t| matches!(t, Told::Text { .. })), "{}: text", h.id());
            assert!(has(|t| matches!(t, Told::TurnDone { .. })), "{}: end of a turn", h.id());
            // What every tool takes (after its handshake, so `memory` from the samples is ready)
            assert!(!talk.write(&Said::Prompt { text: "Hello".into(), images: Vec::new() }, &mut memory).send.is_empty(), "{}: prompt", h.id());
            assert!(!talk.write(&Said::Stop, &mut memory).send.is_empty(), "{}: stop", h.id());
            // An answer goes to what was asked, once; to nothing asked it says nothing
            let allow = |id: &str| Said::Answer { request: id.to_string(), reply: Reply::Allow { offer: None } };
            assert!(talk.write(&allow("never-asked"), &mut memory).send.is_empty(), "{}", h.id());
            let (line, id) = talk
                .samples()
                .into_iter()
                .find_map(|(line, told)| told.iter().find_map(|t| if let Told::Request { id, .. } = t { Some((line, id.clone())) } else { None }))
                .unwrap_or_else(|| panic!("{}: a request among the samples", h.id()));
            talk.read(line, &mut memory);
            assert!(!talk.write(&allow(&id), &mut memory).send.is_empty(), "{}: answer", h.id());
            assert!(talk.write(&allow(&id), &mut memory).send.is_empty(), "{}: answered twice", h.id());
        }
        assert!(led >= 2, "the real one and the test one");
    }

    #[test]
    fn a_sign_is_only_the_inside_of_an_svg() {
        for h in adapters() {
            for icon in h.icons() {
                assert!(icon.starts_with('<') && icon.ends_with("/>"), "{}: sign", h.id());
                for no in ["<svg", "fill=", "stroke=", "<script", "style="] {
                    assert!(!icon.contains(no), "{}: sign has {no}", h.id());
                }
            }
        }
    }

    #[test]
    fn the_test_tool_starts_nothing() {
        let c = fake::Fake.capabilities();
        assert!(!c.launch && !c.background && !c.desktop);
    }
}
