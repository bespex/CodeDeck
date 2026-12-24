//! Reading a project's files from a paired device (docs/WEBZUGRIFF.md 6): drafts, what a turn wrote,
//! pictures. A file is asked for as `/f/<grant>/<path in the project>`; the grant is a random name for
//! one project's folder, handed out with the sessions to paired devices only and good for 12 hours.
//! Without the device cookie in the address, a draft's own links (its styles, pictures, other pages)
//! work from its frame; the frame itself is sandboxed, so a draft's scripts never act as this page.

use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

/// How long a grant holds; the page asks for the sessions every 30 s and gets a fresh one in time.
const GRANT_MS: u64 = 12 * 3_600_000;
/// Larger files are not sent (a video, a database): nothing to look at on a phone
const LARGEST: u64 = 25 << 20;

struct Grant {
    root: PathBuf,
    until: u64,
}

static GRANTS: Mutex<Vec<(String, Grant)>> = Mutex::new(Vec::new());

/// The grant for a project's folder: the one given, while it holds at least another hour.
pub fn grant(root: &Path, now: u64) -> String {
    let mut grants = GRANTS.lock().unwrap_or_else(|e| e.into_inner());
    grants.retain(|(_, g)| g.until > now);
    if let Some((name, _)) = grants.iter().find(|(_, g)| g.root == root && g.until > now + 3_600_000) {
        return name.clone();
    }
    let name: String = super::random::<16>().iter().map(|b| format!("{b:02x}")).collect();
    grants.push((name.clone(), Grant { root: root.to_path_buf(), until: now + GRANT_MS }));
    name
}

/// Forgets every grant: the server stopped, or a device was removed.
pub fn forget_all() {
    GRANTS.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// The file `/f/<grant>/<rest>` names, if the grant holds and the file lies inside its folder.
pub fn find(path_after_f: &str, now: u64) -> Result<PathBuf, &'static str> {
    let (name, rest) = path_after_f.split_once('/').ok_or("Not found")?;
    let root = {
        let grants = GRANTS.lock().unwrap_or_else(|e| e.into_inner());
        grants.iter().find(|(n, g)| n == name && g.until > now).map(|(_, g)| g.root.clone()).ok_or("Expired")?
    };
    inside(&root, rest)
}

/// `rest` (decoded, project-relative) inside `root`: no way up, nothing in `.git`, and after
/// following links still inside.
fn inside(root: &Path, rest: &str) -> Result<PathBuf, &'static str> {
    let rel = Path::new(rest);
    for c in rel.components() {
        match c {
            Component::Normal(part) if part != ".git" => {}
            _ => return Err("Not found"),
        }
    }
    let real_root = root.canonicalize().map_err(|_| "Not found")?;
    let real = real_root.join(rel).canonicalize().map_err(|_| "Not found")?;
    if !real.starts_with(&real_root) || !real.is_file() {
        return Err("Not found");
    }
    if real.metadata().map(|m| m.len()).unwrap_or(u64::MAX) > LARGEST {
        return Err("Too large");
    }
    Ok(real)
}

/// The content type for a file, by its ending; what is not known goes as text when it reads as text.
pub fn kind_of(path: &Path) -> &'static str {
    let ext = path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8",
        "css" => "text/css; charset=utf-8",
        "js" | "mjs" => "text/javascript; charset=utf-8",
        "json" => "application/json",
        "svg" => "image/svg+xml",
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "ico" => "image/x-icon",
        "pdf" => "application/pdf",
        "woff2" => "font/woff2",
        "woff" => "font/woff",
        "ttf" => "font/ttf",
        "mp4" => "video/mp4",
        "webm" => "video/webm",
        _ => "text/plain; charset=utf-8",
    }
}

/// How many grants a folder has, for tests.
#[cfg(test)]
fn grants_of(root: &Path) -> usize {
    GRANTS.lock().unwrap().iter().filter(|(_, g)| g.root == root).count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_grant_reaches_only_into_its_folder() {
        let dir = std::env::temp_dir().join(format!("codedeck-web-files-{}", std::process::id()));
        let project = dir.join("project");
        std::fs::create_dir_all(project.join(".scratch/draft")).unwrap();
        std::fs::create_dir_all(project.join(".git")).unwrap();
        std::fs::write(project.join(".scratch/draft/index.html"), "<p>hi</p>").unwrap();
        std::fs::write(project.join(".git/config"), "secret").unwrap();
        std::fs::write(dir.join("outside.txt"), "no").unwrap();
        #[cfg(unix)]
        std::os::unix::fs::symlink(dir.join("outside.txt"), project.join("link.txt")).unwrap();

        let now = 1_000_000;
        let name = grant(&project, now);
        assert_eq!(grant(&project, now + 1000), name, "the same grant while it holds");
        assert_eq!(grants_of(&project), 1);
        assert!(find(&format!("{name}/.scratch/draft/index.html"), now).is_ok());
        for bad in ["../outside.txt", ".git/config", "link.txt", "nothing.txt", "/etc/passwd"] {
            assert!(find(&format!("{name}/{bad}"), now).is_err(), "{bad}");
        }
        assert!(find(&format!("{name}/.scratch/draft/index.html"), now + GRANT_MS + 1).is_err(), "expired");
        assert!(find("unknown/.scratch/draft/index.html", now).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
