//! My projects (docs/UEBERSICHT.md, "Meine Projekte"): the projects one works on, in the order the
//! user keeps them, whether a window is open or not. The overview shows them; opening a project
//! window puts its project on the list. Kept in `~/.config/codedeck/projects.json` with the AI
//! configuration chosen last, the mark and the pin of each project. A `daily` field of older files
//! (today's list, removed 2026-12-04) is read over and dropped at the next save.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::harness::Harness;

const FILE: &str = "projects.json";

/// One project on the list.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Listed {
    pub path: PathBuf,
    /// The AI configuration its sessions run with, e.g. `/home/me/.claude-private`
    pub account: Option<String>,
    /// Its mark: `{ kind: "icon" | "emoji" | "letter", value?, color? }` (docs/UEBERSICHT.md)
    pub mark: Option<serde_json::Value>,
    /// In the project bar of every window (E8, docs/ENTSCHLACKEN.md 2); the others are in its dropdown
    pub pinned: bool,
    /// Its place in the bar among the pinned, apart from the order of the list (user, 2026-12-13);
    /// `None` in files from before: then the order of the list, until something changes it
    pub bar_place: Option<usize>,
}

fn file() -> Option<PathBuf> {
    crate::config::file(FILE)
}

/// The list, in its order; folders that are gone are left out (and stay in the file, a drive may
/// come back).
pub fn list() -> Vec<Listed> {
    file().map(|f| load(&f)).unwrap_or_default().into_iter().filter(|p| p.path.is_dir()).collect()
}

/// The list with the folders that are gone too, for the overview: they show as missing and can be
/// taken off the list there.
pub fn list_with_missing() -> Vec<Listed> {
    file().map(|f| load(&f)).unwrap_or_default()
}

/// The listed projects in a subfolder of `root`: what runs in them is theirs, not `root`'s.
pub fn below(root: &Path) -> Vec<PathBuf> {
    list().into_iter().map(|p| p.path).filter(|p| p != root && p.starts_with(root)).collect()
}

/// The tool and account a project's sessions start with (docs/SITZUNGEN-PRUEFUNG.md K6): the tool
/// of the project's account, else the only tool CodeDeck can start. A tool without accounts starts
/// with none (`account` stays `None`: its default configuration).
pub fn start_with(root: &Path) -> Result<(&'static dyn Harness, Option<String>), String> {
    Starts::read().of(root)
}

/// What decides the tool of every project, read once: the list and, with more than one tool, the
/// accounts. The overview asks for all projects at once and read both for each before.
pub struct Starts {
    listed: Vec<Listed>,
    accounts: Option<Vec<(String, &'static str)>>,
}

impl Starts {
    pub fn read() -> Self {
        Self { listed: list(), accounts: None }
    }

    /// As [`below`], from the list read already.
    pub fn below(&self, root: &Path) -> Vec<PathBuf> {
        self.listed.iter().filter(|p| p.path != root && p.path.starts_with(root)).map(|p| p.path.clone()).collect()
    }

    pub fn of(&mut self, root: &Path) -> Result<(&'static dyn Harness, Option<String>), String> {
        let account = self.listed.iter().find(|p| p.path == root).and_then(|p| p.account.clone());
        let tools = crate::harness::all();
        // With one tool every account is its: no need to read them at all
        let accounts: &[(String, &'static str)] = if tools.len() > 1 && account.is_some() {
            self.accounts.get_or_insert_with(|| crate::accounts::list().into_iter().map(|a| (a.dir, a.harness)).collect())
        } else {
            &[]
        };
        pick_tool(account, accounts, tools)
    }
}

fn pick_tool(account: Option<String>, accounts: &[(String, &'static str)], tools: &[&'static dyn Harness]) -> Result<(&'static dyn Harness, Option<String>), String> {
    let of_account = account.as_ref().and_then(|dir| accounts.iter().find(|(d, _)| d == dir)).map(|(_, id)| *id);
    if let Some(id) = of_account {
        let tool = tools.iter().copied().find(|t| t.id() == id).ok_or("the project's account belongs to an unknown tool")?;
        return if tool.capabilities().launch { Ok((tool, account)) } else { Err(format!("CodeDeck cannot start sessions of {}", tool.name())) };
    }
    // Without an account of its own the project starts the default tool (the first), as before there
    // was a second one; one that is not installed is passed over
    let starting: Vec<&'static dyn Harness> = tools.iter().copied().filter(|t| t.capabilities().launch).collect();
    let installed = starting.iter().copied().find(|t| t.installed().is_some());
    match (installed, starting.first()) {
        (Some(tool), _) | (None, Some(&tool)) => Ok((tool, account)),
        (None, None) => Err("CodeDeck cannot start sessions of any tool it knows".into()),
    }
}

/// Puts a project at the end of the list; whether it was new.
pub fn add(root: &Path) -> bool {
    file().is_some_and(|f| add_in(&f, root))
}

/// The folders right inside `dir` that can be projects: no hidden ones (`.git`, `.cache`), sorted
/// by name, so they are taken into the list in the order one reads them.
pub fn subfolders(dir: &Path) -> Result<Vec<PathBuf>, String> {
    let entries = std::fs::read_dir(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    let mut found: Vec<PathBuf> = entries
        .flatten()
        .filter(|e| !e.file_name().to_string_lossy().starts_with('.'))
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();
    found.sort_by_key(|p| p.file_name().map(|n| n.to_string_lossy().to_lowercase()));
    Ok(found)
}

/// Takes a project off the list. Nothing on disk changes; its sessions go on.
pub fn remove(root: &Path) -> Result<(), String> {
    remove_in(&file().ok_or("no config directory")?, root)
}

fn load(file: &Path) -> Vec<Listed> {
    crate::store::read(file)
}

/// Changes the list; a list that cannot be read is kept aside, never written over (`store.rs`).
fn change<R>(file: &Path, change: impl FnOnce(&mut Vec<Listed>) -> Result<R, String>) -> Result<R, String> {
    crate::store::update(file, change)
}

fn add_in(file: &Path, root: &Path) -> bool {
    change(file, |list| {
        if list.iter().any(|p| p.path == root) {
            return Ok(false);
        }
        list.push(Listed { path: root.to_path_buf(), ..Default::default() });
        Ok(true)
    })
    .unwrap_or(false)
}

/// Changes one field of a project on the list: `pinned` (bool), `account` (string or null),
/// `mark` (object or null).
pub fn set(root: &Path, field: &str, value: serde_json::Value) -> Result<(), String> {
    set_in(&file().ok_or("no config directory")?, root, field, value)
}

fn set_in(file: &Path, root: &Path, field: &str, value: serde_json::Value) -> Result<(), String> {
    change(file, |list| {
        let project = list.iter_mut().find(|p| p.path == root).ok_or("not one of my projects")?;
        match field {
            "pinned" => {
                let pin = value.as_bool().unwrap_or(false);
                if pin != project.pinned {
                    project.pinned = pin;
                    project.bar_place = None;
                    // Pinned anew: after the others, wherever it stands in the list
                    let order: Vec<PathBuf> = bar_order(list).into_iter().filter(|p| p != root).collect();
                    place_in_bar(list, &order);
                }
            }
            "account" => project.account = value.as_str().map(String::from),
            "mark" => project.mark = (!value.is_null()).then_some(value),
            _ => return Err(format!("{field}: no such field")),
        }
        Ok(())
    })
}

/// Puts the list in the order the user dragged it into. Projects `order` does not name (a folder
/// that is gone for now, so the overview never showed it) keep their order after the others.
pub fn reorder(order: &[PathBuf]) -> Result<(), String> {
    reorder_in(&file().ok_or("no config directory")?, order)
}

/// Puts the pinned projects in the order the user dragged them into in the bar; the list stays.
pub fn reorder_bar(order: &[PathBuf]) -> Result<(), String> {
    reorder_bar_in(&file().ok_or("no config directory")?, order)
}

fn reorder_bar_in(file: &Path, order: &[PathBuf]) -> Result<(), String> {
    change(file, |list| {
        place_in_bar(list, order);
        Ok(())
    })
}

/// The pinned projects in the order of the bar.
fn bar_order(list: &[Listed]) -> Vec<PathBuf> {
    let mut pinned: Vec<&Listed> = list.iter().filter(|p| p.pinned).collect();
    // Stable: those without a place stay in the order of the list
    pinned.sort_by_key(|p| p.bar_place.unwrap_or(usize::MAX));
    pinned.into_iter().map(|p| p.path.clone()).collect()
}

/// Numbers the pinned projects: those in `order` first, the others after them in their order.
fn place_in_bar(list: &mut [Listed], order: &[PathBuf]) {
    let mut places = bar_order(list);
    places.sort_by_key(|p| order.iter().position(|o| o == p).unwrap_or(usize::MAX));
    for p in list {
        p.bar_place = places.iter().position(|path| *path == p.path);
    }
}

/// Sorts the list once by path: the groups (the folders projects lie in) by name, in each the
/// projects by name. From then on it is an order like any dragged one.
pub fn sort_by_name() -> Result<(), String> {
    sort_in(&file().ok_or("no config directory")?)
}

fn reorder_in(file: &Path, order: &[PathBuf]) -> Result<(), String> {
    change(file, |list| {
        // The bar keeps its order when the list changes
        place_in_bar(list, &[]);
        let rank = |p: &Listed| order.iter().position(|o| *o == p.path).unwrap_or(usize::MAX);
        // Stable: the projects not named stay in their order
        list.sort_by_key(rank);
        Ok(())
    })
}

fn sort_in(file: &Path) -> Result<(), String> {
    change(file, |list| {
        place_in_bar(list, &[]);
        // The path, not the folder's name: the overview groups projects by the folder they lie in, so the
        // groups come in the order of their names too, each with its projects by name
        let name = |p: &Listed| p.path.to_string_lossy().to_lowercase();
        list.sort_by(|a, b| name(a).cmp(&name(b)).then_with(|| a.path.cmp(&b.path)));
        Ok(())
    })
}

fn remove_in(file: &Path, root: &Path) -> Result<(), String> {
    change(file, |list| {
        list.retain(|p| p.path != root);
        Ok(())
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::fake::{Fake, Starter};

    #[test]
    fn starts_with_the_tool_of_the_projects_account() {
        let tools: &[&'static dyn Harness] = &[&Fake, &Starter];
        let accounts = [("/cfg/fake".to_string(), "fake"), ("/cfg/starter".to_string(), "starter")];
        let (tool, account) = pick_tool(Some("/cfg/starter".into()), &accounts, tools).unwrap();
        assert_eq!(tool.id(), "starter");
        let launched = tool.launcher().unwrap().launch(&crate::harness::Launch { id: "s1", resume: false, name: "p", account: account.as_deref(), ..Default::default() });
        assert_eq!(launched.argv, ["fake-tool", "s1"]);
        assert_eq!(launched.env, [("FAKE_ACCOUNT".to_string(), "/cfg/starter".to_string())]);
        // An account of a tool that cannot start: said, not started with another tool
        assert!(pick_tool(Some("/cfg/fake".into()), &accounts, tools).is_err());
        // No account: the only tool that starts
        assert_eq!(pick_tool(None, &accounts, tools).unwrap().0.id(), "starter");
        // Two that start and no account: the default one, the first
        assert!(pick_tool(None, &accounts, &[&Starter, &Fake]).is_ok_and(|(t, _)| t.id() == "starter"));
        assert!(pick_tool(None, &accounts, &[&Fake]).is_err());
    }

    #[test]
    fn keeps_order_and_adds_once() {
        let dir = std::env::temp_dir().join(format!("codedeck-projects-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("projects.json");
        let (a, b) = (PathBuf::from("/p/a"), PathBuf::from("/p/b"));
        assert!(add_in(&file, &a));
        assert!(add_in(&file, &b));
        assert!(!add_in(&file, &a), "already there");
        assert_eq!(load(&file).iter().map(|p| p.path.clone()).collect::<Vec<_>>(), [a.clone(), b.clone()]);
        set_in(&file, &b, "pinned", serde_json::json!(true)).unwrap();
        set_in(&file, &b, "account", serde_json::json!("/h/.claude-private")).unwrap();
        assert!(set_in(&file, &PathBuf::from("/p/x"), "pinned", serde_json::json!(true)).is_err());
        assert!(set_in(&file, &b, "daily", serde_json::json!(true)).is_err(), "today's list is gone");
        remove_in(&file, &a).unwrap();
        assert_eq!(load(&file), [Listed { path: b, account: Some("/h/.claude-private".into()), mark: None, pinned: true, bar_place: Some(0) }]);
        // An older file without the new fields still reads, one with today's list too
        std::fs::write(&file, r#"[{"path":"/p/c"},{"path":"/p/d","daily":true,"pinned":true}]"#).unwrap();
        assert_eq!(load(&file)[0].path, PathBuf::from("/p/c"));
        assert!(load(&file)[1].pinned);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn every_visible_folder_inside_can_be_a_project() {
        let dir = std::env::temp_dir().join(format!("codedeck-subfolders-{}", std::process::id()));
        for d in ["beta", "Alpha", ".hidden", "gamma/inner"] {
            std::fs::create_dir_all(dir.join(d)).unwrap();
        }
        std::fs::write(dir.join("notes.txt"), "a file, no project").unwrap();
        let names: Vec<String> = subfolders(&dir).unwrap().iter().map(|p| p.file_name().unwrap().to_string_lossy().into_owned()).collect();
        assert_eq!(names, ["Alpha", "beta", "gamma"], "only the first level, no hidden folder, no file");
        assert!(subfolders(&dir.join("missing")).is_err());
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_bar_has_an_order_of_its_own() {
        let dir = std::env::temp_dir().join(format!("codedeck-projects-bar-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("projects.json");
        let bar = |file: &Path| bar_order(&load(file)).iter().map(|p| p.display().to_string()).collect::<Vec<_>>();
        let pin = |p: &str, on: bool| set_in(&file, Path::new(p), "pinned", serde_json::json!(on)).unwrap();
        // A file from before: the bar follows the list, and keeps that when the list is sorted
        std::fs::write(&file, r#"[{"path":"/p/d","pinned":true},{"path":"/p/a"},{"path":"/p/c","pinned":true},{"path":"/p/b","pinned":true}]"#).unwrap();
        assert_eq!(bar(&file), ["/p/d", "/p/c", "/p/b"]);
        sort_in(&file).unwrap();
        assert_eq!(bar(&file), ["/p/d", "/p/c", "/p/b"]);
        // Dragged: only the bar changes; one that is not named goes after the others
        reorder_bar_in(&file, &["/p/b", "/p/d"].map(PathBuf::from)).unwrap();
        assert_eq!(bar(&file), ["/p/b", "/p/d", "/p/c"]);
        assert_eq!(load(&file)[0].path, PathBuf::from("/p/a"));
        // Pinned anew: at the end, though first in the list; pinned again it stays where it is
        pin("/p/a", true);
        pin("/p/b", true);
        assert_eq!(bar(&file), ["/p/b", "/p/d", "/p/c", "/p/a"]);
        pin("/p/b", false);
        pin("/p/b", true);
        assert_eq!(bar(&file), ["/p/d", "/p/c", "/p/a", "/p/b"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn takes_a_dragged_order_and_sorts_by_name() {
        let dir = std::env::temp_dir().join(format!("codedeck-projects-order-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("projects.json");
        let paths = |file: &Path| load(file).iter().map(|p| p.path.display().to_string()).collect::<Vec<_>>();
        for p in ["/p/Zeta", "/p/alpha", "/q/alpha", "/p/gone", "/p/Mid"] {
            add_in(&file, Path::new(p));
        }
        set_in(&file, Path::new("/p/Mid"), "pinned", serde_json::json!(true)).unwrap();
        // "/p/gone" is not shown, so not named: it goes after the others
        reorder_in(&file, &["/p/Mid", "/p/Zeta", "/q/alpha", "/p/alpha"].map(PathBuf::from)).unwrap();
        assert_eq!(paths(&file), ["/p/Mid", "/p/Zeta", "/q/alpha", "/p/alpha", "/p/gone"]);
        assert!(load(&file)[0].pinned, "a project keeps its settings when it moves");
        // By path: the folder first ("/p" before "/q"), then the name, case aside
        sort_in(&file).unwrap();
        assert_eq!(paths(&file), ["/p/alpha", "/p/gone", "/p/Mid", "/p/Zeta", "/q/alpha"]);
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
