//! Handovers (docs/ARBEITSMODI.md 3–5): work going with a request from one place to a session in a
//! role, and its result coming back. One mechanism for reviewing, planning, building, accepting and
//! relieving. Each handover is a file in the project (`.scratch/handovers/`, the user reads it there);
//! what went to whom and where it stands is kept here, per project in CodeDeck's state folder on this
//! computer, so that it survives a restart (on another computer only the files are there).
//!
//! The state moves on by what the sessions report: a prompt that names the handover's file means its
//! session took it on, the end of that session's turn means the result is there.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Handovers older than this are let go: done with, their files stay in the project.
const KEPT_MS: u64 = 30 * 24 * 3600 * 1000;

/// Where a handover stands.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Stage {
    /// Given: a new session starts with it as its first prompt
    Given,
    /// Its request is on the clipboard for a session that runs already: not pasted yet
    Pasting,
    /// Its session took it on (its prompt named the file)
    Working,
    /// Its session's turn ended: the result is there
    Answered,
    /// The result went on to another session
    Returned,
    /// The user let it go
    Dropped,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Handover {
    /// The request file's name without `.md`, unique per project
    pub id: String,
    /// Unix milliseconds: when it was given
    pub at: u64,
    /// What kind: `review`, `recheck`, `plan`, `checkPlan`, `build`, `accept`, `relieve`, `return`
    pub kind: String,
    /// The role of the session that takes it (`reviewer`, `planner`, `builder`, `relief`), if any
    #[serde(default)]
    pub role: Option<String>,
    /// What it is about, for the interface (the user's language), e.g. `Config defaults`
    pub subject: String,
    /// What the work is for, in the user's words (shortened), if they said
    #[serde(default)]
    pub purpose: Option<String>,
    /// The session whose work it is, if one
    #[serde(default)]
    pub from: Option<String>,
    /// The session that takes it: its id, or the id CodeDeck gave it until it reports
    #[serde(default)]
    pub to: Option<String>,
    /// The request file, project-relative
    pub file: String,
    /// The result file, project-relative, once kept
    #[serde(default)]
    pub result: Option<String>,
    pub stage: Stage,
    /// The session the result went on to
    #[serde(default)]
    pub returned_to: Option<String>,
    /// Unix milliseconds: when the stage last changed
    pub changed: u64,
    /// The session that takes it runs as a report, without a window (the second opinion "as a report")
    #[serde(default)]
    pub report: bool,
}

/// Where the handovers of the project at `root` are kept.
fn file_for(root: &Path) -> Option<PathBuf> {
    let name: String = root.to_string_lossy().chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '_' { c } else { '-' }).collect();
    Some(crate::journal::state_dir()?.join("handovers").join(format!("{name}.json")))
}

/// The project's handovers, oldest first; those older than a month are left out.
pub fn load(root: &Path, now: u64) -> Vec<Handover> {
    let Some(file) = file_for(root) else { return Vec::new() };
    let list: Vec<Handover> = std::fs::read(&file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    list.into_iter().filter(|h| h.changed + KEPT_MS > now).collect()
}

pub fn save(root: &Path, list: &[Handover]) {
    let Some(file) = file_for(root) else { return };
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let Ok(text) = serde_json::to_vec_pretty(list) else { return };
    let tmp = file.with_extension("json.tmp");
    if std::fs::write(&tmp, text).is_ok() {
        let _ = std::fs::rename(&tmp, &file);
    }
}

/// A session reported a prompt: if it names the file of a handover that waits, the session took it on.
/// `launched` is the id CodeDeck gave the session, under which a new one was noted. Whether anything
/// changed.
pub fn on_prompt(list: &mut [Handover], session: &str, launched: Option<&str>, prompt: &str, now: u64) -> bool {
    let mut changed = false;
    for h in list.iter_mut().filter(|h| matches!(h.stage, Stage::Given | Stage::Pasting)) {
        let named = prompt.contains(&h.file) || prompt.contains(&format!("{}.md", h.id));
        let ours = h.to.as_deref().is_some_and(|to| to == session || Some(to) == launched);
        if named || (ours && h.stage == Stage::Given) {
            h.to = Some(session.to_string());
            h.stage = Stage::Working;
            h.changed = now;
            changed = true;
        }
    }
    changed
}

/// A session's turn ended: what it worked on is answered.
pub fn on_turn_done(list: &mut [Handover], session: &str, now: u64) -> bool {
    let mut changed = false;
    for h in list.iter_mut().filter(|h| h.stage == Stage::Working && h.to.as_deref() == Some(session)) {
        h.stage = Stage::Answered;
        h.changed = now;
        changed = true;
    }
    changed
}

#[cfg(test)]
mod tests {
    use super::*;

    fn given(id: &str, to: Option<&str>, stage: Stage) -> Handover {
        Handover {
            id: id.into(),
            at: 1,
            kind: "review".into(),
            role: Some("reviewer".into()),
            subject: "Config".into(),
            purpose: None,
            from: Some("coder".into()),
            to: to.map(String::from),
            file: format!(".scratch/handovers/{id}.md"),
            result: None,
            stage,
            returned_to: None,
            changed: 1,
            report: false,
        }
    }

    #[test]
    fn follows_a_handover_from_given_to_answered() {
        // A new session, known by the id CodeDeck gave it, names the file in its first prompt
        let mut list = vec![given("h1", Some("launch-1"), Stage::Given), given("h2", Some("other"), Stage::Given)];
        assert!(on_prompt(&mut list, "tool-7", Some("launch-1"), "Review as .scratch/handovers/h1.md asks.", 5));
        assert_eq!((list[0].stage, list[0].to.as_deref()), (Stage::Working, Some("tool-7")));
        assert_eq!(list[1].stage, Stage::Given);
        // Another session's turn says nothing about it; its own does
        assert!(!on_turn_done(&mut list, "someone", 6));
        assert!(on_turn_done(&mut list, "tool-7", 7));
        assert_eq!((list[0].stage, list[0].changed), (Stage::Answered, 7));
    }

    #[test]
    fn a_running_session_takes_it_on_when_the_user_pastes_it() {
        let mut list = vec![given("h3", Some("reviewer-1"), Stage::Pasting)];
        // A prompt of its own does not count, only one that names the file
        assert!(!on_prompt(&mut list, "reviewer-1", None, "What about the README?", 5));
        assert_eq!(list[0].stage, Stage::Pasting);
        assert!(on_prompt(&mut list, "reviewer-1", None, "Prüfe die Arbeit, wie es in der Datei .scratch/handovers/h3.md verlangt wird.", 6));
        assert_eq!(list[0].stage, Stage::Working);
    }
}
