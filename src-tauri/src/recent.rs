//! Recently opened projects, in `~/.config/codedeck/recent.json`.
//!
//! Several CodeDeck instances share this file. Each write reads it fresh, merges and replaces
//! it in one rename, so no instance overwrites a half-written file or another instance's entries.

use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// Room beyond the project bar's ten "Last used", for folders that are gone
const LIMIT: usize = 20;

#[derive(Serialize, Deserialize, Clone)]
struct Stored {
    path: PathBuf,
    /// Unix seconds of the last opening
    opened: u64,
}

fn file() -> Option<PathBuf> {
    crate::config::file("recent.json")
}

fn load(file: &Path) -> Vec<Stored> {
    crate::store::read(file)
}

/// Puts a project at the top of the list. Failures only cost the entry.
pub fn remember(root: &Path) {
    let Some(file) = file() else { return };
    let opened = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    let _ = crate::store::update(&file, |list: &mut Vec<Stored>| {
        list.retain(|entry| entry.path != root);
        list.insert(0, Stored { path: root.to_path_buf(), opened });
        list.truncate(LIMIT);
        Ok(())
    });
}

/// The projects opened lately, newest first: their place gives each its rank in the project list's
/// "Recently" (docs/UMSETZUNG.md "Projektliste im Fenster statt Übersicht").
pub fn order() -> Vec<PathBuf> {
    file().map(|f| load(&f).into_iter().map(|entry| entry.path).collect()).unwrap_or_default()
}

