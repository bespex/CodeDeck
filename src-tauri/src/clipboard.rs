//! What a paste into the prompt field brings along, read from the system's clipboard. The webview
//! (WebKitGTK) hands a paste event no picture of a screenshot that sits only in the clipboard, and
//! files copied in a file manager arrive as bare text at best. So the field asks here: `xclip` under
//! X11, `wl-paste` under Wayland, the same programs one would use in a shell.

use serde::Serialize;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

/// Pictures the tools take as such (as `PICTURES` in `Composer.tsx`).
const PICTURES: [(&str, &str); 5] = [("png", "image/png"), ("jpg", "image/jpeg"), ("jpeg", "image/jpeg"), ("gif", "image/gif"), ("webp", "image/webp")];
/// Larger pictures go as a path: the tool would refuse them inline.
const PICTURE_MAX: u64 = 5_000_000;
/// A clipboard owner that does not answer must not hang the field.
const WAIT: Duration = Duration::from_secs(3);

/// One thing pasted: a picture to go along (`media`, `data`) or a file by its path, for the
/// session to read itself (documents, PDFs, large pictures).
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Pasted {
    name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    media: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    data: Option<String>,
}

/// What the paste brings: `text` is what the webview saw as plain text (may be none). Paths and
/// `file://` addresses in it count as files; without text the clipboard is asked for a picture or
/// a list of files. Empty when it is plain text after all: then the field pastes that.
#[tauri::command(async)]
pub fn clipboard_paste(text: Option<String>) -> Result<Vec<Pasted>, String> {
    if let Some(files) = text.as_deref().and_then(paths_in) {
        return Ok(files.iter().filter_map(|p| file(p)).collect());
    }
    let types = targets()?;
    if let Some(media) = ["image/png", "image/jpeg", "image/webp", "image/gif"].into_iter().find(|m| types.iter().any(|t| t == m)) {
        let bytes = read(media)?;
        if bytes.is_empty() {
            return Ok(vec![]);
        }
        if bytes.len() as u64 > PICTURE_MAX {
            return Err("The picture in the clipboard is larger than 5 MB.".into());
        }
        let ext = media.trim_start_matches("image/");
        return Ok(vec![Pasted { name: format!("pasted.{ext}"), path: None, media: Some(media.into()), data: Some(crate::scratch::base64(&bytes)) }]);
    }
    for list in ["text/uri-list", "x-special/gnome-copied-files"] {
        if types.iter().any(|t| t == list) {
            let raw = String::from_utf8_lossy(&read(list)?).into_owned();
            if let Some(files) = paths_in(&raw) {
                return Ok(files.iter().filter_map(|p| file(p)).collect());
            }
        }
    }
    Ok(vec![])
}

/// The paths in a pasted text, if every line is one (an absolute path or a `file://` address);
/// `copy`/`cut` as the first line of a GNOME file list is skipped. `None` for anything else.
fn paths_in(text: &str) -> Option<Vec<PathBuf>> {
    let lines: Vec<&str> = text.lines().map(str::trim).filter(|l| !l.is_empty() && !l.starts_with('#')).collect();
    let lines = match lines.first() {
        Some(&"copy") | Some(&"cut") => &lines[1..],
        _ => &lines[..],
    };
    if lines.is_empty() {
        return None;
    }
    lines
        .iter()
        .map(|l| {
            if let Some(rest) = l.strip_prefix("file://") {
                // file:///home/… or file://localhost/home/…
                let rest = rest.strip_prefix("localhost").unwrap_or(rest);
                rest.starts_with('/').then(|| PathBuf::from(unescape(rest)))
            } else {
                l.starts_with('/').then(|| PathBuf::from(l))
            }
        })
        .collect::<Option<Vec<_>>>()
        // Only what exists: a pasted text that merely looks like a path stays text
        .filter(|paths| paths.iter().all(|p| p.exists()))
}

/// `%20` and friends of a `file://` address.
fn unescape(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Some(n) = std::str::from_utf8(&bytes[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(n);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A pasted file: a small picture goes along, everything else by its path.
fn file(path: &Path) -> Option<Pasted> {
    let name = path.file_name()?.to_string_lossy().into_owned();
    let shown = path.to_string_lossy().into_owned();
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let media = PICTURES.iter().find(|(e, _)| *e == ext).map(|(_, m)| *m);
    let size = std::fs::metadata(path).ok().filter(|m| m.is_file()).map(|m| m.len());
    if let (Some(media), Some(size)) = (media, size) {
        if size <= PICTURE_MAX {
            if let Ok(bytes) = std::fs::read(path) {
                return Some(Pasted { name, path: Some(shown), media: Some(media.into()), data: Some(crate::scratch::base64(&bytes)) });
            }
        }
    }
    Some(Pasted { name, path: Some(shown), media: None, data: None })
}

fn wayland() -> bool {
    std::env::var_os("WAYLAND_DISPLAY").is_some()
}

/// The kinds of content the clipboard offers.
fn targets() -> Result<Vec<String>, String> {
    let out = if wayland() { run("wl-paste", &["--list-types"])? } else { run("xclip", &["-selection", "clipboard", "-t", "TARGETS", "-o"])? };
    Ok(String::from_utf8_lossy(&out).lines().map(|l| l.trim().to_string()).collect())
}

fn read(media: &str) -> Result<Vec<u8>, String> {
    if wayland() {
        run("wl-paste", &["--no-newline", "--type", media])
    } else {
        run("xclip", &["-selection", "clipboard", "-t", media, "-o"])
    }
}

/// Runs a clipboard program, at most `WAIT` long. Not through the login shell: both live in the
/// usual places, and a missing one is named for the user to install.
fn run(program: &str, args: &[&str]) -> Result<Vec<u8>, String> {
    let found = crate::platform::find_program(program).ok_or_else(|| {
        let package = if program == "wl-paste" { "wl-clipboard" } else { program };
        format!("Pasting from the clipboard needs {program} (package {package}).")
    })?;
    let mut child = Command::new(found).args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
    let mut stdout = child.stdout.take().ok_or("no output")?;
    // Read on a thread: a large picture fills the pipe before the program ends
    let reader = std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let _ = stdout.read_to_end(&mut bytes);
        bytes
    });
    let started = Instant::now();
    loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(_) => break,
            None if started.elapsed() > WAIT => {
                let _ = child.kill();
                let _ = child.wait();
                return Err("The clipboard did not answer.".into());
            }
            None => std::thread::sleep(Duration::from_millis(15)),
        }
    }
    reader.join().map_err(|_| "reading the clipboard failed".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_existing_paths_count_as_files() {
        let dir = std::env::temp_dir().join(format!("codedeck-paste-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let doc = dir.join("a b.pdf");
        std::fs::write(&doc, b"%PDF").unwrap();
        let as_uri = format!("file://{}", doc.to_string_lossy().replace(' ', "%20"));
        assert_eq!(paths_in(&as_uri), Some(vec![doc.clone()]));
        assert_eq!(paths_in(&format!("copy\n{as_uri}")), Some(vec![doc.clone()]));
        assert_eq!(paths_in(&doc.to_string_lossy()), Some(vec![doc.clone()]));
        assert_eq!(paths_in("/no/such/file"), None);
        assert_eq!(paths_in("Fix the bug in /etc/hosts"), None);
        assert_eq!(paths_in(""), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_small_picture_goes_along_a_document_by_its_path() {
        let dir = std::env::temp_dir().join(format!("codedeck-paste-file-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let shot = dir.join("Shot.PNG");
        std::fs::write(&shot, b"png").unwrap();
        let picture = file(&shot).unwrap();
        assert_eq!(picture.media.as_deref(), Some("image/png"));
        assert_eq!(picture.data.as_deref(), Some("cG5n"));
        let doc = dir.join("notes.pdf");
        std::fs::write(&doc, b"%PDF").unwrap();
        let document = file(&doc).unwrap();
        assert_eq!((document.media, document.data, document.path), (None, None, Some(doc.to_string_lossy().into_owned())));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
