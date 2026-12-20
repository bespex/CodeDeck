//! The scratch folder (D9, D12, D23): one folder in the project, `.scratch/`, for what sessions make
//! that is not part of the project yet: drafts, mock-ups, throwaway scripts, test data. Sessions are
//! told to put such things there (start rule); the Workbench view shows it with size and age,
//! opens, moves a file into the project, and clears away into the trash.
//!
//! Git leaves it alone through one line in the repository's local exclude file (never `.gitignore`,
//! which belongs to the project and is shared). Without a leading slash the line holds at any
//! depth, so also when the project is a folder inside its repository, and for every worktree,
//! since they share that file. Then the diffs, the marker scan and `git status` skip it by
//! themselves. Snapshots do not contain it and going back leaves it alone, so deleting goes to the
//! trash: nothing else would bring a draft back.

use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant, SystemTime};

use gio::prelude::*;
use serde::Serialize;

use crate::git::{Git, Report};
use crate::project::Project;
use crate::Locked;

/// The folder, project-relative.
pub const DIR: &str = ".scratch";
/// The line in the exclude file.
const EXCLUDE: &str = ".scratch/";
/// The folder's name before D23, replaced where CodeDeck wrote it.
const OLD: &str = ".scratch/";
/// More is a sign of something else than drafts (say, a build into the folder). Which ones are left
/// out then: `keep_listed`.
const LISTED: usize = 1000;

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct WorkFile {
    /// Project-relative, beginning with `.scratch/`
    path: String,
    size: u64,
    /// Unix milliseconds of the last change
    modified: u64,
    /// A backup folder or a checkout listed as one entry (`is_one_thing`): how many files it holds; `size` and
    /// `modified` are its total and its newest file
    #[serde(skip_serializing_if = "Option::is_none")]
    files: Option<usize>,
}

/// Files looked at inside one backup folder at most, to sum it up: a copied repository can be large.
const BACKUP_WALK: usize = 200_000;

/// Whether a folder is a backup, kept, shown and expired as one thing (the folder test of `unit_of`).
fn is_backup_dir(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.contains("backup") || lower.ends_with(".git")
}

/// Whether a folder in the scratch folder is listed as one entry, without looking for drafts in it: a
/// backup, or a checkout (a worktree, where `.git` is a file, or a copied repository). Its tens of
/// thousands of files are a project of their own, not drafts (user, 2026-12-08).
fn is_one_thing(dir: &Path) -> bool {
    dir.file_name().is_some_and(|n| is_backup_dir(&n.to_string_lossy())) || dir.join(".git").symlink_metadata().is_ok()
}

/// How long the sum of such a folder holds: the list is read again at every change in the scratch
/// folder, and walking through a checkout each time is what made that slow.
const SUM_HOLDS: Duration = Duration::from_secs(10 * 60);

/// `sum_up`, at most once in a while for each folder; at once when something came or went at its top.
fn one_entry(project: &Project, dir: &Path) -> Option<WorkFile> {
    type Sums = HashMap<PathBuf, (Instant, Option<SystemTime>, WorkFile)>;
    static SUMS: Mutex<Option<Sums>> = Mutex::new(None);
    let changed = std::fs::metadata(dir).and_then(|m| m.modified()).ok();
    if let Some((at, top, sum)) = SUMS.locked().get_or_insert_with(HashMap::new).get(dir) {
        if at.elapsed() < SUM_HOLDS && *top == changed {
            return Some(sum.clone());
        }
    }
    // Walked outside the lock: another project's list need not wait for it
    let sum = sum_up(project, dir)?;
    SUMS.locked().get_or_insert_with(HashMap::new).insert(dir.to_path_buf(), (Instant::now(), changed, sum.clone()));
    Some(sum)
}

/// A folder summed up: its files, their total size and the newest change.
fn sum_up(project: &Project, dir: &Path) -> Option<WorkFile> {
    let path = project.relative(dir)?;
    let (mut files, mut size, mut modified) = (0usize, 0u64, 0u64);
    let mut todo = vec![dir.to_path_buf()];
    while let Some(d) = todo.pop() {
        let Ok(entries) = std::fs::read_dir(&d) else { continue };
        for entry in entries.flatten() {
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else { continue };
            if meta.is_dir() {
                todo.push(entry.path());
            } else if meta.is_file() {
                files += 1;
                size += meta.len();
                modified = modified.max(meta.modified().map_or(0, crate::ms_of));
                if files >= BACKUP_WALK {
                    return Some(WorkFile { path, size, modified, files: Some(files) });
                }
            }
        }
    }
    Some(WorkFile { path, size, modified, files: Some(files) })
}

impl Git {
    /// Makes git leave the scratch folder alone in the repository the project belongs to, once:
    /// the line goes into the local exclude file and into the log as the command that would do it.
    pub fn exclude_scratch(&self, report: Report, project: &Project) {
        let Some(repo) = self.repos(project).into_iter().find(|r| r.path.is_empty()) else { return };
        let Ok(out) = self.run(report, &repo, &["rev-parse", "--git-path", "info/exclude"]) else { return };
        let file = repo.top.join(String::from_utf8_lossy(&out).trim());
        let text = std::fs::read_to_string(&file).unwrap_or_default();
        if excluded(&text) {
            return;
        }
        // The line for the folder's old name goes: nothing is there to ignore any more
        let text = without_old(&text);
        let shown = file.strip_prefix(&repo.top).map_or_else(|_| file.display().to_string(), |p| p.display().to_string());
        self.note_change(report, &repo, &format!("echo '{EXCLUDE}' >> {shown}"), append(&file, &text));
    }
}

/// The exclude file already names the folder (as CodeDeck writes it, or as one would by hand).
fn excluded(text: &str) -> bool {
    text.lines().map(str::trim).any(|l| matches!(l, ".scratch/" | ".scratch" | "/.scratch/" | "/.scratch" | "**/.scratch/"))
}

/// The exclude file without the line CodeDeck wrote for the old name (and its comment above it).
fn without_old(text: &str) -> String {
    let lines: Vec<&str> = text.lines().collect();
    let mut kept = Vec::new();
    for (i, line) in lines.iter().enumerate() {
        let next_is_old = lines.get(i + 1).is_some_and(|n| n.trim() == OLD);
        if line.trim() == OLD || (next_is_old && line.starts_with("# Drafts and scratch files")) {
            continue;
        }
        kept.push(*line);
    }
    let mut out = kept.join("\n");
    if !out.is_empty() {
        out.push('\n');
    }
    out
}

fn append(file: &Path, text: &str) -> Result<(), String> {
    if let Some(dir) = file.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    let gap = if text.is_empty() || text.ends_with('\n') { "" } else { "\n" };
    let line = format!("{text}{gap}# Drafts and scratch files of AI sessions, shown by CodeDeck\n{EXCLUDE}\n");
    std::fs::write(file, line).map_err(|e| format!("{}: {e}", file.display()))
}

/// The files in the scratch folder, newest first, and the folders in it (to be watched).
pub fn list(project: &Project) -> (Vec<WorkFile>, Vec<PathBuf>) {
    let top = project.root.join(DIR);
    let mut files = Vec::new();
    let mut dirs = Vec::new();
    let mut todo = vec![top.clone()];
    while let Some(dir) = todo.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        dirs.push(dir);
        for entry in entries.flatten() {
            // Links are not followed: they may point anywhere
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else { continue };
            if meta.is_dir() {
                // One entry: its thousands of files would fill the list before the files that
                // matter (user, 2026-11-27: a copied repository hid new screenshots)
                if is_one_thing(&entry.path()) {
                    files.extend(one_entry(project, &entry.path()));
                // Prepared prompts are CodeDeck's own and listed below the sessions
                } else if !crate::prompts::is_own(project, &entry.path()) {
                    todo.push(entry.path());
                }
            } else if meta.is_file() {
                let Some(path) = project.relative(&entry.path()) else { continue };
                let modified = meta.modified().map_or(0, crate::ms_of);
                files.push(WorkFile { path, size: meta.len(), modified, files: None });
            }
        }
    }
    keep_listed(&mut files);
    files.sort_by(|a, b| b.modified.cmp(&a.modified).then_with(|| a.path.cmp(&b.path)));
    (files, dirs)
}

/// Leaves out what is more than `LISTED`, only once all are known: cut while walking, the folder that
/// came first filled the list. What makes a draft stays first (files right in the scratch folder or at
/// the top of a folder in it), then the newest: packages installed into one draft push out no other.
fn keep_listed(files: &mut Vec<WorkFile>) {
    if files.len() > LISTED {
        files.sort_by_key(|f| (f.path.matches('/').count() > 2, std::cmp::Reverse(f.modified)));
        files.truncate(LISTED);
    }
}

/// A scratch file whose content lies in the project as well: taken over by copying, not moving.
#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Twin {
    /// The scratch file, beginning with `.scratch/`
    scratch: String,
    /// The file in the project with the same name and the same bytes
    project: String,
}

/// Folders not looked into for twins: what tools build or fetch, never a place one copies a draft to.
const NOT_SEARCHED: &[&str] = &[".git", DIR, "node_modules", "target", "dist", "build", ".venv", "venv", "__pycache__", ".gradle", ".idea", ".cache"];
/// Files looked at at most, and the largest compared byte for byte: tidying up must stay quick.
const TWIN_FILES: usize = 20_000;
const TWIN_BYTES: u64 = 20 * 1024 * 1024;

/// The scratch files that lie in the project as well, same name and same bytes: what is left of a
/// draft that was copied in. A help for tidying up (docs/DATEISPALTE.md, part A); without git, so
/// it also sees files not added yet.
pub fn twins(project: &Project, files: &[WorkFile]) -> Vec<Twin> {
    use std::collections::HashMap;
    let mut wanted: HashMap<String, Vec<&WorkFile>> = HashMap::new();
    for f in files.iter().filter(|f| f.size <= TWIN_BYTES) {
        if let Some(name) = f.path.rsplit('/').next() {
            wanted.entry(name.to_string()).or_default().push(f);
        }
    }
    let mut found = Vec::new();
    if wanted.is_empty() {
        return found;
    }
    let mut seen = 0;
    let mut todo = vec![project.root.clone()];
    while let Some(dir) = todo.pop() {
        let Ok(entries) = std::fs::read_dir(&dir) else { continue };
        for entry in entries.flatten() {
            let name = entry.file_name().to_string_lossy().into_owned();
            let Ok(meta) = std::fs::symlink_metadata(entry.path()) else { continue };
            if meta.is_dir() {
                if !NOT_SEARCHED.contains(&name.as_str()) {
                    todo.push(entry.path());
                }
                continue;
            }
            seen += 1;
            if seen > TWIN_FILES {
                return found;
            }
            let Some(candidates) = wanted.get(&name) else { continue };
            let mut bytes: Option<Vec<u8>> = None;
            for f in candidates.iter().filter(|f| f.size == meta.len()) {
                let mine = bytes.get_or_insert_with(|| std::fs::read(entry.path()).unwrap_or_default());
                if std::fs::read(project.root.join(&f.path)).is_ok_and(|other| &other == mine) {
                    if let Some(path) = project.relative(&entry.path()) {
                        found.push(Twin { scratch: f.path.clone(), project: path });
                    }
                }
            }
        }
    }
    found
}

/// A path that must lie in the scratch folder, as it is on disk.
fn in_scratch(project: &Project, path: &str) -> Result<PathBuf, String> {
    let full = project.resolve(path)?;
    if full.starts_with(project.root.join(DIR)) && full != project.root.join(DIR) {
        Ok(full)
    } else {
        Err(format!("{path}: not in {DIR}/"))
    }
}

/// A file in the scratch folder of the project or of a folder in it (`Maillet/.scratch/…` in a folder
/// of several projects): a session there lays out its drafts where they belong, and the conversation
/// shows them. Only for reading; what changes stays with [`in_scratch`].
fn in_a_scratch(project: &Project, path: &str) -> Result<PathBuf, String> {
    let full = project.resolve(path)?;
    let inner = full.strip_prefix(&project.root).map_err(|_| format!("{path}: not in the project"))?;
    let mut parts = inner.components();
    if parts.by_ref().any(|c| c.as_os_str() == DIR) && parts.next().is_some() {
        Ok(full)
    } else {
        Err(format!("{path}: not in {DIR}/"))
    }
}

/// Moves files of the scratch folder to the trash, where they can still be brought back.
pub fn trash(project: &Project, paths: &[String]) -> Result<(), String> {
    for path in paths {
        let full = in_scratch(project, path)?;
        gio::File::for_path(&full).trash(None::<&gio::Cancellable>).map_err(|e| format!("{path}: {e}"))?;
    }
    Ok(())
}

/// Moves a file of the scratch folder into the project, to `to` (project-relative, not taken yet,
/// outside the scratch folder); folders on the way are made. The new path.
pub fn move_into(project: &Project, from: &str, to: &str) -> Result<String, String> {
    let source = in_scratch(project, from)?;
    let target = project.root.join(checked(to)?);
    if target.starts_with(project.root.join(DIR)) {
        return Err(format!("{to}: that is the scratch folder itself"));
    }
    if target.symlink_metadata().is_ok() {
        return Err(format!("{to}: already there"));
    }
    if let Some(dir) = target.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
        // A folder on the way that is a link could lead out of the project
        let real = dir.canonicalize().map_err(|e| e.to_string())?;
        if !real.starts_with(&project.root) {
            return Err(format!("{to}: outside the project"));
        }
    }
    std::fs::rename(&source, &target).map_err(|e| format!("{from} → {to}: {e}"))?;
    Ok(project.relative(&target).unwrap_or_else(|| to.to_string()))
}

/// A project-relative path without tricks: no root, no `..`, not empty.
fn checked(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path.trim().trim_start_matches("./"));
    let plain = p.components().all(|c| matches!(c, Component::Normal(_)));
    if path.trim().is_empty() || !plain {
        return Err(format!("{path}: give a path inside the project, like docs/notes.md"));
    }
    Ok(p.to_path_buf())
}

/// How much of a file is read for its title: a title stands at the start.
const TITLE_BYTES: usize = 64 * 1024;

/// The title a draft's entry gives itself (E5, a draft is named by its content): `<title>` of a page,
/// the first heading of a Markdown file. `None` for other files and files without one.
pub fn title(project: &Project, path: &str) -> Option<String> {
    let full = in_a_scratch(project, path).ok()?;
    let ext = full.extension()?.to_string_lossy().to_lowercase();
    let mut bytes = Vec::with_capacity(TITLE_BYTES);
    std::io::Read::read_to_end(&mut std::io::Read::take(std::fs::File::open(&full).ok()?, TITLE_BYTES as u64), &mut bytes).ok()?;
    let text = String::from_utf8_lossy(&bytes);
    match ext.as_str() {
        "html" | "htm" => html_title(&text),
        "md" | "markdown" => markdown_title(&text),
        _ => None,
    }
}

fn html_title(text: &str) -> Option<String> {
    let lower = text.to_lowercase();
    let open = lower.find("<title")?;
    let start = open + lower[open..].find('>')? + 1;
    let end = start + lower[start..].find("</title")?;
    let raw = text[start..end].split_whitespace().collect::<Vec<_>>().join(" ");
    let plain = raw.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&quot;", "\"").replace("&#39;", "'").replace("&nbsp;", " ");
    (!plain.is_empty()).then_some(plain)
}

/// The first `#` heading, outside a front matter block and outside code blocks.
fn markdown_title(text: &str) -> Option<String> {
    let mut lines = text.lines().peekable();
    if lines.peek().is_some_and(|l| l.trim() == "---") {
        lines.next();
        for l in lines.by_ref() {
            if l.trim() == "---" {
                break;
            }
        }
    }
    let mut fence = false;
    for line in lines {
        let l = line.trim_start();
        if l.starts_with("```") || l.starts_with("~~~") {
            fence = !fence;
        } else if !fence {
            if let Some(rest) = l.strip_prefix('#') {
                let heading = rest.trim_start_matches('#').trim().trim_end_matches('#').trim();
                if !heading.is_empty() && rest.starts_with([' ', '#']) {
                    return Some(heading.replace("**", "").replace('`', ""));
                }
            }
        }
    }
    None
}

/// Biggest picture shown as a thumbnail in the Workbench; bigger ones show as a line.
const THUMB_MAX: u64 = 1_500_000;

/// A picture of the scratch folder as a `data:` address, for a thumbnail in the Workbench (U8.4):
/// the window may show `data:` images and nothing else from disk. `None` for other files and for
/// pictures too big to send this way.
pub fn thumbnail(project: &Project, path: &str) -> Result<Option<String>, String> {
    in_a_scratch(project, path)?;
    image(project, path)
}

/// A picture anywhere in the project as a `data:` address, for the preview of the file card; `None`
/// for other files and for pictures too big to send this way.
pub fn image(project: &Project, path: &str) -> Result<Option<String>, String> {
    let full = project.resolve(path)?;
    let ext = full.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        _ => return Ok(None),
    };
    if std::fs::metadata(&full).map_err(|e| e.to_string())?.len() > THUMB_MAX {
        return Ok(None);
    }
    let bytes = std::fs::read(&full).map_err(|e| e.to_string())?;
    Ok(Some(format!("data:{mime};base64,{}", base64(&bytes))))
}

pub(crate) fn base64(bytes: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let n = (chunk[0] as u32) << 16 | (*chunk.get(1).unwrap_or(&0) as u32) << 8 | *chunk.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            if i <= chunk.len() {
                out.push(ABC[(n >> (18 - 6 * i) & 63) as usize] as char);
            } else {
                out.push('=');
            }
        }
    }
    out
}

// ---------------------------------------------------------------------------------------------
// Expiry (roadmap U8.5): a scratch folder does not tidy itself like /tmp. A file goes to the trash
// once it is older than the days of its kind, unless it is kept (`files.json`), named in a guide file
// of the project, or protected by the window (attached, not seen yet, written by a session still at
// work). Machine setting `scratchExpiry`: `{ "on": bool, "days": { kind: days } }`.

/// Days per kind when nobody chose others. Drafts are worth longer than pictures and test data.
pub const EXPIRY_DAYS: &[(&str, u64)] = &[("draft", 30), ("image", 7), ("script", 7), ("data", 7), ("backup", 7), ("other", 14)];

/// What a scratch file is, by its name; the same as `scratchKind` in `src/scratch.ts`.
pub fn kind_of(path: &str) -> &'static str {
    let lower = path.to_lowercase();
    if lower.split('/').any(|part| part.contains("backup") || part.ends_with(".git")) {
        return "backup";
    }
    let name = lower.rsplit('/').next().unwrap_or(&lower);
    match name.rsplit_once('.').map(|(_, e)| e).unwrap_or("") {
        "md" | "txt" | "html" | "htm" | "pdf" => "draft",
        "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" => "image",
        "py" | "sh" | "js" | "mjs" | "ts" | "rs" | "rb" => "script",
        "csv" | "json" | "log" | "xml" | "yaml" | "yml" | "sql" | "tsv" => "data",
        "bak" | "orig" | "patch" | "diff" => "backup",
        _ => "other",
    }
}

/// The unit a scratch file goes with: a backup folder (a copy of a repository, a folder named like a
/// backup) is one thing, kept, counted and expired as a whole; any other file is a unit of its own.
pub fn unit_of(path: &str) -> &str {
    let mut end = 0;
    for part in path.split('/') {
        end += part.len();
        let lower = part.to_lowercase();
        if end < path.len() && (lower.contains("backup") || lower.ends_with(".git")) {
            return &path[..end];
        }
        end += 1;
    }
    path
}

/// What a viewer of be spex (or the browser) shows: a file like this at the top of a folder makes the
/// folder a draft (E5). The same as `VIEWABLE` in `src/drafts.ts`.
const VIEWABLE: &[&str] = &["html", "htm", "md", "markdown", "txt", "pdf", "tsx", "jsx", "csv", "tsv", "png", "jpg", "jpeg", "gif", "webp", "svg"];
/// Folders of the scratch folder CodeDeck writes itself (handovers and reviews): never a draft.
pub const OWN: &[&str] = &["handovers", "reviews"];

/// The draft folder a file makes a draft (E5): a folder right below the scratch folder with this
/// viewable file at its top; not a backup, not one of CodeDeck's own folders.
fn draft_of(path: &str) -> Option<&str> {
    let rest = path.strip_prefix(&format!("{DIR}/"))?;
    let (folder, name) = rest.split_once('/')?;
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_lowercase())?;
    let plain = !name.contains('/') && !OWN.contains(&folder) && !is_backup_dir(folder);
    (plain && VIEWABLE.contains(&ext.as_str())).then(|| &path[..DIR.len() + 1 + folder.len()])
}

/// The days of each kind from the machine setting, or `None` when expiry is switched off.
pub fn expiry_days(setting: &serde_json::Value) -> Option<std::collections::HashMap<&'static str, u64>> {
    if setting.get("on").and_then(|v| v.as_bool()) == Some(false) {
        return None;
    }
    let chosen = setting.get("days");
    Some(EXPIRY_DAYS.iter().map(|(kind, days)| (*kind, chosen.and_then(|c| c.get(*kind)).and_then(|v| v.as_u64()).unwrap_or(*days))).collect())
}

/// What is due for the trash at `now`: files, backup folders as a whole (`unit_of`) and draft folders
/// as a whole (`draft_of`, by the days of drafts), judged by their newest file. A unit stays when
/// anything in it is kept, protected or named.
pub fn due(files: &[WorkFile], now: u64, days: &std::collections::HashMap<&str, u64>, kept: &[String], mentioned: &[String], protected: &std::collections::HashSet<String>) -> Vec<String> {
    const DAY: u64 = 24 * 3600_000;
    let is_kept = |path: &str| kept.iter().any(|k| path == k || path.starts_with(&format!("{k}/")));
    let is_named = |path: &str| mentioned.iter().any(|text| text.contains(path));
    let drafts: std::collections::HashSet<&str> = files.iter().filter_map(|f| draft_of(&f.path)).collect();
    // A draft goes as a whole or not at all: its entries without their assets would be broken
    let unit_of = |path: &'_ str| -> String {
        let backup = unit_of(path);
        if backup != path {
            return backup.to_string();
        }
        let top = path.strip_prefix(&format!("{DIR}/")).and_then(|r| r.split_once('/')).map(|(folder, _)| format!("{DIR}/{folder}"));
        top.filter(|t| drafts.contains(t.as_str())).unwrap_or_else(|| path.to_string())
    };
    let mut units: Vec<(String, u64, bool)> = Vec::new();
    for f in files {
        let unit = unit_of(&f.path);
        let stays = is_kept(&f.path) || protected.contains(&f.path) || is_named(&f.path);
        match units.iter_mut().find(|(u, _, _)| *u == unit) {
            Some(entry) => {
                entry.1 = entry.1.max(f.modified);
                entry.2 |= stays;
            }
            None => {
                let whole = unit != f.path && (is_kept(&unit) || is_named(&unit));
                units.push((unit, f.modified, stays || whole));
            }
        }
    }
    units
        .into_iter()
        .filter(|(unit, newest, stays)| {
            let kind = match files.iter().find(|f| f.path == *unit) {
                _ if drafts.contains(unit.as_str()) => "draft",
                // Listed as one entry: a checkout goes like a backup, whatever its name says
                Some(f) if f.files.is_some() => "backup",
                _ => kind_of(unit),
            };
            let limit = days.get(kind).copied().unwrap_or(14);
            // 0 days: this kind never expires
            !stays && limit > 0 && now.saturating_sub(*newest) > limit * DAY
        })
        .map(|(unit, _, _)| unit)
        .collect()
}

/// Moves what is due to the trash; what went. The guide files of the top folder count as "named".
pub fn expire(project: &Project, protected: &[String], now: u64) -> Result<Vec<String>, String> {
    let setting = crate::config::machine_settings().get("scratchExpiry").cloned().unwrap_or_default();
    let Some(days) = expiry_days(&setting) else { return Ok(Vec::new()) };
    let (files, _) = list(project);
    let kept = crate::filemarks::of(&project.root).kept;
    let mentioned = crate::guides::top_texts(&project.root);
    let protected: std::collections::HashSet<String> = protected.iter().cloned().collect();
    let gone = due(&files, now, &days, &kept, &mentioned, &protected);
    // One that cannot be moved stays; the others go all the same
    let mut moved: Vec<String> = Vec::new();
    // Prepared prompts expire as drafts do, a started one counted from its start (user, 2026-12-03)
    if let Some(&draft_days) = days.get("draft") {
        moved.extend(crate::prompts::expire(project, now, draft_days).into_iter().map(|name| format!("{}/{name}.md", crate::prompts::DIR)));
    }
    for path in gone {
        match trash(project, std::slice::from_ref(&path)) {
            Ok(()) => moved.push(path),
            Err(e) => eprintln!("codedeck: scratch expiry: {e}"),
        }
    }
    Ok(moved)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn project() -> (Project, PathBuf) {
        let dir = std::env::temp_dir().join(format!("codedeck-scratch-{}-{}", std::process::id(), rand_part()));
        std::fs::create_dir_all(dir.join(DIR).join("sub")).unwrap();
        let root = dir.canonicalize().unwrap();
        (Project { root: root.clone() }, root)
    }

    fn rand_part() -> u128 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
    }

    #[test]
    fn knows_the_exclude_line_and_adds_it_once() {
        assert!(excluded("# x\n.scratch/\n") && excluded("/.scratch") && !excluded("scratch/\n.scr"));
        // The old name's line, with CodeDeck's comment, goes; other lines stay
        let old = "*.log\n# Drafts and scratch files of AI sessions, shown by CodeDeck\n.scratch/\nbuild/\n";
        assert_eq!(without_old(old), "*.log\nbuild/\n");
        assert_eq!(without_old("*.log\n"), "*.log\n");
        let (_p, root) = project();
        let file = root.join("info/exclude");
        append(&file, "").unwrap();
        let text = std::fs::read_to_string(&file).unwrap();
        assert!(excluded(&text) && text.ends_with(".scratch/\n"));
        append(&file, "*.log").unwrap();
        assert!(std::fs::read_to_string(&file).unwrap().starts_with("*.log\n# Drafts"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_backup_folder_is_one_entry_and_does_not_fill_the_list() {
        let (p, root) = project();
        let objects = root.join(".scratch/old.git/objects/aa");
        std::fs::create_dir_all(&objects).unwrap();
        for i in 0..(LISTED + 5) {
            std::fs::write(objects.join(format!("{i}")), "x").unwrap();
        }
        std::fs::write(root.join(".scratch/new.png"), "png").unwrap();
        let (files, _) = list(&p);
        let backup = files.iter().find(|f| f.path == ".scratch/old.git").expect("the backup as one entry");
        assert_eq!((backup.files, backup.size), (Some(LISTED + 5), (LISTED + 5) as u64));
        assert!(files.iter().any(|f| f.path == ".scratch/new.png"), "a new file is listed though the backup is big");
        assert_eq!(files.len(), 2);
    }

    #[test]
    fn a_checkout_is_one_entry_and_expires_like_a_backup() {
        let (p, root) = project();
        // A worktree: `.git` is a file there; its folders are not watched either
        std::fs::create_dir_all(root.join(".scratch/wt/src/deep")).unwrap();
        std::fs::write(root.join(".scratch/wt/.git"), "gitdir: /x").unwrap();
        std::fs::write(root.join(".scratch/wt/README.md"), "# not a draft").unwrap();
        std::fs::write(root.join(".scratch/wt/src/deep/a.rs"), "x").unwrap();
        std::fs::write(root.join(".scratch/new.md"), "draft").unwrap();
        let (files, dirs) = list(&p);
        let mut paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        paths.sort();
        assert_eq!(paths, [".scratch/new.md", ".scratch/wt"]);
        let wt = files.iter().find(|f| f.path == ".scratch/wt").unwrap();
        assert_eq!(wt.files, Some(3));
        assert!(!dirs.iter().any(|d| d.starts_with(root.join(".scratch/wt"))));
        // The sum holds for a while, but not over a change at the top
        std::thread::sleep(Duration::from_millis(20));
        std::fs::write(root.join(".scratch/wt/new"), "x").unwrap();
        assert_eq!(list(&p).0.iter().find(|f| f.path == ".scratch/wt").unwrap().files, Some(4));
        // The scratch folder itself being a repository changes nothing
        std::fs::create_dir_all(root.join(".scratch/.git")).unwrap();
        assert!(list(&p).0.iter().any(|f| f.path == ".scratch/new.md"));

        const DAY: u64 = 24 * 3600_000;
        let days = expiry_days(&serde_json::json!(null)).unwrap();
        let none = std::collections::HashSet::new();
        let at = |age: u64| vec![WorkFile { path: ".scratch/wt".into(), size: 1, modified: (100 - age) * DAY, files: Some(3) }];
        assert_eq!(due(&at(8), 100 * DAY, &days, &[], &[], &none), [".scratch/wt"]);
        assert!(due(&at(6), 100 * DAY, &days, &[], &[], &none).is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_big_folder_does_not_push_out_the_drafts() {
        let (p, root) = project();
        // Older than everything in the big folder, and a newer one beside it
        std::fs::create_dir_all(root.join(".scratch/sketch")).unwrap();
        std::fs::write(root.join(".scratch/sketch/index.html"), "<p>").unwrap();
        std::thread::sleep(Duration::from_millis(20));
        let packages = root.join(".scratch/demo/node_modules/x");
        std::fs::create_dir_all(&packages).unwrap();
        for i in 0..(LISTED + 50) {
            std::fs::write(packages.join(format!("{i}.js")), "x").unwrap();
        }
        std::fs::write(root.join(".scratch/new.png"), "png").unwrap();
        let (files, _) = list(&p);
        assert_eq!(files.len(), LISTED);
        for path in [".scratch/new.png", ".scratch/sketch/index.html"] {
            assert!(files.iter().any(|f| f.path == path), "{path} is listed");
        }
        assert!(files.windows(2).all(|w| w[0].modified >= w[1].modified), "newest first");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn lists_moves_and_guards_the_paths() {
        let (p, root) = project();
        std::fs::write(root.join(".scratch/a.md"), "draft").unwrap();
        std::fs::write(root.join(".scratch/sub/b.csv"), "1,2").unwrap();
        // Prepared prompts are not listed here
        std::fs::create_dir_all(root.join(crate::prompts::DIR)).unwrap();
        std::fs::write(root.join(crate::prompts::DIR).join("p.md"), "x").unwrap();
        let (files, dirs) = list(&p);
        let mut paths: Vec<&str> = files.iter().map(|f| f.path.as_str()).collect();
        paths.sort();
        assert_eq!(paths, [".scratch/a.md", ".scratch/sub/b.csv"]);
        assert_eq!(dirs.len(), 2);

        assert_eq!(move_into(&p, ".scratch/a.md", "docs/a.md").unwrap(), "docs/a.md");
        assert!(root.join("docs/a.md").is_file() && !root.join(".scratch/a.md").exists());
        // Taken, outside, into the scratch folder, not from it
        std::fs::write(root.join(".scratch/c.md"), "x").unwrap();
        assert!(move_into(&p, ".scratch/c.md", "docs/a.md").unwrap_err().contains("already"));
        assert!(move_into(&p, ".scratch/c.md", "../c.md").is_err());
        assert!(move_into(&p, ".scratch/c.md", "/tmp/c.md").is_err());
        assert!(move_into(&p, ".scratch/c.md", ".scratch/d.md").is_err());
        assert!(move_into(&p, "docs/a.md", "a.md").unwrap_err().contains("not in"));
        assert!(trash(&p, &["docs/a.md".to_string()]).is_err());
        // A draft moves as its folder, with its assets
        std::fs::create_dir_all(root.join(".scratch/sketch/assets")).unwrap();
        std::fs::write(root.join(".scratch/sketch/index.html"), "<p>").unwrap();
        std::fs::write(root.join(".scratch/sketch/assets/a.png"), "png").unwrap();
        assert_eq!(move_into(&p, ".scratch/sketch", "design/sketch").unwrap(), "design/sketch");
        assert!(root.join("design/sketch/assets/a.png").is_file() && !root.join(".scratch/sketch").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn finds_scratch_files_that_lie_in_the_project_too() {
        let (p, root) = project();
        std::fs::create_dir_all(root.join("docs")).unwrap();
        std::fs::create_dir_all(root.join("node_modules")).unwrap();
        std::fs::write(root.join(".scratch/plan.md"), "the plan").unwrap();
        std::fs::write(root.join(".scratch/sub/other.md"), "draft").unwrap();
        std::fs::write(root.join(".scratch/data.csv"), "1,2").unwrap();
        // Copied in unchanged; changed after copying; same bytes in a folder not searched
        std::fs::write(root.join("docs/plan.md"), "the plan").unwrap();
        std::fs::write(root.join("docs/other.md"), "draft, edited").unwrap();
        std::fs::write(root.join("node_modules/data.csv"), "1,2").unwrap();
        let (files, _) = list(&p);
        assert_eq!(twins(&p, &files), vec![Twin { scratch: ".scratch/plan.md".into(), project: "docs/plan.md".into() }]);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn base64_like_the_standard() {
        assert_eq!(base64(b""), "");
        assert_eq!(base64(b"f"), "Zg==");
        assert_eq!(base64(b"fo"), "Zm8=");
        assert_eq!(base64(b"foo"), "Zm9v");
        assert_eq!(base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn expiry_goes_by_kind_and_spares_what_is_kept_named_or_protected() {
        const DAY: u64 = 24 * 3600_000;
        let now = 100 * DAY;
        let f = |path: &str, age: u64| WorkFile { path: path.into(), size: 1, modified: now - age * DAY, files: None };
        let files = vec![
            f(".scratch/a.png", 8),
            f(".scratch/b.png", 6),
            f(".scratch/plan.md", 20),
            f(".scratch/old.md", 31),
            f(".scratch/keep/x.csv", 9),
            f(".scratch/named.csv", 9),
            f(".scratch/attached.csv", 9),
            f(".scratch/repo-backup/HEAD", 9),
            f(".scratch/old.git/objects/aa/1", 30),
            f(".scratch/old.git/objects/bb/2", 30),
            f(".scratch/young.git/objects/aa/1", 30),
            f(".scratch/young.git/HEAD", 1),
        ];
        let protected = ["/x".to_string(), ".scratch/attached.csv".to_string()].into_iter().collect();
        let keep = |list: &[&str]| list.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let gone = due(&files, now, &expiry_days(&serde_json::json!({ "days": { "backup": 0 } })).unwrap(), &keep(&[".scratch/keep"]), &["see .scratch/named.csv".into()], &protected);
        assert_eq!(gone, vec![".scratch/a.png", ".scratch/old.md"]);
        // A backup folder goes as a whole, judged by its newest file; a kept one stays
        let gone = due(&files, now, &expiry_days(&serde_json::json!(null)).unwrap(), &keep(&[".scratch/keep", ".scratch/repo-backup"]), &["see .scratch/named.csv".into()], &protected);
        assert_eq!(gone, vec![".scratch/a.png", ".scratch/old.md", ".scratch/old.git"]);
        assert_eq!(unit_of(".scratch/old.git/objects/aa/1"), ".scratch/old.git");
        assert_eq!(unit_of(".scratch/shots/a.png"), ".scratch/shots/a.png");
        assert!(expiry_days(&serde_json::json!({ "on": false })).is_none());
        assert_eq!(kind_of(".scratch/shots/A.PNG"), "image");
        assert_eq!(kind_of(".scratch/repo.git/config"), "backup");
    }

    #[test]
    fn a_draft_folder_expires_as_a_whole_by_the_days_of_drafts() {
        const DAY: u64 = 24 * 3600_000;
        let now = 100 * DAY;
        let f = |path: &str, age: u64| WorkFile { path: path.into(), size: 1, modified: now - age * DAY, files: None };
        let days = expiry_days(&serde_json::json!(null)).unwrap();
        let none = std::collections::HashSet::new();
        // Its picture is 20 days old (pictures: 7), but the draft was worked on 10 days ago: it stays
        let young = vec![f(".scratch/sketch/index.html", 10), f(".scratch/sketch/assets/shot.png", 20)];
        assert!(due(&young, now, &days, &[], &[], &none).is_empty());
        // 31 days without a change: the whole folder goes, as one entry
        let old = vec![f(".scratch/sketch/index.html", 31), f(".scratch/sketch/assets/shot.png", 40)];
        assert_eq!(due(&old, now, &days, &[], &[], &none), vec![".scratch/sketch"]);
        // A folder of scripts only is no draft: its files go one by one, by their kind
        let loose = vec![f(".scratch/bench/run.sh", 8), f(".scratch/bench/out.json", 3)];
        assert_eq!(due(&loose, now, &days, &[], &[], &none), vec![".scratch/bench/run.sh"]);
        // CodeDeck's own folders are never drafts
        assert_eq!(draft_of(".scratch/handovers/a.md"), None);
        assert_eq!(draft_of(".scratch/sketch/index.html"), Some(".scratch/sketch"));
        assert_eq!(draft_of(".scratch/sketch/assets/a.png"), None);
        assert_eq!(draft_of(".scratch/top.md"), None);
    }

    #[test]
    fn a_draft_is_named_by_its_content() {
        assert_eq!(html_title("<html><head><TITLE>\n  Werkbank &amp; Plan </title>").as_deref(), Some("Werkbank & Plan"));
        assert_eq!(html_title("<title></title>"), None);
        assert_eq!(markdown_title("---\ntitle: x\n---\n\n```\n# not this\n```\n## **Plan** for `E5`\n# Later").as_deref(), Some("Plan for E5"));
        assert_eq!(markdown_title("#hashtag\ntext"), None);
        let (p, root) = project();
        std::fs::write(root.join(".scratch/sub/index.html"), "<title>Sketch</title>").unwrap();
        assert_eq!(title(&p, ".scratch/sub/index.html").as_deref(), Some("Sketch"));
        assert_eq!(title(&p, "../outside.md"), None);
        let _ = std::fs::remove_dir_all(&root);
    }
}
