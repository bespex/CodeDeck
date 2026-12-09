//! Files in `~/.config/codedeck/`, shared by all CodeDeck instances.
//!
//! Each write replaces the file in one rename, so no instance reads a half-written file. JSON files
//! are read and changed through `store.rs`.

use std::fs;
use std::path::{Path, PathBuf};

/// `~/.config/codedeck/<name>`, honouring `XDG_CONFIG_HOME`.
pub fn file(name: &str) -> Option<PathBuf> {
    let config = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))?;
    Some(config.join("codedeck").join(name))
}

/// Replaces the file atomically; creates the directory if needed.
pub fn write(file: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = file.parent().ok_or("no config directory")?;
    let name = file.file_name().map_or_else(|| "config".into(), |n| n.to_string_lossy());
    // A name of its own for every write: two threads writing the same file must not share one
    static COUNT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = COUNT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let temp = dir.join(format!(".{name}.{}.{n}", std::process::id()));
    let written = fs::create_dir_all(dir).and_then(|_| fs::write(&temp, bytes)).and_then(|_| fs::rename(&temp, file));
    if written.is_err() {
        let _ = fs::remove_file(&temp);
    }
    written.map_err(|e| format!("{}: {e}", file.display()))
}

/// Settings of this machine that every window shares (`settings.json`): one JSON object, each key
/// set on its own. The start of the settings store (docs/PROZESSMODELL.md, review B2).
pub fn machine_settings() -> Object {
    file("settings.json").map(|f| crate::store::read(&f)).unwrap_or_default()
}

type Object = serde_json::Map<String, serde_json::Value>;

/// Sets one machine setting; `null` removes it. Read again first: another window may have written.
pub fn set_machine_setting(key: &str, value: serde_json::Value) -> Result<(), String> {
    let file = file("settings.json").ok_or("no config directory")?;
    crate::store::update(&file, |all: &mut Object| {
        if value.is_null() {
            all.remove(key);
        } else {
            all.insert(key.to_string(), value);
        }
        Ok(())
    })
}

/// How the window of a project is divided (`layouts.json`): one JSON object per project path, so
/// every window of that project opens the way the user left it.
pub fn layout(project: &str) -> serde_json::Value {
    layouts().get(project).cloned().unwrap_or(serde_json::Value::Null)
}

/// Stores the division of one project; read again first, another window may have written.
pub fn set_layout(project: &str, value: serde_json::Value) -> Result<(), String> {
    let file = file("layouts.json").ok_or("no config directory")?;
    crate::store::update(&file, |all: &mut Object| {
        *all = with_layout(std::mem::take(all), project, value);
        Ok(())
    })
}

fn layouts() -> Object {
    file("layouts.json").map(|f| crate::store::read(&f)).unwrap_or_default()
}

/// Only objects are kept: anything else (`null`) forgets the project, back to the default division.
fn with_layout(
    mut all: serde_json::Map<String, serde_json::Value>,
    project: &str,
    value: serde_json::Value,
) -> serde_json::Map<String, serde_json::Value> {
    if value.is_object() {
        all.insert(project.to_string(), value);
    } else {
        all.remove(project);
    }
    all
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn keeps_one_layout_per_project_and_forgets_on_null() {
        let all = with_layout(Default::default(), "/a", json!({ "files": 240 }));
        let all = with_layout(all, "/b", json!({ "files": 300, "right": 400 }));
        let all = with_layout(all, "/a", json!({ "files": 260 }));
        assert_eq!(all.get("/a"), Some(&json!({ "files": 260 })));
        assert_eq!(all.get("/b"), Some(&json!({ "files": 300, "right": 400 })));
        let all = with_layout(all, "/b", serde_json::Value::Null);
        assert!(!all.contains_key("/b"));
    }
}
