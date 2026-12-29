//! A project's side of the bridge to coding assistants. The process listens on one socket
//! ([`crate::hub`]); `codedeck hook` (see [`crate::hook`]) sends it the tools' events, already
//! translated by their adapters (see [`crate::harness`]), and the hub hands each to the bridge of
//! every project on my list, with a window or without (docs/UEBERSICHT.md). From them it knows the
//! sessions working in
//! its project, what they are doing and which files they touched, takes a snapshot before a
//! session's first write in a turn, and gives a fresh session the start rules. No tool is named
//! here: what a session can do is in its [`Capabilities`].

use crate::Locked;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::git::{Git, GitRun};
use crate::harness::{self, Capabilities, Event, EventKind, Harness, HarnessInfo, Parked, Place, SessionInfo};
use crate::findings::{self, Found, FoundView};
use crate::identity::{self, Identities, Listed};
use crate::journal::{self, Journal};
use crate::rules;
use crate::snapshot::Origin;
use crate::{Project, GIT_RAN};

/// Event sent when the sessions changed; payload [`AssistantState`].
pub const ASSISTANT_CHANGED: &str = "assistant_changed";
/// Event sent after a snapshot was taken; no payload.
pub const SNAPSHOT_TAKEN: &str = "snapshot_taken";

/// Files remembered per session.
const TOUCHED_KEPT: usize = 200;
/// Sessions remembered; the ones heard of longest ago go first.
const SESSIONS_KEPT: usize = 20;
/// A running turn kept for a window started later is given up after this long without news.
const OPEN_TURN_MS: u64 = 12 * 3_600_000;

/// Why a session needs the user.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Need {
    /// It asks something: an answer or a permission
    Asks,
    /// Its turn is over and it waits for the next prompt
    Done,
}

/// Where a session stands. Sent to the window as the words it knew before (`working`, …).
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    /// Its turn runs
    Working,
    /// For an answer or a permission
    Waiting,
    /// Its turn is over
    Idle,
    Ended,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    id: String,
    /// The tool it runs in, see [`AssistantState::harnesses`]
    harness: &'static str,
    /// What is possible with this session: its tool's, less what needs it to report as long
    /// as it is known from its log only
    capabilities: Capabilities,
    /// Where it runs now: project-relative, or absolute when outside the project. Follows a `cd`
    cwd: String,
    /// Where it was started, same form: the folder it belongs to, whatever it changes into later.
    /// From its start event; else the first folder heard of (a session found in a log)
    home: Option<String>,
    /// The tool's account it runs in (for Claude Code its configuration folder), if it told: the
    /// usage is the account's
    account: Option<String>,
    /// Index into the interface's session colours, the same wherever the session shows up
    color: u8,
    /// A letter or a few characters to tell it apart at a glance
    short: String,
    status: Status,
    /// Unix milliseconds: when CodeDeck first heard of it; the list is in this order
    started: u64,
    last: u64,
    /// The latest prompt, shortened
    prompt: Option<String>,
    prompts: u32,
    /// The title the user gave the session in CodeDeck, else the tool's, from its log
    title: Option<String>,
    /// The tool's title
    #[serde(skip)]
    log_title: Option<String>,
    /// The title is the user's
    renamed: bool,
    /// The model of its latest answer, from its log
    model: Option<String>,
    /// How full its context is: from its log after a turn, from its status line while it works
    /// (docs/ARBEITSMODI.md 4.2); `None`: not known
    context: Option<harness::Context>,
    /// The role it was started in (`reviewer`), `None` for a session without one
    role: Option<String>,
    /// What it is waiting for
    message: Option<String>,
    /// What it is doing or did last, e.g. `Write docs/api.md`
    step: Option<String>,
    /// Unix milliseconds: when its latest turn ended, as it reported; `None` while it works
    /// and for a session that never reported
    turn_done: Option<u64>,
    /// What still ran in the background when that turn ended (a build, a test run), as its tool said
    background: Vec<harness::Background>,
    /// Its turn is over only for now: when what runs in the background ends, its tool wakes it and it goes
    /// on by itself, so it does not need the user yet. Given up after [`GOES_ON_WITHIN`]
    goes_on: bool,
    /// Its account's limit cut that turn off: it is over, its work is not
    cut_off: bool,
    /// The user saw its finished turn (went into it, opened the turn, put it aside): it waits no
    /// longer, though nothing happened since. Starts over with the next turn
    seen: bool,
    /// What it said at the end of its latest turn, shortened; `None` while it works
    report: Option<String>,
    /// The session it was split off from when that one was sent to the background
    continues: Option<String>,
    /// It was sent to the background: the session that goes on with its conversation there
    moved_to: Option<String>,
    /// Where its running turn began, per repository it was about to write in; empty between turns
    turn: Vec<TurnStart>,
    /// Files it wrote, project-relative, newest first
    touched: Vec<Touch>,
    /// Where it runs, as its latest message said; `None` for a session known from its log only
    place: Option<Place>,
    /// Its process still runs; `None` when that is not known (a session known from its log only).
    /// Worked out when the state is asked for, not kept
    alive: Option<bool>,
    /// It was started in a folder above the project (one that holds it) or in a listed project below
    /// it: it may touch the project, but it is not the project's, and never waits for the user here.
    /// Worked out with the state
    foreign: bool,
    /// Whether it needs you (`Session::needs`): the one place that decides it, the interface only shows
    /// it. Worked out when the state is asked for
    needs: Option<Need>,
    /// The ways into it and what can be done to its process, here and now (`doors`, `actions`,
    /// `noDoor`); worked out when the state is asked for, see [`crate::doors::ways`]
    #[serde(flatten)]
    ways: crate::doors::Ways,
}

impl Session {
    /// Started in a folder above `root`: its home is outside the project and holds it.
    fn from_above(&self, root: &Path) -> bool {
        self.home.as_deref().is_some_and(|h| h.starts_with('/') && root != Path::new(h) && root.starts_with(h))
    }

    /// Runs in one of the listed projects below `root` (`nested`): it is that project's.
    fn from_nested(&self, root: &Path, nested: &[PathBuf]) -> bool {
        // `join` takes an absolute folder as it is
        let at = root.join(self.home.as_deref().unwrap_or(&self.cwd));
        nested.iter().any(|p| at.starts_with(p))
    }

    /// Another project's, though heard here: see [`Session::foreign`].
    fn is_foreign(&self, root: &Path, nested: &[PathBuf]) -> bool {
        self.from_above(root) || self.from_nested(root, nested)
    }

    /// It needs you: it asks, or its turn is over. Only sessions that report count: of one known from
    /// its log nothing is known but that it was there. Seen or not is the caller's to weigh.
    fn needs(&self) -> Option<Need> {
        if !self.capabilities.live_status {
            return None;
        }
        match (self.status, self.turn_done) {
            (Status::Waiting, _) => Some(Need::Asks),
            // It goes on by itself: "finished" would call the user to a session still at it (user, 2026-12-28)
            (Status::Idle, Some(_)) if self.goes_on => None,
            (Status::Idle, Some(_)) => Some(Need::Done),
            // A second opinion run as a report ends with its answer: that answer still waits for you
            (Status::Ended, Some(_)) if !self.seen && self.role.as_deref() == Some(crate::rules::REVIEWER) => Some(Need::Done),
            _ => None,
        }
    }

    /// It waits for the user in the project at `root`: it asks, or its turn is over and not seen
    /// (`Some(true)` and `Some(false)`), as `waitsForYou` in the interface. Another project's does not: it
    /// waits there, and every listed project hears its own (user, 2026-12-22: it counted twice).
    fn waits_in(&self, root: &Path, nested: &[PathBuf]) -> Option<bool> {
        if self.is_foreign(root, nested) {
            return None;
        }
        match self.needs()? {
            Need::Asks => Some(true),
            Need::Done => (!self.seen).then_some(false),
        }
    }

    /// What can be offered for it now, by tool, computer, place and who started it.
    fn ways(&self) -> crate::doors::Ways {
        let alive = self.place.as_ref().and_then(crate::place::alive);
        let facts = crate::doors::Facts { place: self.place.as_ref(), status: self.status, alive, capabilities: self.capabilities, moved: self.moved_to.is_some(), held: crate::talks::is_held(&self.id) || crate::talk::holds(&self.id), deck_last: crate::talk::in_deck_last(&self.id) };
        crate::doors::ways(&facts, crate::platform::get())
    }

}

/// The snapshot a turn began at in one repository.
#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct TurnStart {
    /// Project-relative path of the repository
    repo: String,
    hash: String,
    #[serde(skip)]
    top: PathBuf,
}

/// A running turn as kept on disk for the next window on the project: a window restarted in the
/// middle of a turn (an update, a rebuild) goes on with it instead of starting a new one, which
/// would leave a snapshot without an end.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
struct OpenTurn {
    repo: String,
    hash: String,
    top: PathBuf,
    /// Unix milliseconds: when the session was last heard of
    at: u64,
}

/// Per project root, per session.
type OpenTurns = HashMap<String, HashMap<String, Vec<OpenTurn>>>;

#[derive(Serialize, Clone)]
pub struct Touch {
    path: String,
    at: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AssistantState {
    /// The project it tells of: a window that just changed its project still holds the last one's state
    root: String,
    /// ▶ can start a session of this project here: its tool starts sessions, and tmux is there
    can_start: bool,
    /// An event arrived since this window started
    heard: bool,
    /// How much of each account's allowance is used, as the tools last stated it
    usage: Vec<crate::usage::Seen>,
    /// The tools CodeDeck supports, the default one first
    harnesses: Vec<HarnessInfo>,
    /// The project's tool: the one its sessions start with (its account's), else the one of its
    /// newest session, else the default. Names and offers in the window go by it
    harness: &'static str,
    sessions: Vec<Session>,
    /// The project's handovers, oldest first (docs/ARBEITSMODI.md 3)
    handovers: Vec<crate::handovers::Handover>,
    /// Colour, short name and title of every session remembered for the project, also those no
    /// longer listed: their snapshots stay
    identities: Vec<IdentityInfo>,
    /// The session that got the start rules last
    ruled: Option<Ruled>,
    /// Files the project's sessions left outside it, pages they published (2.2)
    found: FoundView,
}

/// A session got the start rules.
#[derive(Serialize, Clone)]
pub struct Ruled {
    session: String,
    /// Unix milliseconds
    at: u64,
}

#[derive(Serialize, Clone)]
pub struct IdentityInfo {
    id: String,
    color: u8,
    short: String,
    title: Option<String>,
    /// The user chose its colour or short name (T5): it can be reset
    styled: bool,
}

#[derive(Default)]
struct Inner {
    heard: bool,
    /// Roles of sessions CodeDeck started, by the id it gave them, until they first report
    roles: HashMap<String, Expected>,
    /// The project's handovers (docs/ARBEITSMODI.md 3), kept in CodeDeck's state folder
    handovers: Vec<crate::handovers::Handover>,
    /// The tools' logs were read once: until then, what runs here is not known yet
    loaded: bool,
    sessions: HashMap<String, Session>,
    /// Per session: the repositories (top-level paths) with a snapshot in the current turn
    turn: HashMap<String, HashSet<PathBuf>>,
    ruled: Option<Ruled>,
    /// Sessions whose log was read since their turn ended
    looked_up: HashSet<String>,
    /// The log of each session that reported one, to see whether its turn was cut short
    logs: HashMap<String, PathBuf>,
    /// Colour, short name and title per session, of the project they were read for
    identities: Identities,
    project: Option<PathBuf>,
    /// Running turns an earlier window left, for sessions not heard of yet in this one
    resumable: HashMap<String, Vec<TurnStart>>,
    /// What was last written of the running turns, to write only changes
    open_saved: Option<HashMap<String, Vec<OpenTurn>>>,
    /// Files the project's sessions left outside it, pages they published
    found: Found,
    /// Prepared prompts to go on with once a session's conversation is cleared in its terminal, by that
    /// session's id (T124): the next conversation in its process or pane starts with it
    after_clear: HashMap<String, AfterClear>,
    /// Prepared prompts written here by a session of another project, by path: what it wrote and
    /// when. Leaving a prompt for a project is no work in it, so the session does not join its list,
    /// but the prompt still says who wrote it
    handed_in: HashMap<String, (String, u64)>,
}

/// A handover waiting for `/clear` in the terminal of the session that wrote it.
#[derive(Clone)]
struct AfterClear {
    /// The prepared prompt's name, noted as started once it went on
    name: String,
    text: String,
    at: u64,
}

/// How long a handover waits for its `/clear`: longer, and the terminal more likely went on with something else.
const AFTER_CLEAR_WAITS: u64 = 2 * 60 * 60 * 1000;

/// Whether two places are the same terminal: the same process (pid and start), or the same tmux pane.
fn same_terminal(a: &Place, b: &Place) -> bool {
    let process = |p: &Place| p.pid.zip(p.since);
    let pane = |p: &Place| p.tmux.as_ref().map(|t| t.pane.clone()).filter(|p| !p.is_empty());
    (process(a).is_some() && process(a) == process(b)) || (pane(a).is_some() && pane(a) == pane(b))
}

/// How often the logs of sessions that work or wait are looked at for a stopped turn.
const CUT_SHORT_EVERY: Duration = Duration::from_secs(3);
/// How long after its end a turn is looked at for a reached limit, in milliseconds: the log may be written a little later.
const LIMIT_LOOKED_FOR: u64 = 15_000;
/// So long a finished turn that left something running is expected to go on by itself (user, 2026-12-28:
/// most do within a few minutes; a development server never ends).
const GOES_ON_WITHIN: u64 = 10 * 60_000;

/// Changes of the sessions within this time reach the windows as one.
const GATHER: Duration = Duration::from_millis(100);

pub struct Bridge {
    inner: Mutex<Inner>,
    /// One snapshot at a time: two sessions writing at once must not race on one repository
    snapshotting: Mutex<()>,
    /// The windows showing this project: its events go to each of them
    labels: Mutex<Vec<String>>,
    /// The state is on its way to the windows (`tell_state_soon`)
    telling: std::sync::atomic::AtomicBool,
    /// The project, fixed for the bridge's life, and git for it
    /// The project it hears, for good
    project: Arc<Project>,
    git: Arc<Git>,
    /// What happened in the project, kept for a week
    journal: Journal,
}

/// Adds a window to those that show a project; one that is there already stays once.
fn join(labels: &mut Vec<String>, label: &str) {
    if !labels.iter().any(|l| l == label) {
        labels.push(label.to_string());
    }
}

impl Bridge {
    /// The bridge of one project; it hears from the hub from now on, window or not.
    pub fn new(app: &AppHandle, root: &Path) -> Arc<Self> {
        let git = Arc::new(Git::new());
        // What CodeDeck keeps for the project (identities, handovers, findings, running turns), read once:
        // a bridge belongs to its project for good (D25)
        let mut inner = Inner::default();
        inner.load_kept(root);
        let project = Arc::new(Project { root: root.to_path_buf() });
        let bridge = Arc::new(Self { inner: Mutex::new(inner), snapshotting: Mutex::new(()), labels: Mutex::new(Vec::new()), telling: Default::default(), project, git, journal: Journal::default() });
        bridge.journal.write(&bridge.project.root, &journal::Line::opened(now_ms()), now_ms());
        // From now on every session that asks or finishes a turn is news; there is none yet
        crate::attention::observe(app, &bridge.project.root, Vec::new());
        bridge.load_recent(app);
        bridge
    }

    /// What no hook tells, looked at now and then for every project that hears its sessions (see
    /// [`Self::end_cut_short`], [`Self::look_at_parked`], [`Self::look_at_remote`]). One thread for the
    /// process: it used to be one per project, 43 of them sleeping side by side. Started once.
    pub fn watch_all(app: &AppHandle) {
        let app = app.clone();
        // Query CLI-polled account quotas (e.g. `agy usage --json`) right at startup so CodeDeck
        // knows the allowance before the first prompt.
        crate::talks::poll_all_usage(&app, Duration::ZERO);
        std::thread::spawn(move || {
            for tick in 0u64..=u64::MAX {
                std::thread::sleep(CUT_SHORT_EVERY);
                // Refresh CLI-polled quotas periodically even while idle (every 3 minutes)
                crate::talks::poll_all_usage(&app, Duration::from_secs(180));
                // Sessions led from CodeDeck whose holder this process did not start (it ran before, or
                // another CodeDeck started it): one look into a folder
                app.state::<crate::talks::Talks>().follow_all(&app);
                for bridge in app.state::<crate::windows::Bridges>().all() {
                    bridge.end_cut_short(&app);
                    bridge.stop_expecting(&app);
                    // What the tool records of its background sessions: a question asked, a session
                    // split off. Its files change rarely, a look now and then is enough
                    if tick % 2 == 1 {
                        bridge.look_at_parked(&app);
                    } else {
                        bridge.look_at_remote(&app);
                    }
                }
            }
        });
    }

    /// The project's git, with the log of the commands run for it.
    pub fn git(&self) -> Arc<Git> {
        self.git.clone()
    }

    /// A window that shows the project from now on; it gets the state at once. Another that shows it
    /// too goes on hearing (until 2026-12-13 the last one to come took the events from the first).
    pub fn show_in(&self, app: &AppHandle, label: &str) {
        join(&mut self.labels.locked(), label);
        self.tell(app, ASSISTANT_CHANGED, self.state());
    }

    /// The window closed or shows another project; others that show this one go on hearing.
    pub fn leave(&self, app: &AppHandle, label: &str) {
        self.labels.locked().retain(|l| l != label);
        crate::windows::overview_changed(app);
    }

    /// Something about the sessions changed: told at once to the overview and to what calls the user, and to
    /// the project's windows with what else comes in the next moment. A working session reports several times
    /// a second, and each time the whole state was put together, sent and read by every window.
    fn changed(&self, app: &AppHandle) {
        crate::windows::overview_changed(app);
        crate::attention::observe(app, &self.project.root, self.waits());
        self.tell_state_soon(app);
    }

    /// The state to the project's windows after [`GATHER`], as it is then; one telling for all that ask meanwhile.
    fn tell_state_soon(&self, app: &AppHandle) {
        use std::sync::atomic::Ordering;
        // No window: nobody to tell, and one that comes gets the state at once (`show_in`)
        if self.labels.locked().is_empty() || self.telling.swap(true, Ordering::AcqRel) {
            return;
        }
        let (app, root) = (app.clone(), self.project.root.clone());
        std::thread::spawn(move || {
            std::thread::sleep(GATHER);
            let Some(bridge) = crate::windows::known_bridge(&app, &root) else { return };
            // Before the state is read: a change from here on asks for a telling of its own
            bridge.telling.store(false, Ordering::Release);
            let state = bridge.state();
            for label in bridge.labels.locked().clone() {
                let _ = app.emit_to(label.as_str(), ASSISTANT_CHANGED, state.clone());
            }
        });
    }

    /// Sends the project's windows, if it has any, an event about the project.
    fn tell<S: Serialize + Clone>(&self, app: &AppHandle, event: &str, payload: S) {
        let labels = self.labels.locked().clone();
        for label in labels {
            let _ = app.emit_to(label.as_str(), event, payload.clone());
        }
        // The overview shows every project's sessions
        if event == ASSISTANT_CHANGED {
            crate::windows::overview_changed(app);
            // Told here, for every project of the process, not by the window that shows one of them:
            // a session in a project no window shows right now asks just as well
            crate::attention::observe(app, &self.project.root, self.waits());
        }
    }

    /// A turn the user stopped says nothing to the hooks (no `Stop`, no `idle_prompt`), so the
    /// session would stay "working" or "waiting" for good. The tool's log does say it: for the
    /// sessions in such a state it is looked at now and then, and a stopped turn ends like any other.
    fn look_at_parked(&self, app: &AppHandle) {
        let changed = {
            let mut inner = self.inner.locked();
            // What the tool records only ever changes a session known here: without one there is nothing
            // to read its files for (every listed project looks, most have no session)
            if !inner.loaded || inner.sessions.is_empty() {
                return;
            }
            inner.take_parked(&self.project.root)
        };
        if changed {
            self.changed(app);
        }
    }

    /// Remote Control switched on or off in a running session: its tool records that at once, the hooks
    /// tell it only with the next prompt (user, 2026-12-05). Takes the link from what the tool lists as
    /// running, so the desktop door comes and goes with it; nothing else of the place changes.
    fn look_at_remote(&self, app: &AppHandle) {
        // Asking the tools costs a tmux process and a look through their session files, the same for
        // every project: only a project with a session that can have a link asks (`take_remote`)
        if !has_place_to_update(&self.inner.locked().sessions) {
            return;
        }
        let root = self.project.root.clone();
        let running: Vec<(&'static str, String, Option<String>)> = harness::all()
            .iter()
            .flat_map(|h| h.launcher().map(|l| l.running(&root)).unwrap_or_default().into_iter().map(move |(id, place)| (h.id(), id, place.remote)))
            .collect();
        let changed = {
            let mut inner = self.inner.locked();
            if !inner.loaded {
                return;
            }
            take_remote(&mut inner.sessions, running)
        };
        if changed {
            self.changed(app);
        }
    }

    /// The same for a turn the account's limit cut off, which is marked as such.
    fn end_cut_short(&self, app: &AppHandle) {
        self.mark_cut_off(app);
        let open: Vec<(String, &'static str, PathBuf, u64)> = {
            let inner = self.inner.locked();
            inner
                .sessions
                .values()
                .filter(|s| matches!(s.status, Status::Working | Status::Waiting))
                .filter_map(|s| Some((s.id.clone(), s.harness, inner.logs.get(&s.id)?.clone(), s.last)))
                .collect()
        };
        for (session, harness, log, last) in open {
            let Some(tool) = harness::by_id(Some(harness)) else { continue };
            let limit = tool.cut_by_limit(&log).is_some_and(|at| at > last);
            if !limit && !tool.cut_short(&log, last) {
                continue;
            }
            if limit {
                // Not if it reported in the meantime: then it goes on, or its end was told already
                match self.inner.locked().sessions.get_mut(&session) {
                    Some(s) if s.last == last => s.cut_off = true,
                    _ => continue,
                }
            }
            let end = Event {
                harness: harness.to_string(),
                session,
                kind: EventKind::TurnDone,
                home: None,
                cwd: None,
                file: None,
                tool: None,
                detail: None,
                prompt: None,
                message: None,
                report: None,
                log: Some(log.display().to_string()),
                writes: Vec::new(),
                resumed: false,
                background: None,
                task_ended: None,
                account: None,
                model: None,
                place: None,
            };
            self.handle(app, &end);
        }
    }

    /// A finished turn that left something running, and did not go on for a while: what runs may never end (a
    /// development server), so the turn counts as finished now and the user is told.
    fn stop_expecting(&self, app: &AppHandle) {
        let due = self.inner.locked().overdue(now_ms());
        // Led from the deck its holder knows: as long as the turn is open there, the session is at it
        let talks = app.state::<crate::talks::Talks>();
        let due: Vec<String> = due.into_iter().filter(|id| !talks.is_open(id)).collect();
        if !due.is_empty() && self.inner.locked().stop_expecting(&due) {
            self.changed(app);
        }
    }

    /// A turn that was told to be over before the log was looked at (led from the deck its holder says so at
    /// once) may have been cut off by the limit too: looked at for a moment after its end, not for good.
    fn mark_cut_off(&self, app: &AppHandle) {
        let now = now_ms();
        let ended: Vec<(String, &'static str, PathBuf, u64)> = {
            let inner = self.inner.locked();
            let fresh = |s: &&Session| s.status == Status::Idle && !s.cut_off && s.turn_done.is_some_and(|at| now.saturating_sub(at) < LIMIT_LOOKED_FOR);
            inner.sessions.values().filter(fresh).filter_map(|s| Some((s.id.clone(), s.harness, inner.logs.get(&s.id)?.clone(), s.turn_done?))).collect()
        };
        let mut changed = false;
        for (session, harness, log, done) in ended {
            if harness::by_id(Some(harness)).and_then(|tool| tool.cut_by_limit(&log)).is_none() {
                continue;
            }
            if let Some(s) = self.inner.locked().sessions.get_mut(&session).filter(|s| s.status == Status::Idle && s.turn_done == Some(done)) {
                s.cut_off = true;
                s.goes_on = false;
                changed = true;
            }
        }
        if changed {
            self.changed(app);
        }
    }

    /// The sessions that wait for the user, as `needsYou` in the interface sees them: one that asks,
    /// or one whose turn is over. Only sessions that report count; of one known from its log nothing
    /// is known but that it was there.
    pub fn waits(&self) -> Vec<crate::attention::Wait> {
        let root = self.project.root.clone();
        let nested = crate::projects::below(&root);
        let inner = self.inner.locked();
        inner
            .sessions
            .values()
            .filter_map(|s| {
                let asks = s.waits_in(&root, &nested)?;
                Some(crate::attention::Wait {
                    // A new key is a new reason to tell: each question once, each finished turn once
                    key: if asks { format!("{}:asks", s.id) } else { format!("{}:done:{}", s.id, s.turn_done.unwrap_or(0)) },
                    session: s.id.clone(),
                    asks,
                    title: s.title.clone().unwrap_or_else(|| format!("Session {}", s.id.chars().take(8).collect::<String>())),
                    short: s.short.clone(),
                    text: if asks { s.message.clone() } else { s.prompt.clone() },
                })
            })
            .collect()
    }

    /// Writes a line of CodeDeck's own into the project's journal (e.g. scratch files that expired).
    pub fn note(&self, line: &journal::Line) {
        self.journal.write(&self.project.root, line, now_ms());
    }

    pub fn state(&self) -> AssistantState {
        self.state_with(&mut crate::projects::Starts::read())
    }

    /// The state as the overview needs it, which asks for every project at once and after each change
    /// anywhere: without what only the project's own window shows (the signs of every session ever seen, files
    /// left outside, each looked up on the disk, handovers). With 41 projects that was some 500 KB each time.
    pub fn state_for_overview(&self, starts: &mut crate::projects::Starts) -> AssistantState {
        self.put_together(starts, true)
    }

    fn state_with(&self, starts: &mut crate::projects::Starts) -> AssistantState {
        self.put_together(starts, false)
    }

    fn put_together(&self, starts: &mut crate::projects::Starts, overview: bool) -> AssistantState {
        let start = starts.of(&self.project.root);
        let nested = starts.below(&self.project.root);
        let inner = self.inner.locked();
        let harnesses = harness::all().iter().map(|h| HarnessInfo::of(*h)).collect();
        let root = self.project.root.clone();
        let mut sessions = inner.listed();
        for s in &mut sessions {
            s.foreign = s.is_foreign(&root, &nested);
        }
        let newest = sessions.iter().max_by_key(|s| s.last).map(|s| s.harness);
        let harness = start.as_ref().ok().map(|(t, _)| t.id()).or(newest).or_else(|| harness::all().first().map(|h| h.id())).unwrap_or_default();
        AssistantState {
            root: root.display().to_string(),
            can_start: crate::platform::get().tmux.is_some() && start.is_ok(),
            harness,
            heard: inner.heard,
            usage: crate::usage::list(),
            harnesses,
            identities: if overview { Vec::new() } else { inner.identity_list() },
            ruled: inner.ruled.clone(),
            found: if overview { inner.found.pages_of(|id| sessions.iter().any(|s| s.id == id)) } else { inner.found.view() },
            handovers: if overview { Vec::new() } else { inner.handovers.clone() },
            sessions,
        }
    }

    /// Sessions of the last day from the tools' logs, read in the background: the ones that
    /// ran before this window was there, or that never report.
    fn load_recent(self: &Arc<Self>, app: &AppHandle) {
        let (me, app) = (self.clone(), app.clone());
        std::thread::spawn(move || {
            let root = me.project.root.clone();
            // The holders that run already: followed before the sessions are read, so that one led from
            // the deck has its door there from the first look, not from the next tick
            app.state::<crate::talks::Talks>().follow_all(&app);
            let found: Vec<(&dyn Harness, SessionInfo)> = harness::all()
                .iter()
                .filter(|h| h.capabilities().past_sessions)
                .flat_map(|h| h.past_sessions(&root).into_iter().map(move |info| (*h, info)))
                .collect();
            {
                let mut found = found;
                // Oldest first, so that colours and letters follow the order the sessions came in
                found.sort_by_key(|(_, info)| info.last);
                let mut inner = me.inner.locked();
                for (harness, info) in found {
                    inner.take_log(harness, info, &root);
                }
                // Which of them run right now: a quiet session that runs must count as running
                // (today's list must not start its conversation a second time)
                for harness in harness::all() {
                    for (id, mut place) in harness.launcher().map(|l| l.running(&root)).unwrap_or_default() {
                        // Started by CodeDeck? Its process says so, long before its next report
                        if let Some(pid) = place.pid.filter(|_| place.launched.is_none() && place.background.is_none()) {
                            place.launched = crate::place::launched_by(pid);
                        }
                        if let Some(session) = inner.sessions.get_mut(&id) {
                            session.place = Some(moved_to(session.place.take(), &place));
                        }
                    }
                }
                inner.take_parked(&root);
                let started = crate::tmux::started_for(&root);
                // Led from the deck: its tool keeps no record of a running session for `running` to
                // find (a tool led without its terminal), its holder is that record. Running, so not under "Earlier"
                let held = crate::talk::held();
                for s in started.iter().filter(|s| held.contains(&s.id)) {
                    let Some(tool) = harness::by_id(Some(&s.harness)) else { continue };
                    let Some(session) = inner.sessions.get_mut(&s.id) else { continue };
                    if session.capabilities.live_status {
                        continue;
                    }
                    session.capabilities = tool.capabilities();
                    session.place = Some(harness::Place { pid: Some(s.pid), since: crate::place::started_at(s.pid), tmux: Some(harness::Tmux { pane: s.pane.clone(), session: Some(s.name.clone()) }), launched: Some(s.id.clone()), remote: None, background: None });
                    (session.status, session.message) = match crate::talk::now_of(&s.id) {
                        crate::talk::Now::Working => (Status::Working, None),
                        crate::talk::Now::Asking(what) => (Status::Waiting, Some(what)),
                        crate::talk::Now::Idle => (Status::Idle, None),
                    };
                    if session.title.is_none() && session.log_title.is_none() {
                        session.log_title = crate::talk::first_prompt(&s.id).as_deref().and_then(title_from);
                        session.title = session.log_title.clone();
                    }
                }
                // Started in a role before this window was there, and silent since
                for started in started {
                    if let Some(role) = started.role {
                        inner.roles.entry(started.id).or_insert(Expected { role, title: started.subject });
                    }
                }
                trim(&mut inner);
                inner.loaded = true;
                inner.save_identities();
            }
            me.changed(&app);
            app.state::<crate::talks::Talks>().sync_bridge(&app, &me);
        });
    }

    /// Registers or refreshes a session led from CodeDeck (`talks::ensure_in_bridges`), so a tool
    /// that does not emit a `SessionStart` hook before its first prompt (e.g. `agy acp`) — or an
    /// unconnected account — appears in the session list and Conversation tab as soon as its holder
    /// is ready instead of staying on "Starting…".
    pub fn take_held(&self, app: &AppHandle, held: &HeldSession<'_>) {
        let Some(tool) = harness::by_id(Some(held.harness)) else { return };
        let root = self.project.root.clone();
        let changed = {
            let mut inner = self.inner.locked();
            let took = inner.take_held(held, tool, &root, now_ms());
            if took {
                inner.save_identities();
            }
            took
        };
        if changed {
            self.changed(app);
        }
    }

    /// The holder of a session led from CodeDeck ended: mark the session ended so tools that emit
    /// no `SessionEnd` hook (e.g. `agy`) leave the live list cleanly.
    pub fn held_ended(&self, app: &AppHandle, id: &str) {
        let changed = {
            let mut inner = self.inner.locked();
            let Some(s) = inner.sessions.get_mut(id) else { return };
            if s.status != Status::Ended {
                s.status = Status::Ended;
                s.message = None;
                true
            } else {
                false
            }
        };
        if changed {
            self.changed(app);
        } else {
            // Even if already ended, doors changed because the holder is gone
            self.changed(app);
        }
    }

    /// What a session led from the deck does now, as its holder says (`talks::report`). Only its state:
    /// the journal and the snapshots still come from its hooks. A turn that ends here and was stopped
    /// by the user counts as seen: nothing in it waits to be read.
    pub fn held_now(&self, app: &AppHandle, id: &str, now: &crate::talk::Now, stopped: bool, first_prompt: Option<&str>, last_prompt: Option<&str>, last_report: Option<&str>, model: Option<&str>) {
        let changed = {
            let mut inner = self.inner.locked();
            let Some(s) = inner.sessions.get_mut(id) else { return };
            let mut changed = held_into(s, now, stopped, now_ms());
            if let Some(model) = model
                && s.model.as_deref() != Some(model)
            {
                s.model = Some(model.to_string());
                changed = true;
            }
            if s.title.is_none() && s.log_title.is_none()
                && let Some(title) = first_prompt.and_then(title_from)
            {
                s.log_title = Some(title.clone());
                s.title = Some(title);
                changed = true;
            }
            if let Some(prompt) = last_prompt.map(shorten)
                && s.prompt.as_deref() != Some(prompt.as_str())
            {
                s.prompt = Some(prompt);
                changed = true;
            }
            if *now == crate::talk::Now::Idle
                && s.report.is_none()
                && let Some(report) = last_report.map(report_shown)
            {
                s.report = Some(report);
                changed = true;
            }
            changed
        };
        if changed {
            self.changed(app);
        }
    }

    /// Tells the windows the sessions again: what the computer offers changed, so do their doors.
    pub fn notify(&self, app: &AppHandle) {
        self.changed(app);
    }

    /// The user's title and short name for a session, kept for the project.
    pub fn rename(&self, app: &AppHandle, id: &str, title: Option<&str>, short: Option<&str>) {
        {
            let mut inner = self.inner.locked();
            inner.rename(id, title, short);
            inner.save_identities();
        }
        self.changed(app);
    }

    /// The user's colour and short name for a session (T5); `reset` gives it back its own.
    pub fn restyle(&self, app: &AppHandle, id: &str, color: Option<u8>, short: Option<&str>, reset: bool) {
        {
            let mut inner = self.inner.locked();
            inner.restyle(id, color, short, reset);
            inner.save_identities();
        }
        self.changed(app);
    }

    /// Copies a file a session left outside into the scratch folder; its project-relative path.
    pub fn fetch_outside(&self, app: &AppHandle, path: &str) -> Result<String, String> {
        let copy = {
            let project = self.project.clone();
            let mut inner = self.inner.locked();
            let copy = inner.found.fetch(&project, path);
            inner.save_found();
            copy
        };
        self.changed(app);
        copy
    }

    /// Whether `path` is a file the project's sessions left outside it.
    pub fn is_found(&self, path: &str) -> bool {
        self.inner.locked().found.has_file(path)
    }

    /// Forgets a file left outside or a published page (by its path or address).
    pub fn forget_found(&self, app: &AppHandle, key: &str) {
        {
            let mut inner = self.inner.locked();
            inner.found.forget(key);
            inner.save_found();
        }
        self.changed(app);
    }

    /// The user saw a session's finished turn: it no longer waits for them (until its next turn).
    pub fn seen(&self, app: &AppHandle, id: &str) {
        let changed = {
            let mut inner = self.inner.locked();
            match inner.sessions.get_mut(id) {
                Some(s) if s.turn_done.is_some() && !s.seen => {
                    s.seen = true;
                    true
                }
                _ => false,
            }
        };
        if changed {
            self.changed(app);
        }
    }

    /// What is needed to continue one session: its tool and account; `Err` while it still runs,
    /// where a second process would only stand beside the first.
    pub fn resume_info(&self, id: &str) -> Result<(&'static str, Option<String>), String> {
        let inner = self.inner.locked();
        let s = inner.sessions.get(id).ok_or("this session is not known (any more)")?;
        if s.status != Status::Ended && s.place.as_ref().and_then(crate::place::alive) == Some(true) {
            return Err("it still runs: go into it instead".into());
        }
        Ok((s.harness, s.account.clone()))
    }

    /// A session CodeDeck just started in a role, by the id it gave it: the session takes the role
    /// on when it first reports.
    pub fn expect_role(&self, launched: &str, role: &str, title: Option<&str>) {
        self.inner.locked().roles.insert(launched.to_string(), Expected { role: role.to_string(), title: title.map(String::from) });
    }

    /// A handover given (docs/ARBEITSMODI.md 3); the windows hear of it.
    pub fn add_handover(&self, app: &AppHandle, handover: crate::handovers::Handover) {
        {
            let mut inner = self.inner.locked();
            let root = self.project.root.clone();
            inner.handovers.retain(|h| h.id != handover.id);
            inner.handovers.push(handover);
            crate::handovers::save(&root, &inner.handovers);
        }
        self.changed(app);
    }

    /// The request file of a handover, project-relative.
    pub fn state_handover_file(&self, id: &str) -> Option<String> {
        self.inner.locked().handovers.iter().find(|h| h.id == id).map(|h| h.file.clone())
    }

    /// A handover moves on by the user's hand: its result kept, gone on to a session, or let go.
    pub fn change_handover(&self, app: &AppHandle, id: &str, change: impl FnOnce(&mut crate::handovers::Handover)) -> Result<(), String> {
        {
            let mut inner = self.inner.locked();
            let root = self.project.root.clone();
            let handover = inner.handovers.iter_mut().find(|h| h.id == id).ok_or("that handover is not known (any more)")?;
            change(handover);
            handover.changed = now_ms();
            crate::handovers::save(&root, &inner.handovers);
        }
        self.changed(app);
        Ok(())
    }

    /// Takes a session off the list until it reports again.
    pub fn forget(&self, app: &AppHandle, id: &str) {
        {
            let mut inner = self.inner.locked();
            inner.forget(id);
            inner.save_identities();
        }
        self.changed(app);
    }

    /// Takes the given sessions off the list where they demonstrably no longer run (see [`tidy_verdict`]),
    /// like [`Self::forget`] for each; the others stay. Returns the ids taken off and those kept.
    pub fn tidy(&self, app: &AppHandle, ids: &[String]) -> Tidied {
        // One look at tmux for all of them: a pane still there is a session the user may go back to
        let panes: Vec<String> = crate::place::tmux_panes().into_iter().map(|p| p.pane).collect();
        let done = {
            let mut inner = self.inner.locked();
            let mut done = Tidied::default();
            for id in ids {
                let verdict = inner.sessions.get(id).map(|s| {
                    // A newer conversation in its process or pane (after `/clear`): what lives there is that one's
                    if s.status == Status::Ended && inner.superseded(s) {
                        return true;
                    }
                    let alive = s.place.as_ref().and_then(crate::place::alive);
                    let pane = s.place.as_ref().and_then(|p| p.tmux.as_ref()).map(|t| panes.contains(&t.pane));
                    // Known from its log only: whether it runs was asked of its tool when the list was
                    // loaded (`Launcher::running`); a tool without that cannot tell
                    let looked = harness::by_id(Some(s.harness)).is_some_and(|h| h.launcher().is_some());
                    tidy_verdict(s.status, alive, pane, !s.capabilities.live_status && looked)
                });
                match verdict {
                    Some(true) => {
                        inner.forget(id);
                        done.removed.push(id.clone());
                    }
                    // Not known here (any more), or not shown to be over: it stays
                    _ => done.kept.push(id.clone()),
                }
            }
            if !done.removed.is_empty() {
                inner.save_identities();
            }
            done
        };
        if !done.removed.is_empty() {
            self.changed(app);
        }
        done
    }

    /// Before starting a session in the project: whether one runs there already (its process
    /// lives, or it worked within minutes where that is not known), and the conversation to
    /// continue: the latest one that did not end, if any.
    pub fn start_info(&self) -> (bool, Option<String>) {
        let inner = self.inner.locked();
        let now = now_ms();
        let alive = |s: &Session| s.place.as_ref().and_then(crate::place::alive);
        let running = inner.sessions.values().any(|s| {
            s.status != Status::Ended && alive(s).unwrap_or_else(|| matches!(s.status, Status::Working | Status::Waiting) && now.saturating_sub(s.last) < 5 * 60_000)
        });
        let resume = inner.sessions.values().filter(|s| s.status != Status::Ended && alive(s) != Some(true)).max_by_key(|s| s.last).map(|s| s.id.clone());
        (running, resume)
    }

    /// Reads a session's log again and takes in what it says (its name, its Remote Control link);
    /// the window hears of it. Whether the link is known now; `None` when there is no log.
    /// What a session was asked, word for word from its log: its prompts since `since` (Unix
    /// milliseconds), oldest first. Empty when its log is not known or keeps none.
    pub fn prompts_of(&self, id: &str, since: u64) -> Vec<String> {
        let found = {
            let inner = self.inner.locked();
            inner.sessions.get(id).and_then(|s| Some((inner.logs.get(id)?.clone(), harness::by_id(Some(s.harness))?)))
        };
        let Some((log, harness)) = found else { return Vec::new() };
        harness.prompts(&log).into_iter().filter(|(at, _)| *at >= since).map(|(_, text)| text).collect()
    }

    /// What a session said at the end of its latest turn, in full and as it said it (the list shows
    /// it as one shortened line), from its log.
    pub fn full_report(&self, id: &str) -> Option<String> {
        let (log, harness) = {
            let inner = self.inner.locked();
            let session = inner.sessions.get(id)?;
            (inner.logs.get(id)?.clone(), harness::by_id(Some(session.harness))?)
        };
        harness.read_log(&log)?.report
    }

    pub fn refresh_from_log(&self, app: &AppHandle, id: &str) -> Option<bool> {
        let (log, harness) = {
            let inner = self.inner.locked();
            let session = inner.sessions.get(id)?;
            (inner.logs.get(id)?.clone(), harness::by_id(Some(session.harness))?)
        };
        let info = harness.read_log(&log)?;
        let root = self.project.root.clone();
        let known = {
            let mut inner = self.inner.locked();
            inner.apply(id, info, harness, &root);
            inner.save_identities();
            inner.sessions.get(id).and_then(|s| s.place.as_ref()).is_some_and(|p| p.remote.is_some())
        };
        self.changed(app);
        Some(known)
    }

    /// Looks for a session's Remote Control link in its log where the hooks have not told it yet
    /// (a fresh session says nothing until its first prompt).
    pub fn discover_remote(&self, app: &AppHandle, id: &str) {
        let known = self.inner.locked().sessions.get(id).and_then(|s| s.place.as_ref()).is_some_and(|p| p.remote.is_some());
        if !known {
            self.refresh_from_log(app, id);
        }
    }

    /// The session that wrote `path` (project-relative) at or after `since` (Unix ms), the latest
    /// if several did: who deleted an `@ai` comment (markers.rs).
    /// A prepared prompt to go on with after `/clear` in the terminal of `session` (T124); `None` takes
    /// back what waits for that prompt.
    pub fn after_clear(&self, name: &str, session: Option<&str>, text: String) {
        let mut inner = self.inner.locked();
        inner.after_clear.retain(|_, a| a.name != name);
        if let Some(id) = session {
            inner.after_clear.insert(id.to_string(), AfterClear { name: name.to_string(), text, at: now_ms() });
        }
    }

    /// The session whose `/clear` a prepared prompt waits for, if it does.
    pub fn waits_for_clear(&self, name: &str) -> Option<String> {
        let inner = self.inner.locked();
        let now = now_ms();
        inner.after_clear.iter().find(|(_, a)| a.name == name && now.saturating_sub(a.at) < AFTER_CLEAR_WAITS).map(|(id, _)| id.clone())
    }

    pub fn wrote(&self, path: &str, since: u64) -> Option<String> {
        let inner = self.inner.locked();
        let here = inner.sessions.values().filter_map(|s| s.touched.iter().find(|t| t.path == path && t.at >= since).map(|t| (t.at, s.id.clone())));
        let handed = inner.handed_in.get(path).filter(|(_, at)| *at >= since).map(|(id, at)| (*at, id.clone()));
        here.chain(handed).max().map(|(_, id)| id)
    }

    /// Whether a session with this id is known (it reported, or its log was read).
    /// The account a session runs in, as it told.
    pub fn account_of(&self, id: &str) -> Option<String> {
        self.inner.locked().sessions.get(id).and_then(|s| s.account.clone())
    }

    pub fn knows(&self, id: &str) -> bool {
        self.inner.locked().heard_of(id, 0)
    }

    /// Whether a session was heard of at or after `since` (Unix ms). A conversation continued in
    /// tmux keeps its id, so being known says nothing about the new process: until that one
    /// reports, the card is the old one.
    pub fn heard_since(&self, id: &str, since: u64) -> bool {
        self.inner.locked().heard_of(id, since)
    }

    /// How many sessions ask something and how many finished a turn in the last `done_for` ms, as
    /// the overview counts them under "Waits for you" (without the turns put aside there).
    /// The ids of the sessions that ask something and of those that finished a turn in the last
    /// `done_for` ms, as the overview shows them under "Waits for you" (without the turns put aside
    /// there). Ids, not numbers: a session in a subfolder is heard by the project above too, and
    /// counts once.
    pub fn waiting(&self, now: u64, done_for: u64) -> (Vec<String>, Vec<String>) {
        let root = self.project.root.clone();
        let nested = crate::projects::below(&root);
        let inner = self.inner.locked();
        let (mut asks, mut done) = (Vec::new(), Vec::new());
        for s in inner.sessions.values() {
            match s.waits_in(&root, &nested) {
                Some(true) => asks.push(s.id.clone()),
                Some(false) if s.turn_done.is_some_and(|at| now.saturating_sub(at) < done_for) => done.push(s.id.clone()),
                _ => {}
            }
        }
        (asks, done)
    }

    /// What is needed to go into a session: its tool, its account, where it runs.
    /// What can be done with a session now: the commands go by this, as the interface does.
    pub fn ways_of(&self, id: &str) -> Option<crate::doors::Ways> {
        self.inner.locked().sessions.get(id).map(Session::ways)
    }

    pub fn session_place(&self, id: &str) -> Option<(&'static str, Option<String>, Option<Place>)> {
        let inner = self.inner.locked();
        inner.sessions.get(id).map(|s| (s.harness, s.account.clone(), s.place.clone()))
    }

    /// The usage changed (`usage::take`): the project's windows, if it has any, show it. The overview
    /// is told once by whoever took it in, not per project.
    pub fn usage_changed(&self, app: &AppHandle) {
        self.tell_state_soon(app);
    }

    /// How full one session's context is, as its status line said. The status line is redrawn often:
    /// the windows hear only of a change.
    pub fn take_context(&self, app: &AppHandle, session: &str, mut context: harness::Context) {
        let changed = match self.inner.locked().sessions.get_mut(session) {
            Some(s) => {
                // A log knows the tokens but not the model's window: the window told before stays
                if context.window.is_none() {
                    context.window = s.context.and_then(|c| c.window);
                }
                let changed = s.context != Some(context);
                s.context = Some(context);
                changed
            }
            None => false,
        };
        if changed {
            self.changed(app);
        }
    }

    /// Whether the event is this project's: the hub asks before it hands it over, so that an event wakes
    /// only the projects it is about, not every one on the list.
    pub fn concerns(&self, e: &Event) -> bool {
        self.inner.locked().concerns(e, &self.project.root)
    }

    /// Takes in one event; the text to hand to the assistant, if any.
    pub fn handle(&self, app: &AppHandle, e: &Event) -> Option<String> {
        let harness = harness::by_id(Some(&e.harness))?;
        // A session just started says nothing more until its first prompt, but its log soon has
        // its name and, once Remote Control connects, its link: read it again a little later. Only
        // where the session belongs: every other project would wait and read for nothing
        if e.kind == EventKind::SessionStarted && self.concerns(e) {
            let (app, root, id) = (app.clone(), self.project.root.clone(), e.session.clone());
            std::thread::spawn(move || {
                for wait in [4, 12, 30] {
                    std::thread::sleep(std::time::Duration::from_secs(wait));
                    let bridge = crate::windows::bridge_for(&app, &root);
                    if bridge.refresh_from_log(&app, &id).is_some_and(|remote| remote) {
                        break;
                    }
                }
            });
        }
        let root = &self.project.root;
        // A repository inside another project that hears its sessions is that project's to save:
        // saved by every project above it too, each turn left two or three snapshots (user, 2026-11-23)
        let inner_roots: Vec<PathBuf> = app.state::<crate::windows::Bridges>().roots().into_iter().filter(|r| r != root && r.starts_with(root)).collect();
        let taken = self.take_event(e, harness, &inner_roots, &|run| self.tell(app, GIT_RAN, run.clone()))?;
        // The hooks say the turn is over, its holder does not (yet): the holder's end follows (`held_into`)
        if e.kind == EventKind::TurnDone && app.state::<crate::talks::Talks>().is_open(&e.session)
            && let Some(s) = self.inner.locked().sessions.get_mut(&e.session).filter(|s| s.status == Status::Idle && !s.cut_off)
        {
            s.goes_on = true;
        }
        if taken.snapshot {
            self.tell(app, SNAPSHOT_TAKEN, ());
        }
        self.changed(app);
        taken.context
    }

    /// What an event does to the project, without a window to tell: the session's state, the journal,
    /// and the snapshots before the first write and at the end of a turn (the promise CodeDeck makes).
    /// `ran` hears each git command. `None` when the event is not this project's.
    fn take_event(&self, e: &Event, harness: &dyn Harness, inner_roots: &[PathBuf], ran: &(dyn Fn(&GitRun) + Sync)) -> Option<Taken> {
        let project = self.project.clone();
        let root = &project.root;
        let repos = || self.git.repos(&project).iter().map(|r| r.top.clone()).filter(|top| !inner_roots.iter().any(|r| top.starts_with(r))).collect();
        let asked;
        let todo = {
            let mut inner = self.inner.locked();
            let todo = inner.take_in(e, harness, root, repos, now_ms());
            inner.save_identities();
            inner.save_open_turns();
            asked = inner.sessions.get(&e.session).and_then(asked_about);
            todo?
        };

        // The turn's last words: as reported, else from the log (a turn cut short reports none)
        let mut said = e.report.clone();
        if let Some(mut info) = todo.log.and_then(|p| harness.read_log(&p)) {
            said = said.or(info.report.take());
            let mut inner = self.inner.locked();
            inner.apply(&e.session, info, harness, root);
            inner.save_identities();
        }
        // Only what concerns this project: `take_in` said so. Written once the last words are known
        self.journal.write(root, &journal::Line::of(e, root, now_ms()).with(said.as_deref(), asked), now_ms());

        // Kept with the session: what a finished turn shows in the list
        if let (EventKind::TurnDone, Some(text)) = (e.kind, &said)
            && let Some(session) = self.inner.locked().sessions.get_mut(&e.session)
        {
            session.report = Some(report_shown(text));
        }
        // The start rules ask for the link of a page published elsewhere at the end of the turn
        if let (EventKind::TurnDone, Some(text)) = (e.kind, &said) {
            let mut inner = self.inner.locked();
            inner.found.said(text, &e.session, now_ms(), harness.page_hosts());
        }
        self.inner.locked().save_found();

        let git = &self.git;
        let report = |run: &GitRun| ran(run);
        let mut snapshot = false;
        if !todo.ends.is_empty() {
            let _one = self.snapshotting.locked();
            let mut taken = false;
            for repo in git.repos(&project) {
                let Some(start) = todo.ends.iter().find(|s| s.top == repo.top) else { continue };
                let origin = Origin { from: Some(&start.hash), report: said.as_deref(), ..Origin::before(&todo.end_label, Some(&e.session), None) };
                taken |= matches!(git.end_turn(&report, &repo, &origin), Ok(Some(_)));
            }
            snapshot |= taken;
        }

        if !todo.snapshot_repos.is_empty() {
            let file = e.file.as_deref().map(Path::new);
            let tool = match (&e.tool, file) {
                (Some(t), Some(f)) => Some(format!("{t} {}", relative(root, f).unwrap_or_else(|| f.display().to_string()))),
                (Some(t), None) => Some(t.clone()),
                _ => None,
            };
            let _one = self.snapshotting.locked();
            let mut taken = false;
            for repo in git.repos(&project).iter().filter(|r| todo.snapshot_repos.contains(&r.top)) {
                let origin = Origin::before(&todo.label, Some(&e.session), tool.as_deref());
                if let Ok(start) = git.take_snapshot(&report, repo, &origin) {
                    taken |= start.new;
                    let start = TurnStart { repo: repo.path.clone(), hash: start.hash, top: repo.top.clone() };
                    let mut inner = self.inner.locked();
                    inner.turn_began(&e.session, start);
                    inner.save_open_turns();
                }
            }
            snapshot |= taken;
        }
        Some(Taken { context: todo.context, snapshot })
    }
}

/// What [`Bridge::take_event`] did.
struct Taken {
    /// Text for the session's prompt
    context: Option<String>,
    /// A snapshot was taken: the window shows it
    snapshot: bool,
}

/// What the window has to do after an event was taken in.
struct Todo {
    /// Text for the session's prompt
    context: Option<String>,
    /// Repositories (top-level paths) to take a snapshot of before the write goes on
    snapshot_repos: Vec<PathBuf>,
    /// What the snapshot is called
    label: String,
    /// The turn that is over: where it began, per repository, to take its closing snapshot
    ends: Vec<TurnStart>,
    end_label: String,
    /// The session's log, to be read for title and model
    log: Option<PathBuf>,
}

impl Inner {
    /// Sessions whose turn ended [`GOES_ON_WITHIN`] ago with something still running.
    fn overdue(&self, now: u64) -> Vec<String> {
        let late = |s: &&Session| s.goes_on && s.turn_done.is_none_or(|at| now.saturating_sub(at) >= GOES_ON_WITHIN);
        self.sessions.values().filter(late).map(|s| s.id.clone()).collect()
    }

    /// These no longer count as going on. Whether one did.
    fn stop_expecting(&mut self, ids: &[String]) -> bool {
        let mut changed = false;
        for s in self.sessions.values_mut().filter(|s| s.goes_on && ids.contains(&s.id)) {
            s.goes_on = false;
            changed = true;
        }
        changed
    }

    /// The handover for a conversation just started in the terminal of a session that waits for `/clear`,
    /// framed for the new conversation; it is used up, and its prompt noted as started there.
    fn hand_on(&mut self, e: &Event, root: &Path, now: u64) -> Option<String> {
        let here = e.place.as_ref()?;
        self.after_clear.retain(|_, a| now.saturating_sub(a.at) < AFTER_CLEAR_WAITS);
        let from = self
            .after_clear
            .keys()
            .find(|id| **id != e.session && self.sessions.get(*id).and_then(|s| s.place.as_ref()).is_some_and(|p| same_terminal(p, here)))?
            .clone();
        let handed = self.after_clear.remove(&from)?;
        let started = crate::prompts::Started { at: now, tmux: None, session: Some(e.session.clone()) };
        if let Err(why) = crate::prompts::set_started(&crate::project::Project { root: root.to_path_buf() }, &handed.name, Some(started)) {
            eprintln!("handover {}: {why}", handed.name);
        }
        Some(format!(
            "The conversation before this one was cleared to go on with fresh context. It left this handover; continue the work from it:\n\n{}",
            handed.text.trim()
        ))
    }

    /// Whether a session with this id was heard of at or after `since` (Unix ms): one that reports
    /// under it, or one CodeDeck started under it whose tool chose an id of its own (see
    /// [`crate::harness::Launch::id`]); only its environment still carries the one it was given.
    fn heard_of(&self, id: &str, since: u64) -> bool {
        self.sessions
            .values()
            .filter(|s| s.id == id || s.place.as_ref().and_then(|p| p.launched.as_deref()) == Some(id))
            // Times alone do not tell: a clock set back after the start (2026-12-27, a day ahead at boot)
            // leaves every report before it. One that reported and whose process still runs was heard
            .any(|s| s.last >= since || (s.status != Status::Ended && s.capabilities.live_status && s.place.as_ref().and_then(crate::place::alive) == Some(true)))
    }

    /// Another session reported later from the same process or the same tmux pane: a terminal that went
    /// on with a new conversation (`/clear`, sent to the background). Its process and pane are that one's
    /// now, so they say nothing about `s`.
    fn superseded(&self, s: &Session) -> bool {
        let Some(place) = s.place.as_ref() else { return false };
        let process = place.pid.zip(place.since);
        let pane = place.tmux.as_ref().map(|t| t.pane.as_str()).filter(|p| !p.is_empty());
        self.sessions.values().filter(|o| o.id != s.id && o.last > s.last).any(|o| {
            let Some(p) = o.place.as_ref() else { return false };
            (process.is_some() && p.pid.zip(p.since) == process) || (pane.is_some() && p.tmux.as_ref().map(|t| t.pane.as_str()) == pane)
        })
    }

    /// Reads what CodeDeck keeps for the project: identities, handovers, findings, running turns. Once,
    /// when the bridge is made (`Bridge::new`).
    fn load_kept(&mut self, root: &Path) {
        self.identities = identity::load(root);
        self.handovers = crate::handovers::load(root, now_ms());
        self.found = findings::load(root);
        self.project = Some(root.to_path_buf());
        let open = open_turns_file().map(|f| load_open(&f, root, now_ms())).unwrap_or_default();
        self.resume(open);
    }

    /// Running turns an earlier window left: a session takes its own back when it shows up.
    fn resume(&mut self, open: HashMap<String, Vec<OpenTurn>>) {
        self.open_saved = Some(open.clone());
        self.resumable = open
            .into_iter()
            .map(|(id, turns)| (id, turns.into_iter().map(|t| TurnStart { repo: t.repo, hash: t.hash, top: t.top }).collect()))
            .collect();
        let ids: Vec<String> = self.sessions.keys().cloned().collect();
        for id in ids {
            self.take_back(&id);
        }
    }

    /// The session goes on with the turn an earlier window left for it, unless it has one.
    fn take_back(&mut self, id: &str) {
        let Some(starts) = self.resumable.remove(id) else { return };
        let Some(session) = self.sessions.get_mut(id) else { return };
        if session.turn.is_empty() {
            self.turn.insert(id.to_string(), starts.iter().map(|s| s.top.clone()).collect());
            session.turn = starts;
        }
    }

    /// The running turns as they are kept for the next window; those not taken back yet stay.
    fn open_turns(&self) -> HashMap<String, Vec<OpenTurn>> {
        let mut open: HashMap<String, Vec<OpenTurn>> = self
            .resumable
            .iter()
            .map(|(id, starts)| {
                let at = self.open_saved.as_ref().and_then(|o| o.get(id)).and_then(|t| t.first()).map_or(0, |t| t.at);
                (id.clone(), starts.iter().map(|s| OpenTurn { repo: s.repo.clone(), hash: s.hash.clone(), top: s.top.clone(), at }).collect())
            })
            .collect();
        for s in self.sessions.values().filter(|s| !s.turn.is_empty()) {
            let turns = s.turn.iter().map(|t| OpenTurn { repo: t.repo.clone(), hash: t.hash.clone(), top: t.top.clone(), at: s.last });
            open.insert(s.id.clone(), turns.collect());
        }
        open
    }

    /// Writes the running turns down for the next window, if they changed.
    fn save_open_turns(&mut self) {
        let Some(root) = self.project.clone() else { return };
        let open = self.open_turns();
        if self.open_saved.as_ref() == Some(&open) {
            return;
        }
        if let Some(file) = open_turns_file() {
            // A failed write only costs going on with a turn after a restart
            let _ = save_open(&file, &root, &open, now_ms());
        }
        self.open_saved = Some(open);
    }

    fn save_found(&mut self) {
        if let Some(root) = &self.project {
            findings::save(root, &mut self.found, now_ms());
        }
    }

    /// A file a session wrote outside the project, unless it is somewhere that is no finding.
    fn wrote_outside(&mut self, harness: &dyn Harness, root: &Path, file: &Path, session: &str, at: u64) {
        if findings::left_outside(root, file) && !harness.is_own_file(file) {
            self.found.wrote(file, session, at);
        }
    }

    fn save_identities(&mut self) {
        if let Some(root) = &self.project {
            identity::save(root, &mut self.identities, now_ms());
        }
    }

    /// The sessions in the order they came in, the newest first: a session keeps its place.
    /// Takes in what the tools record of the project's background sessions (see
    /// [`Harness::parked`]): which session is one, where it came from, the question it waits for.
    /// Whether anything changed.
    fn take_parked(&mut self, root: &Path) -> bool {
        // In a fixed order: a map's own order may differ between two looks
        let look = |sessions: &HashMap<String, Session>| {
            let mut all: Vec<_> = sessions.values().map(|s| (&s.id, &s.status, &s.message, &s.place, &s.continues, &s.moved_to)).collect();
            all.sort_by(|a, b| a.0.cmp(b.0));
            serde_json::to_string(&all).unwrap_or_default()
        };
        let before = look(&self.sessions);
        for harness in harness::all() {
            for parked in harness.background().map(|b| b.parked(root)).unwrap_or_default() {
                apply_parked(&mut self.sessions, parked);
            }
        }
        before != look(&self.sessions)
    }

    fn listed(&self) -> Vec<Session> {
        // A background session nobody asked anything yet is one the tool keeps ready (a spare of
        // Claude Code's daemon): nothing to show until it gets its first prompt
        let spare = |s: &Session| s.place.as_ref().is_some_and(|p| p.background.is_some()) && s.prompts == 0 && s.status != Status::Working;
        let mut sessions: Vec<Session> = self.sessions.values().filter(|s| !spare(s)).cloned().collect();
        for s in &mut sessions {
            s.alive = s.place.as_ref().and_then(crate::place::alive);
            s.ways = s.ways();
            s.needs = s.needs();
        }
        sessions.sort_by(|a, b| b.started.cmp(&a.started).then_with(|| a.id.cmp(&b.id)));
        sessions
    }

    fn identity_list(&self) -> Vec<IdentityInfo> {
        let mut list: Vec<IdentityInfo> = self
            .identities
            .all()
            .map(|(id, i)| IdentityInfo { id: id.clone(), color: i.color, short: i.short.clone(), title: i.shown_title(), styled: i.given.is_some() })
            .collect();
        list.sort_by(|a, b| a.id.cmp(&b.id));
        list
    }

    /// The session of that id; a new one gets its identity: the one kept for it, else a colour
    /// and a letter that tell it apart from the sessions listed.
    fn session(&mut self, id: &str, now: u64, harness: &dyn Harness) -> &mut Session {
        if !self.sessions.contains_key(id) {
            let listed: Vec<Listed> =
                self.sessions.values().map(|s| Listed { color: s.color, short: &s.short, active: s.status != Status::Ended }).collect();
            let identity = self.identities.of(id, now, &listed);
            let mut session = new_session(id, harness);
            (session.renamed, session.title) = (identity.name.is_some(), identity.shown_title());
            (session.color, session.short, session.started, session.last) = (identity.color, identity.short, identity.first, now);
            session.role = identity.role;
            self.sessions.insert(id.to_string(), session);
            self.take_back(id);
        }
        self.identities.touch(id, now);
        self.sessions.get_mut(id).expect("just put there")
    }

    /// The session's running turn began at this snapshot in one repository.
    fn turn_began(&mut self, id: &str, start: TurnStart) {
        if let Some(session) = self.sessions.get_mut(id) {
            session.turn.retain(|s| s.top != start.top);
            session.turn.push(start);
        }
    }

    /// Takes in what a session's log says: title, model, and writes that were not reported.
    fn apply(&mut self, id: &str, seen: SessionInfo, harness: &dyn Harness, root: &Path) {
        for (file, at) in &seen.writes {
            if self.sessions.contains_key(id) {
                self.wrote_outside(harness, root, file, id, *at);
            }
        }
        let Some(session) = self.sessions.get_mut(id) else { return };
        session.log_title = seen.title.or(session.log_title.take());
        self.identities.set_title(id, session.log_title.as_deref());
        if !session.renamed {
            session.title = session.log_title.clone();
        }
        // For a session led from the deck, its holder reports the live model (switching models in the
        // deck takes effect before the next log entry is written): do not overwrite it with an older log
        let keep_held_model = crate::talks::is_held(id) && session.model.is_some();
        if !keep_held_model {
            // The window stays known from the status line as long as the model is the same; the log has only the use
            let window = session.context.and_then(|c| c.window).filter(|_| seen.model.is_none() || seen.model == session.model);
            session.model = seen.model.or(session.model.take());
            if let Some(context) = seen.context {
                session.context = Some(harness::Context { window: context.window.or(window), ..context });
            }
        } else if let Some(context) = seen.context {
            let window = session.context.and_then(|c| c.window);
            session.context = Some(harness::Context { window: context.window.or(window), ..context });
        }
        // What the session reported counts; the log's folder tells it for one that never did (shown on its card)
        if session.account.is_none() {
            session.account = seen.account;
        }
        // The hooks give the link only from the first prompt on; the log has it at once
        if let Some(remote) = seen.remote {
            let place = session.place.get_or_insert_with(Place::default);
            if place.remote.is_none() {
                place.remote = Some(remote);
            }
        }
        if session.prompt.is_none() {
            session.prompt = seen.prompt.as_deref().map(shorten);
        }
        // Of a session known from its log: how its last turn ended, to tell which one to continue
        if session.report.is_none() && session.status != Status::Working {
            session.report = seen.report.as_deref().map(report_shown);
        }
        for (file, at) in seen.writes {
            if let Some(path) = relative(root, &file)
                && !session.touched.iter().any(|t| t.path == path)
            {
                session.touched.push(Touch { path, at });
            }
        }
        session.touched.sort_by_key(|a| std::cmp::Reverse(a.at));
        session.touched.truncate(TOUCHED_KEPT);
    }

    /// Takes a session off the list. Its colour and name stay with its snapshots, and it is
    /// back as soon as it reports again.
    fn forget(&mut self, id: &str) {
        self.sessions.remove(id);
        self.resumable.remove(id);
        self.turn.remove(id);
        self.looked_up.remove(id);
        self.identities.hide(id, true);
    }

    /// The user's title and short name for a listed session.
    fn rename(&mut self, id: &str, title: Option<&str>, short: Option<&str>) {
        let Some(session) = self.sessions.get_mut(id) else { return };
        let Some(identity) = self.identities.rename(id, title, short) else { return };
        session.short = identity.short.clone();
        session.renamed = identity.name.is_some();
        session.title = identity.name.clone().or_else(|| session.log_title.clone());
    }

    /// The user's colour and short name for a session, listed or kept only for its snapshots.
    fn restyle(&mut self, id: &str, color: Option<u8>, short: Option<&str>, reset: bool) {
        let identity = if reset { self.identities.reset_style(id) } else { self.identities.restyle(id, color, short) };
        let Some(identity) = identity.cloned() else { return };
        if let Some(session) = self.sessions.get_mut(id) {
            (session.color, session.short) = (identity.color, identity.short);
        }
    }

    /// Whether an event is about the project at `root`: its file or its folder lies in the project (or
    /// the project in its folder), or its session is one the project already knows.
    fn concerns(&self, e: &Event, root: &Path) -> bool {
        if e.session.is_empty() {
            return false;
        }
        let inside = |p: &Path| p.starts_with(root);
        if self.handed_in(e, root) {
            return false;
        }
        e.file.as_deref().map(Path::new).is_some_and(inside)
            || e.cwd.as_deref().map(Path::new).is_some_and(|c| inside(c) || (root.starts_with(c) && !everywhere(c)))
            || self.sessions.contains_key(&e.session)
    }

    /// Takes in one event of a session of `harness`; `None` when it does not concern the
    /// project at `root`. `repos` gives the top-level paths of the project's repositories.
    /// Free of the window and of git, so that it can be tested with any adapter.
    /// Whether the event is a session of another project leaving a prepared prompt here (the start
    /// rules ask for that: a prompt for a later session goes into that project's `.scratch/prompts/`).
    fn handed_in(&self, e: &Event, root: &Path) -> bool {
        let Some(file) = e.file.as_deref().map(Path::new) else { return false };
        let Ok(relative) = file.strip_prefix(root) else { return false };
        let away = e.cwd.as_deref().map(Path::new).is_some_and(|c| !c.starts_with(root) && !root.starts_with(c));
        relative.starts_with(crate::prompts::DIR) && away && !self.sessions.contains_key(&e.session)
    }

    fn take_in(&mut self, e: &Event, harness: &dyn Harness, root: &Path, repos: impl FnOnce() -> Vec<PathBuf>, now: u64) -> Option<Todo> {
        if self.handed_in(e, root) {
            if let Some(path) = e.file.as_deref().and_then(|f| relative(root, Path::new(f))) {
                self.handed_in.insert(path, (e.session.clone(), now));
            }
            return None;
        }
        if !self.concerns(e, root) {
            return None;
        }
        let file = e.file.as_deref().map(PathBuf::from);
        let cwd = e.cwd.as_deref().map(PathBuf::from);
        self.heard = true;
        let capabilities = harness.capabilities();
        let session = self.session(&e.session, now, harness);
        // It reports: from now on everything its tool can do is possible with it
        session.capabilities = capabilities;
        self.identities.hide(&e.session, false);
        let session = self.sessions.get_mut(&e.session).expect("just looked up");
        if let Some(c) = &cwd {
            session.cwd = relative(root, c).unwrap_or_else(|| c.display().to_string());
            // Only the start event is sure to come from the folder it started in
            if session.home.is_none() || e.kind == EventKind::SessionStarted {
                session.home = Some(session.cwd.clone());
            }
        }
        // What the tool says it was started in beats what was heard first: a project that hears of
        // another's session only once it `cd`s or writes here would take that folder for its own
        if let Some(h) = e.home.as_deref().map(Path::new) {
            session.home = Some(relative(root, h).unwrap_or_else(|| h.display().to_string()));
        }
        session.last = now;
        if e.account.is_some() {
            session.account = e.account.clone();
        }
        if let Some(model) = &e.model
            && (!crate::talks::is_held(&e.session) || session.model.is_none())
        {
            session.model = Some(model.clone());
        }
        if let Some(place) = &e.place {
            session.place = Some(moved_to(session.place.take(), place));
        }
        let session = self.sessions.get_mut(&e.session).expect("just looked up");
        // Started in a role: it takes it on when it first reports, under whatever id it chose
        if session.role.is_none() {
            let launched = e.place.as_ref().and_then(|p| p.launched.clone()).unwrap_or_else(|| e.session.clone());
            if let Some(expected) = self.roles.remove(&launched) {
                self.identities.set_role(&e.session, &expected.role);
                if let Some(s) = self.sessions.get_mut(&e.session) {
                    s.role = Some(expected.role);
                }
                if let Some(title) = expected.title.as_deref() {
                    self.rename(&e.session, Some(title), None);
                }
            }
        }
        // Another session reports from the process this one ran in: it is not there any more (after
        // `/clear`, or sent to the background, the terminal goes on with a new conversation)
        let process = e.place.as_ref().and_then(|p| Some((p.pid?, p.since?)));
        if let Some(process) = process {
            for other in self.sessions.values_mut().filter(|o| o.id != e.session && o.status != Status::Ended) {
                if other.place.as_ref().and_then(|p| Some((p.pid?, p.since?))) == Some(process) {
                    other.status = Status::Ended;
                    other.message = None;
                }
            }
        }
        let session = self.sessions.get_mut(&e.session).expect("just looked up");
        // A turn is over when the session says so, or when the next prompt comes without that
        let over = matches!(e.kind, EventKind::TurnDone | EventKind::PromptSubmitted);
        let ends = if over { std::mem::take(&mut session.turn) } else { Vec::new() };
        let end_label = match &session.prompt {
            Some(p) => format!("After: {p}"),
            None => "After the assistant's changes".to_string(),
        };
        match e.kind {
            EventKind::SessionStarted => session.status = Status::Idle,
            EventKind::PromptSubmitted => {
                session.status = Status::Working;
                session.prompts += 1;
                session.prompt = e.prompt.as_deref().map(shorten);
                // Led from the deck its tool names it nowhere (its log has no title): its first
                // prompt names it, until the user renames it
                if session.title.is_none() && session.log_title.is_none() && crate::talks::is_held(&session.id) {
                    session.log_title = e.prompt.as_deref().and_then(title_from);
                    session.title = session.log_title.clone();
                }
                session.message = None;
                session.step = None;
                session.turn_done = None;
                session.background.clear();
                session.goes_on = false;
                session.cut_off = false;
                session.report = None;
            }
            EventKind::BeforeWrite | EventKind::AfterWrite => {
                session.status = Status::Working;
                session.message = None;
                session.turn_done = None;
                session.cut_off = false;
                session.step = match (&e.tool, file.as_deref()) {
                    (Some(tool), Some(f)) => Some(format!("{tool} {}", relative(root, f).unwrap_or_else(|| f.display().to_string()))),
                    // A shell command says what it runs: that is what a permission asks about
                    (Some(tool), None) => Some(match &e.detail {
                        Some(detail) => format!("{tool} {detail}"),
                        None => tool.clone(),
                    }),
                    _ => session.step.take(),
                };
            }
            EventKind::Waiting => {
                session.status = Status::Waiting;
                session.message = e.message.clone();
            }
            // Not every write is followed by an "after" (a shell command is not), so after an
            // allowed command nothing else clears the permission question: the end of the turn must
            EventKind::TurnDone => {
                session.status = Status::Idle;
                session.message = None;
                // Said twice (the end of the turn, then "waiting for your input"): the first counts
                if session.turn_done.is_none() {
                    session.turn_done = Some(now);
                    session.seen = false;
                }
                // Only the end of the turn itself says it; "waiting for your input" later knows nothing of it
                if let Some(running) = &e.background {
                    session.goes_on = !running.is_empty() && !session.cut_off;
                    session.background = running.clone();
                }
            }
            EventKind::SessionEnded => {
                session.status = Status::Ended;
                session.message = None;
            }
        }
        // Files left outside the project: written ones, and what a shell command names as its output
        let outside: Vec<PathBuf> = match e.kind {
            EventKind::AfterWrite => file.iter().cloned().collect(),
            EventKind::BeforeWrite => e.writes.iter().map(PathBuf::from).collect(),
            _ => Vec::new(),
        };
        for f in &outside {
            self.wrote_outside(harness, root, f, &e.session, now);
        }
        let session = self.sessions.get_mut(&e.session).expect("just looked up");
        if e.kind == EventKind::AfterWrite
            && let Some(path) = file.as_deref().and_then(|f| relative(root, f))
        {
            session.touched.retain(|t| t.path != path);
            session.touched.insert(0, Touch { path, at: now });
            session.touched.truncate(TOUCHED_KEPT);
        }
        let label = match &session.prompt {
            Some(p) => format!("Before: {p}"),
            None => "Before the assistant's changes".to_string(),
        };
        let mut context = None;
        if over {
            self.turn.remove(&e.session);
        }
        // A fresh session (not one resumed with what it knew) gets the rules, if its tool can take them
        if e.kind == EventKind::SessionStarted && capabilities.start_rules && !e.resumed {
            let role = self.sessions.get(&e.session).and_then(|s| s.role.as_deref()).and_then(rules::role_rules);
            let base = rules::start_rules();
            context = Some(match role {
                Some(brief) => format!("{base}\n\n{brief}"),
                None => base,
            });
            self.ruled = Some(Ruled { session: e.session.clone(), at: now });
        }
        // A conversation cleared where a session was to hand on: the new one starts with the handover (T124)
        if e.kind == EventKind::SessionStarted && capabilities.start_rules && !e.resumed
            && let Some(text) = self.hand_on(e, root, now)
        {
            context = Some(match context {
                Some(rules) => format!("{rules}\n\n{text}"),
                None => text,
            });
        }
        // A handover taken on (its prompt names the file), or answered (the turn of its session ended)
        let launched = e.place.as_ref().and_then(|p| p.launched.clone());
        let moved = match e.kind {
            EventKind::PromptSubmitted => e.prompt.as_deref().is_some_and(|p| crate::handovers::on_prompt(&mut self.handovers, &e.session, launched.as_deref(), p, now)),
            EventKind::TurnDone => crate::handovers::on_turn_done(&mut self.handovers, &e.session, now),
            _ => false,
        };
        if moved
            && let Some(root) = self.project.clone()
        {
            crate::handovers::save(&root, &self.handovers);
        }
        let mut snapshot_repos = Vec::new();
        if e.kind == EventKind::BeforeWrite {
            let repos = repos();
            // Without a file (a shell command): the repository the session works in. Every
            // repository below the project was too many: a project above many repositories (the home
            // folder) saved all of them for each command (user, 2026-11-23). Working above every
            // repository, a command saves none; the files it writes with the tools still count
            let wanted: Option<PathBuf> = match (file.as_deref(), cwd.as_deref()) {
                (Some(f), _) => repo_of(&repos, f),
                (None, Some(c)) => repo_of(&repos, c),
                (None, None) => None,
            };
            let done = self.turn.entry(e.session.clone()).or_default();
            snapshot_repos = wanted.into_iter().filter(|top| done.insert(top.clone())).collect();
        }
        trim(self);
        if let Some(path) = &e.log {
            self.logs.insert(e.session.clone(), PathBuf::from(path));
        }
        // The log has the title and model: read it for a new session and after each turn
        if e.kind == EventKind::TurnDone {
            self.looked_up.remove(&e.session);
        }
        let mut log = None;
        if let Some(path) = e.log.as_deref().filter(|_| !self.looked_up.contains(&e.session)) {
            self.looked_up.insert(e.session.clone());
            log = Some(PathBuf::from(path));
        }
        Some(Todo { context, snapshot_repos, label, ends, end_label, log })
    }

    /// Takes in a session found in a tool's logs. If nothing was heard from it, it stays one
    /// known from its log only.
    fn take_log(&mut self, harness: &dyn Harness, info: SessionInfo, root: &Path) {
        // Taken off the list by the user: it stays away until it reports again
        if self.identities.get(&info.id).is_some_and(|i| i.hidden) {
            return;
        }
        self.looked_up.insert(info.id.clone());
        let id = info.id.clone();
        let session = self.session(&id, info.last, harness);
        if let Some(c) = &info.cwd {
            if session.cwd.is_empty() {
                session.cwd = relative(root, c).unwrap_or_else(|| c.display().to_string());
            }
            if session.home.is_none() {
                session.home = Some(relative(root, c).unwrap_or_else(|| c.display().to_string()));
            }
        }
        session.last = session.last.max(info.last);
        self.apply(&id, info, harness, root);
    }

    /// Registers or refreshes a session led from CodeDeck via its holder (`codedeck talk`), even
    /// before any hook arrives. Returns `true` if this project is concerned and the session was updated.
    fn take_held(&mut self, held: &HeldSession<'_>, harness: &dyn Harness, root: &Path, now: u64) -> bool {
        if held.id.is_empty() {
            return false;
        }
        let inside = |p: &Path| p.starts_with(root);
        let concerns = inside(held.folder) || (root.starts_with(held.folder) && !everywhere(held.folder)) || self.sessions.contains_key(held.id);
        if !concerns {
            return false;
        }
        let capabilities = harness.capabilities();
        let existed = self.sessions.contains_key(held.id);
        let session = self.session(held.id, now, harness);
        session.capabilities = capabilities;
        self.identities.hide(held.id, false);
        let session = self.sessions.get_mut(held.id).expect("just looked up");
        let rel = relative(root, held.folder).unwrap_or_else(|| held.folder.display().to_string());
        if session.cwd.is_empty() {
            session.cwd = rel.clone();
        }
        if session.home.is_none() {
            session.home = Some(rel);
        }
        session.last = session.last.max(now);
        if session.account.is_none() && let Some(acc) = held.account {
            session.account = Some(acc.to_string());
        }
        if let Some(model) = held.model {
            session.model = Some(model.to_string());
        }
        // Keep a hook-reported place if its process is still alive and already carries this launch;
        // otherwise install the holder's place (e.g. brand-new or resumed deck session)
        let keep_place = session.place.as_ref().is_some_and(|p| {
            p.launched.as_deref() == Some(held.launched) && crate::place::alive(p) == Some(true)
        });
        if !keep_place {
            session.place = Some(moved_to(session.place.take(), &held.place));
        }
        if session.status == Status::Ended {
            session.status = Status::Idle;
            session.message = None;
        }
        held_into(session, held.now, held.stopped, now);
        if session.title.is_none() && session.log_title.is_none()
            && let Some(title) = held.first_prompt.and_then(title_from)
        {
            session.log_title = Some(title.clone());
            session.title = Some(title);
        }
        if session.prompt.is_none()
            && let Some(prompt) = held.last_prompt.map(shorten)
        {
            session.prompt = Some(prompt);
        }
        if session.status == Status::Idle
            && session.report.is_none()
            && let Some(report) = held.last_report.map(report_shown)
        {
            session.report = Some(report);
        }
        if session.role.is_none()
            && let Some(expected) = self.roles.remove(held.launched)
        {
            self.identities.set_role(held.id, &expected.role);
            if let Some(s) = self.sessions.get_mut(held.id) {
                s.role = Some(expected.role);
            }
            if let Some(title) = expected.title.as_deref() {
                self.rename(held.id, Some(title), None);
            }
        }
        if !existed {
            trim(self);
        }
        true
    }
}

/// Facts about a session led from CodeDeck, passed from `talks.rs` to `Bridge::take_held`.
pub struct HeldSession<'a> {
    /// The session's real id (the tool's bound id if it chose one, else the holder's id)
    pub id: &'a str,
    /// The id CodeDeck gave the holder (`CODEDECK_SESSION` / `tmux::Started::id`)
    pub launched: &'a str,
    pub harness: &'a str,
    pub folder: &'a Path,
    pub account: Option<&'a str>,
    pub model: Option<&'a str>,
    pub place: Place,
    pub now: &'a crate::talk::Now,
    pub stopped: bool,
    pub first_prompt: Option<&'a str>,
    pub last_prompt: Option<&'a str>,
    pub last_report: Option<&'a str>,
}

/// What a session started in a role takes on when it first reports: its role, and the title CodeDeck
/// gave it from its handover (the tool's own, made from its first prompt, would be the same for all).
#[derive(Clone, Debug)]
pub struct Expected {
    pub role: String,
    pub title: Option<String>,
}

/// The place a message reports, taking the place known before into account: not every message asks
/// tmux for the session's name, and the same pane is the same tmux session.
fn moved_to(before: Option<Place>, now: &Place) -> Place {
    let mut place = now.clone();
    if let (Some(new), Some(old)) = (place.tmux.as_mut(), before.and_then(|p| p.tmux))
        && new.session.is_none() && new.pane == old.pane
    {
        new.session = old.session;
    }
    place
}

/// The Remote Control links of running sessions as their tools list them (harness, session, link), taken
/// into the sessions CodeDeck knows that run; whether one changed. A session of another tool keeps its own.
/// Whether any session could take a new link from what its tool lists as running: one that has not
/// ended and has a place. The others [`take_remote`] passes over.
fn has_place_to_update(sessions: &HashMap<String, Session>) -> bool {
    sessions.values().any(|s| s.status != Status::Ended && s.place.is_some())
}

fn take_remote(sessions: &mut HashMap<String, Session>, running: Vec<(&'static str, String, Option<String>)>) -> bool {
    let mut changed = false;
    for (harness, id, remote) in running {
        let Some(session) = sessions.get_mut(&id).filter(|s| s.harness == harness && s.status != Status::Ended) else { continue };
        let Some(place) = session.place.as_mut() else { continue };
        if place.remote != remote {
            place.remote = remote;
            changed = true;
        }
    }
    changed
}

/// One background session as the tool records it, taken into the sessions CodeDeck knows.
fn apply_parked(sessions: &mut HashMap<String, Session>, parked: Parked) {
    let Some(session) = sessions.get_mut(&parked.id) else { return };
    let place = session.place.get_or_insert_with(Place::default);
    if place.background.is_none() {
        place.background = Some(parked.job);
    }
    if parked.continues.is_some() {
        session.continues = parked.continues.clone();
    }
    // Its turn ended with a question (the tool tells it apart from a turn that is simply done):
    // it waits for an answer as much as one that asks for a permission
    if let Some(question) = parked.question
        && session.capabilities.live_status && session.status == Status::Idle && session.turn_done.is_some()
    {
        session.status = Status::Waiting;
        session.message = Some(question);
    }
    if let Some(origin) = parked.continues.and_then(|o| sessions.get_mut(&o)) {
        origin.moved_to = Some(parked.id);
    }
}

fn new_session(id: &str, harness: &dyn Harness) -> Session {
    Session {
        id: id.to_string(),
        harness: harness.id(),
        // Until it reports itself
        capabilities: harness.capabilities().from_log_only(),
        cwd: String::new(),
        home: None,
        account: None,
        color: 0,
        short: String::new(),
        status: Status::Idle,
        started: 0,
        last: 0,
        prompt: None,
        prompts: 0,
        title: None,
        log_title: None,
        renamed: false,
        model: None,
        context: None,
        role: None,
        message: None,
        step: None,
        turn_done: None,
        background: Vec::new(),
        goes_on: false,
        cut_off: false,
        seen: false,
        report: None,
        continues: None,
        moved_to: None,
        turn: Vec::new(),
        touched: Vec::new(),
        place: None,
        alive: None,
        foreign: false,
        needs: None,
        ways: Default::default(),
    }
}

/// What tidying up the list did: the sessions taken off and those that stayed.
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Tidied {
    pub removed: Vec<String>,
    pub kept: Vec<String>,
}

/// Whether tidying up may take a session off the list: only when it is shown to be over and no tmux
/// pane of it is left. Over: it ended, its process is gone, or it is known from its log only
/// (`from_log`) and its tool, asked which sessions run, did not name it (it would have a place and
/// run then); the same judgement that offers "Continue" (`doors::ways`). `alive`: its process runs
/// (`None`: not known); `pane`: its tmux pane is still there (`None`: it ran outside tmux). What
/// cannot be told stays: a reporting session without a process id, or a log-only one of a tool
/// that cannot say what runs.
fn tidy_verdict(status: Status, alive: Option<bool>, pane: Option<bool>, from_log: bool) -> bool {
    let over = alive == Some(false) || ((status == Status::Ended || from_log) && alive != Some(true));
    over && pane != Some(true)
}

/// Forgets the sessions heard of longest ago beyond [`SESSIONS_KEPT`].
fn trim(inner: &mut Inner) {
    while inner.sessions.len() > SESSIONS_KEPT {
        let Some(oldest) = inner.sessions.values().min_by_key(|s| s.last).map(|s| s.id.clone()) else { break };
        inner.sessions.remove(&oldest);
        inner.turn.remove(&oldest);
        inner.looked_up.remove(&oldest);
    }
}

/// The repository a file belongs to: the innermost one around it.
fn repo_of(repos: &[PathBuf], file: &Path) -> Option<PathBuf> {
    repos.iter().filter(|top| file.starts_with(top)).max_by_key(|top| top.as_os_str().len()).cloned()
}

fn relative(root: &Path, path: &Path) -> Option<String> {
    path.strip_prefix(root).ok().map(|p| p.to_string_lossy().into_owned())
}

/// A session as its holder says it is ([`Bridge::held_now`]); whether anything changed.
fn held_into(s: &mut Session, now: &crate::talk::Now, stopped: bool, at: u64) -> bool {
    use crate::talk::Now;
    if s.status == Status::Ended {
        return false;
    }
    let before = (s.status, s.message.clone(), s.goes_on);
    match now {
        // Its hooks ended the turn, which goes on when what still runs ends: known already
        Now::Working if s.status == Status::Idle && s.goes_on => {}
        Now::Working => {
            if s.status == Status::Idle {
                s.turn_done = None;
                s.background.clear();
                s.goes_on = false;
                s.cut_off = false;
                s.report = None;
            }
            if s.status == Status::Waiting {
                s.message = None;
            }
            s.status = Status::Working;
        }
        Now::Asking(what) => {
            s.status = Status::Waiting;
            s.message = Some(what.clone());
        }
        Now::Idle if matches!(s.status, Status::Working | Status::Waiting) => {
            s.status = Status::Idle;
            s.message = None;
            // Its hooks may say the same: the first counts
            if s.turn_done.is_none() {
                s.turn_done = Some(at);
                s.seen = stopped;
            }
        }
        // Now the turn is over for its holder too: stopped by the user, or nothing was left running
        Now::Idle if s.goes_on && (stopped || s.background.is_empty()) => {
            s.goes_on = false;
            s.seen |= stopped;
        }
        Now::Idle => {}
    }
    before != (s.status, s.message.clone(), s.goes_on)
}

/// A title made from a prompt: its first line, cut at a word to about 60 characters.
fn title_from(prompt: &str) -> Option<String> {
    let line = prompt.lines().map(str::trim).find(|l| !l.is_empty())?;
    if line.chars().count() <= 60 {
        return Some(line.to_string());
    }
    let cut: String = line.chars().take(60).collect();
    let at = cut.rfind(' ').filter(|&at| at > 30).unwrap_or(cut.len());
    Some(format!("{}…", cut[..at].trim_end()))
}

fn shorten(text: &str) -> String {
    let line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() > 90 { format!("{}…", line.chars().take(89).collect::<String>()) } else { line }
}

/// A turn's last words as the list shows them: plain text on one line (no headings, emphasis or
/// code marks, which only take room in three short lines), long enough to fill them.
fn report_shown(text: &str) -> String {
    let plain: String = text
        .lines()
        .map(|l| l.trim_start_matches(|c: char| c == '#' || c == '>' || c.is_whitespace()))
        .map(|l| l.strip_prefix("- ").or_else(|| l.strip_prefix("* ")).unwrap_or(l))
        .filter(|l| !l.starts_with("```") && !l.starts_with("---") && !l.starts_with('|'))
        .collect::<Vec<_>>()
        .join(" ")
        .replace("**", "")
        .replace('`', "");
    let line = plain.split_whitespace().collect::<Vec<_>>().join(" ");
    if line.chars().count() > 400 { format!("{}…", line.chars().take(399).collect::<String>()) } else { line }
}

/// Where running turns are kept between windows: next to the sockets, so a restart of the
/// machine (which ends every turn anyway) forgets them.
fn open_turns_file() -> Option<PathBuf> {
    crate::hook::ensure_socket_dir().ok().map(|d| d.join("turns.json"))
}

fn read_open(file: &Path) -> OpenTurns {
    crate::store::read(file)
}

/// The running turns kept for the project, without those not heard of for too long.
fn load_open(file: &Path, root: &Path, now: u64) -> HashMap<String, Vec<OpenTurn>> {
    let mut open = read_open(file).remove(root.to_string_lossy().as_ref()).unwrap_or_default();
    open.retain(|_, turns| turns.iter().any(|t| t.at + OPEN_TURN_MS > now));
    open
}

fn save_open(file: &Path, root: &Path, open: &HashMap<String, Vec<OpenTurn>>, now: u64) -> Result<(), String> {
    // Read again, under the file's lock: the other projects keep theirs in the same file
    crate::store::update(file, |all: &mut OpenTurns| {
        all.insert(root.to_string_lossy().into_owned(), open.clone());
        for project in all.values_mut() {
            project.retain(|_, turns| turns.iter().any(|t| t.at + OPEN_TURN_MS > now));
        }
        all.retain(|_, project| !project.is_empty());
        Ok(())
    })
}

pub use crate::now_ms;


/// A folder above every project, the home folder or `/`: a session there would belong to all of them.
/// It belongs to a project only once it touches a file in it (user, 2026-12-18: one started in ~ stood in
/// every project's list).
fn everywhere(folder: &Path) -> bool {
    folder == Path::new("/") || std::env::home_dir().is_some_and(|home| folder == home)
}

/// The step a waiting session asks about: only when the question names that step's tool (as
/// `askedAbout` in the frontend); another question (a choice) has nothing to do with it.
fn asked_about(s: &Session) -> Option<String> {
    if s.status != Status::Waiting {
        return None;
    }
    let step = s.step.as_deref()?;
    let tool = step.split(' ').next()?;
    (step != tool && s.message.as_deref().is_some_and(|m| m.contains(tool))).then(|| step.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_held_session_is_as_its_holder_says() {
        use crate::talk::Now;
        let mut s = new_session("a1", &Fake);
        s.status = Status::Idle;
        s.turn_done = Some(1);
        s.cut_off = true;
        assert!(held_into(&mut s, &Now::Working, false, 10));
        assert_eq!((s.status, s.turn_done, s.cut_off), (Status::Working, None, false));
        assert!(held_into(&mut s, &Now::Asking("cargo test".into()), false, 11));
        assert_eq!((s.status, s.message.as_deref()), (Status::Waiting, Some("cargo test")));
        // Said again: nothing changes, nothing to tell
        assert!(!held_into(&mut s, &Now::Asking("cargo test".into()), false, 12));
        assert!(held_into(&mut s, &Now::Working, false, 13));
        assert_eq!((s.status, s.message.as_deref()), (Status::Working, None));
        // Stopped by the user: over, and nothing in it to read
        assert!(held_into(&mut s, &Now::Idle, true, 14));
        assert_eq!((s.status, s.turn_done, s.seen), (Status::Idle, Some(14), true));
        s.status = Status::Ended;
        assert!(!held_into(&mut s, &Now::Working, false, 15));
    }

    /// Antigravity in the deck: its hooks end the turn, its holder keeps it open while a command runs on.
    #[test]
    fn a_turn_open_for_its_holder_goes_on_until_the_holder_ends_it() {
        use crate::talk::Now;
        let open = |running: &[&str]| {
            let mut s = new_session("a1", &Fake);
            s.capabilities = Fake.capabilities();
            (s.status, s.turn_done, s.goes_on) = (Status::Idle, Some(5), true);
            s.background = running.iter().map(|t| harness::Background { id: t.to_string(), kind: "shell".into(), text: t.to_string() }).collect();
            s
        };
        // Said again while it is open: nothing changes, what runs stays known
        let mut s = open(&["render"]);
        assert!(!held_into(&mut s, &Now::Working, false, 10));
        assert!(s.goes_on && s.background.len() == 1 && s.needs().is_none());
        // Stopped: over at once, nothing to read
        assert!(held_into(&mut s, &Now::Idle, true, 11));
        assert!(!s.goes_on && s.seen);
        // Nothing left running: the holder's end is the end
        let mut s = open(&[]);
        assert!(held_into(&mut s, &Now::Idle, false, 12));
        assert!(matches!(s.needs(), Some(Need::Done)) && !s.seen);
        // The holder's turn is over while something runs on (Claude Code): it still goes on by itself
        let mut s = open(&["cargo test"]);
        assert!(!held_into(&mut s, &Now::Idle, false, 13));
        assert!(s.goes_on);
    }

    #[test]
    fn a_prompt_names_a_session_by_its_first_line_cut_at_a_word() {
        assert_eq!(title_from("\n  Fix the limiter\nand more").as_deref(), Some("Fix the limiter"));
        let long = "Read the roadmap and tell me which step comes next and what it needs before it can start";
        let title = title_from(long).unwrap();
        assert!(title.ends_with('…') && title.chars().count() <= 61 && long.starts_with(title.trim_end_matches('…')));
        assert_eq!(title_from("  \n "), None);
    }
    use crate::harness::fake::Fake;

    /// The promise put together, as a hook event drives it: a snapshot before the session's first write
    /// in a turn, none before its second, and one at the end of the turn with what it changed.
    #[test]
    fn snapshots_before_the_first_write_and_at_the_end_of_the_turn() {
        let dir = std::env::temp_dir().join(format!("codedeck-turn-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let git = |args: &[&str]| {
            let o = std::process::Command::new("git").args(args).current_dir(&dir).output().unwrap();
            assert!(o.status.success(), "git {args:?}: {}", String::from_utf8_lossy(&o.stderr));
            String::from_utf8_lossy(&o.stdout).into_owned()
        };
        git(&["init", "-q", "-b", "main"]);
        git(&["config", "user.name", "Ada"]);
        git(&["config", "user.email", "ada@x.org"]);
        std::fs::write(dir.join("a.txt"), "one\n").unwrap();
        git(&["add", "."]);
        git(&["commit", "-q", "-m", "start"]);
        let root = dir.canonicalize().unwrap();

        // No project in the core: identities, findings and running turns are not saved anywhere
        let bridge = Bridge {
            inner: Mutex::new(Inner::default()),
            snapshotting: Mutex::new(()),
            telling: Default::default(), labels: Mutex::new(Vec::new()),
            project: Arc::new(Project { root: root.clone() }),
            git: Arc::new(Git::new()),
            journal: Journal::quiet(),
        };
        let event = |raw: serde_json::Value| Fake.translate(&raw).unwrap();
        let at = root.display().to_string();
        let file = root.join("a.txt").display().to_string();
        let take = |raw: serde_json::Value| bridge.take_event(&event(raw), &Fake, &[], &|_| {}).expect("the project's event");
        let snapshots = || git(&["for-each-ref", "--format=%(refname)", "refs/codedeck/snapshots/"]).lines().count();

        take(serde_json::json!({"who": "a1", "did": "asked", "in": at, "text": "Change a"}));
        assert_eq!(snapshots(), 0, "a prompt alone saves nothing");
        assert!(take(serde_json::json!({"who": "a1", "did": "will-write", "in": at, "path": file, "with": "Edit"})).snapshot);
        assert_eq!(snapshots(), 1, "before the first write");
        std::fs::write(root.join("a.txt"), "two\n").unwrap();
        take(serde_json::json!({"who": "a1", "did": "wrote", "in": at, "path": file, "with": "Edit"}));
        assert!(!take(serde_json::json!({"who": "a1", "did": "will-write", "in": at, "path": file, "with": "Edit"})).snapshot);
        assert_eq!(snapshots(), 1, "once per turn");
        assert!(take(serde_json::json!({"who": "a1", "did": "done", "in": at, "said": "Changed a."})).snapshot);
        assert_eq!(snapshots(), 2, "at the end of the turn");
        // The end holds what the turn changed, and names where it began
        let end = git(&["for-each-ref", "--sort=-refname", "--count=1", "--format=%(objectname)", "refs/codedeck/snapshots/"]);
        assert_eq!(git(&["show", &format!("{}:a.txt", end.trim())]), "two\n");
        let _ = std::fs::remove_dir_all(&dir);
    }

    /// The core without any real tool: sessions come from the test adapter's logs and from its
    /// raw messages, and what the window is told to do follows its capabilities.
    #[test]
    fn notes_files_a_session_of_the_project_leaves_outside_it() {
        let tmp = std::env::temp_dir().join(format!("codedeck-outside-{}", std::process::id()));
        let root = tmp.join("p");
        std::fs::create_dir_all(&root).unwrap();
        let (draft, shell) = (tmp.join("draft.md"), tmp.join("out.txt"));
        std::fs::write(&draft, "draft").unwrap();
        let mut inner = Inner::default();
        let mut step = |raw: String, now: u64| {
            let event = Fake.translate(&serde_json::from_str(&raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, &root, Vec::new, now);
        };
        let (r, d, o) = (root.display(), draft.display(), shell.display());
        step(format!(r#"{{"who":"a1","did":"asked","in":"{r}","text":"Plan it"}}"#), 10);
        step(format!(r#"{{"who":"a1","did":"wrote","in":"{r}","path":"{d}","with":"Write"}}"#), 20);
        // A shell command's output counts once it is there
        step(format!(r#"{{"who":"a1","did":"will-write","in":"{r}","with":"Bash","out":["{o}"]}}"#), 30);
        // Another project's session: none of ours
        step(format!(r#"{{"who":"x9","did":"wrote","in":"/elsewhere","path":"{d}","with":"Write"}}"#), 40);
        let listed = |inner: &Inner| inner.found.view().outside.iter().map(|f| (f.found.path.clone(), f.found.session.clone())).collect::<Vec<_>>();
        assert_eq!(listed(&inner), [(d.to_string(), "a1".to_string())]);
        std::fs::write(&shell, "x").unwrap();
        assert_eq!(listed(&inner).len(), 2);
        std::fs::remove_dir_all(&tmp).unwrap();
    }

    #[test]
    fn a_turn_that_left_something_running_does_not_call_the_user_yet() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, root, Vec::new, now);
        };
        let waits = |inner: &Inner| inner.sessions["a1"].waits_in(root, &[]);
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Test it"}"#, 10);
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p","tasks":["cargo test"]}"#, 20);
        assert_eq!(waits(&inner), None);
        assert_eq!(inner.sessions["a1"].background[0].text, "cargo test");
        // "Waiting for your input" a minute later says nothing about what runs
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p"}"#, 60);
        assert_eq!(waits(&inner), None);
        // Woken by its tool, it goes on; with nothing left running its turn is really over
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Background task finished"}"#, 100);
        assert!(inner.sessions["a1"].background.is_empty());
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p","tasks":[]}"#, 200);
        assert_eq!(waits(&inner), Some(false));
        // What never ends (a development server) keeps the user waiting only for a while
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Start it"}"#, 300);
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p","tasks":["npm run dev"]}"#, 400);
        assert!(inner.overdue(400 + GOES_ON_WITHIN - 1).is_empty());
        assert_eq!(waits(&inner), None);
        let due = inner.overdue(400 + GOES_ON_WITHIN);
        assert_eq!(due, ["a1"]);
        assert!(inner.stop_expecting(&due) && !inner.stop_expecting(&due));
        assert_eq!(waits(&inner), Some(false));
        assert_eq!(inner.sessions["a1"].background.len(), 1);
    }

    /// Where a session runs comes with each message: the tmux name survives messages that did not
    /// ask for it, and a remote link that is gone is gone (the connection dropped).
    #[test]
    fn a_finished_turn_waits_until_seen_and_a_permission_says_what_it_runs() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, root, Vec::new, now);
        };
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Test it"}"#, 10);
        step(&mut inner, r#"{"who":"a1","did":"will-write","in":"/p","with":"Bash","detail":"cargo test --all"}"#, 20);
        step(&mut inner, r#"{"who":"a1","did":"asks","in":"/p","text":"May I?"}"#, 30);
        assert_eq!(inner.sessions["a1"].step.as_deref(), Some("Bash cargo test --all"));
        // A question that does not name the tool is not about the step; one that does is
        assert_eq!(asked_about(&inner.sessions["a1"]), None);
        inner.sessions.get_mut("a1").unwrap().message = Some("Claude needs your permission to use Bash".into());
        assert_eq!(asked_about(&inner.sessions["a1"]).as_deref(), Some("Bash cargo test --all"));
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p"}"#, 40);
        inner.sessions.get_mut("a1").unwrap().seen = true;
        // Said again a minute later: still the same turn, still seen
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p"}"#, 100);
        assert_eq!((inner.sessions["a1"].turn_done, inner.sessions["a1"].seen), (Some(40), true));
        // The next turn waits again
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"More"}"#, 200);
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p"}"#, 210);
        assert_eq!((inner.sessions["a1"].turn_done, inner.sessions["a1"].seen), (Some(210), false));
    }

    #[test]
    fn a_session_sent_to_the_background_goes_on_there_and_its_terminal_with_another() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str, place: Place, now: u64| {
            let mut event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            event.place = Some(place);
            inner.take_in(&event, &Fake, root, Vec::new, now);
        };
        let terminal = Place { pid: Some(10), since: Some(1), ..Default::default() };
        let daemon = |pid| Place { pid: Some(pid), since: Some(2), background: Some(format!("job{pid}")), ..Default::default() };
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Port it"}"#, terminal.clone(), 10);
        // `/background`: the conversation goes on in the daemon under a new id, a spare waits beside
        // it, and the terminal goes on with a fresh conversation
        step(&mut inner, r#"{"who":"c3","did":"started","in":"/p"}"#, daemon(20), 20);
        step(&mut inner, r#"{"who":"d4","did":"started","in":"/p"}"#, daemon(21), 21);
        step(&mut inner, r#"{"who":"c3","did":"asked","in":"/p","text":"Port it"}"#, daemon(20), 22);
        step(&mut inner, r#"{"who":"b2","did":"started","in":"/p"}"#, terminal, 30);
        assert_eq!(inner.sessions["a1"].status, Status::Ended);
        let listed: Vec<String> = inner.listed().into_iter().map(|s| s.id).collect();
        assert!(listed.contains(&"c3".to_string()) && !listed.contains(&"d4".to_string()), "the spare is not listed: {listed:?}");
        // What the daemon records: where it came from, and the question it ended its turn with
        step(&mut inner, r#"{"who":"c3","did":"done","in":"/p"}"#, daemon(20), 40);
        apply_parked(&mut inner.sessions, Parked { id: "c3".into(), job: "job20".into(), question: Some("Commit now?".into()), continues: Some("a1".into()) });
        let (c3, a1) = (&inner.sessions["c3"], &inner.sessions["a1"]);
        assert_eq!((c3.status, c3.message.as_deref(), c3.continues.as_deref()), (Status::Waiting, Some("Commit now?"), Some("a1")));
        assert_eq!(a1.moved_to.as_deref(), Some("c3"));
    }

    #[test]
    fn remote_control_comes_and_goes_without_a_prompt() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let mut event = Fake.translate(&serde_json::from_str(r#"{"who":"a1","did":"asked","in":"/p","text":"Go"}"#).unwrap()).unwrap();
        event.place = Some(Place { pid: Some(10), since: Some(1), ..Default::default() });
        inner.take_in(&event, &Fake, root, Vec::new, 10);
        let link = Some("https://remote.example/session_01Ab".to_string());
        // Only a project with such a session asks its tools at all
        assert!(has_place_to_update(&inner.sessions));
        assert!(!has_place_to_update(&Inner::default().sessions));
        // Switched on: the tool lists the link at once
        assert!(take_remote(&mut inner.sessions, vec![(Fake.id(), "a1".into(), link.clone())]));
        assert_eq!(inner.sessions["a1"].place.as_ref().unwrap().remote, link);
        // Nothing new: nothing to tell the window
        assert!(!take_remote(&mut inner.sessions, vec![(Fake.id(), "a1".into(), link)]));
        // Another tool's record of the same id leaves it alone; switched off, the link goes
        assert!(!take_remote(&mut inner.sessions, vec![("other", "a1".into(), None)]));
        assert!(take_remote(&mut inner.sessions, vec![(Fake.id(), "a1".into(), None)]));
        assert_eq!(inner.sessions["a1"].place.as_ref().unwrap().remote, None);
        // Ended, it can take no link any more
        inner.sessions.get_mut("a1").unwrap().status = Status::Ended;
        assert!(!has_place_to_update(&inner.sessions));
    }

    #[test]
    fn knows_a_started_session_that_reports_under_an_id_of_its_own() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let mut event = Fake.translate(&serde_json::from_str(r#"{"who":"tool-7","did":"started","in":"/p"}"#).unwrap()).unwrap();
        event.place = Some(Place { launched: Some("given-1".into()), ..Default::default() });
        inner.take_in(&event, &Fake, root, Vec::new, 50);
        assert!(inner.heard_of("given-1", 0) && inner.heard_of("tool-7", 0));
        // Heard of before the tmux session began: that one is still pending
        assert!(!inner.heard_of("given-1", 60));
        assert!(!inner.heard_of("other", 0));
    }

    #[test]
    fn a_conversation_cleared_where_a_session_hands_on_starts_with_the_handover() {
        let root = std::env::temp_dir().join(format!("codedeck-clear-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join(".scratch/prompts")).unwrap();
        std::fs::write(root.join(".scratch/prompts/Continue the limiter.md"), "Goal: finish the limiter.").unwrap();
        let mut inner = Inner::default();
        let terminal = Place { pid: Some(7), since: Some(100), ..Default::default() };
        let mut first = Fake.translate(&serde_json::from_str(&format!(r#"{{"who":"a1","did":"started","in":"{}"}}"#, root.display())).unwrap()).unwrap();
        first.place = Some(terminal.clone());
        inner.take_in(&first, &Prompting, &root, Vec::new, 10).unwrap();
        inner.after_clear.insert("a1".into(), AfterClear { name: "Continue the limiter".into(), text: "Goal: finish the limiter.".into(), at: 20 });
        // A new conversation in another terminal knows nothing of it
        let mut elsewhere = Fake.translate(&serde_json::from_str(&format!(r#"{{"who":"c3","did":"started","in":"{}"}}"#, root.display())).unwrap()).unwrap();
        elsewhere.place = Some(Place { pid: Some(8), since: Some(100), ..Default::default() });
        assert_eq!(inner.take_in(&elsewhere, &Prompting, &root, Vec::new, 30).unwrap().context, Some(rules::start_rules()));
        // `/clear` in its own terminal: the next conversation starts with the handover, once
        let mut cleared = Fake.translate(&serde_json::from_str(&format!(r#"{{"who":"b2","did":"started","in":"{}"}}"#, root.display())).unwrap()).unwrap();
        cleared.place = Some(terminal);
        let context = inner.take_in(&cleared, &Prompting, &root, Vec::new, 40).unwrap().context.unwrap();
        assert!(context.starts_with(&rules::start_rules()) && context.ends_with("Goal: finish the limiter."));
        assert!(inner.after_clear.is_empty());
        let started = std::fs::read_to_string(root.join(".scratch/prompts/.started.json")).unwrap();
        assert!(started.contains("Continue the limiter") && started.contains("b2"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_session_in_the_home_folder_belongs_to_a_project_only_once_it_touches_it() {
        let home = std::env::home_dir().expect("a home folder");
        let root = home.join("projects/p");
        let inner = Inner::default();
        let started = Fake.translate(&serde_json::json!({"who":"h1","did":"started","in":home})).unwrap();
        assert!(!inner.concerns(&started, &root), "started in ~: not every project's");
        let mut wrote = started.clone();
        wrote.kind = EventKind::AfterWrite;
        wrote.file = Some(root.join("src/main.rs").display().to_string());
        assert!(inner.concerns(&wrote, &root));
        // A folder of projects above it still holds it
        let above = Fake.translate(&serde_json::json!({"who":"a1","did":"started","in":home.join("projects")})).unwrap();
        assert!(inner.concerns(&above, &root));
        assert!(everywhere(Path::new("/")) && everywhere(&home) && !everywhere(&root));
    }

    #[test]
    fn a_session_of_another_project_leaving_a_prompt_here_does_not_join_the_list() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let mut wrote = Fake.translate(&serde_json::from_str(r#"{"who":"x9","did":"started","in":"/other"}"#).unwrap()).unwrap();
        wrote.kind = EventKind::AfterWrite;
        wrote.file = Some("/p/.scratch/prompts/Continue the viewer.md".into());
        assert!(inner.take_in(&wrote, &Prompting, root, Vec::new, 10).is_none());
        assert!(!inner.sessions.contains_key("x9"));
        // The prompt still knows who wrote it
        assert_eq!(inner.handed_in.get(".scratch/prompts/Continue the viewer.md").map(|(id, _)| id.as_str()), Some("x9"));
        // Anything else it writes here is work in this project
        wrote.file = Some("/p/src/main.rs".into());
        assert!(inner.take_in(&wrote, &Prompting, root, Vec::new, 20).is_some());
        assert!(inner.sessions.contains_key("x9"));
    }

    #[test]
    fn a_session_started_as_reviewer_takes_its_role_brief() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        // Started by CodeDeck as reviewer under "given-1"
        inner.roles.insert("given-1".into(), Expected { role: rules::REVIEWER.into(), title: Some("Review: Config".into()) });
        let mut event = Fake.translate(&serde_json::from_str(r#"{"who":"tool-7","did":"started","in":"/p"}"#).unwrap()).unwrap();
        event.place = Some(Place { launched: Some("given-1".into()), ..Default::default() });
        let context = inner.take_in(&event, &Prompting, root, Vec::new, 50).unwrap().context.unwrap();
        assert!(context.starts_with(&rules::start_rules()) && context.ends_with(rules::REVIEWER_RULES));
        assert_eq!(inner.sessions["tool-7"].role.as_deref(), Some(rules::REVIEWER));
        assert_eq!(inner.identities.get("tool-7").and_then(|i| i.role.clone()).as_deref(), Some(rules::REVIEWER));
        // A session without a role gets the rules alone
        let plain = Fake.translate(&serde_json::from_str(r#"{"who":"b2","did":"started","in":"/p"}"#).unwrap()).unwrap();
        assert_eq!(inner.take_in(&plain, &Prompting, root, Vec::new, 60).unwrap().context.as_deref(), Some(rules::start_rules().as_str()));
        assert_eq!(inner.sessions["b2"].role, None);
    }

    #[test]
    fn a_report_is_shown_as_one_plain_line() {
        assert_eq!(report_shown("## Done\n\n- **Fixed** the `limit`\n```rust\nx\n```"), "Done Fixed the limit x");
    }

    #[test]
    fn keeps_where_a_session_runs() {
        use crate::harness::Tmux;
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let mut step = |raw: &str, place: Place, now: u64| {
            let mut event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            event.place = Some(place);
            inner.take_in(&event, &Fake, root, Vec::new, now);
            inner.sessions["a1"].place.clone().unwrap()
        };
        let pane = |session: Option<&str>| Some(Tmux { pane: "%3".into(), session: session.map(String::from) });
        let link = Some("https://example.test/s1".to_string());
        let first = Place { pid: Some(10), since: Some(1), tmux: pane(Some("codedeck-p-A")), launched: None, remote: link.clone(), background: None };
        assert_eq!(step(r#"{"who":"a1","did":"asked","in":"/p","text":"Go"}"#, first.clone(), 10), first);
        let later = step(r#"{"who":"a1","did":"wrote","in":"/p","path":"/p/a","with":"Write"}"#, Place { tmux: pane(None), remote: None, ..first.clone() }, 20);
        assert_eq!(later.tmux, pane(Some("codedeck-p-A")));
        assert_eq!(later.remote, None);
        // Another pane is another tmux session: its name is not known yet
        let moved = step(r#"{"who":"a1","did":"done","in":"/p"}"#, Place { tmux: Some(Tmux { pane: "%9".into(), session: None }), ..first }, 30);
        assert_eq!(moved.tmux.unwrap().session, None);
    }

    #[test]
    fn the_context_window_from_the_status_line_stays_while_the_log_brings_the_use() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let event = Fake.translate(&serde_json::from_str(r#"{"who":"a1","did":"asked","in":"/p","text":"Go"}"#).unwrap()).unwrap();
        inner.take_in(&event, &Fake, root, Vec::new, 10);
        let info = |model: &str, used: u64| SessionInfo { id: "a1".into(), last: 20, model: Some(model.into()), context: Some(harness::Context { used, window: None }), ..Default::default() };
        inner.apply("a1", info("m-1", 1000), &Fake, root);
        assert_eq!(inner.sessions["a1"].context, Some(harness::Context { used: 1000, window: None }));
        // The status line said the window
        inner.sessions.get_mut("a1").unwrap().context = Some(harness::Context { used: 1500, window: Some(200_000) });
        inner.apply("a1", info("m-1", 2000), &Fake, root);
        assert_eq!(inner.sessions["a1"].context, Some(harness::Context { used: 2000, window: Some(200_000) }));
        // Another model may have another window: not known until the status line says it again
        inner.apply("a1", info("m-2", 2500), &Fake, root);
        assert_eq!(inner.sessions["a1"].context, Some(harness::Context { used: 2500, window: None }));
    }

    #[test]
    fn a_session_whose_terminal_went_on_with_a_new_conversation_is_superseded() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let hear = |inner: &mut Inner, raw: &str, place: Place, now: u64| {
            let mut event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            event.place = Some(place);
            inner.take_in(&event, &Fake, root, Vec::new, now);
        };
        let here = Place { pid: Some(10), since: Some(1), tmux: Some(crate::harness::Tmux { pane: "%3".into(), session: None }), ..Default::default() };
        hear(&mut inner, r#"{"who":"old","did":"asked","in":"/p","text":"Go"}"#, here.clone(), 10);
        // Another conversation elsewhere says nothing about it
        hear(&mut inner, r#"{"who":"other","did":"asked","in":"/p","text":"Go"}"#, Place { pid: Some(11), since: Some(1), ..Default::default() }, 15);
        assert!(!inner.superseded(&inner.sessions["old"]));
        // After `/clear` the same process (and pane) goes on with a new one: the old one ended there
        hear(&mut inner, r#"{"who":"new","did":"asked","in":"/p","text":"Next"}"#, here, 20);
        assert_eq!(inner.sessions["old"].status, Status::Ended);
        assert!(inner.superseded(&inner.sessions["old"]));
        assert!(!inner.superseded(&inner.sessions["new"]));
    }

    #[test]
    fn a_session_keeps_the_folder_it_started_in() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let mut hear = |raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, root, Vec::new, now);
        };
        // It starts in a project below, then changes into another folder: its place follows, its home does not
        hear(r#"{"who":"a1","did":"asked","in":"/p/sub","text":"Go"}"#, 10);
        hear(r#"{"who":"a1","did":"wrote","in":"/p/other","path":"/p/other/a","with":"Write"}"#, 20);
        let s = &inner.sessions["a1"];
        assert_eq!((s.cwd.as_str(), s.home.as_deref()), ("other", Some("sub")));
    }

    #[test]
    fn knows_sessions_of_a_tool_that_is_not_claude() {
        let root = Path::new("/p");
        let repos = || vec![PathBuf::from("/p"), PathBuf::from("/p/sub")];
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, root, repos, now)
        };

        // From the log only: known, but nothing that needs it to report is possible
        for info in Fake.past_sessions(root) {
            inner.take_log(&Fake, info, root);
        }
        let old = &inner.sessions["old"];
        assert_eq!((old.harness, old.status, old.title.as_deref(), old.cwd.as_str()), ("fake", Status::Idle, Some("Earlier work"), "docs"));
        assert_eq!(old.touched.iter().map(|t| t.path.as_str()).collect::<Vec<_>>(), ["docs/notes.md"]);
        // Its account from the folder its log is in, and its model: shown on its card under "Earlier"
        assert_eq!((old.account.as_deref(), old.model.as_deref()), (Some("/fake/account"), Some("fake-1")));
        assert!(!old.capabilities.live_status && !old.capabilities.before_write && old.capabilities.past_sessions);
        assert!(!inner.heard);

        // Elsewhere: not this project's session
        assert!(step(&mut inner, r#"{"who":"x9","did":"asked","in":"/elsewhere","text":"hi"}"#, 5).is_none());

        let asked = step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Tidy   the\nsub module"}"#, 10).unwrap();
        // Nothing goes with a prompt (D29): CodeDeck gives references to paste instead
        assert!(asked.context.is_none());

        let first = step(&mut inner, r#"{"who":"a1","did":"will-write","in":"/p","path":"/p/sub/a.rs","with":"patch"}"#, 20).unwrap();
        assert_eq!((first.snapshot_repos, first.label.as_str()), (vec![PathBuf::from("/p/sub")], "Before: Tidy the sub module"));
        step(&mut inner, r#"{"who":"a1","did":"wrote","in":"/p","path":"/p/sub/a.rs","with":"patch"}"#, 30).unwrap();
        // The same repository again in this turn: no second snapshot; a command: the rest
        let again = step(&mut inner, r#"{"who":"a1","did":"will-write","in":"/p","path":"/p/sub/b.rs","with":"patch"}"#, 40).unwrap();
        assert!(again.snapshot_repos.is_empty());
        let command = step(&mut inner, r#"{"who":"a1","did":"will-write","in":"/p","with":"shell"}"#, 50).unwrap();
        assert_eq!(command.snapshot_repos, [PathBuf::from("/p")]);
        step(&mut inner, r#"{"who":"a1","did":"asks","in":"/p","text":"May I?"}"#, 60).unwrap();
        assert_eq!((inner.sessions["a1"].status, inner.sessions["a1"].message.as_deref()), (Status::Waiting, Some("May I?")));
        // What the window does after the snapshots: it notes where the turn began
        let start = TurnStart { repo: "sub".into(), hash: "abc1234".into(), top: PathBuf::from("/p/sub") };
        inner.turn_began("a1", start.clone());
        let done = step(&mut inner, r#"{"who":"a1","did":"done","in":"/p","said":"Tidied."}"#, 70).unwrap();
        // The turn is over: its closing snapshot is due, once
        assert_eq!((done.ends, done.end_label.as_str()), (vec![start], "After: Tidy the sub module"));
        assert!(inner.sessions["a1"].turn.is_empty());
        assert!(step(&mut inner, r#"{"who":"a1","did":"done","in":"/p"}"#, 70).unwrap().ends.is_empty());
        // The session from the log speaks up: now it is a live one
        step(&mut inner, r#"{"who":"old","did":"asked","in":"/p/docs","text":"More"}"#, 80).unwrap();

        let a1 = &inner.sessions["a1"];
        assert_eq!((a1.harness, a1.status, a1.prompts, a1.message.as_deref(), a1.last), ("fake", Status::Idle, 1, None, 70));
        assert_eq!(a1.touched.iter().map(|t| (t.path.as_str(), t.at)).collect::<Vec<_>>(), [("sub/a.rs", 30)]);
        assert_eq!(a1.capabilities, Fake.capabilities());
        let old = &inner.sessions["old"];
        assert!(old.capabilities.live_status && old.status == Status::Working && old.title.as_deref() == Some("Earlier work"));
        assert!(inner.heard && inner.sessions.len() == 2);
    }

    /// A shell command saves the repository the session works in, not every one in the project;
    /// working above all of them, it saves none.
    #[test]
    fn a_command_saves_the_repository_it_runs_in() {
        let root = Path::new("/p");
        let repos = || vec![PathBuf::from("/p/a"), PathBuf::from("/p/b"), PathBuf::from("/p/b/inner")];
        let mut inner = Inner::default();
        let mut step = |raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, root, repos, now).unwrap()
        };
        step(r#"{"who":"a1","did":"asked","in":"/p/b/inner/src","text":"Go"}"#, 10);
        assert_eq!(step(r#"{"who":"a1","did":"will-write","in":"/p/b/inner/src","with":"shell"}"#, 20).snapshot_repos, [PathBuf::from("/p/b/inner")]);
        step(r#"{"who":"a2","did":"asked","in":"/p","text":"Go"}"#, 30);
        assert!(step(r#"{"who":"a2","did":"will-write","in":"/p","with":"shell"}"#, 40).snapshot_repos.is_empty());
        // Its files still count
        assert_eq!(step(r#"{"who":"a2","did":"will-write","in":"/p","path":"/p/a/x.rs","with":"patch"}"#, 50).snapshot_repos, [PathBuf::from("/p/a")]);
    }

    /// A window restarted in the middle of a turn (an update, a rebuild) goes on with it: no
    /// second "before" snapshot, and the end comes where the turn began.
    #[test]
    fn a_restarted_window_goes_on_with_the_running_turn() {
        let root = Path::new("/p");
        let repos = || vec![PathBuf::from("/p")];
        let step = |inner: &mut Inner, raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, root, repos, now)
        };
        let start = TurnStart { repo: String::new(), hash: "abc1234".into(), top: PathBuf::from("/p") };

        // The first window: a turn begins, and what is kept for the next window says so
        let mut first = Inner::default();
        step(&mut first, r#"{"who":"a1","did":"asked","in":"/p","text":"Rename it"}"#, 10).unwrap();
        assert_eq!(step(&mut first, r#"{"who":"a1","did":"will-write","in":"/p","with":"shell"}"#, 20).unwrap().snapshot_repos.len(), 1);
        first.turn_began("a1", start.clone());
        let kept = first.open_turns();
        assert_eq!(kept["a1"], [OpenTurn { repo: String::new(), hash: "abc1234".into(), top: PathBuf::from("/p"), at: 20 }]);

        // Kept on disk for the project, read back; another project's turns stay apart, old ones go
        let file = std::env::temp_dir().join(format!("codedeck-open-turns-{}.json", std::process::id()));
        let _ = std::fs::remove_file(&file);
        save_open(&file, root, &kept, 30).unwrap();
        let mut other = HashMap::new();
        other.insert("b2".to_string(), vec![OpenTurn { repo: String::new(), hash: "def".into(), top: PathBuf::from("/q"), at: 30 }]);
        save_open(&file, Path::new("/q"), &other, 30).unwrap();
        let read = load_open(&file, root, 40);
        assert_eq!(read, kept);
        assert!(load_open(&file, root, 20 + OPEN_TURN_MS).is_empty(), "given up after a long silence");
        std::fs::remove_file(&file).unwrap();

        // The next window: the session shows up again and is in the same turn
        let mut next = Inner::default();
        next.resume(read);
        let write = step(&mut next, r#"{"who":"a1","did":"will-write","in":"/p","with":"shell"}"#, 50).unwrap();
        assert!(write.snapshot_repos.is_empty(), "no second snapshot for the same turn");
        let done = step(&mut next, r#"{"who":"a1","did":"done","in":"/p","said":"Renamed."}"#, 60).unwrap();
        assert_eq!(done.ends, [start]);
        assert!(next.open_turns().is_empty(), "nothing left to keep once the turn is over");
    }

    /// The fake tool under an id of its own, answering with what it is handed.
    struct Prompting;
    impl Harness for Prompting {
        fn id(&self) -> &'static str {
            "prompting"
        }
        fn name(&self) -> &'static str {
            Fake.name()
        }
        fn short_name(&self) -> &'static str {
            Fake.short_name()
        }
        fn declared(&self) -> Capabilities {
            Fake.capabilities()
        }
        fn connections(&self) -> Vec<harness::Connection> {
            Vec::new()
        }
        fn connect(&self, account: &str, on: bool) -> Result<(), String> {
            Fake.connect(account, on)
        }
        fn translate(&self, raw: &serde_json::Value) -> Option<Event> {
            Fake.translate(raw)
        }
        fn reply(&self, _event: &Event, handed: &[String]) -> Option<String> {
            Some(handed.join("\n"))
        }
        fn past_sessions(&self, project: &Path) -> Vec<SessionInfo> {
            Fake.past_sessions(project)
        }
        fn read_log(&self, log: &Path) -> Option<SessionInfo> {
            Fake.read_log(log)
        }
    }

    /// What the session column lives on: the step a session is at, and when its turn ended.
    #[test]
    fn tells_the_step_and_the_end_of_a_turn() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Prompting, root, Vec::new, now).unwrap()
        };
        let asked = step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Go on"}"#, 10);
        assert!(asked.context.is_none());

        step(&mut inner, r#"{"who":"a1","did":"will-write","in":"/p","path":"/p/docs/api.md","with":"patch"}"#, 20);
        assert_eq!((inner.sessions["a1"].step.as_deref(), inner.sessions["a1"].turn_done), (Some("patch docs/api.md"), None));
        step(&mut inner, r#"{"who":"a1","did":"will-write","in":"/p","with":"shell"}"#, 30);
        assert_eq!(inner.sessions["a1"].step.as_deref(), Some("shell"));
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p"}"#, 40);
        // The end of the turn said once more a minute later: it is still the turn that ended at 40
        step(&mut inner, r#"{"who":"a1","did":"done","in":"/p"}"#, 100);
        let a1 = &inner.sessions["a1"];
        assert_eq!((a1.status, a1.turn_done, a1.step.as_deref()), (Status::Idle, Some(40), Some("shell")));

        // Taken off the list: not read from the log again, but back with its next step, as it was
        inner.take_log(&Prompting, Fake.past_sessions(root).remove(0), root);
        let old = (inner.sessions["old"].color, inner.sessions["old"].short.clone());
        inner.forget("old");
        inner.take_log(&Prompting, Fake.past_sessions(root).remove(0), root);
        assert!(!inner.sessions.contains_key("old") && inner.identity_list().iter().any(|i| i.id == "old"));
        step(&mut inner, r#"{"who":"old","did":"asked","in":"/p/docs","text":"Back"}"#, 105);
        assert_eq!((inner.sessions["old"].color, inner.sessions["old"].short.clone()), old);
        inner.sessions.remove("old");
        inner.take_log(&Prompting, Fake.past_sessions(root).remove(0), root);
        assert!(inner.sessions.contains_key("old"));
        // The next prompt: a new turn
        let next = step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"More"}"#, 110);
        assert!(next.context.is_none() && inner.sessions["a1"].turn_done.is_none());
    }

    /// Colour and letter are given once, the list keeps its order whoever works, and the
    /// user's title goes before the tool's until it is taken back.
    #[test]
    fn sessions_keep_their_identity_and_their_place() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str, now: u64| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Fake, root, Vec::new, now).unwrap();
        };
        for info in Fake.past_sessions(root) {
            inner.take_log(&Fake, info, root);
        }
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"One"}"#, 10);
        step(&mut inner, r#"{"who":"b2","did":"asked","in":"/p","text":"Two"}"#, 20);
        let order = |inner: &Inner| inner.listed().iter().map(|s| (s.id.clone(), s.short.clone(), s.color)).collect::<Vec<_>>();
        let before = order(&inner);
        assert_eq!(before, [("b2".to_string(), "C".to_string(), 2), ("a1".to_string(), "B".to_string(), 1), ("old".to_string(), "A".to_string(), 0)]);
        // The oldest works again: nothing moves
        step(&mut inner, r#"{"who":"old","did":"asked","in":"/p","text":"Again"}"#, 30);
        assert_eq!(order(&inner), before);

        inner.rename("old", Some("My notes"), Some("Doc"));
        let old = &inner.sessions["old"];
        assert_eq!((old.title.as_deref(), old.short.as_str(), old.renamed), (Some("My notes"), "Doc", true));
        assert_eq!(inner.identity_list()[2].title.as_deref(), Some("My notes"));
        inner.rename("old", None, None);
        let old = &inner.sessions["old"];
        assert_eq!((old.title.as_deref(), old.short.as_str(), old.renamed), (Some("Earlier work"), "Doc", false));

        // Forgotten from the list and back: the same colour and letter
        inner.sessions.remove("a1");
        step(&mut inner, r#"{"who":"a1","did":"asked","in":"/p","text":"Back"}"#, 40);
        assert_eq!(order(&inner), before.iter().map(|(id, s, c)| (id.clone(), if id == "old" { "Doc".into() } else { s.clone() }, *c)).collect::<Vec<_>>());
    }

    /// A fresh session gets the start rules, a resumed one not; a tool without them gets none.
    #[test]
    fn gives_the_start_rules_to_fresh_sessions() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str, harness: &dyn Harness| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, harness, root, Vec::new, 5).unwrap().context
        };
        assert_eq!(step(&mut inner, r#"{"who":"a1","did":"started","in":"/p"}"#, &Prompting).as_deref(), Some(rules::start_rules().as_str()));
        assert_eq!(inner.ruled.as_ref().map(|r| r.session.as_str()), Some("a1"));
        assert_eq!(step(&mut inner, r#"{"who":"a1","did":"started","in":"/p","again":true}"#, &Prompting), None);
        // Elsewhere: not ours to rule
        let event = Fake.translate(&serde_json::from_str(r#"{"who":"x","did":"started","in":"/q"}"#).unwrap()).unwrap();
        assert!(inner.take_in(&event, &Prompting, root, Vec::new, 5).is_none());
        struct Silent;
        impl Harness for Silent {
            fn id(&self) -> &'static str { "silent" }
            fn name(&self) -> &'static str { "Silent" }
            fn short_name(&self) -> &'static str { "Silent" }
            fn declared(&self) -> Capabilities { Capabilities { start_rules: false, ..Fake.capabilities() } }
            fn connections(&self) -> Vec<harness::Connection> { Vec::new() }
            fn connect(&self, a: &str, on: bool) -> Result<(), String> { Fake.connect(a, on) }
            fn translate(&self, raw: &serde_json::Value) -> Option<Event> { Fake.translate(raw) }
            fn reply(&self, _: &Event, _: &[String]) -> Option<String> { None }
            fn past_sessions(&self, _: &Path) -> Vec<SessionInfo> { Vec::new() }
            fn read_log(&self, _: &Path) -> Option<SessionInfo> { None }
        }
        assert_eq!(step(&mut inner, r#"{"who":"b2","did":"started","in":"/p"}"#, &Silent), None);
    }

    #[test]
    fn only_its_own_sessions_wait_in_a_project() {
        // The project /p/sub hears both: one started in /p above it, one in its own subfolder
        let root = Path::new("/p/sub");
        let mut inner = Inner::default();
        let step = |inner: &mut Inner, raw: &str| {
            let event = Fake.translate(&serde_json::from_str(raw).unwrap()).unwrap();
            inner.take_in(&event, &Prompting, root, Vec::new, 5);
        };
        step(&mut inner, r#"{"who":"up","did":"started","in":"/p"}"#);
        step(&mut inner, r#"{"who":"up","did":"asks","in":"/p","text":"May I?"}"#);
        step(&mut inner, r#"{"who":"in","did":"started","in":"/p/sub/x"}"#);
        step(&mut inner, r#"{"who":"in","did":"asks","in":"/p/sub/x","text":"May I?"}"#);
        let up = &inner.sessions["up"];
        assert!(up.from_above(root) && up.waits_in(root, &[]).is_none());
        let below = &inner.sessions["in"];
        assert!(!below.from_above(root) && below.waits_in(root, &[]) == Some(true));
        // Once that subfolder is a project of its own, it waits there and no longer here
        let nested = [PathBuf::from("/p/sub/x")];
        assert!(below.is_foreign(root, &nested) && below.waits_in(root, &nested).is_none());
        assert!(!below.is_foreign(root, &[PathBuf::from("/p/sub/xy")]));
        // Its own folder is not above it
        assert!(!below.from_above(Path::new("/p/sub/x")));
    }

    #[test]
    fn tidying_takes_off_only_what_is_shown_to_be_over() {
        // Over and outside tmux, or its pane gone
        assert!(tidy_verdict(Status::Ended, None, None, false));
        assert!(tidy_verdict(Status::Idle, Some(false), None, false));
        assert!(tidy_verdict(Status::Ended, Some(false), Some(false), false));
        // Known from its log only, and its tool did not name it among the running ones
        assert!(tidy_verdict(Status::Idle, None, None, true));
        // Its tmux pane is still there: the user may go back to it
        assert!(!tidy_verdict(Status::Ended, Some(false), Some(true), false));
        assert!(!tidy_verdict(Status::Ended, None, Some(true), false));
        assert!(!tidy_verdict(Status::Idle, None, Some(true), true));
        // Its process runs
        assert!(!tidy_verdict(Status::Idle, Some(true), None, false));
        assert!(!tidy_verdict(Status::Ended, Some(true), None, false));
        assert!(!tidy_verdict(Status::Idle, Some(true), None, true));
        // Not known whether it runs: it stays
        assert!(!tidy_verdict(Status::Idle, None, None, false));
        assert!(!tidy_verdict(Status::Waiting, None, Some(false), false));
    }

    #[test]
    fn a_held_session_without_hooks_is_known_under_its_bound_id_and_clears_pending() {
        let root = Path::new("/p");
        let mut inner = Inner::default();
        let place = Place {
            pid: Some(std::process::id()),
            since: crate::place::started_at(std::process::id()),
            tmux: Some(harness::Tmux { pane: "%1".into(), session: Some("codedeck-p-2".into()) }),
            launched: Some("holder-1".into()),
            remote: None,
            background: None,
        };
        let held = HeldSession {
            id: "bound-1",
            launched: "holder-1",
            harness: "fake",
            folder: root,
            account: Some("/home/u/.gemini"),
            model: Some("Gemini Neon (High)"),
            place: place.clone(),
            now: &crate::talk::Now::Idle,
            stopped: false,
            first_prompt: None,
            last_prompt: None,
            last_report: None,
        };
        // A session in another folder does not belong to this project
        assert!(!inner.take_held(&HeldSession { folder: Path::new("/other"), place: place.clone(), ..held }, &Prompting, root, 100));
        assert!(inner.sessions.is_empty());

        // Registered under the tool's bound id, with `place.launched` carrying the holder id
        assert!(inner.take_held(&HeldSession { place: place.clone(), ..held }, &Prompting, root, 100));
        assert!(inner.heard_of("bound-1", 100));
        assert!(inner.heard_of("holder-1", 100));
        // The clock was set back after its tmux session began: it runs, so it is not "Starting…" beside its card
        assert!(inner.heard_of("bound-1", 5000) && inner.heard_of("holder-1", 5000));
        // Ended and continued: the new process is silent until it reports, whatever the old card says
        inner.sessions.get_mut("bound-1").unwrap().status = Status::Ended;
        assert!(!inner.heard_of("holder-1", 5000));
        inner.sessions.get_mut("bound-1").unwrap().status = Status::Idle;
        let s = &inner.sessions["bound-1"];
        assert_eq!(s.account.as_deref(), Some("/home/u/.gemini"));
        assert_eq!(s.model.as_deref(), Some("Gemini Neon (High)"));
        assert_eq!(s.place.as_ref().and_then(|p| p.launched.as_deref()), Some("holder-1"));
        assert_eq!(s.place.as_ref().and_then(|p| p.tmux.as_ref()).and_then(|t| t.session.as_deref()), Some("codedeck-p-2"));
        assert_eq!(s.status, Status::Idle);

        // A later SessionStart hook with the same bound id updates the same entry (no duplicate) and still receives start rules
        let mut start = Fake.translate(&serde_json::json!({"who": "bound-1", "did": "started", "in": "/p"})).unwrap();
        start.place = Some(place);
        let todo = inner.take_in(&start, &Prompting, root, Vec::new, 200).unwrap();
        assert_eq!(inner.sessions.len(), 1);
        assert_eq!(todo.context.as_deref(), Some(rules::start_rules().as_str()));
    }
}
