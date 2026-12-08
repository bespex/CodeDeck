//! Dragging files out of the file list as the files themselves, the way a file manager does
//! (user, 2026-12-08). A drag of the web page carries what WebKitGTK makes of it: twelve formats,
//! `_NETSCAPE_URL` among them, which Nemo prefers and turns into a `.desktop` link; Teams finds no
//! file in it. Started here, the drag offers `text/uri-list` with copy and move, and the icon list
//! of GNOME's file managers (`ICON_LIST`): only with it does Nemo decide as for its own drags (same
//! disk: move, Ctrl: copy); for a plain URI list it takes GTK's suggestion, which is copy. Over CodeDeck's own
//! window it arrives like a drop from outside (`path_drop`), which moves files of the project.

use std::path::PathBuf;

use gtk::prelude::*;
use gtk::{gdk, glib};

/// The drag format of Nautilus and Nemo: one line per file, `uri\rx:y:w:h\r\n` (the place in the
/// icon view of the source, which a foreign program does not have).
const ICON_LIST: &str = "x-special/gnome-icon-list";
const ICON_LIST_INFO: u32 = 1;

/// Starts a drag of `paths` (absolute) from the window, while its mouse button is still down.
/// Runs on the main thread, where GTK lives; `ended` gets whether something took the drop.
pub fn start(window: &tauri::WebviewWindow, paths: Vec<PathBuf>, ended: impl Fn(bool) + Send + 'static) -> Result<(), String> {
    let uris = uris_of(&paths)?;
    let icon = if paths.len() > 1 { "edit-copy" } else if paths[0].is_dir() { "folder" } else { "text-x-generic" };
    let (sent, received) = std::sync::mpsc::channel();
    let on = window.clone();
    window
        .run_on_main_thread(move || {
            // The GTK window is no thing to send between threads: taken where it lives
            let _ = sent.send(on.gtk_window().map_err(|e| e.to_string()).and_then(|w| begin(&w, uris, icon, ended)));
        })
        .map_err(|e| e.to_string())?;
    received.recv().map_err(|e| e.to_string())?
}

/// `file://` URIs as other programs read them: each part percent-encoded (spaces, umlauts).
fn uris_of(paths: &[PathBuf]) -> Result<Vec<String>, String> {
    if paths.is_empty() {
        return Err("nothing to drag".into());
    }
    paths.iter().map(|p| glib::filename_to_uri(p, None).map(|u| u.to_string()).map_err(|e| format!("{}: {e}", p.display()))).collect()
}

fn icon_list(uris: &[String]) -> String {
    uris.iter().map(|uri| format!("{uri}\r0:0:0:0\r\n")).collect()
}

fn begin(window: &gtk::ApplicationWindow, uris: Vec<String>, icon: &'static str, ended: impl Fn(bool) + 'static) -> Result<(), String> {
    let actions = gdk::DragAction::COPY | gdk::DragAction::MOVE;
    let targets = gtk::TargetList::new(&[]);
    targets.add(&gdk::Atom::intern(ICON_LIST), 0, ICON_LIST_INFO);
    targets.add_uri_targets(0);
    // The data is asked for when the receiver takes it; the handler goes with the drag
    let handlers = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    handlers.borrow_mut().push(window.connect_drag_data_get(move |_, _, data, info, _| {
        if info == ICON_LIST_INFO {
            data.set(&gdk::Atom::intern(ICON_LIST), 8, icon_list(&uris).as_bytes());
        } else {
            data.set_uris(&uris.iter().map(String::as_str).collect::<Vec<_>>());
        }
    }));
    let ended = std::rc::Rc::new(ended);
    let done = {
        let (window, handlers) = (window.clone(), handlers.clone());
        move |dropped: bool| {
            handlers.borrow_mut().drain(..).for_each(|id| window.disconnect(id));
            ended(dropped);
        }
    };
    let failed = done.clone();
    handlers.borrow_mut().push(window.connect_drag_failed(move |_, _, _| {
        failed(false);
        glib::Propagation::Proceed
    }));
    handlers.borrow_mut().push(window.connect_drag_end(move |_, context| {
        // drag-end follows drag-failed too: only a drop that happened counts here
        if context.selected_action() != gdk::DragAction::empty() {
            done(true);
        }
    }));
    let context = window
        .drag_begin_with_coordinates(&targets, actions, 1, None, -1, -1)
        .ok_or("the drag could not start (is the mouse button still down?)")?;
    context.drag_set_icon_name(icon, 0, 0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paths_become_encoded_file_uris() {
        let uris = uris_of(&[PathBuf::from("/p/Mein Ordner/Übersicht.md"), PathBuf::from("/p/a#b.txt")]).unwrap();
        assert_eq!(uris, ["file:///p/Mein%20Ordner/%C3%9Cbersicht.md", "file:///p/a%23b.txt"]);
        assert!(uris_of(&[]).is_err());
        assert_eq!(icon_list(&uris), "file:///p/Mein%20Ordner/%C3%9Cbersicht.md\r0:0:0:0\r\nfile:///p/a%23b.txt\r0:0:0:0\r\n");
    }
}
