//! How much of an account's allowance is used (step 2.4). The figures are the tool's: nothing is
//! estimated here. A tool states them to its status line (see `hook::statusline`) or in its log,
//! read when one of its hooks runs (`Harness::usage_of`); either way they go to every window; they are kept per account, with when they were last seen, in
//! `~/.local/state/codedeck/usage.json` so that a restart does not forget them.

use std::collections::HashMap;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// One limit: how long it is, the percentage used (it can pass 100) and when it starts over.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Window {
    /// The length of the whole stretch: 300 for five hours, 10080 for a week, 43200 for 30 days
    pub minutes: u64,
    pub used: f64,
    /// Unix seconds
    pub resets_at: u64,
}

/// What a tool stated for one account, as the adapter makes it neutral: every limit it has, of
/// whatever length. A limit the tool did not state is absent (it drops one once it has started over).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    /// The tool's account: its configuration folder
    pub account: String,
    /// Shortest first
    pub limits: Vec<Window>,
}

impl Usage {
    /// With the limits in their order; `None` when there are none.
    pub fn of(account: String, mut limits: Vec<Window>) -> Option<Self> {
        limits.sort_by_key(|w| w.minutes);
        (!limits.is_empty()).then_some(Self { account, limits })
    }
}

/// Five hours and a week in minutes, the limits most tools have.
pub const FIVE_HOURS: u64 = 300;
pub const WEEK: u64 = 7 * 24 * 60;

/// A message on a window's socket: the figures of one account.
#[derive(Serialize, Deserialize)]
pub struct Message {
    pub usage: Usage,
}

/// A message on a window's socket: how full one session's context is, as its status line said.
#[derive(Serialize, Deserialize)]
pub struct ContextMessage {
    pub session: String,
    pub context: crate::harness::Context,
}

/// The figures of one account as they were last seen.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Seen {
    #[serde(flatten)]
    pub usage: Usage,
    /// Unix milliseconds
    pub seen: u64,
}

/// Every account's last figures.
#[derive(Default)]
pub struct Store {
    accounts: HashMap<String, Seen>,
    /// Where it is kept; `None`: nowhere
    file: Option<PathBuf>,
}

impl Store {
    /// What an earlier window left; empty if nothing is there or it is unreadable (also figures kept
    /// in the form before 2026-11-29: the next statement of the tool brings them back).
    pub fn load() -> Self {
        Self::at(file())
    }

    fn at(file: Option<PathBuf>) -> Self {
        let accounts = file
            .as_ref()
            .and_then(|f| std::fs::read_to_string(f).ok())
            .and_then(|t| serde_json::from_str::<Vec<Seen>>(&t).ok())
            .unwrap_or_default()
            .into_iter()
            .map(|s| (s.usage.account.clone(), s))
            .collect();
        Self { accounts, file }
    }

    /// Takes in what a tool stated. Returns whether anything differs from before (the time it
    /// was seen alone does not count): only then is it worth telling the interface and the disk.
    pub fn take(&mut self, usage: Usage, now: u64) -> bool {
        let changed = self.accounts.get(&usage.account).is_none_or(|s| s.usage != usage);
        match self.accounts.get_mut(&usage.account) {
            Some(seen) if !changed => seen.seen = now,
            _ => {
                self.accounts.insert(usage.account.clone(), Seen { usage, seen: now });
            }
        }
        if changed {
            self.save();
        }
        changed
    }

    /// In the order of the accounts' names, so that the list does not jump about.
    pub fn list(&self) -> Vec<Seen> {
        let mut all: Vec<Seen> = self.accounts.values().cloned().collect();
        all.sort_by(|a, b| a.usage.account.cmp(&b.usage.account));
        all
    }

    fn save(&self) {
        let Some(file) = &self.file else { return };
        // The last figures, not a record: whoever writes last is right, and a file from an earlier
        // form is simply replaced (so it is not read through `store.rs`, which would keep it aside)
        let Ok(text) = serde_json::to_vec(&self.list()) else { return };
        let _ = crate::config::write(file, &text);
    }
}

fn file() -> Option<PathBuf> {
    Some(crate::journal::state_dir()?.join("usage.json"))
}

/// The figures of every account, one store for the process: usage belongs to an account, not to a
/// project. Each project kept a copy before, and a statement was taken, written and told once per project.
static STORE: std::sync::Mutex<Option<Store>> = std::sync::Mutex::new(None);

/// Takes in what a tool stated; whether anything differs from before (see [`Store::take`]).
pub fn take(usage: Usage) -> bool {
    use crate::Locked;
    STORE.locked().get_or_insert_with(Store::load).take(usage, crate::bridge::now_ms())
}

/// Every account's last figures, in the order of their names.
pub fn list() -> Vec<Seen> {
    use crate::Locked;
    STORE.locked().get_or_insert_with(Store::load).list()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn usage(used: f64) -> Usage {
        Usage { account: "/h/.claude".into(), limits: vec![Window { minutes: FIVE_HOURS, used, resets_at: 100 }] }
    }

    #[test]
    fn tells_only_what_changed() {
        let tmp = std::env::temp_dir().join(format!("codedeck-usage-{}", std::process::id()));
        let file = tmp.join("usage.json");
        let mut store = Store::at(Some(file.clone()));
        assert!(store.take(usage(10.0), 1), "the first figures are news");
        assert!(!store.take(usage(10.0), 2), "the same again is not");
        assert_eq!(store.list()[0].seen, 2, "but it was seen again");
        assert!(store.take(usage(12.5), 3));
        // What was saved comes back
        assert_eq!(Store::at(Some(file)).list(), store.list());
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
