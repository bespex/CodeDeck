//! The windows of the one CodeDeck process (D25). Each shows a project of its own, with its own
//! file watcher, git view and sessions; the process has one socket and the global shortcuts for
//! all of them. Commands find the window that called them here.

use std::collections::HashMap;
use std::sync::atomic::{AtomicU32, Ordering};
use std::path::Path;
use std::sync::{Arc, Mutex, RwLock};

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::bridge::Bridge;
use crate::git::Git;
use crate::project::Project;
use crate::watch::Watch;
use crate::{Current, Locked};

/// One window and what belongs to it.
pub struct Win {
    pub label: String,
    /// The project it shows; it can be switched
    pub current: Arc<Current>,
    pub watch: Watch,
    /// The bridge of the project it shows: it belongs to the project, not to the window
    bridge: Mutex<Arc<Bridge>>,
    /// What follows the project's name in the title, e.g. "● 2 asking"; set by the window
    pub title_status: Mutex<String>,
    /// Whether a session asks, whether a turn is done: the dot on the window's icon
    pub waiting: Mutex<(usize, bool)>,
    /// What the window reports about its project for the overview (git, workbench)
    pub summary: Mutex<serde_json::Value>,
    /// The window draws its icon itself (the project's mark): no plain icon over it any more
    pub drawn_icon: Mutex<bool>,
    /// Where it is to arrive once its page is there (`src/arrival.ts`), when it was opened for a session
    pub arrival: Mutex<Option<String>>,
}

impl Win {
    pub fn bridge(&self) -> Arc<Bridge> {
        self.bridge.locked().clone()
    }

    /// Git of the project it shows, with the log of the commands run for that project.
    pub fn git(&self) -> Arc<Git> {
        self.bridge().git()
    }

    /// Shows another project: leaves the bridge of the old one, takes the new one's.
    pub fn switch_to(&self, app: &AppHandle, project: Arc<Project>) {
        self.bridge().leave(app, &self.label);
        let bridge = bridge_for(app, &project.root);
        self.current.set(project);
        *self.bridge.locked() = bridge.clone();
        bridge.show_in(app, &self.label);
    }
}

// ── One bridge per project (docs/UEBERSICHT.md, step b) ──────────────────────

/// The bridges of my projects and of every project with a window: they hear their sessions and
/// keep the snapshots whether a window is open or not.
#[derive(Default)]
pub struct Bridges(Mutex<HashMap<std::path::PathBuf, Arc<Bridge>>>);

impl Bridges {
    pub fn all(&self) -> Vec<Arc<Bridge>> {
        self.0.locked().values().cloned().collect()
    }

    /// The projects that hear their sessions: on my list or shown in a window.
    pub fn roots(&self) -> Vec<std::path::PathBuf> {
        self.0.locked().keys().cloned().collect()
    }
}

/// The bridge of a project, made the first time it is asked for.
pub fn bridge_for(app: &AppHandle, root: &Path) -> Arc<Bridge> {
    let bridges = app.state::<Bridges>();
    if let Some(bridge) = bridges.0.locked().get(root) {
        return bridge.clone();
    }
    // Made outside the lock: it starts reading the tools' logs in the background
    let made = Bridge::new(app, root);
    bridges.0.locked().entry(root.to_path_buf()).or_insert(made).clone()
}

/// The bridge of a project that has one: on my list or shown in a window. For commands that only
/// read: a path from a window is no reason to start hearing a folder (`bridge_for` would make one,
/// with its threads, for any path, and keep it).
pub fn known_bridge(app: &AppHandle, root: &Path) -> Option<Arc<Bridge>> {
    app.state::<Bridges>().0.locked().get(root).cloned()
}

/// A bridge for each project on my list, at the start. Off the main thread: each reads its project's
/// journal and identities, and the first window would wait for all of them. A window or the overview
/// that asks for a project before its turn makes that one at once (`bridge_for`).
pub fn listen_to_my_projects(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        for project in crate::projects::list() {
            bridge_for(&app, &project.path);
        }
    });
}

/// Lets a project go that is neither on my list nor shown in a window.
pub fn forget_bridge(app: &AppHandle, root: &Path) {
    let shown = app.state::<Windows>().all().iter().any(|w| w.current.get().root == root);
    if !shown && !crate::projects::list().iter().any(|p| p.path == root) {
        app.state::<Bridges>().0.locked().remove(root);
    }
}

#[derive(Default)]
pub struct Windows {
    all: Mutex<HashMap<String, Arc<Win>>>,
    next: AtomicU32,
}

impl Windows {
    pub fn all(&self) -> Vec<Arc<Win>> {
        self.all.locked().values().cloned().collect()
    }

    /// Forgets a closed window and its watcher; its project's bridge goes on without it.
    pub fn remove(&self, app: &AppHandle, label: &str) {
        let gone = self.all.locked().remove(label);
        if let Some(win) = gone {
            win.bridge().leave(app, label);
            forget_bridge(app, &win.current.get().root);
        }
        app.state::<crate::talks::Talks>().left_by(label);
    }

    fn get(&self, label: &str) -> Option<Arc<Win>> {
        self.all.locked().get(label).cloned()
    }
}

/// The window that called a command.
pub fn of(window: &WebviewWindow) -> Result<Arc<Win>, String> {
    window.app_handle().state::<Windows>().get(window.label()).ok_or_else(|| format!("{}: not a CodeDeck window", window.label()))
}

/// The window of a project to the front, if it has one; its label.
fn front_of(app: &AppHandle, root: &Path) -> Option<String> {
    let win = app.state::<Windows>().all().into_iter().find(|w| w.current.get().root == root)?;
    let window = app.get_webview_window(&win.label)?;
    crate::window::obey(&window, crate::window::Request::Front);
    Some(win.label.clone())
}

/// Opens a project in a window of its own: the one it has comes to the front, else a new one is made.
/// The one way for every door (project bar, start page, `codedeck <folder>`, desktop notice), so that a
/// project does not end up in two windows (2026-12-13). Callable from any thread but the main one's command handlers
/// (building a window waits for the main thread).
/// `view`: what it is to show, a view of the deck or a session in it.
pub fn open(app: &AppHandle, project: Project, view: Option<String>) -> Result<String, String> {
    if let Some(label) = front_of(app, &project.root) {
        show_view(app, &label, view);
        return Ok(label);
    }
    let windows = app.state::<Windows>();
    let label = format!("w{}", windows.next.fetch_add(1, Ordering::Relaxed) + 1);
    crate::recent::remember(&project.root);
    // A project with a window is one of mine (docs/UEBERSICHT.md, "Meine Projekte")
    crate::projects::add(&project.root);
    let bridge = bridge_for(app, &project.root);
    let current = Arc::new(Current(RwLock::new(Arc::new(project))));
    let watch = Watch::start(app.clone(), label.clone(), current.clone()).map_err(|e| e.to_string())?;
    let win = Arc::new(Win {
        label: label.clone(),
        current,
        watch,
        bridge: Mutex::new(bridge.clone()),
        title_status: Mutex::new(String::new()),
        waiting: Mutex::new((0, false)),
        summary: Mutex::new(serde_json::Value::Null),
        drawn_icon: Mutex::new(false),
        arrival: Mutex::new(view),
    });
    // Known before the page loads: it asks for its project at once
    windows.all.locked().insert(label.clone(), win.clone());
    let built = WebviewWindowBuilder::new(app, &label, WebviewUrl::default())
        .title(crate::title_of(&win))
        .inner_size(1440.0, 900.0)
        .min_inner_size(280.0, 400.0)
        .background_color(tauri::window::Color(2, 6, 23, 255))
        .build();
    if let Err(e) = built {
        windows.all.locked().remove(&label);
        return Err(e.to_string());
    }
    bridge.show_in(app, &label);
    // The first project window (opened at the start or from the start page, which then steps back)
    // fills the screen (user, 2026-11-19): the project list is in it. A further one, e.g. for a second
    // monitor, comes with a margin to the screen's edges (user, 2026-11-17).
    // Off this thread: placing waits for the window manager, and `open` may run on the main thread
    let first = windows.all.locked().len() == 1;
    if let Some(window) = app.get_webview_window(&label) {
        let app = app.clone();
        std::thread::spawn(move || {
            if first {
                if let Err(e) = window.maximize() {
                    eprintln!("codedeck: maximizing the window: {e}");
                }
            } else {
                crate::window::place_with_margin(&app, &window);
            }
        });
    }
    crate::set_title(app, &win);
    crate::exclude_scratch(app, &win);
    overview_changed(app);
    Ok(label)
}

// ── The overview (docs/UEBERSICHT.md) ─────────────────────────────────────────

/// The label of the overview: one window for every project, no project of its own.
pub const OVERVIEW: &str = "overview";
/// Size of the overview's window, in logical pixels: projects, sessions and the chosen one side by side.
const OVERVIEW_SIZE: (f64, f64) = (1280.0, 800.0);

/// Machine setting: the overview stands in its own window beside the project windows, instead of lying
/// over a project when asked for (docs/PROJEKTE-UND-SESSIONS.md 4). Kept for the next start.
const OVERVIEW_APART: &str = "overviewApart";

pub fn overview_apart() -> bool {
    crate::config::machine_settings().get(OVERVIEW_APART).and_then(|v| v.as_bool()) == Some(true)
}

/// Gives the overview a window of its own, or takes it back over the projects. Its window goes only where
/// a project window is left to show it.
pub fn set_overview_apart(app: &AppHandle, apart: bool) -> Result<(), String> {
    crate::config::set_machine_setting(OVERVIEW_APART, if apart { true.into() } else { serde_json::Value::Null })?;
    crate::window::settings_changed(app);
    if apart {
        return overview_to_front(app);
    }
    if !app.state::<Windows>().all().is_empty()
        && let Some(window) = app.get_webview_window(OVERVIEW)
    {
        let _ = window.hide();
        crate::tray::refresh(app);
    }
    Ok(())
}

/// The overview's window to the front, shown if it is not; never away.
pub fn overview_to_front(app: &AppHandle) -> Result<(), String> {
    match app.get_webview_window(OVERVIEW) {
        Some(window) if window.is_visible().unwrap_or(false) => {
            crate::window::obey(&window, crate::window::Request::Front);
            Ok(())
        }
        _ => show_overview(app, None),
    }
}

/// The user closed the overview's window (it hides): it no longer stands apart, or the project windows
/// would have no way to it but bringing back what was just closed. Without a project window it is the
/// start page, and what was chosen stays.
pub fn overview_closed(app: &AppHandle) {
    if overview_apart()
        && !app.state::<Windows>().all().is_empty()
        && let Err(e) = set_overview_apart(app, false)
    {
        eprintln!("codedeck: overview: {e}");
    }
}

/// One of my projects, as the overview shows it, with its window or without.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewProject {
    /// The label of its window; `None` while it has none
    pub label: Option<String>,
    pub name: String,
    pub path: String,
    /// Its colour, `#rrggbb`, until the user picks a mark
    pub color: String,
    /// Its sessions and what waits; `None` without a window (until sessions are kept without one)
    pub state: Option<crate::bridge::AssistantState>,
    /// What its window reported (git, workbench); `null` until it did
    pub summary: serde_json::Value,
    /// Its window has the focus or had it last
    pub front: bool,
    /// On my list of projects (an open window of a project taken off the list is not)
    pub listed: bool,
    /// Its window is loaded and shown (not hidden from the overview)
    pub visible: bool,
    /// Its folder no longer exists; it can only be taken off the list
    pub missing: bool,
    /// In the project bar (E8)
    pub pinned: bool,
    /// Its place among the pinned in the bar; `None`: the order of the list
    pub bar_place: Option<usize>,
    /// The AI configuration its last session was started with: the default of the next
    pub account: Option<String>,
    /// Its mark, as chosen; `null`: the first letter on its colour
    pub mark: serde_json::Value,
    /// Its place among the projects shown lately, 0 the newest; `None` when not among them
    pub recent: Option<usize>,
    /// What its planning files say, in one line (U8.3); `None` without any
    pub plan: Option<crate::guides::PlanLine>,
}

/// The overview's view of my projects in their order, then open windows of projects not on the list.
pub fn overview_state(app: &AppHandle) -> Vec<OverviewProject> {
    let last = crate::window::last_label(app);
    let mut open = app.state::<Windows>().all();
    open.sort_by_key(|w| w.label.trim_start_matches('w').parse::<u32>().unwrap_or(0));
    let listed = crate::projects::list_with_missing();
    let recent = crate::recent::order();
    let mut starts = crate::projects::Starts::read();
    let mut entry = |root: &Path, win: Option<&Arc<Win>>, listed: Option<&crate::projects::Listed>| {
        let [r, g, b] = crate::icon::project_color(root);
        OverviewProject {
            label: win.map(|w| w.label.clone()),
            name: root.file_name().map_or_else(|| "/".into(), |n| n.to_string_lossy().into_owned()),
            path: root.display().to_string(),
            color: format!("#{r:02x}{g:02x}{b:02x}"),
            // A folder that is gone gets no bridge: it would start hearing a path that is not there
            state: root.is_dir().then(|| bridge_for(app, root).state_for_overview(&mut starts)),
            missing: !root.is_dir(),
            summary: win.map_or(serde_json::Value::Null, |w| w.summary.locked().clone()),
            front: win.is_some_and(|w| last.as_deref() == Some(w.label.as_str())),
            listed: listed.is_some(),
            pinned: listed.is_some_and(|l| l.pinned),
            bar_place: listed.and_then(|l| l.bar_place),
            account: listed.and_then(|l| l.account.clone()),
            mark: listed.and_then(|l| l.mark.clone()).unwrap_or(serde_json::Value::Null),
            visible: win.and_then(|w| app.get_webview_window(&w.label)).is_some_and(|w| w.is_visible().unwrap_or(false)),
            recent: recent.iter().position(|p| p == root),
            plan: if root.is_dir() { crate::guides::line_at(root) } else { None },
        }
    };
    let window_of = |root: &Path| open.iter().find(|w| w.current.get().root == root);
    let mut all: Vec<OverviewProject> = listed.iter().map(|p| entry(&p.path, window_of(&p.path), Some(p))).collect();
    for w in &open {
        let root = w.current.get().root.clone();
        if !listed.iter().any(|p| p.path == root) {
            all.push(entry(&root, Some(w), None));
        }
    }
    all
}

/// Opens the window of one of my projects, or brings it to the front if it is open.
pub fn show_project(app: &AppHandle, path: &Path, view: Option<String>) -> Result<(), String> {
    // Asked before the folder is opened: a window whose folder is gone can still be shown
    if let Some(label) = front_of(app, path) {
        show_view(app, &label, view);
        return Ok(());
    }
    open(app, Project::open(path)?, view).map(drop)
}

/// Tells a window that is there already what to show.
pub fn show_view(app: &AppHandle, label: &str, view: Option<String>) {
    use tauri::Emitter;
    if let Some(view) = view {
        let _ = app.emit_to(label, "open_view", view);
    }
}

/// One of my projects by its folder, with the bridge that hears its sessions: for what the overview asks of
/// a project no window shows. Any other folder is refused.
pub fn known_project(app: &AppHandle, root: &Path) -> Result<(Arc<Bridge>, Project), String> {
    let bridge = app.state::<Bridges>().0.locked().get(root).cloned().ok_or_else(|| format!("{}: not one of my projects", root.display()))?;
    Ok((bridge, Project::open(root)?))
}

/// Tells the overview that something it shows changed; it asks for the state again.
pub fn overview_changed(app: &AppHandle) {
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri::Emitter;
    // Told once for what comes together: a working session reports several times a second, and each
    // telling makes every window ask for the state of every project (`overview_state`)
    static DUE: AtomicBool = AtomicBool::new(false);
    if DUE.swap(true, Ordering::AcqRel) {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(150));
        DUE.store(false, Ordering::Release);
        // Every window: the overview, and the project list of every project window
        let _ = app.emit("overview_changed", ());
        // What waits shows in the tray too
        crate::tray::refresh(&app);
    });
}

/// The tray and `Ctrl+Alt+L` (docs/UMSETZUNG.md "Projektliste im Fenster statt Übersicht", step d): the project
/// window used last to the front, or away when it is in front; without a project window the start page
/// the same way. Hidden or covered, it comes forward; only in front it goes. Off the main thread.
pub fn front_or_away(app: &AppHandle) -> Result<(), String> {
    bring(app, true)
}

/// `codedeck` without a folder while CodeDeck runs: like `front_or_away`, but in front it stays.
pub fn to_front(app: &AppHandle) -> Result<(), String> {
    bring(app, false)
}

fn bring(app: &AppHandle, away: bool) -> Result<(), String> {
    use crate::window::{in_front, obey, Request};
    let project = crate::window::last_label(app)
        .and_then(|l| app.get_webview_window(&l))
        .or_else(|| app.state::<Windows>().all().iter().find_map(|w| app.get_webview_window(&w.label)));
    match project {
        Some(window) if away && in_front(app, &window) => obey(&window, Request::Hide),
        Some(window) => obey(&window, Request::Front),
        None => match app.get_webview_window(OVERVIEW) {
            Some(start) if away && in_front(app, &start) => {
                let _ = start.hide();
            }
            Some(start) if start.is_visible().unwrap_or(false) => obey(&start, Request::Front),
            _ => toggle_overview(app)?,
        },
    }
    crate::tray::refresh(app);
    Ok(())
}

/// The start page's window, shown at once or not (`visible`). Made in one place: hidden at login, shown
/// when first asked for.
fn build_overview(app: &AppHandle, visible: bool) -> Result<tauri::WebviewWindow, String> {
    WebviewWindowBuilder::new(app, OVERVIEW, WebviewUrl::App("index.html?view=overview".into()))
        .title(crate::tray::overview_title())
        .inner_size(OVERVIEW_SIZE.0, OVERVIEW_SIZE.1)
        .min_inner_size(760.0, 420.0)
        .background_color(tauri::window::Color(2, 6, 23, 255))
        .visible(visible)
        .build()
        .map_err(|e| e.to_string())
}

/// The overview, made but not shown (CodeDeck started at login): its page runs, so it hears what
/// happens, and the tray shows it in the middle of the start monitor the first time.
pub fn hidden_overview(app: &AppHandle) -> Result<(), String> {
    if app.get_webview_window(OVERVIEW).is_some() {
        return Ok(());
    }
    build_overview(app, false)?;
    crate::tray::refresh(app);
    Ok(())
}

/// The monitor of the project window closed last: after the last one, the start page shows there,
/// not on the monitor it stood on before (user, 2026-11-21: it came up a screen further left).
static CLOSED_ON: std::sync::Mutex<Option<tauri::Monitor>> = std::sync::Mutex::new(None);

/// Notes where a project window is about to close, before it is gone and has no monitor to ask.
pub fn closing(window: &tauri::Window) {
    if let (Ok(Some(monitor)), Ok(mut closed)) = (window.current_monitor(), CLOSED_ON.lock()) {
        *closed = Some(monitor);
    }
}

/// Whether the start page has been shown since CodeDeck started.
static OVERVIEW_SHOWN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// A project window got the focus: its project counts as used last (the project bar's "Last used", the
/// project CodeDeck opens at its next start).
pub fn used(app: &AppHandle, label: &str) {
    if let Some(win) = app.state::<Windows>().all().into_iter().find(|w| w.label == label) {
        crate::recent::remember(&win.current.get().root);
    }
}

/// The project used last whose folder is still there: the one CodeDeck opens when started without a
/// folder, unless the start page is wanted (machine setting `startWith`).
pub fn last_project() -> Option<Project> {
    if crate::config::machine_settings().get(START_WITH).and_then(|v| v.as_str()) == Some("startPage") {
        return None;
    }
    // Only one still on my list: one taken off it must not come back by itself (review, 2026-12-19)
    let listed = crate::projects::list();
    crate::recent::order().into_iter().filter(|p| p.is_dir() && listed.iter().any(|l| &l.path == p)).find_map(|p| Project::open(&p).ok())
}

/// Machine setting: what a start without a folder shows, the last project (unset) or the start page.
const START_WITH: &str = "startWith";

/// Shows the start page after the last project window closed, on that window's monitor.
pub fn start_page_after_close(app: &AppHandle) -> Result<(), String> {
    let monitor = CLOSED_ON.lock().ok().and_then(|mut m| m.take());
    show_overview(app, monitor)
}

/// Shows the overview, or hides it when it is shown; opens it the first time.
pub fn toggle_overview(app: &AppHandle) -> Result<(), String> {
    show_overview(app, None)
}

/// Hides the start page when it is shown; otherwise shows it, on `monitor` if given, else on the
/// one it stood on.
fn show_overview(app: &AppHandle, monitor: Option<tauri::Monitor>) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(OVERVIEW) {
        if window.is_visible().unwrap_or(false) {
            let _ = window.hide();
            crate::tray::refresh(app);
        } else {
            // Shown the first time (made hidden at the start), it has stood nowhere yet: the window
            // manager put the hidden window at 0,0, on whatever monitor that is, not the main one
            // (user, 2026-11-23). Then it starts where a project window would
            let monitor = match monitor {
                Some(m) => Some(m),
                None if !OVERVIEW_SHOWN.swap(true, Ordering::Relaxed) => crate::window::start_monitor(app),
                None => None,
            };
            let _ = window.show();
            let _ = window.unminimize();
            // In the middle of its monitor: shown again, the window manager may put it elsewhere
            // (user, 2026-11-17)
            crate::window::center(&window, OVERVIEW_SIZE.0, OVERVIEW_SIZE.1, monitor).map_err(|e| e.to_string())?;
            // To the front as a taskbar asks for it: asked by the window itself, Cinnamon refuses the
            // focus and the start page stayed behind the other windows (user, 2026-11-19: after the last
            // project window closed, it had to be dug out)
            crate::window::obey(&window, crate::window::Request::Front);
            eprintln!("codedeck: start page shown");
            crate::tray::refresh(app);
        }
        return Ok(());
    }
    let window = build_overview(app, true)?;
    OVERVIEW_SHOWN.store(true, Ordering::Relaxed);
    crate::window::center(&window, OVERVIEW_SIZE.0, OVERVIEW_SIZE.1, monitor.or_else(|| crate::window::start_monitor(app))).map_err(|e| e.to_string())?;
    crate::tray::refresh(app);
    Ok(())
}
