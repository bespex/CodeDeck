//! Which program views and which edits a file, in `~/.config/bespex/apps.json`: one file for every
//! be spex app, so a choice made in CodeDeck holds in FileDeck too and the other way round. The
//! choices CodeDeck kept before in `~/.config/codedeck/apps.json` are taken over once.
//!
//! The desktop knows only one default program per file type. CodeDeck keeps two choices of its
//! own, for viewing and for editing, per file kind: `*.md` by extension, or the whole name for
//! files without one (`Makefile`, `.gitignore`). Without a choice the system's default is used.
//! The programs on offer are those installed for the file type (`.desktop` files via GIO).

use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};

use gio::prelude::*;
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Clone, Copy, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    View,
    Edit,
}

/// The stored choices: file kind → desktop file id, e.g. `"*.md" → "typora.desktop"`.
#[derive(Serialize, Deserialize, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
struct Stored {
    #[serde(default)]
    view: BTreeMap<String, String>,
    #[serde(default)]
    edit: BTreeMap<String, String>,
    /// The apps whose own file of earlier versions was taken over already (`codedeck`, `filedeck`)
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    taken_over: Vec<String>,
}

/// This app's name in `taken_over`.
const APP: &str = "codedeck";

/// The file all be spex apps share, next to CodeDeck's own folder.
fn shared_file() -> Option<PathBuf> {
    Some(crate::config::file("apps.json")?.parent()?.parent()?.join("bespex").join("apps.json"))
}

impl Stored {
    fn read(file: &Path) -> Option<Self> {
        // The file of all be spex apps: another app may write it in a form of its own time, so one
        // that cannot be read is left alone here, not moved aside (`store.rs` is for CodeDeck's own)
        fs::read(file).ok().and_then(|bytes| serde_json::from_slice(&bytes).ok())
    }

    fn load() -> Self {
        match (shared_file(), crate::config::file("apps.json")) {
            (Some(shared), Some(own)) => Self::load_from(&shared, &own, APP),
            _ => Self::default(),
        }
    }

    /// The shared choices; the first time, this app's own earlier ones are added where the shared file
    /// has none for that kind (a choice already shared, by another app, stays).
    fn load_from(shared: &Path, own: &Path, app: &str) -> Self {
        let mut stored = Self::read(shared).unwrap_or_default();
        if stored.taken_over.iter().any(|a| a == app) {
            return stored;
        }
        if let Some(old) = Self::read(own) {
            for (kind, id) in old.view {
                stored.view.entry(kind).or_insert(id);
            }
            for (kind, id) in old.edit {
                stored.edit.entry(kind).or_insert(id);
            }
        }
        stored.taken_over.push(app.to_owned());
        // Kept even if writing fails: the choices still work, the takeover runs again next time
        if let Ok(bytes) = serde_json::to_vec_pretty(&stored) {
            let _ = crate::config::write(shared, &bytes);
        }
        stored
    }

    fn of(&mut self, role: Role) -> &mut BTreeMap<String, String> {
        match role {
            Role::View => &mut self.view,
            Role::Edit => &mut self.edit,
        }
    }
}

#[derive(Serialize, Clone)]
pub struct App {
    /// Desktop file id, e.g. `org.gnome.TextEditor.desktop`
    id: String,
    name: String,
    /// Claims exactly this type, not just a broader one such as `text/plain` (see [`for_file`])
    recommended: bool,
    /// Chosen in CodeDeck before, for any kind of file
    used: bool,
}

impl App {
    fn of(info: &gio::AppInfo) -> Option<App> {
        Some(App { id: info.id()?.to_string(), name: info.display_name().to_string(), recommended: false, used: false })
    }
}

/// The program for one role and whether the user chose it (else it is the system's default).
#[derive(Serialize)]
pub struct Pick {
    app: Option<App>,
    chosen: bool,
}

#[derive(Serialize)]
pub struct FileApps {
    /// The file kind a choice is remembered for, e.g. `*.md`
    kind: String,
    /// MIME type, e.g. `text/markdown`
    mime: String,
    /// The system's default for the type
    system: Option<App>,
    view: Pick,
    edit: Pick,
    /// Every program installed for the type, the system's default first
    candidates: Vec<App>,
}

/// `*.md` for `README.MD`, the whole name for `Makefile` or `.gitignore`. A presentation
/// (`*.shoqe.md`) is a kind of its own: a program chosen for Markdown is not chosen for it.
fn kind_of(path: &Path) -> String {
    let name = path.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    if name.len() > ".shoqe.md".len() && name.ends_with(".shoqe.md") {
        return "*.shoqe.md".into();
    }
    match path.extension() {
        Some(ext) => format!("*.{}", ext.to_string_lossy().to_lowercase()),
        None => path.file_name().map_or_else(String::new, |n| n.to_string_lossy().into_owned()),
    }
}

/// From the content where the name says little, as the file manager does.
fn mime_of(path: &Path) -> String {
    gio::File::for_path(path)
        .query_info("standard::content-type", gio::FileQueryInfoFlags::NONE, gio::Cancellable::NONE)
        .ok()
        .and_then(|info| info.content_type())
        .map(|t| t.to_string())
        .unwrap_or_else(|| gio::content_type_guess(Some(path), None).0.to_string())
}

/// The viewers of be spex (Qiew): program, desktop entry, the file endings each one is made for.
/// Preferred for viewing where no program was chosen, and driven through their common command line
/// (`--reuse`, `--line`, `--geometry`, Qiew's `crates/frame/src/launch.rs`); they stay programs of
/// their own (docs/QIEW.md). An ending may have more than one part (`shoqe.md`): the longest one a
/// file name ends with wins (`qiew_for`).
const QIEW: &[(&str, &str, &[&str])] = &[
    ("marq", "Marq.desktop", &["md", "markdown"]),
    ("jayq", "Jayq.desktop", &["json"]),
    ("xaq", "Xaq.desktop", &["xml", "xsd", "xsl", "xslt"]),
    ("hyqe", "Hyqe.desktop", &["html", "htm"]),
    ("cusq", "Cusq.desktop", &["csv", "tsv"]),
    ("dirq", "Dirq.desktop", &["diff", "patch"]),
    ("maiqe", "Maiqe.desktop", &["mmd", "mermaid"]),
    ("trisq", "Trisq.desktop", &["tsx", "jsx"]),
    ("shoqe", "Shoqe.desktop", &["shoqe.md", "shoqe"]),
];

/// The be spex viewer for a file name, among those `installed`: the one with the longest ending the
/// name ends with (case ignored), so `talk.shoqe.md` goes to Shoqe and, without it, to Marq.
fn qiew_for(name: &str, installed: impl Fn(&str) -> bool) -> Option<(&'static str, &'static str)> {
    let name = name.to_lowercase();
    QIEW.iter()
        .filter(|(program, ..)| installed(program))
        .filter_map(|(program, desktop, exts)| {
            let ext = exts.iter().filter(|e| name.len() > e.len() + 1 && name.ends_with(&format!(".{e}"))).max_by_key(|e| e.len())?;
            Some((ext.len(), *program, *desktop))
        })
        .max_by_key(|(len, ..)| *len)
        .map(|(_, program, desktop)| (program, desktop))
}

/// The be spex viewer made for this file, if it is installed.
fn qiew_app(path: &Path) -> Option<gio::AppInfo> {
    let name = path.file_name()?.to_string_lossy();
    let (_, desktop) = qiew_for(&name, |program| viewer(program).is_some())?;
    gio_unix::DesktopAppInfo::new(desktop).map(|app| app.upcast())
}

/// The program of a be spex viewer, if the app is one: it is started with the options then.
/// Also its name, for the options only one viewer understands.
fn qiew_program(app: &gio::AppInfo) -> Option<(&'static str, std::path::PathBuf)> {
    let id = app.id()?;
    let (program, ..) = QIEW.iter().find(|(_, desktop, _)| *desktop == id.as_str())?;
    Some((program, viewer(program)?))
}

/// The options a be spex viewer gets beyond `how`: Marq may write comments on the blocks of a
/// project file, Shoqe (since 0.2.0; an older one reads the option and ignores it) on the slides of a
/// presentation, Hyqe on the elements of an HTML page (`<!-- @ai: … -->`, `--annotate`, for this
/// file only); CodeDeck finds the `@ai` ones as hints (`markers.rs`). Text shown from standard
/// input never gets it (`pipe_to`).
fn own_options(program: &str) -> &'static [&'static str] {
    match program {
        "marq" | "shoqe" | "hyqe" => &["--annotate"],
        _ => &[],
    }
}

/// Whether the viewer opens over the deck (`--geometry`). Shoqe does not: slides want a wide window,
/// and Shoqe opens one by itself, centred on the screen with a tenth of it free on every side.
fn over_the_deck(program: &str) -> bool {
    program != "shoqe"
}

/// How a viewer of be spex opens a file: one window reused while stepping through files, at a
/// line, over a place of CodeDeck's window (physical pixels). Other programs get only the file.
#[derive(Default)]
pub struct Launch {
    pub line: Option<u32>,
    /// `WxH+X+Y`
    pub geometry: Option<String>,
    /// The project: the viewer offers "Copy reference" for its files, relative to it, as CodeDeck
    /// copies them (`--reference-root`; an older viewer ignores it)
    pub reference_root: Option<PathBuf>,
}

fn system_default(mime: &str) -> Option<gio::AppInfo> {
    gio::AppInfo::default_for_type(mime, false)
}

/// A stored choice, as long as the program is still installed.
fn chosen(stored: &mut Stored, role: Role, kind: &str) -> Option<gio::AppInfo> {
    let id = stored.of(role).get(kind)?;
    gio_unix::DesktopAppInfo::new(id).map(|app| app.upcast())
}

pub fn for_file(path: &Path) -> FileApps {
    let kind = kind_of(path);
    let mime = mime_of(path);
    let system = system_default(&mime);
    let mut stored = Stored::load();
    // Viewing: where nothing was chosen, the be spex viewer for the type comes before the system's
    let qiew = qiew_app(path);
    let pick = |stored: &mut Stored, role| match chosen(stored, role, &kind) {
        Some(app) => Pick { app: App::of(&app), chosen: true },
        None if role == Role::View && qiew.is_some() => Pick { app: qiew.as_ref().and_then(App::of), chosen: false },
        None => Pick { app: system.as_ref().and_then(App::of), chosen: false },
    };
    let view = pick(&mut stored, Role::View);
    let edit = pick(&mut stored, Role::Edit);

    // All programs for a source file include every text editor, browser and e-book reader that
    // takes `text/plain`; the recommended ones registered for the type itself are the short list
    let recommended: HashSet<String> =
        gio::AppInfo::recommended_for_type(&mime).iter().filter_map(|app| app.id()).map(|id| id.to_string()).collect();
    // The be spex viewer for the type first, recommended (the Qiew README: CodeDeck prefers them)
    let mut candidates: Vec<App> = qiew.iter().chain(system.iter()).chain(&gio::AppInfo::all_for_type(&mime)).filter_map(App::of).collect();
    let mut seen = HashSet::new();
    candidates.retain(|app| seen.insert(app.id.clone()));
    let used: HashSet<&String> = stored.view.values().chain(stored.edit.values()).collect();
    candidates.iter_mut().for_each(|app| {
        app.recommended = recommended.contains(&app.id) || QIEW.iter().any(|(_, desktop, _)| *desktop == app.id);
        app.used = used.contains(&app.id);
    });

    FileApps { kind, mime, system: system.as_ref().and_then(App::of), view, edit, candidates }
}

/// Remembers a program for this kind of file, or forgets the choice (`None`: system default).
pub fn choose(path: &Path, role: Role, app: Option<String>) -> Result<(), String> {
    let file = shared_file().ok_or("no config directory")?;
    let kind = kind_of(path);
    let mut stored = Stored::load();
    match app {
        Some(id) => {
            gio_unix::DesktopAppInfo::new(&id).ok_or_else(|| format!("{id}: not installed"))?;
            stored.of(role).insert(kind, id)
        }
        None => stored.of(role).remove(&kind),
    };
    crate::config::write(&file, &serde_json::to_vec_pretty(&stored).map_err(|e| e.to_string())?)
}

/// Opens the file in the program for the role: the chosen one, for viewing else the be spex viewer
/// for the type, else the system's default. A be spex viewer is started with `how`. `Ok(false)`:
/// there is none, the caller falls back to the plain opener.
pub fn open(path: &Path, role: Role, how: &Launch) -> Result<bool, String> {
    let app = chosen(&mut Stored::load(), role, &kind_of(path))
        .or_else(|| if role == Role::View { qiew_app(path) } else { None })
        .or_else(|| system_default(&mime_of(path)));
    let Some(app) = app else { return Ok(false) };
    if let Some((name, program)) = qiew_program(&app) {
        let mut command = std::process::Command::new(program);
        command.arg(path).arg("--reuse").args(own_options(name));
        if let Some(line) = how.line {
            command.args(["--line", &line.to_string()]);
        }
        if let Some(geometry) = how.geometry.as_ref().filter(|_| over_the_deck(name)) {
            command.args(["--geometry", geometry]);
        }
        if let Some(root) = &how.reference_root {
            command.arg("--reference-root").arg(root);
        }
        return detach(command).map(|_| true);
    }
    app.launch(&[gio::File::for_path(path)], gio::AppLaunchContext::NONE)
        .map(|_| true)
        .map_err(|e| format!("{}: {e}", app.display_name()))
}



/// A viewer of be spex (part of Qiew), if installed: the program found on the `PATH`.
fn viewer(program: &str) -> Option<std::path::PathBuf> {
    let path = std::env::var_os("PATH")?;
    std::env::split_paths(&path).map(|d| d.join(program)).find(|p| p.is_file())
}

/// The diff viewer (Dirq), if installed.
pub fn diff_viewer() -> Option<std::path::PathBuf> {
    viewer("dirq")
}

/// The Markdown viewer (Marq), if installed.
pub fn markdown_viewer() -> Option<std::path::PathBuf> {
    viewer("marq")
}

/// The presentation viewer (Shoqe), if installed: the start rules then ask for presentations in its
/// format (`rules.rs`).
pub fn presentation_viewer() -> Option<std::path::PathBuf> {
    viewer("shoqe")
}

/// How Dirq is to show a patch (Qiew `docs/ANNOTATE.md`).
#[derive(Default)]
pub struct PatchLaunch {
    /// What the patch is (the turn, the uncommitted changes, a commit): the same id means a new
    /// version of the same thing, so Dirq keeps its place and folded files and marks what changed;
    /// another id starts afresh. It also tells CodeDeck which project a comment from Dirq is for.
    pub id: Option<String>,
    /// The line of the patch to show (the start of a file's part)
    pub line: Option<u32>,
    /// One file of the patch (repository-relative, as the patch names it): Dirq shows it alone, with a
    /// way to step to the others and to show all (`--file`). An older Dirq ignores it and goes to `line`.
    pub file: Option<String>,
    /// Lines may be commented; each comment comes back to `socket`. Only for a patch of the working
    /// tree: its line numbers are those of the files on disk.
    pub annotate: bool,
    pub socket: Option<PathBuf>,
    /// The repository Dirq may read, for more lines around a change
    pub repo: Option<PathBuf>,
    /// The project: Dirq offers "Copy reference" for the files of the patch (`--reference-root`)
    pub reference_root: Option<PathBuf>,
}

/// Shows a patch in Dirq: `dirq - --reuse [--id <id>] [--line <n>] [--annotate] [--repo <dir>]`, the
/// patch on its standard input, `CODEDECK_SOCKET` in its environment with `--annotate`. One window is
/// reused while stepping through points; it lives on when CodeDeck closes.
pub fn show_patch(text: &str, how: &PatchLaunch) -> Result<(), String> {
    let dirq = diff_viewer().ok_or("Dirq is not installed (it is part of Qiew: sudo apt install dirq)")?;
    let socket = how.socket.as_ref().filter(|_| how.annotate);
    let env: Vec<(&str, &std::ffi::OsStr)> = socket.map(|s| ("CODEDECK_SOCKET", s.as_os_str())).into_iter().collect();
    pipe_to(&dirq, text, &patch_options(how), &env)
}

/// The id as Dirq gets it: line breaks and runs of blanks become one blank, a very long one is cut.
/// Dirq names the patch by it when it sends a comment.
pub fn dirq_id(id: &str) -> String {
    id.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(200).collect()
}

/// Dirq's options. All come after the `-`: an older Dirq does not know them and would take a value
/// for the file if it came first (Qiew `docs/ANNOTATE.md`, 7). `--annotate` only with a socket to
/// send to.
fn patch_options(how: &PatchLaunch) -> Vec<String> {
    let mut options = Vec::new();
    if let Some(id) = how.id.as_deref().map(dirq_id).filter(|i| !i.is_empty()) {
        options.extend(["--id".to_string(), id]);
    }
    if let Some(line) = how.line.filter(|l| *l > 0) {
        options.extend(["--line".to_string(), line.to_string()]);
    }
    if let Some(file) = how.file.as_deref().filter(|f| !f.is_empty()) {
        options.extend(["--file".to_string(), file.to_string()]);
    }
    if how.annotate && how.socket.is_some() {
        options.push("--annotate".to_string());
    }
    if let Some(repo) = &how.repo {
        options.extend(["--repo".to_string(), repo.to_string_lossy().into_owned()]);
    }
    if let Some(root) = &how.reference_root {
        options.extend(["--reference-root".to_string(), root.to_string_lossy().into_owned()]);
    }
    options
}

/// Shows Markdown text as a page in Marq, the same way: one window, reused.
pub fn show_markdown(text: &str) -> Result<(), String> {
    let marq = markdown_viewer().ok_or("Marq is not installed (it is part of Qiew: sudo apt install marq)")?;
    pipe_to(&marq, text, &[], &[])
}

/// What Marq tells in `marq --help`, read once per start of CodeDeck: `marq --help` ends without a
/// window in every Marq. Never found out by trying `--stdin` itself: an older Marq ignores the option
/// and opens an empty window.
fn marq_help() -> Option<&'static str> {
    static HELP: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    HELP.get_or_init(|| help_of(&markdown_viewer()?, std::time::Duration::from_secs(3))).as_deref()
}

/// Whether Marq can show what comes over its standard input, live (`--stdin`).
pub fn marq_live_can() -> bool {
    marq_help().is_some_and(|h| h.contains("--stdin"))
}

/// Whether Marq lets the user comment on text from standard input and sends the comments to
/// `CODEDECK_SOCKET` (`--stdin --annotate`): its help names the socket. An older Marq ignores
/// `--annotate` with `--stdin`, so it is only given where this holds.
pub fn marq_comments_can() -> bool {
    marq_live_can() && marq_help().is_some_and(|h| h.contains("CODEDECK_SOCKET"))
}

/// Whether `<program> --help` names `option` within `wait`.
#[cfg(test)]
fn help_names(program: &Path, option: &str, wait: std::time::Duration) -> bool {
    help_of(program, wait).is_some_and(|h| h.contains(option))
}

/// What `<program> --help` prints, if it ends within `wait`; a program that takes longer is stopped.
fn help_of(program: &Path, wait: std::time::Duration) -> Option<String> {
    use std::io::Read;
    use std::process::Stdio;
    let mut child = std::process::Command::new(program).arg("--help").stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().ok()?;
    let started = std::time::Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(_)) => break,
            Ok(None) if started.elapsed() < wait => std::thread::sleep(std::time::Duration::from_millis(30)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
    let mut out = String::new();
    child.stdout.take()?.read_to_string(&mut out).ok()?;
    Some(out)
}

/// The live Marq windows, by what they show (a turn's answer): their standard input.
static LIVE: std::sync::Mutex<BTreeMap<String, (u32, std::process::ChildStdin)>> = std::sync::Mutex::new(BTreeMap::new());

/// Shows `text` in the live Marq window of `key`: a new version replaces the one shown there, its
/// place in the text stays. With `start` a window is opened when there is none (`marq --stdin
/// --title`). Whether the window is open afterwards: closed by the user it simply is not, that is no
/// error (Marq ends; writing then fails with a broken pipe). With `socket` (where Marq can, see
/// [`marq_comments_can`]) its blocks may be commented: `--annotate --id <key>`, the comments come
/// back to the hub (`CODEDECK_SOCKET`).
pub fn marq_live(key: &str, title: &str, text: &str, start: bool, socket: Option<&Path>) -> Result<bool, String> {
    use std::io::Write;
    use std::process::Stdio;
    let mut live = LIVE.lock().map_err(|_| "the live viewers are locked")?;
    let document = format!("{text}\0");
    if let Some((_, input)) = live.get_mut(key) {
        if input.write_all(document.as_bytes()).and_then(|_| input.flush()).is_ok() {
            return Ok(true);
        }
        live.remove(key);
    }
    if !start {
        return Ok(false);
    }
    let marq = markdown_viewer().ok_or("Marq is not installed (it is part of Qiew: sudo apt install marq)")?;
    let mut command = std::process::Command::new(&marq);
    command.args(["--stdin", "--title", title]).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null());
    if let Some(socket) = socket.filter(|_| marq_comments_can()) {
        command.args(["--annotate", "--id", key]).env("CODEDECK_SOCKET", socket);
    }
    let mut child = own_session(&mut command).spawn().map_err(|e| format!("{}: {e}", marq.display()))?;
    let mut input = child.stdin.take().ok_or("Marq has no input")?;
    input.write_all(document.as_bytes()).and_then(|_| input.flush()).map_err(|e| format!("Marq: {e}"))?;
    let pid = child.id();
    live.insert(key.to_string(), (pid, input));
    // Waited for, so it leaves no defunct entry; once it ended, its window is no longer there
    let key = key.to_string();
    std::thread::spawn(move || {
        let _ = child.wait();
        if let Ok(mut live) = LIVE.lock()
            && live.get(&key).is_some_and(|(p, _)| *p == pid)
        {
            live.remove(&key);
        }
    });
    Ok(true)
}

/// Whether the live Marq window of `key` is still open.
pub fn marq_live_open(key: &str) -> bool {
    LIVE.lock().is_ok_and(|live| live.contains_key(key))
}

/// Starts a program that lives on by itself (a desktop app, a terminal) and returns at once.
/// Nothing ties it to CodeDeck: no inherited pipes, and a session of its own without a controlling
/// terminal. Started from a terminal, a child in CodeDeck's process group that touches that terminal
/// stops the whole group, CodeDeck's window with it; a process group of its own is not enough: as a
/// background group of the same session it is stopped itself (Claude Desktop asks a login shell for
/// its environment at start and froze before showing a window). A child writing to inherited pipes
/// nobody reads would block. A thread waits for it, so it leaves no `<defunct>` entry behind.
pub fn detach(mut command: std::process::Command) -> Result<(), String> {
    use std::process::Stdio;
    let program = command.get_program().to_string_lossy().into_owned();
    command.stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
    let mut child = own_session(&mut command).spawn().map_err(|e| format!("{program}: {e}"))?;
    std::thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}

/// Lets the child start a session of its own: no controlling terminal, so nothing it does to a
/// terminal can stop it or CodeDeck (see [`detach`]).
fn own_session(command: &mut std::process::Command) -> &mut std::process::Command {
    use std::os::unix::process::CommandExt;
    // SAFETY: between fork and exec only setsid runs, which is async-signal-safe
    unsafe {
        command.pre_exec(|| {
            if libc::setsid() == -1 {
                return Err(std::io::Error::last_os_error());
            }
            Ok(())
        })
    }
}

/// Starts `<viewer> - --reuse [extra]` with the text on its standard input and `env` added.
fn pipe_to(viewer: &Path, text: &str, extra: &[String], env: &[(&str, &std::ffi::OsStr)]) -> Result<(), String> {
    use std::io::Write;
    let mut command = std::process::Command::new(viewer);
    command.args(["-", "--reuse"]).args(extra).envs(env.iter().copied()).stdin(std::process::Stdio::piped()).stdout(std::process::Stdio::null()).stderr(std::process::Stdio::null());
    let mut child = own_session(&mut command)
        .spawn()
        .map_err(|e| format!("{}: {e}", viewer.display()))?;
    let mut stdin = child.stdin.take().ok_or_else(|| format!("{}: no input", viewer.display()))?;
    let text = text.to_string();
    // Writing may block until the viewer reads; the window must not wait for that
    std::thread::spawn(move || {
        let _ = stdin.write_all(text.as_bytes());
        drop(stdin);
        let _ = child.wait();
    });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_program_offers_an_option_if_its_help_names_it_in_time() {
        let wait = std::time::Duration::from_secs(3);
        // GNU echo answers --help with its help, which names --help, not --stdin
        assert!(help_names(Path::new("/bin/echo"), "--help", wait));
        assert!(!help_names(Path::new("/bin/echo"), "--stdin", wait));
        assert!(!help_names(Path::new("/nonexistent/marq"), "--stdin", wait));
    }

    #[test]
    fn earlier_choices_are_taken_over_once_and_shared_ones_win() {
        let dir = std::env::temp_dir().join(format!("codedeck-apps-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let shared = dir.join("bespex/apps.json");
        let own = dir.join("codedeck/apps.json");
        fs::create_dir_all(own.parent().unwrap()).unwrap();
        fs::create_dir_all(shared.parent().unwrap()).unwrap();
        fs::write(&own, r#"{"view":{"*.md":"typora.desktop","*.png":"eog.desktop"},"edit":{}}"#).unwrap();
        // FileDeck took its choices over first: its viewer for Markdown stays
        fs::write(&shared, r#"{"view":{"*.md":"Marq.desktop"},"edit":{"*.rs":"code.desktop"},"takenOver":["filedeck"]}"#).unwrap();

        let stored = Stored::load_from(&shared, &own, "codedeck");
        assert_eq!(stored.view.get("*.md").map(String::as_str), Some("Marq.desktop"));
        assert_eq!(stored.view.get("*.png").map(String::as_str), Some("eog.desktop"));
        assert_eq!(stored.edit.get("*.rs").map(String::as_str), Some("code.desktop"));
        assert_eq!(stored.taken_over, ["filedeck", "codedeck"]);
        assert_eq!(Stored::read(&shared).as_ref(), Some(&stored), "written back");

        // Once taken over, a later change of the old file means nothing any more
        fs::write(&own, r#"{"view":{"*.pdf":"evince.desktop"},"edit":{}}"#).unwrap();
        assert!(!Stored::load_from(&shared, &own, "codedeck").view.contains_key("*.pdf"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn dirq_is_told_what_the_patch_is_after_the_dash() {
        let id = |id: &str| patch_options(&PatchLaunch { id: Some(id.into()), ..Default::default() });
        assert_eq!(id("Turn 3 · Fix · repo"), ["--id", "Turn 3 · Fix · repo"]);
        assert_eq!(id("  two\n lines\t here "), ["--id", "two lines here"]);
        assert!(id("  \n ").is_empty());
        assert!(patch_options(&PatchLaunch::default()).is_empty());
        assert_eq!(id(&"x".repeat(500))[1].chars().count(), 200);
        assert_eq!(dirq_id("  two\n lines "), "two lines");
    }

    #[test]
    fn dirq_may_annotate_only_with_somewhere_to_send_to() {
        let all = PatchLaunch {
            id: Some("Uncommitted changes · app".into()),
            line: Some(12),
            file: Some("src/a.rs".into()),
            annotate: true,
            socket: Some(PathBuf::from("/run/codedeck/1.sock")),
            repo: Some(PathBuf::from("/work/app")),
            reference_root: Some(PathBuf::from("/work")),
        };
        assert_eq!(
            patch_options(&all),
            ["--id", "Uncommitted changes · app", "--line", "12", "--file", "src/a.rs", "--annotate", "--repo", "/work/app", "--reference-root", "/work"]
        );
        let no_socket = PatchLaunch { socket: None, ..all };
        assert!(!patch_options(&no_socket).contains(&"--annotate".to_string()));
        let line_zero = PatchLaunch { line: Some(0), ..Default::default() };
        assert!(patch_options(&line_zero).is_empty());
    }

    #[test]
    fn the_longest_ending_wins_and_only_an_installed_viewer() {
        let all = |_: &str| true;
        let program = |name: &str, installed: &dyn Fn(&str) -> bool| qiew_for(name, installed).map(|(p, _)| p);
        assert_eq!(program("talk.shoqe.md", &all), Some("shoqe"));
        assert_eq!(program("a.SHOQE.MD", &all), Some("shoqe"));
        assert_eq!(program("a.shoqe", &all), Some("shoqe"));
        assert_eq!(program("a.md", &all), Some("marq"));
        assert_eq!(program("README.Markdown", &all), Some("marq"));
        assert_eq!(program("a.shoqe.md", &|p| p != "shoqe"), Some("marq"));
        assert_eq!(program("a.md", &|p| p != "marq"), None);
        // An ending alone is no file of its kind
        assert_eq!(program(".shoqe.md", &all), Some("marq"));
        assert_eq!(program("notes.txt", &all), None);
        assert_eq!(qiew_for("a.shoqe.md", all).map(|(_, d)| d), Some("Shoqe.desktop"));
    }

    #[test]
    fn a_presentation_is_a_kind_of_its_own() {
        assert_eq!(kind_of(Path::new("/p/Talk.Shoqe.MD")), "*.shoqe.md");
        assert_eq!(kind_of(Path::new("/p/README.MD")), "*.md");
        assert_eq!(kind_of(Path::new("/p/a.shoqe")), "*.shoqe");
    }

    #[test]
    fn only_marq_shoqe_and_hyqe_may_annotate_and_only_the_file_opened() {
        assert_eq!(own_options("marq"), ["--annotate"]);
        assert_eq!(own_options("shoqe"), ["--annotate"]);
        assert_eq!(own_options("hyqe"), ["--annotate"]);
        for other in ["jayq", "xaq", "cusq", "dirq", "maiqe", "trisq"] {
            assert!(own_options(other).is_empty(), "{other}");
        }
    }

    #[test]
    fn every_viewer_but_shoqe_opens_over_the_deck() {
        assert!(!over_the_deck("shoqe"));
        for other in ["marq", "hyqe", "jayq", "xaq", "cusq", "dirq", "maiqe", "trisq"] {
            assert!(over_the_deck(other), "{other}");
        }
    }

    #[test]
    fn a_detached_program_is_tied_to_nothing() {
        let dir = std::env::temp_dir().join(format!("codedeck-detach-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let out = dir.join("out");
        // What the child sees: its input, its error output (its standard output goes to the file),
        // whether it leads a session of its own, and whether it still has a terminal to be stopped by
        let mut command = std::process::Command::new("sh");
        command.arg("-c").arg(r#"{ readlink /proc/self/fd/0; readlink /proc/$$/fd/2; [ "$(ps -o sid= -p $$ | tr -d ' ')" = "$$" ] && echo own; ps -o tty= -p $$; } > "$0.tmp"; mv "$0.tmp" "$0""#).arg(&out);
        detach(command).unwrap();
        let until = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while !out.exists() && std::time::Instant::now() < until {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        let seen = fs::read_to_string(&out).unwrap();
        let _ = fs::remove_dir_all(&dir);
        assert_eq!(seen.lines().map(str::trim).collect::<Vec<_>>(), ["/dev/null", "/dev/null", "own", "?"]);
    }

    #[test]
    fn a_missing_program_says_so() {
        let error = detach(std::process::Command::new("codedeck-no-such-program")).unwrap_err();
        assert!(error.starts_with("codedeck-no-such-program: "), "{error}");
    }
}
