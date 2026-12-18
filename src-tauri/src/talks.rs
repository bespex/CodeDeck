//! The conversations this process follows (docs/GESPRAECH.md): one connection to each holder
//! (`codedeck talk`, [`crate::talk`]) of a session, kept for the process and shared by its windows.
//! What a holder tells goes to the windows of the session's project as an event, and is kept so
//! that a window can ask for all of it; what a window says goes to the holder.

use std::collections::HashMap;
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
}

/// The sessions followed right now, for what has no handle of the app at hand ([`is_held`]).
static HELD: Mutex<Option<std::collections::HashSet<String>>> = Mutex::new(None);

/// Whether the session is led from CodeDeck right now: a holder runs and this process follows it.
pub fn is_held(session: &str) -> bool {
    HELD.locked().as_ref().is_some_and(|held| held.contains(session))
}

#[derive(Default)]
pub struct Talks {
    links: Mutex<HashMap<String, Arc<Link>>>,
}

impl Talks {
    /// Follows the session's holder from now on, if one runs; whether it is followed.
    pub fn follow(&self, app: &AppHandle, session: &str) -> bool {
        let mut links = self.links.locked();
        if links.contains_key(session) {
            return true;
        }
        let socket = crate::talk::socket_of(session);
        let stream = match UnixStream::connect(&socket) {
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
        let link = Arc::new(Link { to: Mutex::new(to), heard: Mutex::new(Heard { open: true, ..Default::default() }), folder: Mutex::new(PathBuf::new()) });
        links.insert(session.to_string(), link.clone());
        HELD.locked().get_or_insert_with(Default::default).insert(session.to_string());
        drop(links);
        let (app, session) = (app.clone(), session.to_string());
        std::thread::spawn(move || {
            // What the holder kept from before comes first, all at once: taken in quietly, and the
            // windows told once at its end (they read it whole), not with an event for each line
            let mut quiet: Option<u64> = None;
            for line in BufReader::new(stream).lines().map_while(Result::ok) {
                if let Some(hello) = serde_json::from_str::<Value>(&line).ok().filter(|l| l.get("hello").is_some()) {
                    if let Some(folder) = hello["hello"]["folder"].as_str() {
                        *link.folder.locked() = PathBuf::from(folder);
                    }
                    link.heard.locked().take(&line);
                    // A holder of an earlier build says nothing about it: every line is news
                    quiet = Some(hello["kept"].as_u64().unwrap_or(0));
                    if quiet == Some(0) {
                        caught_up(&app, &link, &session);
                    }
                    continue;
                }
                let told = link.heard.locked().take(&line);
                if let Some(left) = quiet.filter(|&n| n > 0) {
                    quiet = Some(left - 1);
                    if left == 1 {
                        caught_up(&app, &link, &session);
                    }
                    continue;
                }
                if let Some((_, Told::Measured { limits, context })) = told {
                    measured(&app, &session, limits, context);
                    continue;
                }
                if let Some((n, told)) = told {
                    let turns = matches!(told, Told::Asked { .. } | Told::Request { .. } | Told::Settled { .. } | Told::TurnDone { .. });
                    tell(&app, &link, TOLD, json!({ "session": session, "n": n, "told": told }));
                    if turns {
                        report(&app, &link, &session);
                    }
                }
            }
            // The holder is gone: what it told stays readable from its log
            let talks = app.state::<Talks>();
            let mut links = talks.links.locked();
            if links.get(&session).is_some_and(|l| Arc::ptr_eq(l, &link)) {
                links.remove(&session);
                if let Some(held) = HELD.locked().as_mut() {
                    held.remove(&session);
                }
            }
            drop(links);
            tell(&app, &link, CHANGED, json!({ "session": session, "open": false }));
            doors_changed(&app, &session);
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

    /// The sessions held right now: id, folder, tool, what they do, and whether a message can go
    /// into a running turn.
    pub fn held(&self) -> Vec<(String, PathBuf, String, crate::talk::Now, bool)> {
        let links: Vec<(String, Arc<Link>)> = self.links.locked().iter().map(|(s, l)| (s.clone(), l.clone())).collect();
        links
            .into_iter()
            .map(|(session, link)| {
                let heard = link.heard.locked();
                let now = crate::talk::now_in(heard.told.iter().cloned());
                (session, link.folder.locked().clone(), heard.harness.clone(), now, heard.interject)
            })
            .collect()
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

/// What was kept is taken in: the windows read the conversation whole, the project hears what it does.
fn caught_up(app: &AppHandle, link: &Link, session: &str) {
    tell(app, link, CHANGED, json!({ "session": session, "open": true }));
    report(app, link, session);
    doors_changed(app, session);
}

/// Held from now on, or no longer: the session's way in changes (the deck or its terminal), even where
/// what it does stays the same. Known before its holder was followed, its card showed the terminal
/// until something else changed (user, 2026-12-18).
fn doors_changed(app: &AppHandle, session: &str) {
    for bridge in app.state::<crate::windows::Bridges>().all().iter().filter(|b| b.knows(session)) {
        bridge.notify(app);
    }
}

/// Tells the projects that know the session what it does now, as its holder says: the sure word on
/// asking and working. A tool led over its interface for programs need not tell its hooks when it
/// asks (and none tells them a turn the user stopped).
fn report(app: &AppHandle, link: &Link, session: &str) {
    let (now, stopped) = {
        let heard = link.heard.locked();
        let stopped = heard.told.iter().rev().find_map(|t| match t {
            Told::TurnDone { stopped, .. } => Some(*stopped),
            _ => None,
        });
        (crate::talk::now_in(heard.told.iter().cloned()), stopped.unwrap_or(false))
    };
    for bridge in app.state::<crate::windows::Bridges>().all().iter().filter(|b| b.knows(session)) {
        bridge.held_now(app, session, &now, stopped);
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
    }
}

/// Sends an event to the windows that show a project the session's folder is in.
fn tell(app: &AppHandle, link: &Link, event: &str, payload: Value) {
    crate::web::told(event, &payload);
    let folder = link.folder.locked().clone();
    for win in app.state::<crate::windows::Windows>().all().iter().filter(|w| concerns(&w.current.get().root, &folder)) {
        let _ = app.emit_to(win.label.as_str(), event, payload.clone());
    }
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
}
