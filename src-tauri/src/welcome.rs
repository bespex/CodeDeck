//! The welcome at the start: what CodeDeck looked for on this computer, how much each matters and
//! what it does for CodeDeck. It has a window of its own (`?view=welcome`): the start page is too
//! narrow for it, and at the very first start there may be no project window. It shows at every
//! start with a window until the user turns it off, and again when something essential that was
//! there then has gone missing. Its second page explains the project list. The help on the project
//! window (`window_help_due`) shows in the first project window of a start, also until turned off.

use serde::Serialize;
use serde_json::{json, Value};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::platform::Platform;

/// The window's label.
pub const LABEL: &str = "welcome";

/// The machine setting: `{ "off": true, "essentials": [ids found when it was turned off] }`.
const SETTING: &str = "welcome";

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Found,
    Missing,
    /// There, but CodeDeck can do less with it (Wayland)
    Limited,
}

#[derive(Serialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "camelCase")]
pub enum Urgency {
    /// Without it CodeDeck does not do its job
    Essential,
    /// Without it some of CodeDeck is missing
    Helpful,
    /// It makes things nicer
    NiceToHave,
}

/// One thing CodeDeck looked for. The interface writes what it does for CodeDeck from `kind`, in
/// the language of the interface; a coding tool's name and page come from its adapter.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Check {
    /// Unique: "tool:<id>", "git", "tmux", "terminal", "windows", "tray", "clipboard", or a viewer's program
    pub id: String,
    /// "tool", "git", "tmux", "terminal", "windows", "tray", "clipboard", "viewer"
    pub kind: &'static str,
    pub name: String,
    pub url: Option<String>,
    pub status: Status,
    /// What was found: a version, a program, the window system
    pub detail: Option<String>,
    pub urgency: Urgency,
    /// The command that installs it, where it is known (Debian family)
    pub install: Option<String>,
}

/// The viewers of be spex (Qiew) CodeDeck hands files to: name, program.
const VIEWERS: &[(&str, &str)] = &[
    ("Marq", "marq"),
    ("Dirq", "dirq"),
    ("Hyqe", "hyqe"),
    ("Jayq", "jayq"),
    ("Xaq", "xaq"),
    ("Cusq", "cusq"),
    ("Maiqe", "maiqe"),
    ("Trisq", "trisq"),
    ("Shoqe", "shoqe"),
];

/// Everything CodeDeck looks for, in the order shown: essential first.
pub fn checks(platform: &Platform) -> Vec<Check> {
    let apt = crate::terminal::on_path("apt-get");
    let install = |package: &str| apt.then(|| format!("sudo apt install {package}"));
    let found = |yes: bool| if yes { Status::Found } else { Status::Missing };
    // One coding tool is essential, any one: with one there, the others are no more than an offer
    // (a colleague with Claude Code only found the missing others too loud, user 2026-12-17). With
    // none, each is what is missing; the interface names them together as one need
    let tools: Vec<Check> = crate::harness::all()
        .iter()
        .map(|h| Check {
            id: format!("tool:{}", h.id()),
            kind: "tool",
            name: h.name().to_string(),
            url: h.homepage().map(String::from),
            status: found(h.installed().is_some()),
            detail: None,
            urgency: Urgency::Essential,
            install: None,
        })
        .collect();
    let (mut all, others) = tools_in_order(tools);
    all.push(Check {
        id: "git".into(),
        kind: "git",
        name: "git".into(),
        url: Some("https://git-scm.com".into()),
        status: found(platform.git.is_some()),
        detail: platform.git.as_deref().map(|v| v.trim_start_matches("git version ").to_string()),
        urgency: Urgency::Essential,
        install: platform.git.is_none().then(|| install("git")).flatten(),
    });
    all.push(Check {
        id: "tmux".into(),
        kind: "tmux",
        name: "tmux".into(),
        url: Some("https://github.com/tmux/tmux/wiki".into()),
        status: found(platform.tmux.is_some()),
        detail: platform.tmux.as_deref().map(|v| v.trim_start_matches("tmux ").to_string()),
        urgency: Urgency::Essential,
        install: platform.tmux.is_none().then(|| install("tmux")).flatten(),
    });
    all.push(Check {
        id: "terminal".into(),
        kind: "terminal",
        name: "Terminal".into(),
        url: None,
        status: found(platform.terminal.is_some()),
        detail: platform.terminal.as_ref().map(|t| t.name()),
        urgency: Urgency::Helpful,
        install: None,
    });
    all.push(Check {
        id: "windows".into(),
        kind: "windows",
        name: "X11 / Wayland".into(),
        url: None,
        status: if platform.x11 { Status::Found } else { Status::Limited },
        detail: Some(if platform.wayland { "Wayland" } else if platform.x11 { "X11" } else { "?" }.into()),
        urgency: Urgency::Helpful,
        install: None,
    });
    all.push(Check {
        id: "tray".into(),
        kind: "tray",
        name: "Tray".into(),
        url: None,
        status: found(platform.tray),
        detail: None,
        urgency: Urgency::Helpful,
        install: None,
    });
    // Pasting a screenshot or copied files into the prompt of a deck session reads the clipboard
    // through these (`clipboard.rs`): xclip under X11, wl-paste of wl-clipboard under Wayland
    let (clip_name, clip_program, clip_package) = if platform.wayland { ("wl-clipboard", "wl-paste", "wl-clipboard") } else { ("xclip", "xclip", "xclip") };
    let clip_here = crate::platform::find_program(clip_program).is_some();
    all.push(Check {
        id: "clipboard".into(),
        kind: "clipboard",
        name: clip_name.into(),
        url: None,
        status: found(clip_here),
        detail: None,
        urgency: Urgency::Helpful,
        install: (!clip_here).then(|| install(clip_package)).flatten(),
    });
    for (name, program) in VIEWERS {
        let here = crate::platform::find_program(program).is_some();
        all.push(Check {
            id: (*program).into(),
            kind: "viewer",
            name: (*name).into(),
            url: Some(format!("https://bespex.github.io/{program}/")),
            status: found(here),
            detail: None,
            // Marq and Dirq take comments for the AI (--annotate), Dirq also takes over the diffs of
            // Changes: without them part of CodeDeck is missing (user, 2026-11-22)
            urgency: if matches!(*program, "marq" | "dirq") { Urgency::Helpful } else { Urgency::NiceToHave },
            install: None,
        });
    }
    // The tools not installed, last and quiet
    all.extend(others);
    all
}

/// The coding tools as the list shows them: those installed first; the others are an offer, at the
/// end of the list. When none is installed, all of them stay where they are, essential.
fn tools_in_order(tools: Vec<Check>) -> (Vec<Check>, Vec<Check>) {
    if tools.iter().all(|c| c.status != Status::Found) {
        return (tools, Vec::new());
    }
    let (here, others): (Vec<Check>, Vec<Check>) = tools.into_iter().partition(|c| c.status == Status::Found);
    (here, others.into_iter().map(|c| Check { urgency: Urgency::NiceToHave, ..c }).collect())
}

/// The essentials that are there: kept when the welcome is turned off, to bring it back when one
/// of them goes missing.
fn essentials_found(checks: &[Check]) -> Vec<String> {
    checks.iter().filter(|c| c.urgency == Urgency::Essential && c.status == Status::Found).map(|c| c.id.clone()).collect()
}

/// Whether the welcome shows at this start, from the stored setting and what is there now.
fn due(setting: Option<&Value>, checks: &[Check]) -> bool {
    if setting.and_then(|s| s["off"].as_bool()) != Some(true) {
        return true;
    }
    let now = essentials_found(checks);
    let then = setting.and_then(|s| s["essentials"].as_array()).cloned().unwrap_or_default();
    then.iter().filter_map(Value::as_str).any(|id| !now.iter().any(|n| n == id))
}

/// Whether the welcome is shown at the start: what the checkbox in it shows.
pub fn shown_at_start() -> bool {
    crate::config::machine_settings().get(SETTING).and_then(|s| s["off"].as_bool()) != Some(true)
}

/// The user closed the welcome: `off` turns it off for the next starts.
pub fn done(off: bool) -> Result<(), String> {
    let value = if off { json!({ "off": true, "essentials": essentials_found(&checks(crate::platform::get())) }) } else { Value::Null };
    crate::config::set_machine_setting(SETTING, value)
}

/// The size of the first page (logical pixels), as far as the screen has room.
const FIRST: (f64, f64) = (660.0, 800.0);
/// The welcome is never lower than this, unless the screen is.
const LOWEST: f64 = 620.0;

/// Opens the welcome, or brings it to the front.
pub fn open(app: &AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window(LABEL) {
        let _ = window.unminimize();
        return window.set_focus().map_err(|e| e.to_string());
    }
    // High enough for the whole list of what was found where the screen allows it; only that list scrolls
    // when it does not fit, the page never (user, 2026-12-09: "not too low")
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html?view=welcome".into()))
        .title("CodeDeck")
        .inner_size(FIRST.0, FIRST.1)
        .min_inner_size(480.0, LOWEST)
        .background_color(tauri::window::Color(2, 6, 23, 255))
        .build()
        .map_err(|e| e.to_string())?;
    fit(app, FIRST.0, FIRST.1)
}

/// Gives the welcome the size its page needs (logical pixels), never more than the screen has, and
/// centres it again: the page on the project list is wider and as high as its text (user, 2026-11-21).
pub fn fit(app: &AppHandle, width: f64, height: f64) -> Result<(), String> {
    let Some(window) = app.get_webview_window(LABEL) else { return Ok(()) };
    // In the middle of the screen (user, 2026-12-09): the window manager's own `center` left it
    // elsewhere, as it did the start page, so it is placed as the start page is (`window::center`, with
    // the work area and the frame); never larger than the work area leaves room for
    crate::window::center(&window, width.max(480.0), height.max(LOWEST), monitor_for(app, &window)).map_err(|e| e.to_string())
}

/// The screen the welcome belongs on: the one of the CodeDeck window it was opened from, else the one
/// it stands on, else the start monitor.
fn monitor_for(app: &AppHandle, welcome: &tauri::WebviewWindow) -> Option<tauri::Monitor> {
    app.webview_windows()
        .values()
        .find(|w| w.label() != LABEL && w.is_focused().unwrap_or(false))
        .and_then(|w| w.current_monitor().ok().flatten())
        .or_else(|| welcome.current_monitor().ok().flatten())
        .or_else(|| crate::window::start_monitor(app))
}

/// At a start with a window: opens the welcome when it is due. Off the main thread: looking for the
/// programs asks the login shell.
pub fn at_start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if due(crate::config::machine_settings().get(SETTING), &checks(crate::platform::get())) {
            if let Err(e) = open(&app) {
                eprintln!("codedeck: welcome: {e}");
            }
        }
    });
}

/// The machine setting that turns the help on the project window off (`false`).
const WINDOW_HELP: &str = "windowHelp";

static WINDOW_HELP_GIVEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether the window asking shows the help on the project window now: once per start of CodeDeck,
/// in the first project window the user sees, until the user turns it off.
pub fn window_help_due(visible: bool) -> bool {
    if !visible || crate::config::machine_settings().get(WINDOW_HELP).and_then(Value::as_bool) == Some(false) {
        return false;
    }
    !WINDOW_HELP_GIVEN.swap(true, std::sync::atomic::Ordering::SeqCst)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn check(id: &str, urgency: Urgency, status: Status) -> Check {
        Check { id: id.into(), kind: "git", name: id.into(), url: None, status, detail: None, urgency, install: None }
    }

    #[test]
    fn shows_until_turned_off() {
        let all = [check("git", Urgency::Essential, Status::Found)];
        assert!(due(None, &all));
        assert!(due(Some(&json!({ "off": false })), &all));
        assert!(!due(Some(&json!({ "off": true, "essentials": ["git"] })), &all));
    }

    #[test]
    fn one_coding_tool_is_enough_and_the_others_go_quietly_to_the_end() {
        let tool = |id: &str, status| Check { kind: "tool", ..check(id, Urgency::Essential, status) };
        let (first, last) = tools_in_order(vec![tool("tool:a", Status::Missing), tool("tool:b", Status::Found)]);
        assert_eq!(first.iter().map(|c| (c.id.as_str(), c.urgency)).collect::<Vec<_>>(), [("tool:b", Urgency::Essential)]);
        assert_eq!(last.iter().map(|c| (c.id.as_str(), c.urgency)).collect::<Vec<_>>(), [("tool:a", Urgency::NiceToHave)]);
        // None there: each is what is missing
        let (first, last) = tools_in_order(vec![tool("tool:a", Status::Missing), tool("tool:b", Status::Missing)]);
        assert!(first.iter().all(|c| c.urgency == Urgency::Essential) && last.is_empty());
    }

    #[test]
    fn comes_back_when_an_essential_went_missing() {
        let setting = json!({ "off": true, "essentials": ["git", "tmux"] });
        let now = [check("git", Urgency::Essential, Status::Found), check("tmux", Urgency::Essential, Status::Missing)];
        assert!(due(Some(&setting), &now));
    }

    #[test]
    fn something_missing_already_then_does_not_bring_it_back() {
        // tmux was missing when the user turned it off: they know
        let setting = json!({ "off": true, "essentials": ["git"] });
        let now = [check("git", Urgency::Essential, Status::Found), check("tmux", Urgency::Essential, Status::Missing), check("marq", Urgency::NiceToHave, Status::Missing)];
        assert!(!due(Some(&setting), &now));
    }
}
