//! Session pairs (docs/ARBEITSMODI.md 4, U13): two sessions that work on one task together, bound to
//! each other, with the mode they work in. A pair keeps only who belongs to it, in which role and
//! mode, and (in a relay) who is at the wheel. Where it stands and what comes next is never kept here:
//! the interface works it out from the sessions and the handovers, so that the two cannot disagree.
//!
//! Per project in CodeDeck's state folder on this computer, like the handovers, so that a pair is
//! found again after a restart and when one of its sessions is continued (it keeps its id).

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

/// Closed pairs older than this are let go.
const KEPT_MS: u64 = 30 * 24 * 3600 * 1000;

/// How the two work together.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum Mode {
    /// One builds, the other reviews ("four eyes")
    Review,
    /// One plans with criteria, the other builds against them
    PlanBuild,
    /// One at a time at the wheel, handing over when its account runs short
    Relay,
}

/// One of the two.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Member {
    /// The session's id; for one CodeDeck just started, the id it gave it, until the session first
    /// reports under its own (see [`adopt`])
    pub id: String,
    /// Its role in the pair (`coder`, `reviewer`, `planner`, `builder`, `relief`), if one
    #[serde(default)]
    pub role: Option<String>,
    /// Unix milliseconds: when it joined
    pub since: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Pair {
    /// Unique per project
    pub id: String,
    pub mode: Mode,
    pub members: Vec<Member>,
    /// In a relay: the member at the wheel
    #[serde(default)]
    pub active: Option<String>,
    /// The task, as the user names it; `None` until named (the interface takes the first request)
    #[serde(default)]
    pub name: Option<String>,
    /// Unix milliseconds
    pub created: u64,
    /// Unix milliseconds: when the user dissolved it
    #[serde(default)]
    pub closed: Option<u64>,
}

impl Pair {
    /// A new pair of the given members; `None` unless there are two different ones.
    pub fn new(id: String, mode: Mode, members: Vec<Member>, name: Option<String>, now: u64) -> Option<Pair> {
        let two = members.len() == 2 && members[0].id != members[1].id && members.iter().all(|m| !m.id.is_empty());
        two.then(|| Pair { id, mode, members, active: None, name: name.map(|n| n.trim().to_string()).filter(|n| !n.is_empty()), created: now, closed: None })
    }

    pub fn has(&self, session: &str) -> bool {
        self.members.iter().any(|m| m.id == session)
    }
}

/// Where the pairs of the project at `root` are kept.
fn file_for(root: &Path) -> Option<PathBuf> {
    let name: String = root.to_string_lossy().chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '_' { c } else { '-' }).collect();
    Some(crate::journal::state_dir()?.join("pairs").join(format!("{name}.json")))
}

/// The project's pairs, oldest first; those closed more than a month ago are left out.
pub fn load(root: &Path, now: u64) -> Vec<Pair> {
    file_for(root).map(|f| load_from(&f, now)).unwrap_or_default()
}

pub fn save(root: &Path, list: &[Pair]) {
    if let Some(file) = file_for(root) {
        save_to(&file, list);
    }
}

fn load_from(file: &Path, now: u64) -> Vec<Pair> {
    let list: Vec<Pair> = std::fs::read(file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    list.into_iter().filter(|p| p.closed.is_none_or(|c| c + KEPT_MS > now)).collect()
}

fn save_to(file: &Path, list: &[Pair]) {
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let Ok(text) = serde_json::to_vec_pretty(list) else { return };
    let tmp = file.with_extension("json.tmp");
    if std::fs::write(&tmp, text).is_ok() {
        let _ = std::fs::rename(&tmp, file);
    }
}

/// A session reported under its own id `session` while CodeDeck started it as `launched` (a tool that
/// chooses its ids itself, like Codex): the member known by the start id is that session from now on.
/// Whether anything changed.
pub fn adopt(list: &mut [Pair], launched: &str, session: &str) -> bool {
    if launched == session {
        return false;
    }
    let mut changed = false;
    for pair in list.iter_mut().filter(|p| p.closed.is_none()) {
        for member in pair.members.iter_mut().filter(|m| m.id == launched) {
            member.id = session.to_string();
            changed = true;
        }
        if pair.active.as_deref() == Some(launched) {
            pair.active = Some(session.to_string());
            changed = true;
        }
    }
    changed
}

/// The open pair a session belongs to, if any.
pub fn of<'a>(list: &'a [Pair], session: &str) -> Option<&'a Pair> {
    list.iter().find(|p| p.closed.is_none() && p.has(session))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn member(id: &str, role: &str) -> Member {
        Member { id: id.into(), role: Some(role.into()), since: 1 }
    }

    #[test]
    fn a_pair_is_two_different_sessions() {
        assert!(Pair::new("p1".into(), Mode::Review, vec![member("a", "coder"), member("b", "reviewer")], Some("  Config  ".into()), 1).is_some_and(|p| p.name.as_deref() == Some("Config")));
        assert!(Pair::new("p1".into(), Mode::Review, vec![member("a", "coder")], None, 1).is_none());
        assert!(Pair::new("p1".into(), Mode::Review, vec![member("a", "coder"), member("a", "reviewer")], None, 1).is_none());
        assert!(Pair::new("p1".into(), Mode::Review, vec![member("a", "coder"), member("", "reviewer")], None, 1).is_none());
        assert_eq!(Pair::new("p1".into(), Mode::Relay, vec![member("a", "coder"), member("b", "relief")], Some(" ".into()), 1).unwrap().name, None);
    }

    #[test]
    fn keeps_pairs_and_lets_closed_ones_go_after_a_month() {
        let dir = std::env::temp_dir().join(format!("codedeck-pairs-{}", std::process::id()));
        let file = dir.join("p.json");
        let open = Pair::new("p1".into(), Mode::PlanBuild, vec![member("a", "planner"), member("b", "builder")], None, 1).unwrap();
        let mut closed = Pair::new("p2".into(), Mode::Review, vec![member("c", "coder"), member("d", "reviewer")], None, 1).unwrap();
        closed.closed = Some(10);
        save_to(&file, &[open.clone(), closed.clone()]);
        assert_eq!(load_from(&file, 20), vec![open.clone(), closed]);
        // A month after it was closed, only the open one is left, however old it is
        assert_eq!(load_from(&file, 10 + KEPT_MS), vec![open]);
        // In camelCase, as the interface reads it
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(text.contains("\"planBuild\""), "{text}");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_member_started_under_codedecks_id_becomes_the_session_that_reports() {
        let mut started = Pair::new("p1".into(), Mode::Relay, vec![member("coder-1", "coder"), member("launch-7", "relief")], None, 1).unwrap();
        started.active = Some("launch-7".into());
        let mut list = vec![started];
        // Its own id at once: nothing to do
        assert!(!adopt(&mut list, "coder-1", "coder-1"));
        // Codex chose an id of its own; the start id is in the session's environment only
        assert!(adopt(&mut list, "launch-7", "019a-codex-thread"));
        assert_eq!(list[0].members[1].id, "019a-codex-thread");
        assert_eq!(list[0].active.as_deref(), Some("019a-codex-thread"));
        assert_eq!(of(&list, "019a-codex-thread").map(|p| p.id.as_str()), Some("p1"));
        assert!(of(&list, "launch-7").is_none());
        // Said again with the next message: nothing changes
        assert!(!adopt(&mut list, "launch-7", "019a-codex-thread"));
    }
}
