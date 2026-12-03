//! What the user marked in a project's file list (docs/DATEISPALTE.md): files and folders hidden
//! ("Ausblenden": shown faded or not at all, nothing to do with git's ignore) and those pinned
//! (a group on top of the tree, docs/ENTSCHLACKEN.md 3; they were "important" before). Kept per project in
//! `~/.config/codedeck/files.json`, so it works for every folder opened, on the project list or not,
//! and never writes into the project itself.

use std::collections::BTreeMap;
use std::path::Path;

use serde::{Deserialize, Serialize};

/// The marks of one project: project-relative paths.
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FileMarks {
    #[serde(default)]
    pub hidden: Vec<String>,
    /// Hidden by default and shown again by the user (e.g. the scratch folder)
    #[serde(default)]
    pub shown: Vec<String>,
    /// Pinned files and folders; stored as `important` until E3, read under both names
    #[serde(default, alias = "important")]
    pub pinned: Vec<String>,
    /// Scratch files and folders kept from expiry (U8.5)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub kept: Vec<String>,
    /// The project's own names of guide files, per role (`guides.rs`): replace the machine's
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub guides: BTreeMap<String, Vec<String>>,
}

type All = BTreeMap<String, FileMarks>;

fn load_from(file: &Path) -> All {
    std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
}

/// The marks of the project at `root`.
pub fn of(root: &Path) -> FileMarks {
    crate::config::file("files.json").map(|f| of_in(&f, root)).unwrap_or_default()
}

fn of_in(file: &Path, root: &Path) -> FileMarks {
    load_from(file).remove(&root.display().to_string()).unwrap_or_default()
}

/// Puts `path` into the list `kind` (`hidden`, `shown`, `pinned`, `kept`) or takes it out; the marks
/// afterwards. Hiding a path takes it off `shown` and the other way round.
pub fn set(root: &Path, kind: &str, path: &str, on: bool) -> Result<FileMarks, String> {
    set_in(&crate::config::file("files.json").ok_or("no config directory")?, root, kind, path, on)
}

fn set_in(file: &Path, root: &Path, kind: &str, path: &str, on: bool) -> Result<FileMarks, String> {
    if path.starts_with('/') || path.split('/').any(|p| p == "..") {
        return Err(format!("{path}: not a path in the project"));
    }
    let mut all = load_from(file);
    let key = root.display().to_string();
    let marks = all.entry(key.clone()).or_default();
    let (list, other) = match kind {
        "hidden" => (&mut marks.hidden, Some(&mut marks.shown)),
        "shown" => (&mut marks.shown, Some(&mut marks.hidden)),
        // `important` is the old name, from windows still open across an update
        "pinned" | "important" => (&mut marks.pinned, None),
        "kept" => (&mut marks.kept, None),
        _ => return Err(format!("{kind}: no such mark")),
    };
    list.retain(|p| p != path);
    if on {
        list.push(path.to_string());
        list.sort();
    }
    if let Some(other) = other {
        other.retain(|p| p != path);
    }
    let result = marks.clone();
    if result == FileMarks::default() {
        all.remove(&key);
    }
    let bytes = serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?;
    crate::config::write(file, &bytes)?;
    Ok(result)
}

/// Makes `path` the project's guide file of `role` (`guides.rs`), or with `None` takes it out of the
/// project's own names again. A project has one file per role, so a new one replaces the old; only
/// instructions add up, since a tool may read several. The marks afterwards.
pub fn set_guide(root: &Path, role: Option<&str>, path: &str) -> Result<FileMarks, String> {
    set_guide_in(&crate::config::file("files.json").ok_or("no config directory")?, root, role, path)
}

fn set_guide_in(file: &Path, root: &Path, role: Option<&str>, path: &str) -> Result<FileMarks, String> {
    if path.is_empty() || path.starts_with('/') || path.split('/').any(|p| p == "..") {
        return Err(format!("{path}: not a path in the project"));
    }
    if let Some(role) = role {
        if !["instructions", "readme", "tasks", "roadmap"].contains(&role) {
            return Err(format!("{role}: no such role"));
        }
    }
    let mut all = load_from(file);
    let key = root.display().to_string();
    let marks = all.entry(key.clone()).or_default();
    for names in marks.guides.values_mut() {
        names.retain(|n| n != path);
    }
    if let Some(role) = role {
        let names = marks.guides.entry(role.to_string()).or_default();
        if role != "instructions" {
            names.clear();
        }
        names.push(path.to_string());
    }
    marks.guides.retain(|_, names| !names.is_empty());
    let result = marks.clone();
    if result == FileMarks::default() {
        all.remove(&key);
    }
    let bytes = serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?;
    crate::config::write(file, &bytes)?;
    Ok(result)
}

/// Files and folders moved or renamed in the project (`from` → `to`, project-relative): their marks,
/// and those of everything inside a folder, go along. Nothing to write when none is marked.
pub fn moved(root: &Path, moves: &[(String, String)]) -> Result<(), String> {
    moved_in(&crate::config::file("files.json").ok_or("no config directory")?, root, moves)
}

fn moved_in(file: &Path, root: &Path, moves: &[(String, String)]) -> Result<(), String> {
    let mut all = load_from(file);
    let Some(marks) = all.get_mut(&root.display().to_string()) else { return Ok(()) };
    let relocate = |path: &String| {
        moves.iter().fold(path.clone(), |path, (from, to)| match path.strip_prefix(from.as_str()) {
            Some("") => to.clone(),
            Some(rest) if rest.starts_with('/') => format!("{to}{rest}"),
            _ => path,
        })
    };
    let mut changed = false;
    for list in [&mut marks.hidden, &mut marks.shown, &mut marks.pinned, &mut marks.kept] {
        let next: Vec<String> = list.iter().map(relocate).collect();
        if next != *list {
            *list = next;
            list.sort();
            changed = true;
        }
    }
    // A guide file named by its path goes along too
    for names in marks.guides.values_mut() {
        let next: Vec<String> = names.iter().map(|n| if n.contains('/') { relocate(n) } else { n.clone() }).collect();
        if next != *names {
            *names = next;
            changed = true;
        }
    }
    if !changed {
        return Ok(());
    }
    let bytes = serde_json::to_vec_pretty(&all).map_err(|e| e.to_string())?;
    crate::config::write(file, &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_marks_per_project_and_hiding_undoes_showing() {
        let file = std::env::temp_dir().join(format!("codedeck-files-{}.json", std::process::id()));
        let (a, b) = (Path::new("/p/a"), Path::new("/p/b"));
        set_in(&file, a, "shown", ".scratch", true).unwrap();
        set_in(&file, a, "pinned", "docs", true).unwrap();
        let marks = set_in(&file, a, "hidden", ".scratch", true).unwrap();
        assert_eq!(marks, FileMarks { hidden: vec![".scratch".into()], shown: vec![], pinned: vec!["docs".into()], ..Default::default() });
        assert_eq!(of_in(&file, b), FileMarks::default());
        assert!(set_in(&file, a, "hidden", "../x", true).is_err());
        assert!(set_in(&file, a, "colour", "x", true).is_err());
        set_in(&file, a, "hidden", ".scratch", false).unwrap();
        set_in(&file, a, "pinned", "docs", false).unwrap();
        // Nothing left: the project goes from the file
        assert!(!std::fs::read_to_string(&file).unwrap().contains("/p/a"));
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn important_marks_from_before_become_pinned() {
        let file = std::env::temp_dir().join(format!("codedeck-files-old-{}.json", std::process::id()));
        std::fs::write(&file, r#"{"/p/a": {"hidden": [], "shown": [], "important": ["docs", "src/main.rs"]}}"#).unwrap();
        let a = Path::new("/p/a");
        assert_eq!(of_in(&file, a).pinned, vec!["docs".to_string(), "src/main.rs".to_string()]);
        // Written again under the new name only
        set_in(&file, a, "pinned", "README.md", true).unwrap();
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("\"pinned\"") && !text.contains("important"), "{text}");
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn a_project_chooses_one_guide_file_per_role() {
        let file = std::env::temp_dir().join(format!("codedeck-files-guides-{}.json", std::process::id()));
        let a = Path::new("/p/a");
        set_guide_in(&file, a, Some("roadmap"), "docs/PLAN.md").unwrap();
        let marks = set_guide_in(&file, a, Some("roadmap"), "docs/STAGES.md").unwrap();
        assert_eq!(marks.guides["roadmap"], vec!["docs/STAGES.md"]);
        set_guide_in(&file, a, Some("instructions"), "RULES.md").unwrap();
        let marks = set_guide_in(&file, a, Some("instructions"), "docs/RULES.md").unwrap();
        assert_eq!(marks.guides["instructions"], vec!["RULES.md", "docs/RULES.md"]);
        assert!(set_guide_in(&file, a, Some("diary"), "x.md").is_err());
        moved_in(&file, a, &[("docs".into(), "notes".into())]).unwrap();
        assert_eq!(of_in(&file, a).guides["roadmap"], vec!["notes/STAGES.md"]);
        set_guide_in(&file, a, None, "notes/STAGES.md").unwrap();
        set_guide_in(&file, a, None, "RULES.md").unwrap();
        set_guide_in(&file, a, None, "notes/RULES.md").unwrap();
        assert!(!std::fs::read_to_string(&file).unwrap().contains("/p/a"));
        let _ = std::fs::remove_file(&file);
    }

    #[test]
    fn marks_follow_a_moved_file_or_folder() {
        let file = std::env::temp_dir().join(format!("codedeck-files-moved-{}.json", std::process::id()));
        let (a, b) = (Path::new("/p/a"), Path::new("/p/b"));
        set_in(&file, a, "important", "docs/plan.md", true).unwrap();
        set_in(&file, a, "hidden", "docs/old", true).unwrap();
        set_in(&file, a, "important", "docsets", true).unwrap();
        set_in(&file, b, "important", "docs/plan.md", true).unwrap();
        moved_in(&file, a, &[("docs".into(), "notes/docs".into())]).unwrap();
        assert_eq!(
            of_in(&file, a),
            FileMarks { hidden: vec!["notes/docs/old".into()], shown: vec![], pinned: vec!["docsets".into(), "notes/docs/plan.md".into()], ..Default::default() }
        );
        assert_eq!(of_in(&file, b).pinned, vec!["docs/plan.md".to_string()], "another project keeps its marks");
        moved_in(&file, a, &[("notes/docs/plan.md".into(), "plan.md".into())]).unwrap();
        assert!(of_in(&file, a).pinned.contains(&"plan.md".to_string()));
        let _ = std::fs::remove_file(&file);
    }
}
