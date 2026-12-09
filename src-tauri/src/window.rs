//! Window placement and the global shortcuts. `center` puts the start page (the project management,
//! T44) in the middle of its monitor; `place_with_margin` puts a further project window into the
//! work area. The narrow column at the screen's edge (`set_compact`, the sidebar of
//! docs/SEITENLEISTE.md and later the start page) is gone with the start page's new form.

use crate::Locked;
use std::sync::Mutex;

use tauri::{PhysicalPosition, PhysicalSize, WebviewWindow};

/// Waits (briefly) until the desktop took a change: `done` says when.
fn settle(mut done: impl FnMut() -> tauri::Result<bool>) -> tauri::Result<()> {
    for _ in 0..30 {
        if done()? {
            break;
        }
        std::thread::sleep(std::time::Duration::from_millis(10));
    }
    Ok(())
}

/// Puts the window at `x`, `y` with the inside `w` × `h`: first it shrinks where it gets smaller,
/// then it moves, then it grows. So it never reaches over the monitor's edge on the way, which
/// makes the desktop push it onto the next monitor, where it flickers. (Measured with three
/// monitors under Cinnamon: place and size set together, or one after the other in either order,
/// landed on the next monitor first; these three steps stay on the monitor, about a frame each.)
/// Then checks, and sets again what the desktop still moved. Says where it ended up.
fn place(window: &WebviewWindow, x: i32, y: i32, w: u32, h: u32) -> tauri::Result<String> {
    // Under Wayland the compositor places windows and ignores (or refuses) a position: only the size
    if !crate::platform::abilities().place_windows {
        window.set_size(PhysicalSize::new(w, h))?;
        return Ok(format!("size only {w}x{h} (the desktop places windows)"));
    }
    let now = window.inner_size()?;
    let resize = |w: u32, h: u32| -> tauri::Result<()> {
        window.set_size(PhysicalSize::new(w, h))?;
        settle(|| {
            let s = window.inner_size()?;
            Ok(s.width.abs_diff(w) <= 2 && s.height.abs_diff(h) <= 2)
        })
    };
    let (small_w, small_h) = (w.min(now.width), h.min(now.height));
    if (small_w, small_h) != (now.width, now.height) {
        resize(small_w, small_h)?;
    }
    window.set_position(PhysicalPosition::new(x, y))?;
    settle(|| {
        let at = window.outer_position()?;
        Ok((at.x - x).abs() <= 2 && (at.y - y).abs() <= 2)
    })?;
    if (small_w, small_h) != (w, h) {
        resize(w, h)?;
    }
    let mut tries = Vec::new();
    for _ in 0..4 {
        let (at, inside) = (window.outer_position()?, window.inner_size()?);
        tries.push(format!("{},{} {}x{}", at.x, at.y, inside.width, inside.height));
        if (at.x - x).abs() <= 2 && (at.y - y).abs() <= 2 && inside.width.abs_diff(w) <= 2 {
            break;
        }
        window.set_size(PhysicalSize::new(w, h))?;
        window.set_position(PhysicalPosition::new(x, y))?;
        std::thread::sleep(std::time::Duration::from_millis(60));
    }
    Ok(tries.join(" "))
}

/// The monitor CodeDeck starts on (user, 2026-11-18): the main screen unless the setting
/// `startMonitor` says `"last"`, where the window manager's choice stands.
pub fn start_monitor(app: &AppHandle) -> Option<tauri::Monitor> {
    let keep = crate::config::machine_settings().get("startMonitor").and_then(|v| v.as_str().map(String::from)).as_deref() == Some("last");
    if keep {
        None
    } else {
        app.primary_monitor().ok().flatten()
    }
}

/// Margin of a new project window to the screen's edges, in logical pixels.
const MARGIN: f64 = 25.0;

/// Puts a further project window into the work area of the start monitor, `MARGIN` from its edges
/// (user, 2026-11-17). The start page used to stand at the left edge and was left free; since it is
/// a window in the middle (T44) it steps back when a project opens.
pub fn place_with_margin(app: &AppHandle, window: &WebviewWindow) {
    let run = || -> tauri::Result<()> {
        let monitor = match start_monitor(app) {
            Some(m) => Some(m),
            None => window.current_monitor()?,
        };
        let Some(monitor) = monitor else { return Ok(()) };
        let area = *monitor.work_area();
        let margin = (MARGIN * monitor.scale_factor()).round() as i32;
        let (left, top) = (area.position.x + margin, area.position.y + margin);
        let width = (area.size.width as i32 - 2 * margin).max(400) as u32;
        let height = (area.size.height as i32 - 2 * margin).max(300) as u32;
        // The size set is the inside, the position the outside: the frame counts
        let (inner, outer) = (window.inner_size()?, window.outer_size()?);
        let (frame_w, frame_h) = (outer.width.saturating_sub(inner.width), outer.height.saturating_sub(inner.height));
        place(window, left, top, width.saturating_sub(frame_w), height.saturating_sub(frame_h))?;
        Ok(())
    };
    if let Err(e) = run() {
        eprintln!("codedeck: placing the window: {e}");
    }
}

/// Puts the window in the middle of `monitor` (else the one it is on), its inside `width` × `height`
/// logical pixels, but never larger than the work area leaves room for.
pub fn center(window: &WebviewWindow, width: f64, height: f64, monitor: Option<tauri::Monitor>) -> tauri::Result<()> {
    let monitor = match monitor {
        Some(m) => Some(m),
        None => window.current_monitor()?,
    };
    let Some(monitor) = monitor else { return window.set_size(tauri::LogicalSize::new(width, height)) };
    let area = *monitor.work_area();
    let scale = monitor.scale_factor();
    if window.is_maximized()? {
        window.unmaximize()?;
    }
    let (inner, outer) = (window.inner_size()?, window.outer_size()?);
    let (frame_w, frame_h) = (outer.width.saturating_sub(inner.width), outer.height.saturating_sub(inner.height));
    let room = (MARGIN * scale).round() as u32 * 2;
    let w = ((width * scale).round() as u32).min(area.size.width.saturating_sub(room + frame_w));
    let h = ((height * scale).round() as u32).min(area.size.height.saturating_sub(room + frame_h));
    let x = area.position.x + (area.size.width.saturating_sub(w + frame_w) / 2) as i32;
    let y = area.position.y + (area.size.height.saturating_sub(h + frame_h) / 2) as i32;
    let landed = place(window, x, y, w, h)?;
    eprintln!("codedeck: {} in the middle: {w}x{h} at {x},{y}; landed at {landed}", window.label());
    Ok(())
}

// ── Global shortcuts ───────────────────────────────────────────────────────────
//
// The process holds the shortcut for all its windows (D25). Which window was used last it knows
// from their focus events.

use std::time::Duration;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, Shortcut, ShortcutEvent, ShortcutState};

/// The one global shortcut (Ctrl+Alt+C, show or hide, did nearly the same and is gone, user
/// 2026-11-20). Brings CodeDeck to the front, or away when it is in front: the project window used last, without
/// one the start page.
const TO_FRONT: &str = "Ctrl+Alt+L";
/// How often the process tries again to hold a shortcut another program holds.
const RETRY: Duration = Duration::from_secs(15);

/// What a shortcut asks of one window.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Request {
    Hide,
    /// Show and take the focus
    Front,
}

/// Where the global shortcuts stand, for the settings.
#[derive(Serialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutStatus {
    pub keys: Vec<ShortcutInfo>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ShortcutInfo {
    pub keys: &'static str,
    /// "sidebar" (the one left; the name is kept for the interface)
    pub action: &'static str,
    /// "here": CodeDeck holds it · "taken": another program holds it · "unsupported": the desktop
    /// has no global shortcuts (Wayland)
    pub state: &'static str,
}

#[derive(Default)]
pub struct Shortcuts {
    status: Mutex<ShortcutStatus>,
    /// The window used last: the one a shortcut brings back
    last: Mutex<Option<String>>,
    /// When each window last lost the focus: a click on the tray icon takes it a moment before the
    /// click arrives, and the window counts as in front still (`in_front`)
    lost: Mutex<std::collections::HashMap<String, std::time::Instant>>,
}

impl Shortcuts {
    pub fn get(&self) -> ShortcutStatus {
        self.status.locked().clone()
    }
}

/// Notes focus changes: the window used last is the one a shortcut brings back. A window that gets
/// the focus is in sight, whoever showed it: the next press hides again.
pub fn focus_changed(app: &AppHandle, label: &str, focused: bool) {
    if !focused {
        app.state::<Shortcuts>().lost.locked().insert(label.to_string(), std::time::Instant::now());
    }
    if focused {
        let shortcuts = app.state::<Shortcuts>();
        *shortcuts.last.locked() = Some(label.to_string());
    }
}

/// Whether a window is in front: it has the focus, or had it a moment ago (the tray icon, the panel
/// of the desktop, takes it just before its click arrives).
pub fn in_front(app: &AppHandle, window: &WebviewWindow) -> bool {
    if !window.is_visible().unwrap_or(false) {
        return false;
    }
    window.is_focused().unwrap_or(false)
        || app.state::<Shortcuts>().lost.locked().get(window.label()).is_some_and(|at| at.elapsed() < Duration::from_millis(700))
}

/// The label of the project window used last, if it is still there.
pub fn last_label(app: &AppHandle) -> Option<String> {
    app.state::<Shortcuts>().last.locked().clone().filter(|l| l != crate::windows::OVERVIEW && app.get_webview_window(l).is_some())
}

/// Where each window was when it was hidden. Shown again, X11 window managers sometimes place a
/// window somewhere else (seen: about 50 pixels to the right, the frame's width); it goes back here.
static HIDDEN_AT: std::sync::LazyLock<Mutex<std::collections::HashMap<String, PhysicalPosition<i32>>>> =
    std::sync::LazyLock::new(|| Mutex::new(std::collections::HashMap::new()));

fn hide(window: &WebviewWindow) {
    if let Ok(at) = window.outer_position() {
        HIDDEN_AT.locked().insert(window.label().to_string(), at);
    }
    let _ = window.hide();
}

/// Shows a window, at the place it had when it was hidden.
fn show(window: &WebviewWindow) {
    let was_hidden = !window.is_visible().unwrap_or(true);
    let _ = window.show();
    let _ = window.unminimize();
    let at = HIDDEN_AT.locked().remove(window.label());
    if let (true, Some(at), true) = (was_hidden, at, crate::platform::abilities().place_windows) {
        let _ = window.set_position(at);
        // The window manager may place it once more right after mapping it: set it again then
        let window = window.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(80));
            if window.outer_position().is_ok_and(|now| now != at) {
                let _ = window.set_position(at);
            }
        });
    }
}

/// Does what a shortcut asks of one window.
pub fn obey(window: &WebviewWindow, request: Request) {
    match request {
        Request::Hide => hide(window),
        Request::Front => {
            show(window);
            let _ = window.set_focus();
            // Asked by the window itself, Cinnamon refuses the focus and only marks it in the
            // taskbar; asked as a pager (what a taskbar does on a click), it grants it
            let title = window.title().unwrap_or_default();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(50));
                activate_as_pager(&title);
            });
        }
    }
}

/// Tells every window that a setting of this machine changed.
pub fn settings_changed(app: &AppHandle) {
    let _ = app.emit("settings_changed", ());
    // The language may have changed: the overview's title and the tray speak it too
    if let Some(overview) = app.get_webview_window(crate::windows::OVERVIEW) {
        let _ = overview.set_title(&crate::tray::overview_title());
    }
    crate::tray::refresh(app);
}

/// Asks the window manager to activate the window of this process with this title the way a pager
/// or taskbar does (`_NET_ACTIVE_WINDOW` with source 2). X11 only; elsewhere nothing happens.
fn activate_as_pager(title: &str) -> Option<()> {
    // Under Wayland only XWayland answers, and it cannot raise native windows
    if !crate::platform::get().x11 {
        return None;
    }
    let me = std::process::id();
    activate_x11(|windows| {
        let mine: Vec<&X11Window> = windows.iter().filter(|w| w.pid == Some(me)).collect();
        // Several windows of this process: the one with the title; one alone needs no title
        mine.iter().find(|w| w.name == title).or_else(|| (mine.len() == 1).then(|| &mine[0])).map(|w| w.id)
    })
}

/// A top-level window as the X11 window manager lists it.
pub struct X11Window {
    pub id: u32,
    /// The process that owns it, if it says
    pub pid: Option<u32>,
    /// Its title (`_NET_WM_NAME`)
    pub name: String,
}

/// Activates the window `choose` picks from all the window manager lists, as a pager asks (source 2):
/// Cinnamon grants the focus then, see [`obey`]. X11 only; `None` when nothing was chosen or sent.
pub fn activate_x11(choose: impl FnOnce(&[X11Window]) -> Option<u32>) -> Option<()> {
    use x11rb::connection::Connection;
    use x11rb::protocol::xproto::{AtomEnum, ClientMessageEvent, ConnectionExt, EventMask};
    let (conn, screen) = x11rb::connect(None).ok()?;
    let root = conn.setup().roots.get(screen)?.root;
    let atom = |name: &str| conn.intern_atom(false, name.as_bytes()).ok()?.reply().ok().map(|r| r.atom);
    let (clients, pid_atom, active) = (atom("_NET_CLIENT_LIST")?, atom("_NET_WM_PID")?, atom("_NET_ACTIVE_WINDOW")?);
    let (name_atom, utf8) = (atom("_NET_WM_NAME")?, atom("UTF8_STRING")?);
    let list = conn.get_property(false, root, clients, AtomEnum::WINDOW, 0, 4096).ok()?.reply().ok()?;
    let windows: Vec<X11Window> = list
        .value32()?
        .map(|id| X11Window {
            id,
            pid: conn.get_property(false, id, pid_atom, AtomEnum::CARDINAL, 0, 1).ok().and_then(|c| c.reply().ok()).and_then(|r| r.value32().and_then(|mut v| v.next())),
            name: conn.get_property(false, id, name_atom, utf8, 0, 1024).ok().and_then(|c| c.reply().ok()).map(|r| String::from_utf8_lossy(&r.value).into_owned()).unwrap_or_default(),
        })
        .collect();
    let window = choose(&windows)?;
    let event = ClientMessageEvent::new(32, window, active, [2, x11rb::CURRENT_TIME, 0, 0, 0]);
    conn.send_event(false, root, EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY, event).ok()?;
    conn.flush().ok()
}

/// The shortcut was pressed: CodeDeck to the front from anywhere, or away when it is in front
/// (docs/UMSETZUNG.md "Projektliste im Fenster statt Übersicht", step d).
fn pressed(app: &AppHandle, shortcut: &Shortcut) {
    if shortcut.id() != parse(TO_FRONT).id() {
        return;
    }
    let app = app.clone();
    std::thread::spawn(move || {
        if let Err(e) = crate::windows::front_or_away(&app) {
            eprintln!("codedeck: to the front: {e}");
        }
    });
}

fn parse(keys: &str) -> Shortcut {
    keys.parse().expect("a valid shortcut")
}

/// The plugin, with the handler for the shortcut.
pub fn plugin() -> tauri::plugin::TauriPlugin<tauri::Wry> {
    tauri_plugin_global_shortcut::Builder::new()
        .with_handler(|app, shortcut, event: ShortcutEvent| {
            if event.state == ShortcutState::Pressed {
                pressed(app, shortcut);
            }
        })
        .build()
}

/// Tries to hold the shortcut, now and again later while another program holds them.
/// Runs in its own thread: registering waits for the main thread.
pub fn claim_shortcuts(app: AppHandle) {
    let wayland = !crate::platform::abilities().global_shortcuts;
    std::thread::spawn(move || loop {
        let mut keys = Vec::new();
        for (keys_text, action) in [(TO_FRONT, "toFront")] {
            let shortcut = parse(keys_text);
            let manager = app.global_shortcut();
            let state = if wayland {
                "unsupported"
            } else if manager.is_registered(shortcut) || manager.register(shortcut).is_ok() {
                "here"
            } else {
                "taken"
            };
            keys.push(ShortcutInfo { keys: keys_text, action, state });
        }
        let settled = keys.iter().all(|k| k.state == "here" || k.state == "unsupported");
        let changed = {
            let kept = app.state::<Shortcuts>();
            let mut kept = kept.status.locked();
            let changed = kept.keys.iter().map(|k| k.state).ne(keys.iter().map(|k| k.state));
            kept.keys = keys;
            changed
        };
        if changed {
            let _ = app.emit("shortcuts_changed", ());
        }
        if settled {
            return;
        }
        std::thread::sleep(RETRY);
    });
}
