//! The ways into a session (docs/SITZUNGEN.md B4, "Türen"), as far as they need no tool: its
//! terminal. A session in tmux gets a terminal attached to its tmux session; one started by hand in
//! a terminal gets that terminal window brought to the front (X11 only). Which terminal program
//! opens is found once, see [`crate::terminal`]. The tool's own ways in
//! (a desktop app) come from its adapter, see [`crate::harness::Harness::desktop_command`].

use crate::harness::{Launched, Place};
use crate::bridge::Status;

/// Opens the session in a terminal: in the background through the tool (`attach`), attached to its
/// tmux session, or its own terminal window to
/// the front. Says why not when neither is possible.
pub fn terminal(place: &Place, attach: Option<Launched>) -> Result<(), String> {
    // In the background there is no terminal to find: the tool opens the session in a new one
    if let (Some(_), Some(attach)) = (&place.background, attach) {
        return in_new_terminal(&attach);
    }
    if let Some(tmux) = &place.tmux {
        // `=name` matches the session's name exactly; the pane id finds its session too
        let target = tmux.session.as_ref().map_or_else(|| tmux.pane.clone(), |name| format!("={name}"));
        // Straight to the tool's pane, wherever in the tmux session it is
        if !tmux.pane.is_empty() {
            // A pane that is gone still leaves its tmux session to attach to
            let _ = crate::tmux::show_pane(&tmux.pane);
        }
        // Shown in a terminal already: that one comes to the front, as the desktop app's window
        // does, instead of a second terminal on the same session (X11 only; elsewhere a new one)
        // The window is told by its title, which CodeDeck sets only for the tmux sessions it started
        // (older ones of its own get it now and are found from the next time on); for one the user
        // made it changes nothing, and a terminal attached to it is not looked for: a new one is
        // sure to show the right session
        let title = tmux.session.as_deref().filter(|name| crate::tmux::ours(name)).map(|name| {
            crate::tmux::name_windows(name);
            crate::tmux::title_of(name)
        });
        if let Some(title) = &title
            && crate::platform::get().x11 && crate::tmux::clients_of(&target).into_iter().any(|client| raise_window_of(client, Some(title)))
        {
            return Ok(());
        }
        return crate::terminal::open(&["tmux", "attach-session", "-t", &target]);
    }
    let pid = place.pid.ok_or("CodeDeck does not know where this session runs")?;
    if !crate::platform::get().x11 {
        return Err("its terminal window cannot be brought to the front on this desktop (only under X11)".into());
    }
    if raise_window_of(pid, None) {
        Ok(())
    } else {
        Err("its terminal window could not be brought to the front (only possible under X11)".into())
    }
}

/// Brings the window of the terminal `pid` runs in to the front. A terminal program may own several
/// windows in one process (GNOME Terminal): with `title`, only the window whose title begins with it
/// counts, and none is raised if no title matches (better a new terminal than the wrong one).
fn raise_window_of(pid: u32, title: Option<&str>) -> bool {
    let line = ancestors(pid);
    crate::window::activate_x11(|windows| {
        // The nearest ancestor that has a window: the terminal, not something further up
        let owner = line.iter().copied().find(|p| windows.iter().any(|w| w.pid == Some(*p)))?;
        let mut own = windows.iter().filter(|w| w.pid == Some(owner));
        match title {
            Some(title) => own.find(|w| w.name.starts_with(title)),
            None => own.next(),
        }
        .map(|w| w.id)
    })
    .is_some()
}

/// The process and its ancestors, nearest first, up to init.
fn ancestors(pid: u32) -> Vec<u32> {
    let mut line = vec![pid];
    let mut at = pid;
    while let Some(parent) = parent_of(at) {
        if parent <= 1 || line.contains(&parent) {
            break;
        }
        line.push(parent);
        at = parent;
    }
    line
}

fn parent_of(pid: u32) -> Option<u32> {
    let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).ok()?;
    // After the command name in parentheses: state, then the parent
    stat.get(stat.rfind(')')? + 1..)?.split_whitespace().nth(1)?.parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_its_own_ancestors() {
        let line = ancestors(std::process::id());
        assert_eq!(line[0], std::process::id());
        assert!(line.len() >= 2, "a test runs under something");
        assert_eq!(parent_of(std::process::id()), Some(line[1]));
    }
}

/// Runs a tool's command in a new terminal window, through the user's login shell (started from
/// the desktop, CodeDeck's own PATH may lack the folder the tool is installed in).
pub fn in_new_terminal(launched: &Launched) -> Result<(), String> {
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".into());
    let env = launched.env.iter().map(|(k, v)| format!("{k}={}", crate::tmux::word(v)));
    let argv = launched.argv.iter().map(|a| crate::tmux::word(a));
    let line = format!("exec env {}", env.chain(argv).collect::<Vec<_>>().join(" "));
    crate::terminal::open(&[&shell, "-lc", &line])
}

/// A way into a session (docs/SITZUNGEN-PRUEFUNG.md K2). The terminal ones say how it opens.
#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Door {
    /// Its tool's desktop app, through the session's remote link
    Desktop,
    /// A terminal attached to its tmux session, on its pane
    Tmux,
    /// A terminal in which its tool joins it in the background
    Attach,
    /// The terminal window it was started in by hand, to the front (X11)
    Window,
    /// The session's remote link in the browser, for a tool without a desktop app to show it in
    Browser,
    /// Its conversation in the deck: CodeDeck leads it (docs/GESPRAECH.md), it has no terminal to go to
    Deck,
}

impl Door {
    pub fn is_terminal(self) -> bool {
        matches!(self, Door::Tmux | Door::Attach | Door::Window)
    }
}

/// What can be done to a session's process from CodeDeck.
#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Action {
    /// Continue the conversation (in tmux, or by joining it in the background)
    Continue,
    /// Same conversation, fresh process
    Restart,
    Stop,
    /// Go on led from the deck: a running one is ended and continued there, an ended one continues there
    ToDeck,
    /// Go on in its terminal, the same way
    ToTerminal,
}

/// Why an ended session offers no "Continue".
#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum NoContinue {
    /// Its tool cannot start a conversation again (or join one in the background) from here
    NoTool,
    /// tmux is missing, where a continued session runs
    NoTmux,
    /// It lives on in the background, and no terminal program was found to join it
    NoTerminal,
}

/// Why a running session has no door: said on its card instead of a button that fails.
#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum NoDoor {
    /// It runs in tmux or in the background, but no terminal program was found
    NoTerminal,
    /// It runs in a terminal window of its own, which cannot be brought to the front here
    OwnTerminal,
}

/// Why a running session cannot go to the other place (deck or terminal) now: said in its menu
/// instead of a missing entry. Not for what never works, e.g. a tool that cannot be led.
#[derive(serde::Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum NoMove {
    /// It works on a turn, which ending it would cut off
    Working,
    /// CodeDeck did not start it, so it cannot end it; once ended where it runs, it can go on here
    Outside,
}

/// What is offered for a session, decided once for the session card, the project list, the
/// account switch and the commands that carry it out.
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Ways {
    /// The ways in that work now, the default first (double click, the card's main button)
    pub doors: Vec<Door>,
    pub actions: Vec<Action>,
    pub no_door: Option<NoDoor>,
    /// Why an ended session cannot be continued: said on its card instead of a missing button
    pub no_continue: Option<NoContinue>,
    /// Why a running session cannot move between the deck and its terminal right now
    pub no_move: Option<NoMove>,
}

/// What [`ways`] looks at.
pub struct Facts<'a> {
    pub place: Option<&'a Place>,
    pub status: Status,
    pub alive: Option<bool>,
    pub capabilities: crate::harness::Capabilities,
    /// It went on in the background as another session: continuing it here would split it again
    pub moved: bool,
    /// CodeDeck leads it: a holder runs between it and the windows
    pub held: bool,
    /// It last ran led from the deck (for an ended one: where "Continue" takes it)
    pub deck_last: bool,
}

/// Decides the ways for a session: tool (its capabilities) × computer (`platform`) × where it
/// runs × who started it. Only what works now.
pub fn ways(f: &Facts, platform: &crate::platform::Platform) -> Ways {
    let c = f.capabilities;
    let terminal = platform.terminal.is_some();
    let background = f.place.and_then(|p| p.background.as_ref()).is_some();
    // Its process is gone, or cannot be known to run (no live status, nothing says it runs)
    let over = f.status == Status::Ended || f.alive == Some(false) || (!c.live_status && f.alive != Some(true));
    let mut w = Ways::default();
    if over {
        let can = if background { c.background && terminal } else { c.launch && platform.tmux.is_some() };
        if can && !f.moved {
            w.actions.push(Action::Continue);
            // Elsewhere than where it last ran, said as such (not in the background: that one is joined there)
            if !background {
                w.actions.push(if f.deck_last { Action::ToTerminal } else { Action::ToDeck });
            }
            if !c.converse {
                w.actions.retain(|a| *a != Action::ToDeck);
            }
        } else if !f.moved {
            // (A moved one says where it went on, on its card)
            w.no_continue = Some(if background {
                if !c.background { NoContinue::NoTool } else { NoContinue::NoTerminal }
            } else if !c.launch {
                NoContinue::NoTool
            } else {
                NoContinue::NoTmux
            });
        }
        return w;
    }
    if f.moved {
        return w;
    }
    let Some(place) = f.place else { return w };
    // Reachable remotely: its desktop app, or the browser for a tool without one, left of the
    // terminal like the desktop app (user, 2026-12-16)
    if place.remote.is_some() {
        w.doors.push(if c.desktop { Door::Desktop } else { Door::Browser });
    }
    let in_tmux = place.tmux.is_some();
    // Led from the deck: what its tmux session shows is the holder, nothing to answer in
    let door = if f.held {
        Some(Door::Deck)
    } else if background {
        (c.background && terminal).then_some(Door::Attach)
    } else if in_tmux {
        terminal.then_some(Door::Tmux)
    } else if place.pid.is_some() {
        platform.x11.then_some(Door::Window)
    } else {
        None
    };
    w.doors.extend(door);
    if door.is_none() {
        w.no_door = if background || in_tmux {
            (!terminal).then_some(NoDoor::NoTerminal)
        } else {
            place.pid.is_some().then_some(NoDoor::OwnTerminal)
        };
    }
    // Only what CodeDeck started: a tmux session the user made ends with all that runs in it (K3);
    // not while it works
    let ours = place.launched.is_some() && place.tmux.as_ref().is_some_and(|t| t.session.is_some());
    if ours && f.status != Status::Working {
        if c.launch && platform.tmux.is_some() {
            w.actions.push(Action::Restart);
            // Moved from where it runs to the other place: ended and continued there, the same conversation
            if f.held {
                w.actions.push(Action::ToTerminal);
            } else if c.converse {
                w.actions.push(Action::ToDeck);
            }
        }
        w.actions.push(Action::Stop);
    }
    // To the deck only where the tool can be led, out of it always
    if !background && c.launch && platform.tmux.is_some() && (f.held || c.converse) {
        w.no_move = if !ours {
            Some(NoMove::Outside)
        } else {
            (f.status == Status::Working).then_some(NoMove::Working)
        };
    }
    w
}

#[cfg(test)]
mod ways_tests {
    use super::*;
    use crate::harness::{Harness, Tmux};
    use crate::platform::Platform;

    fn machine(tmux: bool, terminal: bool, x11: bool) -> Platform {
        Platform {
            git: Some("git version 2.43.0".into()),
            tmux: tmux.then(|| "tmux 3.4".into()),
            terminal: terminal.then(|| crate::terminal::Terminal::for_tests("xterm")),
            wayland: !x11,
            x11,
            desktop: String::new(),
            tray: true,
        }
    }

    fn caps() -> crate::harness::Capabilities {
        crate::harness::Capabilities { launch: true, background: true, desktop: true, ..crate::harness::fake::Fake.capabilities() }
    }

    fn facts<'a>(place: Option<&'a Place>, status: Status, alive: Option<bool>) -> Facts<'a> {
        Facts { place, status, alive, capabilities: caps(), moved: false, held: false, deck_last: false }
    }

    #[test]
    fn a_session_led_from_the_deck_has_the_deck_as_its_door_and_no_terminal() {
        let place = tmux_place(true);
        let mut f = facts(Some(&place), Status::Idle, Some(true));
        f.held = true;
        let w = ways(&f, &machine(true, true, true));
        assert_eq!(w.doors, [Door::Deck]);
        assert!(!w.doors.iter().any(|d| d.is_terminal()));
        // It is CodeDeck's own: it can be stopped like any session it started
        assert!(w.actions.contains(&Action::Stop));
        // Without a terminal program it still has its door
        assert_eq!(ways(&f, &machine(false, true, true)).no_door, None);
    }

    #[test]
    fn a_session_moves_to_the_other_place_its_tool_can_run_in_and_continues_where_it_last_ran() {
        let converse = crate::harness::Capabilities { converse: true, ..caps() };
        let place = tmux_place(true);
        let running = |held: bool, c| ways(&Facts { held, capabilities: c, ..facts(Some(&place), Status::Idle, Some(true)) }, &machine(true, true, true)).actions;
        assert!(running(true, converse).contains(&Action::ToTerminal) && !running(true, converse).contains(&Action::ToDeck));
        assert!(running(false, converse).contains(&Action::ToDeck));
        // A tool that cannot be led from the deck does not go there
        assert!(!running(false, caps()).contains(&Action::ToDeck));
        // Not while it works, as with ending it
        let working = ways(&Facts { capabilities: converse, ..facts(Some(&place), Status::Working, Some(true)) }, &machine(true, true, true));
        assert!(!working.actions.iter().any(|a| matches!(a, Action::ToDeck | Action::ToTerminal)));
        assert_eq!(working.no_move, Some(NoMove::Working));
        // Started by hand: said why, and nothing for a tool that never goes to the deck
        let by_hand = tmux_place(false);
        let outside = |c| ways(&Facts { capabilities: c, ..facts(Some(&by_hand), Status::Idle, Some(true)) }, &machine(true, true, true)).no_move;
        assert_eq!((outside(converse), outside(caps())), (Some(NoMove::Outside), None));
        assert_eq!(ways(&Facts { capabilities: converse, ..facts(Some(&place), Status::Idle, Some(true)) }, &machine(true, true, true)).no_move, None);
        // Ended: "Continue" takes it where it last ran, the other place is offered beside it
        let ended = |deck_last| ways(&Facts { deck_last, capabilities: converse, ..facts(None, Status::Ended, None) }, &machine(true, true, true)).actions;
        assert_eq!(ended(true), [Action::Continue, Action::ToTerminal]);
        assert_eq!(ended(false), [Action::Continue, Action::ToDeck]);
    }

    fn tmux_place(ours: bool) -> Place {
        Place {
            pid: Some(10),
            tmux: Some(Tmux { pane: "%1".into(), session: Some("s".into()) }),
            launched: ours.then(|| "id".into()),
            ..Default::default()
        }
    }

    #[test]
    fn own_tmux_session_can_be_entered_restarted_and_stopped() {
        let place = Place { remote: Some("https://x".into()), ..tmux_place(true) };
        let w = ways(&facts(Some(&place), Status::Idle, Some(true)), &machine(true, true, true));
        assert_eq!(w.doors, [Door::Desktop, Door::Tmux]);
        assert_eq!(w.actions, [Action::Restart, Action::Stop]);
        // Not while it works
        assert!(ways(&facts(Some(&place), Status::Working, Some(true)), &machine(true, true, true)).actions.is_empty());
    }

    #[test]
    fn no_desktop_door_for_a_tool_without_desktop_app_but_the_browser() {
        let place = Place { remote: Some("https://x".into()), ..tmux_place(true) };
        let f = Facts { capabilities: crate::harness::Capabilities { desktop: false, ..caps() }, ..facts(Some(&place), Status::Idle, Some(true)) };
        assert_eq!(ways(&f, &machine(true, true, true)).doors, [Door::Browser, Door::Tmux]);
        // Without a terminal program it is the only way in
        assert_eq!(ways(&f, &machine(true, false, true)).doors, [Door::Browser]);
        // Not reachable: no browser
        let plain = tmux_place(true);
        let f = Facts { capabilities: crate::harness::Capabilities { desktop: false, ..caps() }, ..facts(Some(&plain), Status::Idle, Some(true)) };
        assert_eq!(ways(&f, &machine(true, true, true)).doors, [Door::Tmux]);
    }

    #[test]
    fn a_tmux_session_of_the_user_is_not_stopped() {
        let place = tmux_place(false);
        let w = ways(&facts(Some(&place), Status::Idle, Some(true)), &machine(true, true, true));
        assert_eq!(w.doors, [Door::Tmux]);
        assert!(w.actions.is_empty());
    }

    #[test]
    fn without_terminal_no_terminal_door_and_why() {
        let place = tmux_place(true);
        let w = ways(&facts(Some(&place), Status::Idle, Some(true)), &machine(true, false, true));
        assert!(w.doors.is_empty());
        assert_eq!(w.no_door, Some(NoDoor::NoTerminal));
    }

    #[test]
    fn own_terminal_window_only_under_x11() {
        let place = Place { pid: Some(10), ..Default::default() };
        assert_eq!(ways(&facts(Some(&place), Status::Idle, Some(true)), &machine(true, true, true)).doors, [Door::Window]);
        let wayland = ways(&facts(Some(&place), Status::Idle, Some(true)), &machine(true, true, false));
        assert!(wayland.doors.is_empty());
        assert_eq!(wayland.no_door, Some(NoDoor::OwnTerminal));
    }

    #[test]
    fn a_missing_continue_says_why() {
        let w = ways(&facts(None, Status::Ended, None), &machine(false, true, true));
        assert_eq!((w.actions.is_empty(), w.no_continue), (true, Some(NoContinue::NoTmux)));
    }

    #[test]
    fn continue_needs_tmux_and_a_tool_that_starts() {
        assert_eq!(ways(&facts(None, Status::Ended, None), &machine(true, true, true)).actions, [Action::Continue]);
        assert!(ways(&facts(None, Status::Ended, None), &machine(false, true, true)).actions.is_empty());
        let fake = Facts { capabilities: crate::harness::fake::Fake.capabilities(), ..facts(None, Status::Ended, None) };
        assert!(ways(&fake, &machine(true, true, true)).actions.is_empty());
        let moved = Facts { moved: true, ..facts(None, Status::Ended, None) };
        assert!(ways(&moved, &machine(true, true, true)).actions.is_empty());
    }

    #[test]
    fn background_session_is_joined_in_a_terminal() {
        let place = Place { pid: Some(10), background: Some("job".into()), ..Default::default() };
        assert_eq!(ways(&facts(Some(&place), Status::Waiting, Some(true)), &machine(true, true, false)).doors, [Door::Attach]);
        // Its process gone: continuing it means joining it again
        assert_eq!(ways(&facts(Some(&place), Status::Idle, Some(false)), &machine(false, true, false)).actions, [Action::Continue]);
        assert!(ways(&facts(Some(&place), Status::Idle, Some(false)), &machine(true, false, true)).actions.is_empty());
    }

}
