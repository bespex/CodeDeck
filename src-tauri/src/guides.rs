//! Guide files (roadmap U8, docs/UMSETZUNG.md "U8 und U9"): the files that steer the work with the
//! AI and have a role of their own: standing instructions for the tool, the README, and the planning
//! files TODO and ROADMAP. The names are fixed; those of the instruction files also come from the
//! adapters, so no tool's name is written here.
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

    /// The names that count.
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

/// The names per role: the standard ones (user, 2026-12-03: not for the user to choose), and for
/// instructions also the files the adapters name.
pub fn names(tools: &[&str]) -> BTreeMap<Role, Vec<String>> {
    Role::ALL
        .into_iter()
        .map(|role| {
            let mut names = role.defaults();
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
    let tools: Vec<&str> = crate::harness::all().iter().flat_map(|h| h.instruction_files().iter().copied()).collect();
    find(&crate::fileops::all_files(project), &names(&tools))
}

// ---------------------------------------------------------------------------------------------
// Reading the planning files (U8.3, format D31). TODO is the pool: "open points", "tasks" and
// "ideas", each entry with an id (`T13`, ideas `I4`) and its details indented below. ROADMAP is the
// overview: stages `## E2: …` with `Status:` and their tasks in order as `- [ ] T13 Title`; the
// details stay in TODO, whose title counts. A done task leaves TODO and stays ticked in the roadmap.
// Stages with steps of their own (no ids) are read as well. Read leniently: what does not fit is
// left out, nothing fails.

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
    /// The steps name tasks by id: their order is the order of work, the next one the first not done
    pub ordered: bool,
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
            map.stages.push(Stage { id: id.to_string(), title: title_of(title), state: State::Open, goal: None, line: i + 1, steps: Vec::new(), ordered: false });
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

/// Joins the tasks a stage names with the TODO file: title, details and place come from there, the
/// state from the roadmap. A task that has left TODO stays as the roadmap says it.
fn resolve(roadmap: &mut Roadmap, tasks: Option<&Tasks>) {
    for stage in roadmap.stages.iter_mut() {
        stage.ordered = stage.steps.iter().any(|s| s.id.is_some());
        let Some(tasks) = tasks else { continue };
        for step in stage.steps.iter_mut().filter(|s| s.id.is_some()) {
            if let Some(e) = tasks.tasks.iter().chain(&tasks.questions).find(|e| e.id == step.id) {
                *step = Entry { state: step.state, path: Some(tasks.path.clone()), ..e.clone() };
            }
        }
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
    let tools: Vec<&str> = crate::harness::all().iter().flat_map(|h| h.instruction_files().iter().copied()).collect();
    let Ok(entries) = std::fs::read_dir(root) else { return Vec::new() };
    let files: Vec<String> = entries.flatten().filter(|e| e.path().is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    find(&files, &names(&tools)).iter().filter_map(|g| std::fs::read_to_string(root.join(&g.path)).ok()).collect()
}

/// The plan line of the project at `root`, cheap enough for every refresh of the list: only the
/// top folder is looked at , never the whole tree. `None` without any
/// planning file.
pub fn line_at(root: &std::path::Path) -> Option<PlanLine> {
    let files: Vec<String> = std::fs::read_dir(root).ok()?.flatten().filter(|e| e.path().is_file()).map(|e| e.file_name().to_string_lossy().into_owned()).collect();
    let names = names(&[]);
    let found = find(&files, &names);
    // Asked for every project whenever the overview is told something: parsed again only when one of
    // the plan's files changed (or another one became the plan)
    let stamp: Vec<(String, Option<std::time::SystemTime>, u64)> = found
        .iter()
        .filter(|g| matches!(g.role, Role::Roadmap | Role::Tasks))
        .map(|g| {
            let meta = std::fs::metadata(root.join(&g.path)).ok();
            (g.path.clone(), meta.as_ref().and_then(|m| m.modified().ok()), meta.map_or(0, |m| m.len()))
        })
        .collect();
    type Known = std::collections::HashMap<std::path::PathBuf, (Vec<(String, Option<std::time::SystemTime>, u64)>, Option<PlanLine>)>;
    static KNOWN: std::sync::Mutex<Option<Known>> = std::sync::Mutex::new(None);
    use crate::Locked;
    if let Some((was, line)) = KNOWN.locked().get_or_insert_with(Default::default).get(root) {
        if *was == stamp {
            return line.clone();
        }
    }
    let line = plan_line(root, &found);
    KNOWN.locked().get_or_insert_with(Default::default).insert(root.to_path_buf(), (stamp, line.clone()));
    line
}

fn plan_line(root: &std::path::Path, found: &[Guide]) -> Option<PlanLine> {
    let plan = plan_of(&crate::project::Project { root: root.to_path_buf() }, found);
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

/// The roadmap with the tasks of one stage in a new order (T24, dragging in the plan): `order` names
/// the stage's checkbox items by their place now; each moves with its indented lines. Refused when
/// the stage is not where it was (`ids` says what the window saw, in its order) or its items are not
/// one list without other lines between them: then nothing is guessed. Only the order changes.
pub fn reorder_stage(text: &str, stage_line: usize, ids: &[Option<String>], order: &[usize]) -> Result<String, String> {
    let lines: Vec<&str> = text.lines().collect();
    let heading = stage_line.checked_sub(1).and_then(|i| lines.get(i)).filter(|l| l.starts_with("## "));
    let Some(_) = heading else { return Err("the stage is no longer where it was: the roadmap changed meanwhile".into()) };
    // The items of the stage as blocks of lines: [start, end)
    let mut blocks: Vec<(usize, usize)> = Vec::new();
    let mut i = stage_line;
    while i < lines.len() && !lines[i].starts_with("## ") && !lines[i].starts_with("# ") {
        if checkbox(lines[i]).is_some() {
            let start = i;
            i += 1;
            while i < lines.len() && lines[i].starts_with([' ', '\t']) && !lines[i].trim().is_empty() {
                i += 1;
            }
            blocks.push((start, i));
        } else {
            i += 1;
        }
    }
    let seen: Vec<Option<String>> = blocks.iter().map(|(s, _)| checkbox(lines[*s]).map(|(_, rest)| split_id(rest).0).unwrap_or(None)).collect();
    if seen != ids {
        return Err("the stage's tasks changed meanwhile: look at the plan again".into());
    }
    let mut sorted = order.to_vec();
    sorted.sort_unstable();
    if sorted != (0..blocks.len()).collect::<Vec<_>>() {
        return Err("not an order of the stage's tasks".into());
    }
    if blocks.windows(2).any(|w| w[0].1 != w[1].0) {
        return Err("the stage's tasks are not one list (other lines stand between them): sort them in the file".into());
    }
    let Some((first, last)) = blocks.first().zip(blocks.last()).map(|(f, l)| (f.0, l.1)) else { return Ok(text.to_string()) };
    let mut out: Vec<&str> = lines[..first].to_vec();
    for &k in order {
        out.extend_from_slice(&lines[blocks[k].0..blocks[k].1]);
    }
    out.extend_from_slice(&lines[last..]);
    let mut joined = out.join("\n");
    if text.ends_with('\n') {
        joined.push('\n');
    }
    Ok(joined)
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

    fn files(list: &[&str]) -> Vec<String> {
        list.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn finds_guides_by_role_on_top_and_instructions_anywhere() {
        let names = names(&["TOOL.md", ".tool/TOOL.md"]);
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
    fn a_stage_names_its_tasks_and_todo_has_their_details() {
        let tasks = read_tasks("TODO.md", "## Aufgaben\n- [ ] T13 Second, as TODO says\n  - Warum: so\n- [ ] T14 Third\n");
        let mut map = read_roadmap("ROADMAP.md", "## E2: Limits\n\nStatus: in Arbeit\n\n- [x] T12 First\n- [~] T13 Second\n- [ ] T14 Third\n");
        resolve(&mut map, Some(&tasks));
        let stage = &map.stages[0];
        assert!(stage.ordered);
        assert_eq!(stage.state, State::Active);
        let steps: Vec<(&str, &str, State, Option<&str>, usize)> =
            stage.steps.iter().map(|s| (s.id.as_deref().unwrap(), s.text.as_str(), s.state, s.path.as_deref(), s.line)).collect();
        assert_eq!(
            steps,
            vec![
                ("T12", "First", State::Done, None, 5),
                ("T13", "Second, as TODO says", State::Active, Some("TODO.md"), 2),
                ("T14", "Third", State::Open, Some("TODO.md"), 4),
            ]
        );
        assert_eq!(stage.steps[1].detail.as_deref(), Some("- Warum: so"));
        // Steps of their own, as older roadmaps have them
        let mut old = read_roadmap("ROADMAP.md", "## M1: Old\n- [ ] U9.1 Chips\n");
        resolve(&mut old, Some(&tasks));
        assert!(!old.stages[0].ordered);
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

    #[test]
    fn dragging_reorders_the_tasks_of_one_stage_only() {
        let text = "# ROADMAP: x\n\n## E1: A\n\nStatus: in Arbeit\n\n- [x] T1 One\n- [ ] T2 Two\n  - detail\n- [ ] T3 Three\n\nPrüfung: p\n\n## E2: B\n\n- [ ] T4 Four\n";
        let ids = |v: &[&str]| v.iter().map(|s| Some(s.to_string())).collect::<Vec<_>>();
        let out = reorder_stage(text, 3, &ids(&["T1", "T2", "T3"]), &[0, 2, 1]).unwrap();
        assert!(out.contains("- [x] T1 One\n- [ ] T3 Three\n- [ ] T2 Two\n  - detail\n\nPrüfung"), "{out}");
        assert!(out.ends_with("- [ ] T4 Four\n"));
        // What the window saw is no longer there: nothing is written
        assert!(reorder_stage(text, 3, &ids(&["T1", "T3", "T2"]), &[0, 1, 2]).is_err());
        assert!(reorder_stage(text, 4, &ids(&["T1", "T2", "T3"]), &[0, 1, 2]).is_err());
        assert!(reorder_stage(text, 3, &ids(&["T1", "T2", "T3"]), &[0, 0, 1]).is_err());
        // Other lines between the tasks: refused, not guessed
        let gap = "## E1: A\n- [ ] T1 One\ntext\n- [ ] T2 Two\n";
        assert!(reorder_stage(gap, 1, &ids(&["T1", "T2"]), &[1, 0]).unwrap_err().contains("one list"));
    }

}
