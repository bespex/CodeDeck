//! What happened in a project, one line per event, kept for a week: the material for the
//! timeline in Activity and the notices (step 2.3) and for finding out afterwards what went wrong.
//!
//! One file per project, `~/.local/state/codedeck/journal/<project path>.jsonl` (honouring
//! `XDG_STATE_HOME`). A window writes what concerns its project: the neutral events of the
//! coding tools, and when it opened. Old lines go when a window first writes in a project.

use crate::Locked;
use std::collections::HashSet;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::harness::{Background, Event};

/// Lines older than this go.
const KEPT_MS: u64 = 7 * 24 * 3600_000;
/// Prompts and messages are kept this short: enough to recognise them on a timeline.
const TEXT_MAX: usize = 160;

#[derive(Serialize, Deserialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    /// Unix milliseconds
    pub at: u64,
    /// The event's kind (`prompt_submitted`, …), or `opened`: a window opened the project
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub harness: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub session: Option<String>,
    /// Project-relative where it lies in the project, else absolute
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub file: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub tool: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub text: Option<String>,
    /// With `turn_done` when the tool says it: what still runs in the background
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub background: Option<Vec<Background>>,
    /// With a prompt the tool made itself: the background task whose end it announces
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub task_ended: Option<String>,
    /// With `waiting` for a permission: the step it asks about (e.g. `Bash cargo test`)
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub about: Option<String>,
}

impl Line {
    pub fn of(e: &Event, root: &Path, at: u64) -> Self {
        let file = e.file.as_deref().map(|f| Path::new(f).strip_prefix(root).map_or_else(|_| f.to_string(), |p| p.to_string_lossy().into_owned()));
        let kind = serde_json::to_value(e.kind).ok().and_then(|v| v.as_str().map(String::from)).unwrap_or_default();
        let text = e.prompt.as_deref().or(e.message.as_deref()).map(|t| t.chars().take(TEXT_MAX).collect());
        Line { at, kind, harness: Some(e.harness.clone()), session: Some(e.session.clone()), file, tool: e.tool.clone(), text, background: e.background.clone(), task_ended: e.task_ended.clone(), about: None }
    }

    /// The end of a turn with its last words (shortened like a prompt), and a question with the
    /// step it asks about: what Activity lists per prompt (U11)
    pub fn with(mut self, report: Option<&str>, about: Option<String>) -> Self {
        if self.kind == "turn_done" {
            if let Some(r) = report {
                self.text = Some(r.chars().take(TEXT_MAX).collect());
            }
        }
        if self.kind == "waiting" {
            self.about = about;
        }
        self
    }

    /// Old scratch files went to the trash (U8.5): `text` is how many, `file` the first of them.
    pub fn expired(at: u64, files: &[String]) -> Self {
        Line { at, kind: "scratch_expired".into(), harness: None, session: None, file: files.first().cloned(), tool: None, text: Some(files.len().to_string()), background: None, task_ended: None, about: None }
    }

    pub fn opened(at: u64) -> Self {
        Line { at, kind: "opened".into(), harness: None, session: None, file: None, tool: None, text: None, background: None, task_ended: None, about: None }
    }
}

/// The journal of every project, for this process.
#[derive(Default)]
pub struct Journal {
    /// Projects whose old lines this process already let go
    pruned: Mutex<HashSet<PathBuf>>,
    /// Writes nothing: for tests of what calls it, which must not touch the user's state folder
    #[cfg(test)]
    quiet: bool,
}

impl Journal {
    /// One that writes nothing (see `quiet`).
    #[cfg(test)]
    pub fn quiet() -> Self {
        Self { quiet: true, ..Self::default() }
    }

    pub fn write(&self, root: &Path, line: &Line, now: u64) {
        #[cfg(test)]
        if self.quiet {
            return;
        }
        let Some(file) = file_for(root) else { return };
        if self.pruned.locked().insert(root.to_path_buf()) {
            prune(&file, now);
        }
        let Ok(text) = serde_json::to_string(line) else { return };
        if let Some(dir) = file.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        // A lost line only costs a dot on a timeline
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&file) {
            let _ = writeln!(f, "{text}");
        }
    }
}

/// `~/.local/state/codedeck` (honouring `XDG_STATE_HOME`): what CodeDeck remembers and the user
/// need not keep.
pub fn state_dir() -> Option<PathBuf> {
    let state = std::env::var_os("XDG_STATE_HOME")
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".local/state")))?;
    Some(state.join("codedeck"))
}

/// Where the journal of the project at `root` is.
pub fn file_for(root: &Path) -> Option<PathBuf> {
    let state = state_dir()?;
    let name: String = root.to_string_lossy().chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '_' { c } else { '-' }).collect();
    Some(state.join("journal").join(format!("{name}.jsonl")))
}

/// Lets lines older than a week go.
fn prune(file: &Path, now: u64) {
    let Ok(text) = std::fs::read_to_string(file) else { return };
    let at = |line: &str| serde_json::from_str::<Value>(line).ok().and_then(|v| v["at"].as_u64()).unwrap_or(0);
    let kept: Vec<&str> = text.lines().filter(|l| at(l) + KEPT_MS > now).collect();
    if kept.len() == text.lines().count() {
        return;
    }
    let mut out = kept.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    let _ = crate::config::write(file, out.as_bytes());
}

/// The journal's lines since `since` (Unix milliseconds), oldest first.
pub fn read(root: &Path, since: u64) -> Vec<Line> {
    let Some(text) = file_for(root).and_then(|f| std::fs::read_to_string(f).ok()) else { return Vec::new() };
    text.lines().filter_map(|l| serde_json::from_str::<Line>(l).ok()).filter(|l| l.at >= since).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::{fake::Fake, Harness};

    #[test]
    fn writes_events_and_lets_old_lines_go() {
        let state = std::env::temp_dir().join(format!("codedeck-journal-{}", std::process::id()));
        // Only this test sets it; the journal reads it each time
        unsafe { std::env::set_var("XDG_STATE_HOME", &state) };
        let root = Path::new("/p/orbit");
        let file = file_for(root).unwrap();
        assert!(file.ends_with("codedeck/journal/-p-orbit.jsonl"));
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(&file, "{\"at\":1,\"kind\":\"opened\"}\n").unwrap();

        let journal = Journal::default();
        let now = KEPT_MS + 100;
        let raw = serde_json::json!({"who":"a1","did":"wrote","in":"/p/orbit","path":"/p/orbit/src/a.rs","with":"Edit"});
        journal.write(root, &Line::of(&Fake.translate(&raw).unwrap(), root, now), now);
        journal.write(root, &Line::opened(now + 1), now + 1);

        let lines = read(root, 0);
        assert_eq!(lines.len(), 2, "the old line went");
        assert_eq!((lines[0].kind.as_str(), lines[0].file.as_deref(), lines[0].tool.as_deref()), ("after_write", Some("src/a.rs"), Some("Edit")));
        assert_eq!(lines[1].kind, "opened");
        assert_eq!(read(root, now + 1).len(), 1);
        std::fs::remove_dir_all(&state).unwrap();
    }

    #[test]
    fn a_turn_end_keeps_its_last_words_and_a_question_its_step() {
        let line = |kind: &str| Line { kind: kind.into(), ..Line::opened(1) };
        let end = line("turn_done").with(Some(&"x".repeat(400)), Some("Bash ls".into()));
        assert_eq!((end.text.map(|t| t.chars().count()), end.about), (Some(TEXT_MAX), None));
        let asks = line("waiting").with(Some("words"), Some("Bash cargo test".into()));
        assert_eq!((asks.text, asks.about.as_deref()), (None, Some("Bash cargo test")));
    }
}
