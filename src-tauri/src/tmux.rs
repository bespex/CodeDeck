//! Starting and stopping sessions in tmux (docs/SITZUNGEN.md B2, B6): their home when CodeDeck
//! starts them. A session runs detached in a tmux session of its own, keeps running when windows
//! close and can be reached from any terminal (`tmux attach`), with Remote Control also from the
//! desktop app, the browser and the phone. CodeDeck never types into a session: starting, stopping
//! and restarting go through tmux and the start command only.

use std::path::Path;
use std::process::Command;

use crate::harness::{Harness, Launch};

use crate::place::LAUNCHED;

/// A fresh session id: a random UUID from the kernel.
pub fn new_id() -> Result<String, String> {
    std::fs::read_to_string("/proc/sys/kernel/random/uuid").map(|s| s.trim().to_string()).map_err(|e| format!("no id: {e}"))
}

/// How a session starts besides tool and account: as a role (e.g. a reviewer), only reading, with a
/// model and a first prompt. The default is a plain session.
#[derive(Default)]
pub struct StartWith<'a> {
    /// The role it plays (`reviewer`): kept with the tmux session (`@codedeck-role`), so that the
    /// session gets it when it first reports, even after CodeDeck restarted meanwhile
    pub role: Option<&'a str>,
    pub read_only: bool,
    pub model: Option<&'a str>,
    pub prompt: Option<&'a str>,
    /// The id to give a new session, chosen beforehand (e.g. to know it by before it first
    /// reports); `None`: a fresh one
    pub id: Option<&'a str>,
    /// The title CodeDeck gives it from its handover (`@codedeck-subject`): its card says what it is
    /// for from the start, and it keeps that name when it reports
    pub subject: Option<&'a str>,
    /// As a report ([`Launch::report`]): it works without anyone at it and ends; its terminal is only
    /// there to read along
    pub report: bool,
    /// Led from the deck (docs/GESPRAECH.md): the tmux session runs the holder `codedeck talk`, which
    /// runs the tool; nobody types there, and a first prompt is said by the holder
    pub deck: bool,
    /// Led from the deck from now on, after it ran in its terminal: the holder says so in the conversation
    pub from_terminal: bool,
}

/// What the terminal of a session led from the deck says: someone who attaches to it by hand must
/// not take the silence for a hang.
const DECK_NOTE: &str = "CodeDeck: this session is led from the Conversation tab of its project window (unofficial). Nothing is typed here; ending this ends the session, its conversation is kept.";

/// What the terminal of a report says before the tool's own output: some tools print nothing until
/// their answer is complete (Claude Code in `-p`), and a blank terminal looks broken.
const REPORT_NOTE: &str = "CodeDeck: a second opinion, only reading. Its answer shows here at the end and on its card in CodeDeck; this window closes then.";

/// Stands in the tool's command for its first prompt, read from a file by the shell (see `start`).
const PROMPT_HERE: &str = "\u{1}codedeck-prompt\u{1}";

/// One word of the start line: the first prompt as the shell's reading of its file, all else quoted.
fn arg(a: &str, prompt_file: Option<&Path>) -> String {
    match prompt_file.filter(|_| a == PROMPT_HERE) {
        Some(file) => format!("\"$(cat {})\"", word(&file.display().to_string())),
        None => word(a),
    }
}

/// Writes a first prompt where the shell reads it as the session starts: in CodeDeck's state folder
/// (not the project), one file per session; those older than a day are let go.
fn launch_file(id: &str, text: &str) -> Result<std::path::PathBuf, String> {
    let dir = crate::journal::state_dir().ok_or("no folder for CodeDeck's state")?.join("launch");
    std::fs::create_dir_all(&dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    for old in std::fs::read_dir(&dir).into_iter().flatten().flatten() {
        if old.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).is_some_and(|age| age.as_secs() > 86_400) {
            let _ = std::fs::remove_file(old.path());
        }
    }
    let file = dir.join(format!("{}.txt", safe(id)));
    std::fs::write(&file, text).map_err(|e| format!("{}: {e}", file.display()))?;
    Ok(file)
}

/// Starts a session of `harness` for the project in a new tmux session, detached. `resume`
/// continues that conversation; else a new one starts under a fresh id. Gives the id the session
/// will report under, if the tool takes the one it is given (else only its environment carries it,
/// see [`Launch::id`]), the tmux session's name, and the id CodeDeck gave it (the same as the
/// first, or the one in its environment).
pub fn start(root: &Path, harness: &dyn Harness, account: Option<&str>, resume: Option<&str>, with: &StartWith) -> Result<(Option<String>, String, String), String> {
    crate::platform::need_tmux()?;
    let project = root.file_name().map_or_else(|| "project".into(), |n| n.to_string_lossy().into_owned());
    let id = match resume {
        Some(id) => id.to_string(),
        None => match with.id {
            Some(id) => id.to_string(),
            None => new_id()?,
        },
    };
    // A first prompt does not go through tmux: a tmux command has room for some 16 KB, a request with
    // quoted prompts may be longer. It waits in a file the shell reads as the tool starts, and the
    // tool gets the text itself (user, 2026-11-30: no "read the file" for the session)
    let prompt_file = match with.prompt {
        Some(text) => Some(launch_file(&id, text)?),
        None => None,
    };
    let launch = Launch {
        id: &id,
        resume: resume.is_some(),
        name: &project,
        account,
        read_only: with.read_only,
        model: with.model,
        prompt: prompt_file.as_ref().map(|_| PROMPT_HERE),
        report: with.report && with.prompt.is_some(),
        ..Default::default()
    };
    let launched = if with.deck {
        // The holder starts the tool; here only what it would run, to show it and to know whether it keeps the id
        let talk = harness.conversation().ok_or("CodeDeck cannot lead sessions of this tool")?;
        let tool = talk.command(&launch);
        let me = crate::hook::own_exe().map_err(|e| format!("CodeDeck's own program: {e}"))?;
        let mut argv = vec![me.display().to_string(), "talk".into(), "--harness".into(), harness.id().into(), "--session".into(), id.clone()];
        argv.extend(resume.is_some().then(|| "--resume".to_string()));
        argv.extend(account.into_iter().flat_map(|a| ["--account".to_string(), a.to_string()]));
        argv.extend(with.model.into_iter().flat_map(|m| ["--model".to_string(), m.to_string()]));
        argv.extend(with.read_only.then(|| "--read-only".to_string()));
        argv.extend(with.from_terminal.then(|| "--from-terminal".to_string()));
        // The mode last chosen in the deck for this tool (`deckTalk.modes` of the machine's settings):
        // the first prompt must not ask what the user always allows (skipped for read-only sessions)
        let mode = (!with.read_only)
            .then(|| crate::config::machine_settings().get("deckTalk").and_then(|d| d["modes"][harness.id()].as_str()).map(String::from))
            .flatten();
        argv.extend(mode.into_iter().flat_map(|m| ["--mode".to_string(), m]));
        argv.extend(prompt_file.iter().flat_map(|f| ["--prompt-file".to_string(), f.display().to_string()]));
        // Its environment is set by the holder, from the same launch
        crate::harness::Launched { argv, env: Vec::new(), keeps_id: tool.keeps_id }
    } else {
        harness.launcher().ok_or("CodeDeck cannot start sessions of this tool")?.launch(&launch)
    };
    let name = free_name(&format!("codedeck-{}", safe(&project)));
    // Through the user's login shell: started from the desktop, CodeDeck's own PATH may lack the
    // folder the tool is installed in
    let shell = std::env::var("SHELL").ok().filter(|s| !s.is_empty()).unwrap_or_else(|| "/bin/sh".into());
    let tool_line = launched.argv.iter().map(|a| arg(a, prompt_file.as_deref())).collect::<Vec<_>>().join(" ");
    let line = if with.deck {
        format!("printf '%s\\n\\n' {}; exec {tool_line}", word(DECK_NOTE))
    } else if with.report { format!("printf '%s\\n\\n' {}; exec {tool_line}", word(REPORT_NOTE)) } else { format!("exec {tool_line}") };
    let mut command = Command::new("tmux");
    command.args(["new-session", "-d", "-s", &name, "-c"]).arg(root).args(["-e", &format!("{LAUNCHED}={id}")]);
    for (key, value) in &launched.env {
        command.args(["-e", &format!("{key}={value}")]);
    }
    command.args(["--", &shell, "-lc", &line]);
    // What exactly ran, to be shown (nothing happens out of sight) and to be run by hand
    let shown = std::iter::once(command.get_program()).chain(command.get_args()).map(|a| word(&a.to_string_lossy())).collect::<Vec<_>>().join(" ");
    run(&mut command)?;
    // Where it runs, kept as a fact from now on: the card must not guess it from what reports first.
    // A report is neither: it is not continued
    if !with.report {
        crate::talk::remember_place(&id, with.deck);
    }
    // Which session it is, kept with the tmux session: it outlives a restart of CodeDeck (B10)
    let _ = run(Command::new("tmux").args(["set-option", "-t", &format!("={name}:"), "@codedeck", &id]));
    // And for which project, so that "does one run there?" can ask tmux itself
    let _ = run(Command::new("tmux").args(["set-option", "-t", &format!("={name}:"), "@codedeck-project", &root.display().to_string()]));
    let _ = run(Command::new("tmux").args(["set-option", "-t", &format!("={name}:"), "@codedeck-command", &shown]));
    // The tool's command alone, what is read at a glance (its environment, e.g. the account, is in
    // the full command)
    let tool = launched.argv.iter().map(|a| word(a)).collect::<Vec<_>>().join(" ");
    let _ = run(Command::new("tmux").args(["set-option", "-t", &format!("={name}:"), "@codedeck-tool", &tool]));
    // Which tool runs in it, for what only that tool's adapter can read (e.g. whether it is ready)
    let _ = run(Command::new("tmux").args(["set-option", "-t", &format!("={name}:"), "@codedeck-harness", harness.id()]));
    if let Some(role) = with.role {
        let _ = run(Command::new("tmux").args(["set-option", "-t", &format!("={name}:"), "@codedeck-role", role]));
    }
    if let Some(subject) = with.subject {
        let _ = run(Command::new("tmux").args(["set-option", "-t", &format!("={name}:"), "@codedeck-subject", subject]));
    }
    name_windows(&name);
    Ok((launched.keeps_id.then_some(id.clone()), name, id))
}

/// A terminal showing the tmux session gets its name in the window's title (see [`title_of`]): one
/// terminal program may own all its windows in one process (GNOME Terminal), and only the title
/// tells which of them shows which session.
pub fn name_windows(name: &str) {
    let target = format!("={name}:");
    let _ = run(Command::new("tmux").args(["set-option", "-t", &target, "set-titles", "on"]));
    let _ = run(Command::new("tmux").args(["set-option", "-t", &target, "set-titles-string", &format!("{}#{{pane_title}}", title_of(name))]));
}

/// How the title of a terminal window that shows the tmux session `name` begins.
pub fn title_of(name: &str) -> String {
    format!("{name} · ")
}

/// The command a tmux session CodeDeck started was started with; `None` for sessions started
/// before CodeDeck kept it.
pub fn command_of(name: &str) -> Option<String> {
    option(name, "@codedeck-command")
}

/// The tool's part of that command, e.g. `claude --resume <id> …`.
pub fn tool_command_of(name: &str) -> Option<String> {
    option(name, "@codedeck-tool")
}

fn option(name: &str, key: &str) -> Option<String> {
    let out = Command::new("tmux").args(["show-options", "-v", "-t", &format!("={name}:"), key]).output().ok()?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_string();
    (out.status.success() && !text.is_empty()).then_some(text)
}

/// The command that ends a tmux session, as [`stop`] runs it.
pub fn stop_command(name: &str) -> String {
    format!("tmux kill-session -t {}", word(&format!("={name}")))
}

/// A tmux session CodeDeck started that still runs.
pub struct Started {
    pub name: String,
    /// The id CodeDeck gave the session: the one it reports under, or, for a tool that chooses its
    /// own, the one in its environment ([`crate::harness::Place::launched`]). Match it with
    /// `Bridge::knows`/`heard_since`, which look at both
    pub id: String,
    /// The process in its pane: the tool, or the holder of a session led from the deck
    pub pid: u32,
    /// e.g. `%3`
    pub pane: String,
    /// When the tmux session began, Unix milliseconds
    pub since: u64,
    /// The title of its pane, as the tool set it
    pub title: String,
    /// The `id` of the tool in it; empty for one started before CodeDeck noted it
    pub harness: String,
    /// The role it was started in, if any (see [`StartWith::role`])
    pub role: Option<String>,
    /// The title CodeDeck gave it, if any (see [`StartWith::subject`])
    pub subject: Option<String>,
}

/// Ends the tmux session a session runs in. The tool keeps its conversation; it can be continued.
/// Only a tmux session CodeDeck started: one the user made holds other work of theirs, all of which
/// would end with it.
pub fn stop(name: &str) -> Result<(), String> {
    if !ours(name) {
        return Err("CodeDeck did not start this tmux session: end the session where it runs".into());
    }
    run(Command::new("tmux").args(["kill-session", "-t", &format!("={name}")]))
}

/// Whether CodeDeck started this tmux session: it carries the id CodeDeck gave it.
pub fn ours(name: &str) -> bool {
    option(name, "@codedeck").is_some()
}

/// Makes a pane the one its tmux session shows, so that attaching lands on it and not on whatever
/// window was last active there (in a tmux session the user made, the tool may run in any window).
pub fn show_pane(pane: &str) -> Result<(), String> {
    run(Command::new("tmux").args(["select-window", "-t", pane]))?;
    run(Command::new("tmux").args(["select-pane", "-t", pane]))
}

/// The processes of the tmux clients attached to a session (`target` as tmux names it): the
/// terminals that show it now.
pub fn clients_of(target: &str) -> Vec<u32> {
    let Ok(out) = Command::new("tmux").args(["list-clients", "-t", target, "-F", "#{client_pid}"]).output() else {
        return Vec::new();
    };
    String::from_utf8_lossy(&out.stdout).lines().filter_map(|l| l.trim().parse().ok()).collect()
}

/// The tmux sessions CodeDeck started for a project that still run, with the session id each
/// carries. They count even before the tool inside has reported: it may wait for a question (e.g.
/// whether to trust the folder) and say nothing until it is answered. What marks one as ours is the
/// id CodeDeck put into its environment (`CODEDECK_SESSION`); which project it is for is told by the
/// tmux option set at the start, or, for older ones, by the name.
pub fn started_for(root: &Path) -> Vec<Started> {
    let Ok(out) = Command::new("tmux").args(["list-panes", "-a", "-F", "#{session_name}\t#{pane_pid}\t#{pane_id}\t#{session_created}\t#{@codedeck-project}\t#{@codedeck-harness}\t#{@codedeck-role}\t#{@codedeck-subject}\t#{pane_title}"]).output() else {
        return Vec::new();
    };
    let base = format!("codedeck-{}", safe(&root.file_name().map_or_else(|| "project".into(), |n| n.to_string_lossy().into_owned())));
    let mut found: Vec<Started> = Vec::new();
    for line in String::from_utf8_lossy(&out.stdout).lines() {
        let mut f = line.split('\t');
        let (Some(name), Some(pid)) = (f.next(), f.next().and_then(|p| p.parse::<u32>().ok())) else { continue };
        let pane = f.next().unwrap_or("").to_string();
        let since = f.next().and_then(|s| s.parse::<u64>().ok()).unwrap_or(0) * 1000;
        let project = f.next().unwrap_or("");
        let harness = f.next().unwrap_or("").to_string();
        let role = f.next().filter(|r| !r.is_empty()).map(String::from);
        let subject = f.next().filter(|r| !r.is_empty()).map(String::from);
        // Last: a title may hold anything, a tab too
        let title = f.collect::<Vec<_>>().join("\t");
        let mine = if project.is_empty() {
            name == base || name.strip_prefix(&format!("{base}-")).is_some_and(|n| n.chars().all(|c| c.is_ascii_digit()))
        } else {
            Path::new(project) == root
        };
        // The pane's process was `exec`ed into the tool: its environment carries the id
        let id = crate::place::launched_by(pid);
        if let (true, Some(id)) = (mine, id) {
            if !found.iter().any(|s| s.name == name) {
                found.push(Started { name: name.to_string(), id, pid, pane, since, title, harness, role, subject });
            }
        }
    }
    found
}

/// Whether a tmux session of this name exists.
fn exists(name: &str) -> bool {
    Command::new("tmux").args(["has-session", "-t", &format!("={name}")]).output().is_ok_and(|o| o.status.success())
}

/// `base`, or `base-2`, `base-3` … when it is taken.
fn free_name(base: &str) -> String {
    (1..).map(|n| if n == 1 { base.to_string() } else { format!("{base}-{n}") }).find(|n| !exists(n)).unwrap_or_else(|| base.into())
}

/// A tmux session name may not hold `.` or `:`; spaces are awkward to type.
fn safe(name: &str) -> String {
    name.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' { c } else { '-' }).collect()
}

/// One word of a command line as a shell reads it: quoted only where it has to be, so the
/// command stays readable.
pub(crate) fn word(arg: &str) -> String {
    let plain = !arg.is_empty() && arg.chars().all(|c| c.is_ascii_alphanumeric() || "-_./=:%@,+".contains(c));
    if plain { arg.to_string() } else { crate::hook::quote(arg) }
}

fn run(command: &mut Command) -> Result<(), String> {
    let out = command.output().map_err(|e| format!("tmux: {e} (is tmux installed?)"))?;
    if out.status.success() {
        Ok(())
    } else {
        Err(format!("tmux: {}", String::from_utf8_lossy(&out.stderr).trim()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_are_safe_for_tmux_and_ids_are_uuids() {
        assert_eq!(safe("orbit.api v2"), "orbit-api-v2");
        let id = new_id().unwrap();
        assert_eq!(id.len(), 36);
        assert_eq!(id.matches('-').count(), 4);
        assert_eq!(word("=codedeck-p:"), "=codedeck-p:");
        assert_eq!(word("exec claude -n x"), "'exec claude -n x'");
    }
}
