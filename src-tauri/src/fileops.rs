//! The small handgrips on files and folders of the file list (docs/DATEISPALTE.md): rename in
//! place, a new file or folder, moved into another folder, into the trash. Never deleted for good, never outside the project,
//! never in `.git`. Git sees the outcome like any other change of the working folder.

use std::collections::BTreeSet;
use std::path::{Component, Path, PathBuf};

use crate::project::Project;

/// A name for a file or folder: one part of a path, nothing that climbs or hides in `.git`.
fn name_ok(name: &str) -> Result<(), String> {
    if name.is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\0') {
        return Err(format!("“{name}” is not a name for a file or folder"));
    }
    if name == ".git" {
        return Err(".git belongs to git".into());
    }
    Ok(())
}

/// A path of the project to change: inside it, not the project itself, not in `.git`.
pub(crate) fn changeable(project: &Project, path: &str) -> Result<PathBuf, String> {
    let full = project.resolve(path)?;
    if full == project.root {
        return Err("that is the project itself".into());
    }
    if full.strip_prefix(&project.root).is_ok_and(|rest| rest.components().next().is_some_and(|c| c.as_os_str() == ".git")) {
        return Err(format!("{path}: belongs to git"));
    }
    Ok(full)
}

/// Gives a file or folder a new name in the same folder; its new project-relative path.
pub fn rename(project: &Project, path: &str, name: &str) -> Result<String, String> {
    name_ok(name)?;
    let full = changeable(project, path)?;
    let target = full.parent().ok_or("no folder")?.join(name);
    if target.exists() {
        return Err(format!("{name}: there is one of that name already"));
    }
    std::fs::rename(&full, &target).map_err(|e| format!("{path}: {e}"))?;
    project.relative(&target).ok_or_else(|| "outside the project".into())
}

/// Makes an empty file or folder `name` in the folder `dir` (`""`: the project's top); its path.
pub fn create(project: &Project, dir: &str, name: &str, folder: bool) -> Result<String, String> {
    name_ok(name)?;
    let parent = if dir.is_empty() { project.root.clone() } else { changeable(project, dir)? };
    if !parent.is_dir() {
        return Err(format!("{dir}: not a folder"));
    }
    let target = parent.join(name);
    if target.exists() {
        return Err(format!("{name}: there is one of that name already"));
    }
    let made = if folder { std::fs::create_dir(&target) } else { std::fs::OpenOptions::new().write(true).create_new(true).open(&target).map(|_| ()) };
    made.map_err(|e| format!("{name}: {e}"))?;
    project.relative(&target).ok_or_else(|| "outside the project".into())
}

/// Moves files and folders into the folder `dir` (`""`: the project's top), keeping their names;
/// what moved, old and new path. Everything is checked before the first one moves, so a refusal
/// moves nothing.
pub fn move_into(project: &Project, paths: &[String], dir: &str) -> Result<Vec<(String, String)>, String> {
    let target = if dir.is_empty() { project.root.clone() } else { changeable(project, dir)? };
    if !target.is_dir() {
        return Err(format!("{dir}: not a folder"));
    }
    let mut moves = Vec::new();
    for path in paths {
        let full = changeable(project, path)?;
        // A folder cannot go into itself or into one of its own folders
        if target.starts_with(&full) {
            return Err(format!("{path}: cannot go into itself"));
        }
        let name = full.file_name().ok_or("no name")?;
        let to = target.join(name);
        if to == full {
            continue;
        }
        if to.exists() || moves.iter().any(|(_, _, t)| t == &to) {
            return Err(format!("{}: there is one of that name already", name.to_string_lossy()));
        }
        moves.push((path.clone(), full, to));
    }
    let mut moved = Vec::new();
    for (path, from, to) in moves {
        std::fs::rename(&from, &to).map_err(|e| format!("{}: {e}", from.display()))?;
        moved.push((path, project.relative(&to).ok_or("outside the project")?));
    }
    Ok(moved)
}

/// What a drop did: entries of the project moved within it, others newly in it.
#[derive(Debug, Default, serde::Serialize)]
pub struct Dropped {
    /// Old and new project-relative path
    pub moved: Vec<(String, String)>,
    /// New project-relative paths: copied, or moved in from outside the project
    pub added: Vec<String>,
}

/// Whether a drop copies or moves, as the drag says (Ctrl: copy, Shift: move) or by default.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum DropMode {
    Copy,
    Move,
}

/// Files and folders dropped on the folder `dir` (`""`: the top), by their absolute paths, from a
/// file manager or from the tree itself. Moving keeps the marks of the project's own entries
/// (`moved`); one from elsewhere leaves its folder. Copying leaves every source where it is. Nothing
/// is overwritten; everything is checked before the first one is touched.
pub fn drop_in(project: &Project, paths: &[String], dir: &str, mode: DropMode) -> Result<Dropped, String> {
    let target = if dir.is_empty() { project.root.clone() } else { changeable(project, dir)? };
    if !target.is_dir() {
        return Err(format!("{dir}: not a folder"));
    }
    let mut inside = Vec::new();
    let mut takes: Vec<(PathBuf, PathBuf)> = Vec::new();
    for path in paths {
        let source = PathBuf::from(path);
        let name = source.file_name().ok_or_else(|| format!("{path}: no name"))?.to_owned();
        // The folder it sits in decides whether it is the project's: a link keeps being a link
        let parent = source.parent().and_then(|p| p.canonicalize().ok()).ok_or_else(|| format!("{path}: not found"))?;
        let source = parent.join(&name);
        if std::fs::symlink_metadata(&source).is_err() {
            return Err(format!("{path}: not found"));
        }
        let own = source.starts_with(&project.root);
        if own && mode == DropMode::Move {
            inside.push(source.strip_prefix(&project.root).map_err(|e| e.to_string())?.to_string_lossy().into_owned());
            continue;
        }
        name_ok(&name.to_string_lossy())?;
        // A folder cannot go into itself, nor one holding the project into it
        if target.starts_with(&source) {
            return Err(format!("{path}: cannot go into itself"));
        }
        let to = target.join(&name);
        if to.exists() || takes.iter().any(|(_, t)| t == &to) {
            return Err(format!("{}: there is one of that name already", name.to_string_lossy()));
        }
        takes.push((source, to));
    }
    let mut dropped = Dropped { moved: move_into(project, &inside, dir)?, ..Default::default() };
    for (from, to) in takes {
        match mode {
            DropMode::Copy => copy_all(&from, &to),
            DropMode::Move => move_across(&from, &to),
        }
        .map_err(|e| format!("{}: {e}", from.display()))?;
        dropped.added.push(project.relative(&to).ok_or("outside the project")?);
    }
    Ok(dropped)
}

/// Moves a file or folder, also to another file system (copied, then the source removed, as `mv`).
fn move_across(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    match std::fs::rename(from, to) {
        Err(e) if e.kind() == std::io::ErrorKind::CrossesDevices => {
            copy_all(from, to)?;
            if std::fs::symlink_metadata(from)?.is_dir() { std::fs::remove_dir_all(from) } else { std::fs::remove_file(from) }
        }
        other => other,
    }
}

/// Copies a file, a link (as a link) or a folder with all it holds.
fn copy_all(from: &std::path::Path, to: &std::path::Path) -> std::io::Result<()> {
    let kind = std::fs::symlink_metadata(from)?.file_type();
    if kind.is_symlink() {
        std::os::unix::fs::symlink(std::fs::read_link(from)?, to)
    } else if kind.is_dir() {
        std::fs::create_dir(to)?;
        for entry in std::fs::read_dir(from)? {
            let entry = entry?;
            copy_all(&entry.path(), &to.join(entry.file_name()))?;
        }
        Ok(())
    } else {
        std::fs::copy(from, to).map(|_| ())
    }
}

/// Moves files and folders of the project to the trash, where they can still be brought back.
pub fn trash(project: &Project, paths: &[String]) -> Result<(), String> {
    use gio::prelude::*;
    for path in paths {
        let full = changeable(project, path)?;
        gio::File::for_path(&full).trash(None::<&gio::Cancellable>).map_err(|e| format!("{path}: {e}"))?;
    }
    Ok(())
}

/// Folders not walked when listing the project for the search: what tools build or fetch.
const NOT_LISTED: &[&str] = &[".git", "node_modules", "target", "dist", "build", ".venv", "venv", "__pycache__", ".gradle", ".idea", ".cache"];
/// At most this many files: the search must answer at once.
const LISTED_FILES: usize = 50_000;

/// Every file of the project, project-relative, for the search over the whole project (the tree's
/// filter only sees opened folders). Without git, so new files are found too; the scratch folder
/// is in (it can be hidden like anything else).
pub fn all_files(project: &Project) -> Vec<String> {
    let mut found = Vec::new();
    let mut todo = vec![project.root.clone()];
    while let Some(dir) = todo.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else { continue };
            if meta.is_dir() {
                if !NOT_LISTED.contains(&name.as_str()) {
                    todo.push(entry.path());
                }
            } else if let Some(path) = project.relative(&entry.path()) {
                found.push(path);
                if found.len() >= LISTED_FILES {
                    return found;
                }
            }
        }
    }
    found.sort();
    found
}

/// What a name in a session's text means ([`named`]).
#[derive(serde::Serialize, Debug, PartialEq, Default)]
pub struct Named {
    /// Project-relative; several when the name alone does not say which one
    pub inside: Vec<String>,
    /// In full, for one that exists outside the project
    pub outside: Option<String>,
}

/// More files of one name than this are not a choice any more.
const NAMED_AT_MOST: usize = 12;

/// Finds the file or folder a text names: in full, from `~`, from the project's folder, else by the
/// end of its path (`web/order.ts`, `order.ts`). Nothing found: both parts empty.
pub fn named(project: &Project, name: &str) -> Named {
    let full = match name.strip_prefix("~/") {
        Some(rest) => PathBuf::from(std::env::var_os("HOME").unwrap_or_default()).join(rest),
        None => project.root.join(name),
    };
    // ".." and "." taken out by the text alone, so that a link in the project keeps its place in the tree
    let mut plain = PathBuf::new();
    for part in full.components() {
        match part {
            Component::ParentDir => drop(plain.pop()),
            Component::CurDir => {}
            part => plain.push(part),
        }
    }
    if plain.exists() {
        let real = || plain.canonicalize().ok().and_then(|p| project.relative(&p));
        return match project.relative(&plain).or_else(real) {
            Some(path) if !path.is_empty() => Named { inside: vec![path], outside: None },
            _ => Named { inside: Vec::new(), outside: Some(plain.to_string_lossy().into_owned()) },
        };
    }
    let end = name.trim_start_matches("./").trim_end_matches('/');
    if end.is_empty() || Path::new(end).is_absolute() || end.starts_with('~') || end.split('/').any(|p| p == "..") {
        return Named::default();
    }
    let mut found = BTreeSet::new();
    let (file, folder) = (format!("/{end}"), format!("/{end}/"));
    for path in all_files(project) {
        let rooted = format!("/{path}");
        if rooted.ends_with(&file) {
            found.insert(path);
        } else if let Some(at) = rooted.find(&folder) {
            found.insert(rooted[1..at + file.len()].to_string());
        }
    }
    // A draft's copy of a file is meant only where the project itself has none
    if found.iter().any(|p| !p.starts_with(".scratch/")) {
        found.retain(|p| !p.starts_with(".scratch/"));
    }
    Named { inside: found.into_iter().take(NAMED_AT_MOST).collect(), outside: None }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> (Project, PathBuf) {
        let nanos = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("codedeck-fileops-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(dir.join(".git")).unwrap();
        std::fs::create_dir_all(dir.join("src")).unwrap();
        std::fs::write(dir.join("src/a.rs"), "a").unwrap();
        let root = dir.canonicalize().unwrap();
        (Project { root: root.clone() }, root)
    }

    #[test]
    fn renames_and_creates_inside_the_project_only() {
        let (p, root) = project();
        assert_eq!(rename(&p, "src/a.rs", "b.rs").unwrap(), "src/b.rs");
        assert!(root.join("src/b.rs").is_file() && !root.join("src/a.rs").exists());
        assert!(rename(&p, "src/b.rs", "../b.rs").is_err());
        assert!(rename(&p, "src/b.rs", ".git").is_err());
        assert!(rename(&p, ".git", "git").is_err());
        assert!(rename(&p, "", "x").is_err());
        assert_eq!(create(&p, "src", "new.rs", false).unwrap(), "src/new.rs");
        assert_eq!(create(&p, "", "docs", true).unwrap(), "docs");
        assert!(root.join("docs").is_dir());
        assert!(create(&p, "src", "new.rs", false).unwrap_err().contains("already"));
        assert!(rename(&p, "src/new.rs", "b.rs").unwrap_err().contains("already"));
        assert!(trash(&p, &[".git".into()]).is_err());
        assert!(trash(&p, &["../x".into()]).is_err());
        std::fs::create_dir_all(root.join("node_modules/x")).unwrap();
        std::fs::write(root.join("node_modules/x/i.js"), "").unwrap();
        std::fs::write(root.join(".git/HEAD"), "").unwrap();
        assert_eq!(all_files(&p), ["src/b.rs", "src/new.rs"]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn moves_into_a_folder_of_the_project_or_nothing() {
        let (p, root) = project();
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::write(root.join("src/b.rs"), "b").unwrap();
        assert_eq!(move_into(&p, &["src/b.rs".into()], "docs").unwrap(), vec![("src/b.rs".to_string(), "docs/b.rs".to_string())]);
        assert!(root.join("docs/b.rs").is_file() && !root.join("src/b.rs").exists());
        assert_eq!(move_into(&p, &["docs".into()], "").unwrap(), vec![]);
        assert!(move_into(&p, &["docs".into()], "docs").unwrap_err().contains("itself"));
        assert!(move_into(&p, &["src".into()], "src/a.rs").unwrap_err().contains("not a folder"));
        std::fs::write(root.join("b.rs"), "").unwrap();
        assert!(move_into(&p, &["src/a.rs".into(), "docs/b.rs".into()], "").unwrap_err().contains("already"));
        assert!(root.join("src/a.rs").is_file(), "a refusal moves nothing");
        assert!(move_into(&p, &[".git".into()], "src").is_err());
        assert!(move_into(&p, &["src/a.rs".into()], ".git").is_err());
        assert!(move_into(&p, &["../x".into()], "src").is_err());
        assert_eq!(move_into(&p, &["src/a.rs".into(), "docs/b.rs".into()], "src").unwrap(), vec![("docs/b.rs".to_string(), "src/b.rs".to_string())]);
        std::fs::remove_dir_all(&root).unwrap();
    }

    #[test]
    fn a_name_in_a_text_is_found_as_a_whole_path_or_by_its_end() {
        let (p, root) = project();
        let (_, other) = project();
        for dir in ["src/web", "lib/web", ".scratch/try"] {
            std::fs::create_dir_all(root.join(dir)).unwrap();
        }
        for file in ["src/web/order.ts", "src/web/mod.rs", "lib/web/mod.rs", ".scratch/try/order.ts", ".scratch/try/only.html"] {
            std::fs::write(root.join(file), "x").unwrap();
        }
        let inside = |name: &str| named(&p, name).inside;
        assert_eq!(inside("src/a.rs"), ["src/a.rs"]);
        assert_eq!(inside("./src/../src/web/"), ["src/web"]);
        assert_eq!(inside(&root.join("src/a.rs").to_string_lossy()), ["src/a.rs"]);
        assert_eq!(inside("order.ts"), ["src/web/order.ts"], "not the draft's copy");
        assert_eq!(inside("only.html"), [".scratch/try/only.html"]);
        assert_eq!(inside("web/mod.rs"), ["lib/web/mod.rs", "src/web/mod.rs"]);
        assert_eq!(inside("web"), ["lib/web", "src/web"]);
        assert_eq!(named(&p, "der.ts"), Named::default(), "only whole parts of a path");
        assert_eq!(named(&p, "origin/main"), Named::default());
        assert_eq!(named(&p, "/no/such/a.rs"), Named::default());
        let away = other.join("src/a.rs").to_string_lossy().into_owned();
        assert_eq!(named(&p, &away), Named { inside: vec![], outside: Some(away.clone()) });
        for dir in [root, other] {
            std::fs::remove_dir_all(dir).unwrap();
        }
    }

    #[test]
    fn a_drop_copies_or_moves_as_the_drag_says() {
        use DropMode::{Copy, Move};
        let (p, root) = project();
        let (_, outside) = project();
        std::fs::create_dir_all(outside.join("pics/deep")).unwrap();
        std::fs::write(outside.join("pics/deep/x.png"), "x").unwrap();
        std::fs::write(outside.join("note.txt"), "n").unwrap();
        std::fs::write(outside.join("away.txt"), "a").unwrap();
        std::os::unix::fs::symlink("note.txt", outside.join("pics/link")).unwrap();
        let abs = |base: &PathBuf, rel: &str| base.join(rel).to_string_lossy().into_owned();

        // By default from outside: copied in; from the project, moved
        let dropped = drop_in(&p, &[abs(&outside, "pics"), abs(&outside, "note.txt"), abs(&root, "src/a.rs")], "", Copy).unwrap();
        assert_eq!(dropped.added, ["pics", "note.txt", "a.rs"]);
        assert!(dropped.moved.is_empty());
        assert!(root.join("pics/deep/x.png").is_file() && outside.join("pics/deep/x.png").is_file(), "copied, not moved");
        assert!(root.join("a.rs").is_file() && root.join("src/a.rs").is_file(), "an entry of the project copied with Ctrl");
        assert!(std::fs::symlink_metadata(root.join("pics/link")).unwrap().file_type().is_symlink());

        // Moved: within the project with its marks, from outside out of its folder
        std::fs::create_dir(root.join("docs")).unwrap();
        let dropped = drop_in(&p, &[abs(&root, "src/a.rs"), abs(&outside, "away.txt")], "docs", Move).unwrap();
        assert_eq!(dropped.moved, vec![("src/a.rs".to_string(), "docs/a.rs".to_string())]);
        assert_eq!(dropped.added, ["docs/away.txt"]);
        assert!(!outside.join("away.txt").exists() && root.join("docs/away.txt").is_file());

        assert!(drop_in(&p, &[abs(&outside, "note.txt")], "src", Copy).is_ok());
        assert!(drop_in(&p, &[abs(&outside, "note.txt")], "src", Copy).unwrap_err().contains("already"), "nothing is overwritten");
        assert!(drop_in(&p, &[abs(&outside, "note.txt")], ".git", Copy).is_err());
        assert!(drop_in(&p, &[abs(&outside, "gone.txt")], "", Copy).unwrap_err().contains("not found"));
        assert!(drop_in(&p, &[root.parent().unwrap().to_string_lossy().into_owned()], "", Copy).unwrap_err().contains("itself"));
        assert!(drop_in(&p, &[abs(&root, "src")], "src", Copy).unwrap_err().contains("itself"));
        std::fs::remove_dir_all(&root).unwrap();
        std::fs::remove_dir_all(&outside).unwrap();
    }
}
