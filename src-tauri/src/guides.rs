//! Guide files (roadmap U8, docs/UMSETZUNG.md "U8 und U9"): the files that steer the work with the
//! AI and have a role of their own: standing instructions for the tool, the README, and the planning
//! files TODO and ROADMAP. Which names count is a machine setting (`guides` in settings.json,
//! one list of names per role), a project can name its own (`guides` in files.json, e.g. a roadmap
//! under another name), and the names of the instruction files come from the adapters, so no tool's
//! name is written here.
//!
//! A name without `/` counts in the project's top folder; for instructions in every folder, since
//! tools read those where they work. A name with `/` is a path from the top folder.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    Instructions,
    Readme,
    Tasks,
    Roadmap,
}

impl Role {
    pub const ALL: [Role; 4] = [Role::Instructions, Role::Readme, Role::Tasks, Role::Roadmap];

    fn key(self) -> &'static str {
        match self {
            Role::Instructions => "instructions",
            Role::Readme => "readme",
            Role::Tasks => "tasks",
            Role::Roadmap => "roadmap",
        }
    }

    /// The names that count when nobody chose others.
    fn defaults(self) -> Vec<String> {
        let names: &[&str] = match self {
            // Tool-neutral; the adapters add their own
            Role::Instructions => &["AGENTS.md"],
            Role::Readme => &["README.md", "README"],
            Role::Tasks => &["TODO.md"],
            Role::Roadmap => &["ROADMAP.md"],
        };
        names.iter().map(|n| n.to_string()).collect()
    }
}

/// A guide file found in the project.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Guide {
    /// Project-relative
    pub path: String,
    pub role: Role,
}

/// The names per role: the defaults, replaced per role by the machine setting and then by the
/// project's own choice. The instruction files the adapters name always count: a setting can add
/// names to them, not take the tool's own away.
pub fn names(machine: &serde_json::Value, project: &BTreeMap<String, Vec<String>>, tools: &[&str]) -> BTreeMap<Role, Vec<String>> {
    let list = |v: &serde_json::Value| -> Option<Vec<String>> {
        v.as_array().map(|a| a.iter().filter_map(|x| x.as_str()).map(str::trim).filter(|x| !x.is_empty()).map(String::from).collect())
    };
    Role::ALL
        .into_iter()
        .map(|role| {
            let mut names = project
                .get(role.key())
                .cloned()
                .or_else(|| machine.get(role.key()).and_then(list))
                .unwrap_or_else(|| role.defaults());
            if role == Role::Instructions {
                names.extend(tools.iter().map(|t| t.to_string()));
            }
            let mut seen = std::collections::HashSet::new();
            names.retain(|n| seen.insert(n.clone()));
            (role, names)
        })
        .collect()
}

/// Which of the project's files (project-relative, as `fileops::all_files` gives them) are guide
/// files: top folder first, in the order of the roles, then deeper instruction files. A file has one
/// role, the first that names it.
pub fn find(files: &[String], names: &BTreeMap<Role, Vec<String>>) -> Vec<Guide> {
    let mut found: Vec<Guide> = Vec::new();
    for path in files {
        // The scratch folder holds copies and drafts, never the real thing
        if path.starts_with(".scratch/") {
            continue;
        }
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        let role = Role::ALL.into_iter().find(|role| {
            names[role].iter().any(|n| {
                if n.contains('/') {
                    n.trim_start_matches("./") == path
                } else {
                    // README, Readme.md: names of this kind are not written the same way everywhere
                    n.eq_ignore_ascii_case(name) && (dir.is_empty() || *role == Role::Instructions)
                }
            })
        });
        if let Some(role) = role {
            found.push(Guide { path: path.clone(), role });
        }
    }
    found.sort_by_key(|g| (g.path.contains('/'), g.role, g.path.clone()));
    found
}

/// The guide files of the project at `project`.
pub fn of(project: &crate::project::Project) -> Vec<Guide> {
    let machine = crate::config::machine_settings().get("guides").cloned().unwrap_or_default();
    let own = crate::filemarks::of(&project.root).guides;
    let tools: Vec<&str> = crate::harness::all().iter().flat_map(|h| h.instruction_files().iter().copied()).collect();
    find(&crate::fileops::all_files(project), &names(&machine, &own, &tools))
}

// ---------------------------------------------------------------------------------------------
// Reading the planning files (U8.3, format D31). TODO is the pool: "open points", "tasks" and
// "ideas", each entry with an id (`T13`, ideas `I4`) and its details indented below. ROADMAP has
// stages `## M1: …` with `Status:` and a line `Reihenfolge: T12 ✓ → T13 → T14` that names the tasks
// of the stage in order; done tasks leave TODO and keep a tick there. Stages with checkbox steps of
// their own are still read. Read leniently: what does not fit is left out, nothing fails.

/// Where an entry stands: open, being worked on, done.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum State {
    Open,
    Active,
    Done,
}

/// One line of a planning file: its text as a title (bold marks taken off) and where it is.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub text: String,
    /// From 1
    pub line: usize,
    pub state: State,
    /// `T13`, `I4`
    pub id: Option<String>,
    /// The indented lines below the entry
    pub detail: Option<String>,
    /// The file the line counts in, when it is not the one the entry is listed with: a step of a
    /// stage that stands in TODO
    pub path: Option<String>,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Stage {
    /// What stands before the colon: `M3`, `MVP 3`, `U8`
    pub id: String,
    pub title: String,
    pub state: State,
    pub goal: Option<String>,
    pub line: usize,
    pub steps: Vec<Entry>,
    /// The steps come from a `Reihenfolge:` line: the next one is the first not done
    pub ordered: bool,
    /// What that line names, with its line: id and whether ticked; resolved against TODO
    #[serde(skip)]
    pub order: Vec<(String, bool, usize)>,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Roadmap {
    pub path: String,
    pub title: Option<String>,
    pub goal: Option<String>,
    pub as_of: Option<String>,
    pub stages: Vec<Stage>,
    /// Stages without a place yet ("Later")
    pub later: usize,
}

#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Tasks {
    pub path: String,
    /// Open points: questions and decisions still to make
    pub questions: Vec<Entry>,
    /// Planned tasks
    pub tasks: Vec<Entry>,
    /// Drafts; nothing is built from them without the user's approval
    pub ideas: Vec<Entry>,
}

/// What the planning files of a project say.
#[derive(Serialize, Clone, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub roadmap: Option<Roadmap>,
    pub tasks: Option<Tasks>,
}

/// `**Name** more` → `Name`; otherwise the line without Markdown's emphasis and code marks, shortened.
/// A bold mark of at most three characters in front (a priority such as `**A**` or `**P1**`) is no name:
/// `**A** Do it` → `A · Do it` (practice test 2026-11-30: a list showed only "A" and "B").
fn title_of(text: &str) -> String {
    let t = text.trim();
    if let Some(rest) = t.strip_prefix("**") {
        if let Some(end) = rest.find("**") {
            let bold = rest[..end].trim();
            let after = rest[end + 2..].trim();
            if bold.chars().count() <= 3 && !after.is_empty() {
                return format!("{bold} · {}", title_of(after));
            }
            return bold.trim_end_matches(':').to_string();
        }
    }
    let plain = t.replace("**", "").replace('`', "");
    let mut out: String = plain.chars().take(400).collect();
    if plain.chars().count() > 400 {
        out.push('…');
    }
    out
}

/// A checkbox item at the start of a line (not indented): its state and text.
fn checkbox(line: &str) -> Option<(State, &str)> {
    let rest = line.strip_prefix("- [").or_else(|| line.strip_prefix("* ["))?;
    let mut chars = rest.chars();
    let mark = chars.next()?;
    let rest = chars.as_str().strip_prefix("] ")?;
    let state = match mark {
        ' ' => State::Open,
        '~' => State::Active,
        'x' | 'X' => State::Done,
        _ => return None,
    };
    Some((state, rest))
}

/// `T13 Title` or `**T13** Title` → the id and the rest; ids are `T` (tasks) and `I` (ideas) with a number.
fn split_id(text: &str) -> (Option<String>, &str) {
    let t = text.trim();
    let bare = t.strip_prefix("**").unwrap_or(t);
    let end = bare.find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(bare.len());
    let (head, tail) = bare.split_at(end);
    let mut chars = head.chars();
    let is_id = matches!(chars.next(), Some('T' | 'I')) && head.len() > 1 && chars.all(|c| c.is_ascii_digit());
    if !is_id {
        return (None, t);
    }
    // After a bold id its closing marks go; a colon or separator after the id too
    let tail = if bare.len() < t.len() {
        // `**T13 Title**`: the marks close later and stay for the title
        match tail.strip_prefix("**") {
            Some(rest) => rest,
            None => return (Some(head.to_string()), tail.trim_start().trim_end_matches("**")),
        }
    } else {
        tail
    };
    (Some(head.to_string()), tail.trim_start_matches([':', ' ', '·']))
}

/// An entry from the text after its list mark.
fn entry(rest: &str, line: usize, state: State) -> Entry {
    let (id, rest) = split_id(rest);
    Entry { text: title_of(rest), line, state, id, detail: None, path: None }
}

/// The names of a `Reihenfolge:` line: `T12 ✓ → T13 -> T14`.
fn order_of(value: &str, line: usize) -> Vec<(String, bool, usize)> {
    value
        .replace("->", "→")
        .split(['→', ','])
        .filter_map(|part| split_id(part).0.map(|id| (id, part.contains(['✓', '✔']), line)))
        .collect()
}

fn stage_state(word: &str) -> Option<State> {
    let w = word.trim().to_lowercase();
    if w.starts_with("erledigt") || w.starts_with("done") {
        Some(State::Done)
    } else if w.starts_with("in arbeit") || w.starts_with("in progress") || w.starts_with("active") {
        Some(State::Active)
    } else if w.starts_with("offen") || w.starts_with("open") {
        Some(State::Open)
    } else {
        None
    }
}

/// Reads a roadmap. A stage is a `## Id: Title` heading; "Später"/"Later" counts its list items.
pub fn read_roadmap(path: &str, text: &str) -> Roadmap {
    let mut map = Roadmap { path: path.to_string(), ..Default::default() };
    let mut in_later = false;
    let mut in_comment = false;
    for (i, raw) in text.lines().enumerate() {
        let line = raw.trim_end();
        // The legend in an HTML comment shows checkboxes as examples
        if in_comment || line.trim_start().starts_with("<!--") {
            in_comment = !line.contains("-->");
            continue;
        }
        if let Some(h) = line.strip_prefix("# ") {
            map.title = Some(h.trim().trim_start_matches("ROADMAP:").trim().to_string());
        } else if let Some(h) = line.strip_prefix("## ") {
            let h = h.trim();
            in_later = matches!(h.to_lowercase().as_str(), "später" | "later");
            if in_later {
                continue;
            }
            let (id, title) = h.split_once(':').map(|(a, b)| (a.trim(), b.trim())).unwrap_or(("", h));
            map.stages.push(Stage { id: id.to_string(), title: title_of(title), state: State::Open, goal: None, line: i + 1, steps: Vec::new(), ordered: false, order: Vec::new() });
        } else if in_later {
            if line.starts_with("- ") {
                map.later += 1;
            }
        } else if let Some(stage) = map.stages.last_mut() {
            if let Some(v) = line.strip_prefix("Status:") {
                if let Some(state) = stage_state(v) {
                    stage.state = state;
                }
            } else if let Some(v) = line.strip_prefix("Ziel:").or_else(|| line.strip_prefix("Goal:")) {
                stage.goal = Some(v.trim().to_string());
            } else if let Some(v) = line.strip_prefix("Reihenfolge:").or_else(|| line.strip_prefix("Order:")) {
                stage.order = order_of(v, i + 1);
            } else if let Some((state, rest)) = checkbox(line) {
                stage.steps.push(entry(rest, i + 1, state));
            }
        } else if let Some(v) = line.strip_prefix("Ziel:").or_else(|| line.strip_prefix("Goal:")) {
            map.goal = Some(v.trim().to_string());
        } else if let Some(v) = line.strip_prefix("Stand:").or_else(|| line.strip_prefix("As of:")) {
            map.as_of = Some(v.trim().to_string());
        }
    }
    map
}

/// Reads a TODO file: the entries under the heading of open points, of tasks and of ideas (by what
/// the heading says; items before any heading count as tasks), each with its indented details.
/// Ticked entries are left out. Ideas need no checkbox.
pub fn read_tasks(path: &str, text: &str) -> Tasks {
    #[derive(Clone, Copy)]
    enum Part {
        Questions,
        Tasks,
        Ideas,
    }
    let mut tasks = Tasks { path: path.to_string(), ..Default::default() };
    let mut part = Part::Tasks;
    let mut in_comment = false;
    // The entry the indented lines below belong to
    let mut open: Option<Part> = None;
    for (i, raw) in text.lines().enumerate() {
        let line = raw.trim_end();
        if in_comment || line.trim_start().starts_with("<!--") {
            in_comment = !line.contains("-->");
            continue;
        }
        if line.starts_with([' ', '\t']) && !line.is_empty() {
            let list = match open {
                Some(Part::Questions) => &mut tasks.questions,
                Some(Part::Tasks) => &mut tasks.tasks,
                Some(Part::Ideas) => &mut tasks.ideas,
                None => continue,
            };
            if let Some(last) = list.last_mut() {
                let more = line.strip_prefix("  ").unwrap_or_else(|| line.trim_start());
                match &mut last.detail {
                    Some(d) => {
                        d.push('\n');
                        d.push_str(more);
                    }
                    None => last.detail = Some(more.to_string()),
                }
            }
            continue;
        }
        open = None;
        if let Some(h) = line.strip_prefix("## ") {
            let h = h.to_lowercase();
            part = if h.contains("idee") || h.contains("idea") {
                Part::Ideas
            } else if h.contains("offen") || h.contains("open") || h.contains("prüf") || h.contains("question") {
                Part::Questions
            } else {
                Part::Tasks
            };
            continue;
        }
        let found = match (checkbox(line), part) {
            (Some((state, rest)), _) => Some((state, rest)),
            (None, Part::Ideas) => line.strip_prefix("- ").or_else(|| line.strip_prefix("* ")).map(|rest| (State::Open, rest)),
            (None, _) => None,
        };
        let Some((state, rest)) = found else { continue };
        if state == State::Done {
            continue;
        }
        let new = entry(rest, i + 1, state);
        match part {
            Part::Questions => tasks.questions.push(new),
            Part::Tasks => tasks.tasks.push(new),
            Part::Ideas => tasks.ideas.push(new),
        }
        open = Some(part);
    }
    tasks
}

/// Fills the steps of stages with a `Reihenfolge:` line from the TODO file. A ticked id is done
/// (its entry has left TODO); one that is nowhere shows as itself.
fn resolve(roadmap: &mut Roadmap, tasks: Option<&Tasks>) {
    for stage in roadmap.stages.iter_mut().filter(|s| !s.order.is_empty()) {
        stage.ordered = true;
        stage.steps = stage
            .order
            .iter()
            .map(|(id, ticked, line)| {
                let found = tasks.and_then(|t| {
                    t.tasks.iter().chain(&t.questions).find(|e| e.id.as_ref() == Some(id)).map(|e| Entry { path: Some(t.path.clone()), ..e.clone() })
                });
                match found {
                    Some(e) if !ticked => e,
                    found => Entry {
                        text: found.map_or_else(|| id.clone(), |e| e.text),
                        line: *line,
                        state: if *ticked { State::Done } else { State::Open },
                        id: Some(id.clone()),
                        detail: None,
                        path: None,
                    },
                }
            })
            .collect();
    }
}

/// The plan of a project from its guide files: the first of each role in the top folder, else the first found.
pub fn plan_of(project: &crate::project::Project, guides: &[Guide]) -> Plan {
    let first = |role: Role| guides.iter().find(|g| g.role == role).map(|g| g.path.clone());
    let read = |path: &str| std::fs::read_to_string(project.root.join(path)).ok();
    let tasks = first(Role::Tasks).and_then(|p| read(&p).map(|t| read_tasks(&p, &t)));
    let roadmap = first(Role::Roadmap).and_then(|p| read(&p).map(|t| read_roadmap(&p, &t))).map(|mut r| {
        resolve(&mut r, tasks.as_ref());
        r
    });
    Plan { roadmap, tasks }
}

/// The plan in one line, for the project list (U8.3): the stage being worked on and what is open.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanLine {
    /// `M2 Limits per client`; `None` without a roadmap or with every stage done
    pub stage: Option<String>,
    pub questions: usize,
    pub tasks: usize,
    pub ideas: usize,
}

/// The text of the guide files in the top folder of `root` (no walk through the tree): to see whether
/// one of them names a scratch file, which then does not expire (U8.5).
pub fn top_texts(root: &std::path::Path) -> Vec<String> {
    let machine = crate::config::machine_settings().get("guides").cloned().unwrap_or_default();
    let own = crate::filemarks::of(root).guides;
    let tools: Vec<&str> = crate::harness::all().iter().flat_map(|h| h.instruction_files().iter().copied()).collect();
    let Ok(entries) = std::fs::read_dir(root) else { return Vec::new() };
    let mut files: Vec<String> = entries.flatten().filter(|e| e.path().is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    files.extend(own.values().flatten().filter(|p| p.contains('/') && root.join(p).is_file()).cloned());
    find(&files, &names(&machine, &own, &tools)).iter().filter_map(|g| std::fs::read_to_string(root.join(&g.path)).ok()).collect()
}

/// The plan line of the project at `root`, cheap enough for every refresh of the list: only the
/// top folder is looked at (the project's own paths too), never the whole tree. `None` without any
/// planning file.
pub fn line_at(root: &std::path::Path) -> Option<PlanLine> {
    let machine = crate::config::machine_settings().get("guides").cloned().unwrap_or_default();
    let own = crate::filemarks::of(root).guides;
    let mut files: Vec<String> = std::fs::read_dir(root).ok()?.flatten().filter(|e| e.path().is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    files.extend(own.values().flatten().filter(|p| p.contains('/') && root.join(p).is_file()).cloned());
    let names = names(&machine, &own, &[]);
    let found = find(&files, &names);
    let plan = plan_of(&crate::project::Project { root: root.to_path_buf() }, &found);
    if plan.roadmap.is_none() && plan.tasks.is_none() {
        return None;
    }
    let stage = plan.roadmap.as_ref().and_then(|r| r.stages.iter().find(|s| s.state == State::Active).or_else(|| r.stages.iter().find(|s| s.state == State::Open)));
    Some(PlanLine {
        stage: stage.map(|s| [s.id.as_str(), s.title.as_str()].iter().filter(|x| !x.is_empty()).copied().collect::<Vec<_>>().join(" ")),
        questions: plan.tasks.as_ref().map_or(0, |t| t.questions.len()),
        tasks: plan.tasks.as_ref().map_or(0, |t| t.tasks.len()),
        ideas: plan.tasks.as_ref().map_or(0, |t| t.ideas.len()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_short_bold_mark_in_front_is_a_priority_not_a_name() {
        assert_eq!(title_of("**A** GS: When does it switch on again? See `gs/gameserver.md`."), "A · GS: When does it switch on again? See gs/gameserver.md.");
        assert_eq!(title_of("**P1** **Backup:** encrypt it"), "P1 · Backup");
        assert_eq!(title_of("**D13: Ask?** Long text"), "D13: Ask?");
        assert_eq!(title_of("**A**"), "A");
    }
    use serde_json::json;

    fn files(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn finds_guides_by_role_on_top_and_instructions_anywhere() {
        let names = names(&json!(null), &BTreeMap::new(), &["TOOL.md", ".tool/TOOL.md"]);
        let found = find(
            &files(&["Readme.md", "TODO.md", "docs/TODO.md", "src/TOOL.md", "TOOL.md", ".tool/TOOL.md", ".scratch/TOOL.md", "ROADMAP.md", "IDEAS.md", "main.rs"]),
            &names,
        );
        let got: Vec<(&str, Role)> = found.iter().map(|g| (g.path.as_str(), g.role)).collect();
        assert_eq!(
            got,
            vec![
                ("TOOL.md", Role::Instructions),
                ("Readme.md", Role::Readme),
                ("TODO.md", Role::Tasks),
                ("ROADMAP.md", Role::Roadmap),
                (".tool/TOOL.md", Role::Instructions),
                ("src/TOOL.md", Role::Instructions),
            ]
        );
    }

    #[test]
    fn the_machine_and_the_project_choose_names_but_not_the_tools() {
        let machine = json!({ "roadmap": ["PLAN.md"], "instructions": ["RULES.md"] });
        let mut own = BTreeMap::new();
        own.insert("tasks".to_string(), vec!["docs/tasks.md".to_string()]);
        let names = names(&machine, &own, &["TOOL.md"]);
        assert_eq!(names[&Role::Roadmap], vec!["PLAN.md"]);
        assert_eq!(names[&Role::Instructions], vec!["RULES.md", "TOOL.md"]);
        assert_eq!(names[&Role::Tasks], vec!["docs/tasks.md"]);
        let found = find(&files(&["PLAN.md", "ROADMAP.md", "TODO.md", "docs/tasks.md", "TOOL.md"]), &names);
        let got: Vec<&str> = found.iter().map(|g| g.path.as_str()).collect();
        assert_eq!(got, vec!["TOOL.md", "PLAN.md", "docs/tasks.md"]);
    }

    #[test]
    fn reads_a_roadmap_by_the_convention() {
        let text = "# ROADMAP: Ship it\n\n<!-- Status: [ ] offen, [~] in Arbeit -->\n\nZiel: Out of the door\nStand: 2026-11-27\n\n## M1: Base\nStatus: erledigt\nZiel: Runs\n\n## M2: **More**\nStatus: in Arbeit\n\n- [x] One\n- [~] Two (in Arbeit: test)\n- [ ] **Three** and more\n  - [ ] not a step\n\nPrüfung: ok\n\n## Später\n- Far\n- Away\n";
        let map = read_roadmap("ROADMAP.md", text);
        assert_eq!(map.title.as_deref(), Some("Ship it"));
        assert_eq!(map.goal.as_deref(), Some("Out of the door"));
        assert_eq!(map.as_of.as_deref(), Some("2026-11-27"));
        assert_eq!(map.later, 2);
        assert_eq!(map.stages.len(), 2);
        assert_eq!((map.stages[0].id.as_str(), map.stages[0].state), ("M1", State::Done));
        let m2 = &map.stages[1];
        assert_eq!((m2.title.as_str(), m2.state, m2.line), ("More", State::Active, 12));
        let steps: Vec<(&str, State)> = m2.steps.iter().map(|s| (s.text.as_str(), s.state)).collect();
        assert_eq!(steps, vec![("One", State::Done), ("Two (in Arbeit: test)", State::Active), ("Three", State::Open)]);
    }

    #[test]
    fn reads_tasks_with_ids_details_and_ideas() {
        let text = "# TODO\n\n## Offene Punkte\n<!-- Fragen\n- [ ] example -->\n- [ ] T7 Ask? Long text\n- [x] Settled\n\n## Aufgaben\n- [ ] T13 Build it\n  - Warum: so\n  - [ ] a part\n- [~] **T14** And this\n- [ ] Without an id\n\n## Ideen\n- I4 Limits per team\n  - only if wanted\n- [ ] I5 Another\n";
        let t = read_tasks("TODO.md", text);
        let short = |list: &[Entry]| list.iter().map(|e| (e.id.clone().unwrap_or_default(), e.text.clone(), e.line)).collect::<Vec<_>>();
        let want = |list: &[(&str, &str, usize)]| list.iter().map(|(a, b, c)| (a.to_string(), b.to_string(), *c)).collect::<Vec<_>>();
        assert_eq!(short(&t.questions), want(&[("T7", "Ask? Long text", 6)]));
        assert_eq!(short(&t.tasks), want(&[("T13", "Build it", 10), ("T14", "And this", 13), ("", "Without an id", 14)]));
        assert_eq!(t.tasks[0].detail.as_deref(), Some("- Warum: so\n- [ ] a part"));
        assert_eq!(t.tasks[1].state, State::Active);
        assert_eq!(short(&t.ideas), want(&[("I4", "Limits per team", 17), ("I5", "Another", 19)]));
        assert_eq!(t.ideas[0].detail.as_deref(), Some("- only if wanted"));
    }

    #[test]
    fn a_stage_takes_its_steps_from_the_order_line() {
        let tasks = read_tasks("TODO.md", "## Aufgaben\n- [ ] T13 Second\n- [ ] T14 Third\n");
        let mut map = read_roadmap("ROADMAP.md", "## M2: Limits\nStatus: in Arbeit\nReihenfolge: T12 ✓ → T13 -> T14, T99\n");
        resolve(&mut map, Some(&tasks));
        let stage = &map.stages[0];
        assert!(stage.ordered);
        let steps: Vec<(&str, &str, State, Option<&str>, usize)> =
            stage.steps.iter().map(|s| (s.id.as_deref().unwrap(), s.text.as_str(), s.state, s.path.as_deref(), s.line)).collect();
        assert_eq!(
            steps,
            vec![
                ("T12", "T12", State::Done, None, 3),
                ("T13", "Second", State::Open, Some("TODO.md"), 2),
                ("T14", "Third", State::Open, Some("TODO.md"), 3),
                ("T99", "T99", State::Open, None, 3),
            ]
        );
    }

    #[test]
    fn an_id_is_a_t_or_i_with_a_number() {
        assert_eq!(split_id("T13 Do it"), (Some("T13".to_string()), "Do it"));
        assert_eq!(split_id("**I4** Idea"), (Some("I4".to_string()), "Idea"));
        assert_eq!(split_id("**T5 All bold**"), (Some("T5".to_string()), "All bold"));
        assert_eq!(split_id("T13: Do it"), (Some("T13".to_string()), "Do it"));
        assert_eq!(split_id("D13: Ask"), (None, "D13: Ask"));
        assert_eq!(split_id("Tests per turn"), (None, "Tests per turn"));
    }
}
