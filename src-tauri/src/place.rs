//! Where a session runs, as `codedeck hook` sees it from inside the tool's process tree: the tool's
//! process, the tmux pane, whether CodeDeck started it, and (through the adapter) a link that
//! reaches it from elsewhere. Groundwork for starting and finding sessions (`docs/SITZUNGEN.md`):
//! nothing here starts, stops or changes anything.

use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use crate::harness::{Harness, Place, Tmux};

/// What CodeDeck puts in the environment of a session it starts, with the id it gave it.
pub const LAUNCHED: &str = "CODEDECK_SESSION";

/// Shells a tool may run its hooks through: the tool is the first ancestor that is none of these.
const SHELLS: &[&str] = &["sh", "bash", "dash", "zsh", "fish", "ksh", "busybox"];

/// The place of the session whose hook this process is. `with_name` also asks tmux for the name of
/// its session: that costs a process, so only a few kinds of message do it (the pane identifies it
/// in between). `None`: this message says nothing about it, the place known before stays.
pub fn here(harness: &dyn Harness, with_name: bool, session: &str) -> Option<Place> {
    let var = |key: &str| std::env::var(key).ok().filter(|v| !v.is_empty());
    let process = tool_process(Path::new("/proc"), std::process::id());
    // A hook run by a server the tool shares between sessions: its process, environment and terminal
    // are the server's. The tool may tell where the session is in another way; that costs a look at
    // tmux, so only with the messages that ask for the name
    if process.is_some_and(|(pid, _)| !harness.own_process(&cmdline(Path::new("/proc"), pid))) {
        return if with_name { harness.locate(session) } else { None };
    }
    // `TMUX_PANE` alone may be inherited from a shell that left tmux; `TMUX` says we are inside
    let tmux = var("TMUX").and(var("TMUX_PANE")).map(|pane| Tmux { session: if with_name { tmux_session(&pane) } else { None }, pane });
    let background = harness.background().and_then(|b| b.job(&var));
    Some(Place {
        pid: process.map(|p| p.0),
        since: process.map(|p| p.1),
        tmux,
        // A session sent to the background inherits the environment of the one it came from: that
        // one CodeDeck may have started, this one it did not
        launched: if background.is_some() { None } else { var(LAUNCHED) },
        remote: harness.remote_link(&var, process.map(|p| p.0)),
        background,
    })
}

/// The id CodeDeck gave a session it started, read from the environment of its process; `None` for
/// any other start (or a process that is gone). Lets CodeDeck know its own sessions before they
/// report again, e.g. after CodeDeck itself was restarted.
pub fn launched_by(pid: u32) -> Option<String> {
    let env = std::fs::read(format!("/proc/{pid}/environ")).ok()?;
    let prefix = format!("{LAUNCHED}=");
    env.split(|b| *b == 0).filter_map(|kv| std::str::from_utf8(kv).ok()).find_map(|kv| kv.strip_prefix(prefix.as_str()).filter(|v| !v.is_empty()).map(String::from))
}

/// When a process started, as [`Place::since`] counts it; `None` for one that is gone.
pub fn started_at(pid: u32) -> Option<u64> {
    stat(Path::new("/proc"), pid).map(|s| s.start)
}

/// Whether the session's process still runs: the process id is there and started when the session's
/// did (a reused id is another process). `None` when the place does not say which process it is.
pub fn alive(place: &Place) -> Option<bool> {
    let (pid, since) = (place.pid?, place.since?);
    Some(stat(Path::new("/proc"), pid).is_some_and(|s| s.start == since))
}

/// One pane of the running tmux server.
#[derive(Debug, Clone, PartialEq)]
pub struct Pane {
    /// e.g. `%3`
    pub pane: String,
    /// The process tmux started in it
    pub pid: u32,
    pub session: String,
    /// What the program in it set as the terminal's title
    pub title: String,
}

/// How long one look at tmux serves every caller. The bridges' tick asks for each project with a
/// session, one right after the other, and the list is the same for all of them: measured
/// 2026-12-09, six `tmux list-panes -a` every six seconds where one does
const PANES_FRESH: Duration = Duration::from_secs(1);

/// Every pane of the tmux server, with the title its program set; empty without tmux. Like
/// [`tmux_session`], it gives up after a second rather than hold a hook up. A look less than
/// [`PANES_FRESH`] old is given again.
pub fn tmux_panes() -> Vec<Pane> {
    use std::sync::Mutex;
    static LAST: Mutex<Option<(Instant, Vec<Pane>)>> = Mutex::new(None);
    if let Some((at, panes)) = LAST.lock().ok().and_then(|l| l.clone()) {
        if at.elapsed() < PANES_FRESH {
            return panes;
        }
    }
    let panes = read_tmux_panes();
    if let Ok(mut last) = LAST.lock() {
        *last = Some((Instant::now(), panes.clone()));
    }
    panes
}

fn read_tmux_panes() -> Vec<Pane> {
    let Some(out) = tmux_output(&["list-panes", "-a", "-F", "#{pane_id}\t#{pane_pid}\t#{session_name}\t#{pane_title}"]) else { return Vec::new() };
    out.lines()
        .filter_map(|line| {
            let mut f = line.splitn(4, '\t');
            Some(Pane { pane: f.next()?.to_string(), pid: f.next()?.parse().ok()?, session: f.next()?.to_string(), title: f.next().unwrap_or("").to_string() })
        })
        .collect()
}

/// The first process at or below `pid` whose command line `is` accepts, and its start time: the
/// tool in a pane whose own process is the user's shell.
pub fn process_below(pid: u32, is: &dyn Fn(&[String]) -> bool) -> Option<(u32, u64)> {
    let proc = Path::new("/proc");
    let parents: Vec<(u32, u32)> = std::fs::read_dir(proc)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| e.file_name().to_str()?.parse::<u32>().ok())
        .filter_map(|p| Some((p, stat(proc, p)?.ppid)))
        .collect();
    let mut queue = vec![pid];
    while let Some(p) = queue.first().copied() {
        queue.remove(0);
        if is(&cmdline(proc, p)) {
            return Some((p, stat(proc, p)?.start));
        }
        queue.extend(parents.iter().filter(|(_, parent)| *parent == p).map(|(child, _)| *child));
    }
    None
}

/// The command line of a process, word by word; empty when it is gone.
fn cmdline(proc: &Path, pid: u32) -> Vec<String> {
    std::fs::read(proc.join(pid.to_string()).join("cmdline"))
        .map(|b| b.split(|c| *c == 0).filter(|w| !w.is_empty()).map(|w| String::from_utf8_lossy(w).into_owned()).collect())
        .unwrap_or_default()
}

/// From `/proc/<pid>/stat`: the command name, the parent, the start time.
#[derive(Debug, PartialEq)]
struct Stat {
    comm: String,
    ppid: u32,
    start: u64,
}

fn stat(proc: &Path, pid: u32) -> Option<Stat> {
    parse_stat(&std::fs::read_to_string(proc.join(pid.to_string()).join("stat")).ok()?)
}

/// `pid (comm) state ppid … starttime …`: the name may hold spaces and parentheses, so the fields
/// are counted from its last `)`.
fn parse_stat(text: &str) -> Option<Stat> {
    let (open, close) = (text.find('(')?, text.rfind(')')?);
    let comm = text.get(open + 1..close)?.to_string();
    let rest: Vec<&str> = text.get(close + 1..)?.split_whitespace().collect();
    // Field 4 is the parent, field 22 the start time; `rest` begins with field 3
    Some(Stat { comm, ppid: rest.get(1)?.parse().ok()?, start: rest.get(19)?.parse().ok()? })
}

/// The tool's process and its start time: up from our parent, past the shells that ran us.
fn tool_process(proc: &Path, me: u32) -> Option<(u32, u64)> {
    let mut pid = stat(proc, me)?.ppid;
    for _ in 0..8 {
        let s = stat(proc, pid)?;
        if !SHELLS.contains(&s.comm.as_str()) {
            return Some((pid, s.start));
        }
        if s.ppid <= 1 {
            return None;
        }
        pid = s.ppid;
    }
    None
}

/// The name of the tmux session a pane is in.
fn tmux_session(pane: &str) -> Option<String> {
    let name = tmux_output(&["display-message", "-p", "-t", pane, "#{session_name}"])?.trim().to_string();
    (!name.is_empty()).then_some(name)
}

/// What tmux prints for these arguments. A hook must not hang: a server that does not answer
/// within a second gives nothing.
fn tmux_output(args: &[&str]) -> Option<String> {
    let mut child = Command::new("tmux").args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let until = Instant::now() + Duration::from_secs(1);
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(5)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let out = child.wait_with_output().ok().filter(|o| o.status.success())?;
    Some(String::from_utf8_lossy(&out.stdout).into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_stat_line_whatever_the_name() {
        let line = "4321 (my (odd) tool) S 77 4321 4321 0 -1 4194304 1 0 0 0 0 0 0 0 20 0 1 0 998877 0 0";
        assert_eq!(parse_stat(line), Some(Stat { comm: "my (odd) tool".into(), ppid: 77, start: 998877 }));
        assert_eq!(parse_stat("garbage"), None);
    }

    /// The hook runs as `tool → sh -c → codedeck`: the tool is found above the shell.
    #[test]
    fn finds_the_tool_above_the_shells() {
        let proc = std::env::temp_dir().join(format!("codedeck-proc-{}", std::process::id()));
        let put = |pid: u32, comm: &str, ppid: u32, start: u64| {
            let dir = proc.join(pid.to_string());
            std::fs::create_dir_all(&dir).unwrap();
            std::fs::write(dir.join("stat"), format!("{pid} ({comm}) S {ppid} 0 0 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 {start} 0 0")).unwrap();
        };
        put(30, "codedeck", 20, 3);
        put(20, "sh", 10, 2);
        put(10, "claude", 5, 1);
        put(5, "bash", 1, 0);
        assert_eq!(tool_process(&proc, 30), Some((10, 1)));
        // Only shells up to init: no tool to name
        put(40, "codedeck", 5, 4);
        assert_eq!(tool_process(&proc, 40), None);
        std::fs::remove_dir_all(&proc).unwrap();
    }
}
