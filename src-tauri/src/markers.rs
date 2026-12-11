//! Comment markers for the assistant in documents and code: a line that begins with `@ai`, or
//! with a comment that begins with it (`<!-- @ai …`, `// @ai …`, `# @ai …`, …). One writes them
//! in an outside editor; CodeDeck finds them and hands them to the assistant as a task. Found
//! with `git grep`, so ignored files stay out.
//!
//! The marker must begin the line (only blanks before it) so that text *about* markers (code,
//! tests, documentation quoting the spelling) is not taken for one; examples in fenced Markdown
//! code blocks do not count either. No per-project exceptions to maintain.
//!
//! In Markdown, an HTML comment may also stand in a list item or a quote (`- <!-- @ai: … -->`,
//! `> <!-- @ai: … -->`): that is where Marq puts a comment on such a block (Qiew, Marq started
//! with `--annotate`). Such a comment may span lines; its whole text is read from the file.
//!
//! In HTML, a comment may also stand inside a line (`<li><!-- @ai: … --><p>`): that is where Hyqe
//! puts a comment on an element whose start tag does not begin its line (Qiew, Hyqe started with
//! `--annotate`). In HTML `<!--` is a comment wherever it stands, except in scripts: right after a
//! quote, `=`, `(`, `+` or `,` it is taken for a string in code and does not count.

use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::git::{Git, Report};
use crate::project::Project;

/// A first cut for `git grep`: every line that has `@ai` at all. Whether it is a marker,
/// [`marker_text`], [`markdown_marker_text`] and [`html_marker_text`] decide (`parse`). Kept this
/// plain on purpose: a pattern that tried to tell the comment forms apart (blanks, list and quote
/// markers, then `@ai`) made the search eight times slower and decided nothing.
const PATTERN: &str = "@[aA][iI]";
/// More than this is a sign of something else than notes for the assistant.
const LIMIT: usize = 500;

#[derive(Serialize, Deserialize, Debug, PartialEq, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Marker {
    /// Project-relative
    path: String,
    line: u32,
    /// What it says, without the marker syntax
    text: String,
    /// Done since the last commit: ticked (`@ai#erledigt`, Marq and Hyqe) or gone from the file
    /// after it was seen open (the AI deletes what it did). Its line is where it was last seen
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    done: bool,
    /// Done by deleting it, in a turn of this session (it wrote the file after the comment was last
    /// seen open); `None` for one ticked, or deleted by someone else
    #[serde(default, skip_serializing_if = "Option::is_none")]
    by: Option<String>,
}

impl Git {
    /// Every marker in the project's repositories, tracked and untracked files alike, open ones and
    /// those done since the commit (see [`Tally`]). `wrote(path, since)`: the session that wrote the
    /// file at or after `since` (Unix ms), if any.
    pub fn markers(&self, report: Report, project: &Project, wrote: impl Fn(&str, u64) -> Option<String>) -> Vec<Marker> {
        let mut heads = Vec::new();
        let mut found = Vec::new();
        for repo in self.repos(project) {
            heads.push((repo.path.clone(), self.verify(report, &repo, "HEAD").unwrap_or_default()));
            for m in self.markers_in(report, &repo) {
                found.push((repo.path.clone(), m));
            }
            if found.len() >= LIMIT {
                found.truncate(LIMIT);
                break;
            }
        }
        let file = tally_file(&project.root);
        let stored = file.as_ref().and_then(|f| std::fs::read_to_string(f).ok());
        let mut tally: Tally = stored.as_deref().and_then(|t| serde_json::from_str(t).ok()).unwrap_or_default();
        let shown = tally.step(&heads, found, crate::bridge::now_ms(), wrote);
        // Written only when it says something new: this runs after every change of a file, and in a
        // project without markers nothing changes
        if let (Some(file), Ok(text)) = (file, serde_json::to_string(&tally)) {
            if stored.as_deref() != Some(text.as_str()) {
                let _ = crate::config::write(&file, text.as_bytes());
            }
        }
        shown
    }

    /// The markers of one repository as they stand in its files, ticked ones marked done.
    fn markers_in(&self, report: Report, repo: &crate::git::Repo) -> Vec<Marker> {
        let mut all = Vec::new();
        let mut args = vec!["grep", "-n", "-I", "--untracked", "--null", "--no-color", "-E", "-e", PATTERN];
        if !repo.prefix.is_empty() {
            args.extend(["--", repo.prefix.as_str()]);
        }
        // Finding nothing is exit code 1: an answer, no failure in the log
        let Some(out) = self.ask(report, repo, &args) else { return all };
        let mut found = parse(&String::from_utf8_lossy(&out));
        in_documents(&mut found, &repo.top);
        for m in found {
            let path = if repo.prefix.is_empty() {
                if repo.path.is_empty() { m.path } else { format!("{}/{}", repo.path, m.path) }
            } else {
                m.path.strip_prefix(&format!("{}/", repo.prefix)).unwrap_or(&m.path).to_string()
            };
            all.push(Marker { path, ..m });
        }
        all
    }
}

/// Where the markers seen in the project at `root` are remembered (state, not settings).
fn tally_file(root: &Path) -> Option<std::path::PathBuf> {
    let name: String = root.to_string_lossy().chars().map(|c| if c.is_alphanumeric() || c == '.' || c == '_' { c } else { '-' }).collect();
    Some(crate::journal::state_dir()?.join("markers").join(format!("{name}.json")))
}

/// How long a deleted comment waits for the session that deleted it to be heard of: the file
/// watcher may be quicker than the tool's message about the write.
const BY_WAIT_MS: u64 = 5 * 60_000;

/// The markers seen since the last commit of their repository (E6, docs/ENTSCHLACKEN.md 6): a
/// comment seen open and then gone, or ticked, is done; a commit lets the done ones go. A comment
/// is known by its file and text, as lines move when text is edited.
#[derive(Serialize, Deserialize, Default, Debug)]
pub struct Tally {
    /// Repository (project-relative) → its HEAD when last looked; `""` without commits
    heads: std::collections::HashMap<String, String>,
    seen: Vec<Seen>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
struct Seen {
    repo: String,
    marker: Marker,
    /// When it was last seen open (Unix ms)
    open_at: u64,
    /// When it went from the file, `0` while there
    gone_at: u64,
}

impl Tally {
    /// Takes in what the files say now; what to show: open markers, then the done ones.
    fn step(&mut self, heads: &[(String, String)], found: Vec<(String, Marker)>, now: u64, wrote: impl Fn(&str, u64) -> Option<String>) -> Vec<Marker> {
        // A commit (or another HEAD) in a repository: what was done there is in it, only the open stay
        for (repo, head) in heads {
            if self.heads.get(repo).is_some_and(|h| h != head) {
                self.seen.retain(|s| &s.repo != repo || !s.marker.done);
            }
            self.heads.insert(repo.clone(), head.clone());
        }
        let key = |m: &Marker| (m.path.clone(), m.text.clone());
        let mut matched = vec![false; self.seen.len()];
        let mut fresh = Vec::new();
        for (repo, m) in found {
            let k = key(&m);
            match self.seen.iter().enumerate().position(|(i, s)| !matched[i] && key(&s.marker) == k) {
                Some(i) => {
                    matched[i] = true;
                    let s = &mut self.seen[i];
                    s.marker.line = m.line;
                    s.gone_at = 0;
                    if m.done {
                        // Ticked: by whoever ticked it, not a session's deletion
                        s.marker.done = true;
                        s.marker.by = None;
                    } else {
                        s.marker.done = false;
                        s.marker.by = None;
                        s.open_at = now;
                    }
                }
                // A ticked comment never seen open was done before: it does not count
                None if m.done => {}
                None => fresh.push(Seen { repo, marker: m, open_at: now, gone_at: 0 }),
            }
        }
        for (i, s) in self.seen.iter_mut().enumerate() {
            if matched[i] {
                continue;
            }
            if !s.marker.done {
                s.marker.done = true;
                s.gone_at = now;
            }
            // Gone: by the session that wrote the file since it was last seen open, once that is heard of
            if s.gone_at > 0 && s.marker.by.is_none() && now.saturating_sub(s.gone_at) < BY_WAIT_MS {
                s.marker.by = wrote(&s.marker.path, s.open_at);
            }
        }
        self.seen.extend(fresh);
        // A repository that is gone from the project takes its markers along
        self.seen.retain(|s| heads.iter().any(|(r, _)| r == &s.repo));
        let mut shown: Vec<Marker> = self.seen.iter().map(|s| s.marker.clone()).collect();
        shown.sort_by(|a, b| a.done.cmp(&b.done).then_with(|| a.path.cmp(&b.path)).then(a.line.cmp(&b.line)));
        shown
    }
}

/// `git grep -n --null`: `path\0line\0content` per line; only real markers are kept.
fn parse(out: &str) -> Vec<Marker> {
    out.lines()
        .flat_map(|l| {
            let mut f = l.splitn(3, '\0');
            let (Some(path), Some(line), Some(content)) = (f.next(), f.next(), f.next()) else { return Vec::new() };
            let Ok(line) = line.parse() else { return Vec::new() };
            let marker = |(text, done)| Marker { path: path.to_string(), line, text, done, by: None };
            if markdown(path) {
                let cells = cell_markers(content);
                if !cells.is_empty() {
                    return cells.into_iter().map(marker).collect();
                }
            }
            let read = |l: &str| if markdown(path) { markdown_marker_text(l) } else if html(path) { html_marker_text(l) } else { marker_text(l) };
            let found = match read(content) {
                Some(text) => Some((text, false)),
                None => untick(content).and_then(|l| read(&l)).map(|text| (text, true)),
            };
            found.map(marker).into_iter().collect()
        })
        .collect()
}

/// The comments in the cells of a Markdown table row (Marq on a row or column: `<!-- @ai[zeile]: …
/// -->`, `[spalte]`, `@ai#erledigt[…]` once ticked): their text, with what they are about in front,
/// and whether ticked. A line can hold several; one quoted as code is none.
fn cell_markers(line: &str) -> Vec<(String, bool)> {
    // A row has a `|`, and its first cell never makes the line begin with the comment
    if !line.contains('|') || strip_containers(line).starts_with("<!--") {
        return Vec::new();
    }
    let seen = without_code(line);
    let mut found = Vec::new();
    let mut from = 0;
    while let Some(start) = seen[from..].find("<!--").map(|i| from + i) {
        let Some(end) = seen[start + 4..].find("-->").map(|i| start + 4 + i) else { break };
        found.extend(cell_marker(&line[start + 4..end]));
        from = end + 3;
    }
    found
}

/// What stands between `<!--` and `-->` of a comment in a table cell, if it is a marker.
fn cell_marker(inner: &str) -> Option<(String, bool)> {
    let inner = inner.trim_start();
    if !inner.get(..3)?.eq_ignore_ascii_case("@ai") {
        return None;
    }
    let mut rest = &inner[3..];
    let mut done = false;
    if let Some(after) = rest.strip_prefix('#') {
        let bracket = after.find('[')?;
        let word = &after[..bracket];
        if word.is_empty() || !word.chars().all(|c| c.is_alphanumeric() || c == '_') {
            return None;
        }
        done = word.eq_ignore_ascii_case("erledigt");
        rest = &after[bracket..];
    }
    let (part, rest) = ["[zeile]", "[spalte]"].into_iter().find_map(|p| rest.strip_prefix(p).map(|r| (p, r)))?;
    if rest.chars().next().is_some_and(|c| !c.is_whitespace() && c != ':') {
        return None;
    }
    // `\|` is how a `|` is written in a table
    let text = rest.strip_prefix(':').unwrap_or(rest).trim().replace("\\|", "|");
    Some((format!("{part} {}", if text.is_empty() { "(no text)" } else { &text }), done))
}

/// The line with its code spans blanked out, byte for byte as long as before.
fn without_code(line: &str) -> String {
    let mut out = line.as_bytes().to_vec();
    let run = |i: usize| line.as_bytes()[i..].iter().take_while(|&&b| b == b'`').count();
    let mut i = 0;
    while i < out.len() {
        let open = run(i);
        if open == 0 {
            i += 1;
            continue;
        }
        // The span ends at the next run of as many backticks; without one they are just text
        let mut j = i + open;
        while j < out.len() && run(j) != open {
            j += run(j).max(1);
        }
        if j < out.len() {
            out[i..j + open].fill(b' ');
            i = j + open;
        } else {
            i += open;
        }
    }
    String::from_utf8(out).expect("whole spans are blanked, so no character is cut")
}

/// The line of a ticked marker (`@ai#erledigt`, as Marq and Hyqe write it) as if it were open;
/// `None` if it has none. Another word after `#` is no state: such a comment counts as open.
fn untick(line: &str) -> Option<String> {
    let lower = line.to_ascii_lowercase();
    let i = lower.find("@ai#erledigt")?;
    Some(format!("{}{}", &line[..i + 3], &line[i + "@ai#erledigt".len()..]))
}

/// Comment openers a marker may follow, with what closes such a comment on the same line.
const OPENERS: &[(&str, Option<&str>)] = &[
    ("<!--", Some("-->")),
    ("/*", Some("*/")),
    ("//", None),
    ("*", Some("*/")), // the next line of a block comment
    ("#", None),
    ("--", None),
    (";", None),
    ("%", None),
];

/// What a marker line says; `None` if the line is no marker.
fn marker_text(line: &str) -> Option<String> {
    let mut rest = line.trim_start();
    let mut closer = None;
    if let Some((opener, close)) = OPENERS.iter().find(|(o, _)| rest.starts_with(o)) {
        rest = &rest[opener.len()..];
        // `///`, `##`, `/**`: the same comment, written longer
        let last = opener.chars().last().expect("not empty");
        rest = rest.trim_start_matches(last);
        closer = *close;
    }
    let rest = rest.trim_start();
    if !rest.get(..3).is_some_and(|m| m.eq_ignore_ascii_case("@ai")) {
        return None;
    }
    let mut rest = &rest[3..];
    // `@ai#word`: a state Marq does not know (`#erledigt` is read by `untick`); counts as open
    if let Some(after) = rest.strip_prefix('#') {
        let word = after.len() - after.trim_start_matches(|c: char| c.is_alphanumeric()).len();
        if word > 0 && !after[..word].eq_ignore_ascii_case("erledigt") {
            rest = &after[word..];
        }
    }
    // Only blanks, a colon or nothing may follow: `@aim`, `@ai_x` are other words, and `@ai.tool`,
    // `@ai(…)` decorators of a module called `ai`
    if rest.chars().next().is_some_and(|c| !c.is_whitespace() && c != ':') {
        return None;
    }
    let rest = rest.strip_prefix(':').unwrap_or(rest);
    let text = closer.and_then(|c| rest.find(c)).map_or(rest, |i| &rest[..i]).trim();
    Some(if text.is_empty() { "(no text)".to_string() } else { text.to_string() })
}

fn markdown(path: &str) -> bool {
    [".md", ".markdown", ".mdx"].iter().any(|e| path.to_ascii_lowercase().ends_with(e))
}

fn html(path: &str) -> bool {
    [".html", ".htm", ".xhtml"].iter().any(|e| path.to_ascii_lowercase().ends_with(e))
}

/// In HTML, where a marker comment starts in the line; not where it looks like a string in code.
fn html_comment_start(line: &str) -> Option<&str> {
    line.match_indices("<!--").map(|(i, _)| i).find_map(|i| {
        let code = line[..i].trim_end().ends_with(['"', '\'', '`', '=', '(', '+', ',']);
        let rest = &line[i..];
        (!code && marker_text(rest).is_some()).then_some(rest)
    })
}

/// In HTML, a marker comment may stand inside a line (Hyqe writes `<li><!-- @ai: … --><p>`).
fn html_marker_text(line: &str) -> Option<String> {
    marker_text(html_comment_start(line).unwrap_or(line))
}

/// In Markdown, the quote and list markers in front of an HTML comment belong to the document, not
/// to the comment (Marq writes `- <!-- @ai: … -->` for a list item). Anything else in front still
/// makes the line no marker: `- @ai` is a list item that begins with the word.
fn markdown_marker_text(line: &str) -> Option<String> {
    let inner = strip_containers(line);
    marker_text(if inner.starts_with("<!--") { inner } else { line })
}

/// The line without leading quote markers (`>`) and list markers (`-`, `*`, `+`, `1.`, `1)`).
fn strip_containers(line: &str) -> &str {
    let mut rest = line.trim_start();
    loop {
        let next = if let Some(r) = rest.strip_prefix('>') {
            r
        } else if let Some(r) = rest.strip_prefix(['-', '*', '+']).filter(|r| r.starts_with([' ', '\t'])) {
            r
        } else {
            let digits = rest.len() - rest.trim_start_matches(|c: char| c.is_ascii_digit()).len();
            match rest[digits..].strip_prefix(['.', ')']) {
                Some(r) if (1..=9).contains(&digits) && r.starts_with([' ', '\t']) => r,
                _ => return rest,
            }
        };
        rest = next.trim_start();
    }
}

/// Markdown and HTML files are read once more: an HTML comment that goes on over further lines
/// gets its whole text; in Markdown, markers inside fenced code blocks are examples, not notes
/// (dropped).
fn in_documents(found: &mut Vec<Marker>, top: &Path) {
    let mut files: Vec<String> = found.iter().filter(|m| markdown(&m.path) || html(&m.path)).map(|m| m.path.clone()).collect();
    files.dedup();
    for file in files {
        let Ok(text) = std::fs::read_to_string(top.join(&file)) else { continue };
        if markdown(&file) {
            let fenced = fenced_lines(&text);
            found.retain(|m| m.path != file || !fenced.contains(&m.line));
        }
        let lines: Vec<&str> = text.lines().collect();
        let is_html = html(&file);
        for m in found.iter_mut().filter(|m| m.path == file) {
            if let Some(whole) = comment_text(&lines, m.line as usize, is_html) {
                m.text = whole;
            }
        }
    }
}

/// The text of a comment marker that does not end on its line (`<!-- @ai: first line` … `-->`),
/// joined into one line; `None` if it ends there or never does (within a few lines). In HTML the
/// comment may follow a tag on its first line.
fn comment_text(lines: &[&str], line: usize, html: bool) -> Option<String> {
    let first = lines.get(line.checked_sub(1)?)?;
    // A ticked comment is read like an open one: its text must be the same to be recognised
    let unticked = untick(first);
    let first = unticked.as_deref().unwrap_or(first);
    let first = if html { html_comment_start(first)? } else { strip_containers(first) };
    if !first.starts_with("<!--") || first.contains("-->") {
        return None;
    }
    let mut text = marker_text(first)?;
    for next in lines.iter().skip(line).take(20) {
        let next = next.trim_start().trim_start_matches(|c: char| c == '>' || c.is_whitespace());
        let (part, end) = match next.find("-->") {
            Some(i) => (&next[..i], true),
            None => (next, false),
        };
        let part = part.trim();
        if !part.is_empty() {
            if text == "(no text)" {
                text.clear();
            } else {
                text.push(' ');
            }
            text.push_str(part);
        }
        if end {
            return Some(text);
        }
    }
    None
}

/// Numbers (from 1) of the lines inside ``` or ~~~ fences, the fences included.
fn fenced_lines(text: &str) -> Vec<u32> {
    let mut lines = Vec::new();
    let mut open: Option<&str> = None;
    for (i, line) in text.lines().enumerate() {
        let n = i as u32 + 1;
        let t = line.trim_start();
        match open {
            Some(fence) => {
                lines.push(n);
                if t.starts_with(fence) {
                    open = None;
                }
            }
            None => {
                if let Some(fence) = ["```", "~~~"].into_iter().find(|f| t.starts_with(f)) {
                    lines.push(n);
                    open = Some(fence);
                }
            }
        }
    }
    lines
}

/// How a file of this kind takes a comment: its opener and closer; `None` for a kind CodeDeck does
/// not know, where it writes nothing rather than break the file.
fn comment_form(path: &str) -> Option<(&'static str, &'static str)> {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    if ["dockerfile", "makefile", "gnumakefile", "justfile", "cmakelists.txt", ".gitignore", ".env"].contains(&name.as_str()) {
        return Some(("#", ""));
    }
    let ext = name.rsplit_once('.').map(|(_, e)| e)?;
    Some(match ext {
        "md" | "markdown" | "mdx" | "html" | "htm" | "xhtml" | "xml" | "svg" => ("<!--", "-->"),
        // JSON has no comments: written as in JSONC, the file is no valid JSON until it is done (user, ENTSCHLACKEN 6)
        "css" | "json" | "json5" | "jsonc" | "jsonh" => ("/*", "*/"),
        "rs" | "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" | "mts" | "cts" | "c" | "h" | "cc" | "cpp" | "hpp" | "cxx" | "java" | "kt" | "kts" | "go" | "swift" | "scala" | "dart" | "cs" | "php" | "groovy" | "gradle" | "zig" | "proto" | "scss" | "less" | "qml" | "fs" => ("//", ""),
        "py" | "sh" | "bash" | "zsh" | "fish" | "rb" | "pl" | "pm" | "toml" | "yaml" | "yml" | "r" | "conf" | "cfg" | "ini" | "nix" | "ps1" | "tf" | "cmake" | "mk" | "env" | "properties" | "jl" | "ex" | "exs" | "nim" | "cr" => ("#", ""),
        "sql" | "lua" | "hs" | "elm" | "ada" => ("--", ""),
        "lisp" | "clj" | "cljs" | "el" | "scm" | "asm" | "s" => (";", ""),
        "tex" | "sty" | "erl" | "hrl" => ("%", ""),
        _ => return None,
    })
}

/// The comment line for `text`: one line (the readers take one), its closer made harmless inside.
fn comment_line(open: &str, close: &str, text: &str) -> String {
    let mut text = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if !close.is_empty() {
        // `-->` or `*/` in the text would end the comment early (Marq writes `-- >` too)
        let (head, tail) = close.split_at(close.len() - 1);
        text = text.replace(close, &format!("{head} {tail}"));
    }
    if close.is_empty() { format!("{open} @ai: {text}") } else { format!("{open} @ai: {text} {close}") }
}

/// Writes `text` as an `@ai` comment over line `line` (from 1) of a file, in the comment form of its
/// kind (E6, docs/ENTSCHLACKEN.md 6); `code` is that line's text as it was seen, so a line that moved
/// is found again (the nearest one with that text). Returns the new text and the comment's line.
/// Line endings, a missing last one and a BOM stay as they were.
pub fn write_comment(path: &str, file: &str, line: u32, code: &str, text: &str) -> Result<(String, u32), String> {
    let (open, close) = comment_form(path).ok_or_else(|| format!("{path}: CodeDeck does not know how comments are written in this kind of file"))?;
    if text.trim().is_empty() {
        return Err("the comment is empty".into());
    }
    let (bom, body) = file.strip_prefix('\u{feff}').map_or(("", file), |b| ("\u{feff}", b));
    let eol = if body.contains("\r\n") { "\r\n" } else { "\n" };
    let mut lines: Vec<String> = body.split_inclusive('\n').map(|l| l.trim_end_matches(['\r', '\n']).to_string()).collect();
    let ends = body.ends_with('\n') || body.is_empty();
    let want = code.trim_end_matches(['\r', '\n']);
    let at = line.max(1) as usize - 1;
    let at = if lines.get(at).is_some_and(|l| l == want) || want.trim().is_empty() && at <= lines.len() {
        at
    } else {
        (0..lines.len()).filter(|&i| lines[i] == want).min_by_key(|&i| i.abs_diff(at)).ok_or_else(|| format!("{path}: the line is no longer there ({})", want.trim()))?
    };
    let comment = comment_line(open, close, text);
    let indent = |l: &str| l[..l.len() - l.trim_start().len()].to_string();
    let (insert_at, replaced, new) = if markdown(path) {
        markdown_insert(&lines, at, &comment)
    } else {
        let target = lines.get(at).map(String::as_str).unwrap_or("");
        (at, 0, vec![format!("{}{comment}", indent(target))])
    };
    lines.splice(insert_at..insert_at + replaced, new);
    // The comment is always the first line written
    let comment_line_no = insert_at + 1;
    let mut out = String::from(bom);
    out.push_str(&lines.join(eol));
    if ends {
        out.push_str(eol);
    }
    Ok((out, comment_line_no as u32))
}

/// Where a comment goes in Markdown so the rendering stays as it was (Marq's rules, Qiew
/// apps/marq/KOMMENTARE.md "Wohin genau?"): never in a paragraph or between list items, but before
/// the block's first line, with a blank line after it; in a list item as its first line, at the
/// height of its text; in a quote with the quote's prefix; never in front matter or a fence.
/// Returns where the new lines go, how many lines there they replace (a list item's first line), and
/// the lines, the comment first.
fn markdown_insert(lines: &[String], at: usize, comment: &str) -> (usize, usize, Vec<String>) {
    let text: String = lines.join("\n");
    let fenced = fenced_lines(&text);
    let front = front_matter_end(lines);
    let is_item = |l: &str| list_marker(l.trim_start_matches(|c: char| c == '>' || c == ' ' || c == '\t')).is_some();
    let blank = |l: &str| l.trim_start_matches(['>', ' ', '\t']).is_empty();
    let mut start = at.min(lines.len().saturating_sub(1)).max(front);
    // A fence: before its opening line
    // (line numbers from 1: the line at index `start` is number `start + 1`, the one above `start`)
    while start > front && fenced.contains(&(start as u32 + 1)) && fenced.contains(&(start as u32)) {
        start -= 1;
    }
    // The block's first line: up while the line above is text of the same block
    if !fenced.contains(&(start as u32 + 1)) {
        while start > front && !blank(&lines[start - 1]) && !is_item(&lines[start]) && !heading(&lines[start]) && !heading(&lines[start - 1]) && !fenced.contains(&(start as u32)) {
            start -= 1;
        }
    }
    let first = lines.get(start).map(String::as_str).unwrap_or("");
    // The quote prefix the block stands in (`> > `), kept on every line written
    let quote: String = {
        let rest = first.trim_start_matches(|c: char| c == '>' || c == ' ');
        first[..first.len() - rest.len()].to_string()
    };
    let inner = &first[quote.len()..];
    if let Some(width) = list_marker(inner.trim_start()) {
        // `- Text` → `- <!-- @ai -->` ↵ `  Text`
        let lead = inner.len() - inner.trim_start().len();
        let marker = &inner.trim_start()[..width];
        let rest = inner.trim_start()[width..].to_string();
        let pad = " ".repeat(lead + width);
        let mut new = vec![format!("{quote}{}{marker}{comment}", " ".repeat(lead))];
        if !rest.trim().is_empty() {
            new.push(format!("{quote}{pad}{}", rest.trim_start()));
        }
        return (start, 1, new);
    }
    let indent = &inner[..inner.len() - inner.trim_start().len()];
    let gap = quote.trim_end().to_string();
    (start, 0, vec![format!("{quote}{indent}{comment}"), gap])
}

/// A list item's marker with the blank after it (`- `, `12. `): its width; `None` for other lines.
fn list_marker(line: &str) -> Option<usize> {
    if let Some(r) = line.strip_prefix(['-', '*', '+']) {
        return r.starts_with([' ', '\t']).then_some(2);
    }
    let digits = line.len() - line.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let r = line[digits..].strip_prefix(['.', ')'])?;
    ((1..=9).contains(&digits) && r.starts_with([' ', '\t'])).then_some(digits + 2)
}

fn heading(line: &str) -> bool {
    let l = line.trim_start_matches(|c: char| c == '>' || c == ' ');
    l.starts_with('#') && l.trim_start_matches('#').starts_with([' ', '\t']) || !l.is_empty() && (l.chars().all(|c| c == '=') || l.len() > 2 && l.chars().all(|c| c == '-'))
}

/// The first line after front matter (`---` … `---` at the top), `0` without.
fn front_matter_end(lines: &[String]) -> usize {
    if lines.first().is_some_and(|l| l == "---") {
        if let Some(i) = lines.iter().skip(1).position(|l| l == "---" || l == "...") {
            return i + 2;
        }
    }
    0
}


/// Takes an open `@ai` comment with this text out of a file again (a comment withdrawn or changed in
/// Dirq), undoing what [`write_comment`] did: the blank line after it in Markdown, the split list item.
pub fn remove_comment(path: &str, file: &str, text: &str) -> Result<String, String> {
    let want = text.split_whitespace().collect::<Vec<_>>().join(" ");
    let (bom, body) = file.strip_prefix('\u{feff}').map_or(("", file), |b| ("\u{feff}", b));
    let eol = if body.contains("\r\n") { "\r\n" } else { "\n" };
    let ends = body.ends_with('\n');
    let mut lines: Vec<String> = body.split_inclusive('\n').map(|l| l.trim_end_matches(['\r', '\n']).to_string()).collect();
    let read = |l: &str| if markdown(path) { markdown_marker_text(l) } else if html(path) { html_marker_text(l) } else { marker_text(l) };
    let i = lines.iter().position(|l| read(l).is_some_and(|t| t == want)).ok_or_else(|| format!("{path}: the comment is no longer there"))?;
    let line = lines[i].clone();
    let rest = strip_containers(&line);
    let quote_and_marker = &line[..line.len() - rest.len()];
    if markdown(path) && list_marker(quote_and_marker.trim_start_matches(|c: char| c == '>' || c == ' ')).is_some() {
        // `- <!-- @ai -->` ↵ `  Text` → `- Text`
        match lines.get(i + 1).cloned() {
            Some(next) if !next.trim().is_empty() && next.starts_with(&" ".repeat(quote_and_marker.len().min(next.len() - next.trim_start().len()))) => {
                lines[i] = format!("{quote_and_marker}{}", next.trim_start());
                lines.remove(i + 1);
            }
            _ => lines[i] = quote_and_marker.trim_end().to_string(),
        }
    } else {
        lines.remove(i);
        let gap = |l: &str| l.trim_start_matches(['>', ' ', '\t']).is_empty();
        if markdown(path) && lines.get(i).is_some_and(|l| gap(l)) && (i == 0 || lines.get(i - 1).is_some_and(|l| gap(l))) {
            lines.remove(i);
        }
    }
    let mut out = String::from(bom);
    out.push_str(&lines.join(eol));
    if ends {
        out.push_str(eol);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_marker_begins_the_line_or_its_comment() {
        let yes = [
            ("@ai shorten this", "shorten this"),
            ("   @AI: add an example", "add an example"),
            ("<!-- @ai: shorten this --> rest", "shorten this"),
            ("<!--@ai open end", "open end"),
            ("// @ai: name it better", "name it better"),
            ("/// @ai doc comment", "doc comment"),
            ("/* @ai: in a block */ code", "in a block"),
            ("/** @ai javadoc", "javadoc"),
            (" * @ai next line of a block", "next line of a block"),
            ("# @ai: python or a heading", "python or a heading"),
            ("## @ai heading", "heading"),
            ("-- @ai sql", "sql"),
            ("; @ai lisp", "lisp"),
            ("% @ai latex", "latex"),
            ("@ai", "(no text)"),
            ("@ai:", "(no text)"),
        ];
        for (line, text) in yes {
            assert_eq!(marker_text(line).as_deref(), Some(text), "{line}");
        }
        let no = [
            "Intro <!-- @ai: not at the start -->",
            "code(); // @ai: after code",
            "\"<!-- @ai: in a string\"",
            "`@ai` in prose",
            "[!AI: the old form]",
            "@aim higher",
            "@ai_x",
            "@ai.tool",
            "@ai(name=\"x\")",
            "# @ai.route(\"/\")",
            "@ai-generated",
            "- @ai a list item with a dash",
            "email@ai.example",
        ];
        for line in no {
            assert_eq!(marker_text(line), None, "{line}");
        }
    }

    #[test]
    fn in_markdown_a_comment_may_stand_in_a_list_item_or_a_quote() {
        let yes = [
            ("- <!-- @ai: on the item -->", "on the item"),
            ("  * <!-- @ai: nested -->", "nested"),
            ("12. <!-- @ai: numbered -->", "numbered"),
            ("3) <!-- @ai: numbered too -->", "numbered too"),
            ("> <!-- @ai: in a quote -->", "in a quote"),
            ("> > - <!-- @ai: deep -->", "deep"),
            ("<!-- @ai: plain -->", "plain"),
            ("@ai bare", "bare"),
        ];
        for (line, text) in yes {
            assert_eq!(markdown_marker_text(line).as_deref(), Some(text), "{line}");
        }
        let no = [
            "- @ai a list item with a dash",
            "> @ai: a quote that begins with the word",
            "- text <!-- @ai: after text -->",
            "-<!-- @ai: no space after the marker -->",
            "<!-- @ai#erledigt: done, Marq's ticked comment -->",
            "- <!-- @me: a note to oneself -->",
        ];
        for line in no {
            assert_eq!(markdown_marker_text(line), None, "{line}");
        }
        // Elsewhere list markers are no comment openers: a YAML list stays as it was.
        assert_eq!(marker_text("- <!-- @ai: in yaml -->"), None);
    }

    #[test]
    fn the_pattern_finds_what_marker_text_takes() {
        let re = |line: &str| {
            std::process::Command::new("grep")
                .args(["-E", "-q", "-e", PATTERN])
                .stdin(std::process::Stdio::piped())
                .spawn()
                .and_then(|mut c| {
                    use std::io::Write;
                    c.stdin.take().unwrap().write_all(format!("{line}\n").as_bytes())?;
                    c.wait()
                })
                .is_ok_and(|s| s.success())
        };
        // Every form a marker has: in code, in Markdown's lists and quotes, in the middle of an HTML line, ticked
        for line in [
            "- <!-- @ai: x -->",
            "> > - <!-- @ai: x -->",
            "12. <!-- @ai: x -->",
            "<!-- @ai: x -->",
            "@ai x",
            "  // @ai x",
            "<li><!-- @ai: x --><p>",
            "  <td>a</td><!--@AI x -->",
            "<!-- @ai#erledigt: done -->",
        ] {
            assert!(re(line), "{line}");
        }
        assert!(!re("// a note for the AI"));
    }

    #[test]
    fn a_comment_over_several_lines_gives_its_whole_text() {
        let text = "Intro\n\n<!-- @ai: Mehrzeiliger\n     Kommentar -->\n\n- <!-- @ai: im Eintrag\n  zweite Zeile -->\n  Eintrag\n\n> <!-- @ai: im Zitat\n> weiter -->\n\n<!-- @ai: eine Zeile -->\n";
        let lines: Vec<&str> = text.lines().collect();
        assert_eq!(comment_text(&lines, 3, false).as_deref(), Some("Mehrzeiliger Kommentar"));
        assert_eq!(comment_text(&lines, 6, false).as_deref(), Some("im Eintrag zweite Zeile"));
        assert_eq!(comment_text(&lines, 10, false).as_deref(), Some("im Zitat weiter"));
        assert_eq!(comment_text(&lines, 13, false), None, "ends on its line: grep's text stands");
    }

    #[test]
    fn in_html_a_marker_may_stand_inside_a_line() {
        // where Hyqe writes them: a line of its own, or straight before a tag inside a line
        let yes = [
            ("    <!-- @ai: shorter -->", "shorter"),
            ("<li><!-- @ai: bold --><p>Text</p>", "bold"),
            ("  <tr><td>a</td><!-- @ai:x --><td>b</td>", "x"),
            ("<p>Price <!-- @ai: bigger --><b>9 €</b></p>", "bigger"),
        ];
        for (line, text) in yes {
            assert_eq!(html_marker_text(line).as_deref(), Some(text), "{line}");
        }
        let no = [
            "  var s = \"<!-- @ai: in a string\";",
            "  html += '<!-- @ai: built';",
            "  el.innerHTML = `<!-- @ai: template`;",
            "<!-- @ai#erledigt: done -->",
            "<li><!-- @me: a note --><p>",
            "<code>&lt;!-- @ai --&gt;</code>",
        ];
        for line in no {
            assert_eq!(html_marker_text(line), None, "{line}");
        }
        // only HTML files: elsewhere a comment inside a line is text
        let m = parse("page.html\x003\x00<li><!-- @ai: bold --><p>\nnotes.md\x001\x00<li><!-- @ai: bold -->\n");
        assert_eq!(m.iter().map(|m| m.path.as_str()).collect::<Vec<_>>(), ["page.html"]);
        // several lines, after a tag
        let lines = ["<ul>", "  <li><!-- @ai: eins", "           zwei --><p>x</p></li>"];
        assert_eq!(comment_text(&lines, 2, true).as_deref(), Some("eins zwei"));
    }

    #[test]
    fn reads_grep_output_and_skips_what_is_no_marker() {
        let out = "docs/plan.md\x0012\x00<!-- @ai: shorten this --> rest\n\
                   src/a.rs\x003\x00    let s = \"// @ai: in code\";\n\
                   notes.txt\x001\x00@ai: open end\n";
        let m = parse(out);
        assert_eq!(m.len(), 2);
        assert_eq!(m[0], Marker { path: "docs/plan.md".into(), line: 12, text: "shorten this".into(), done: false, by: None });
        assert_eq!((m[1].path.as_str(), m[1].text.as_str()), ("notes.txt", "open end"));
    }

    #[test]
    fn examples_in_fenced_blocks_do_not_count() {
        let text = "@ai real\n\n```markdown\n<!-- @ai: example -->\n```\n~~~\n@ai also an example\n~~~\n@ai real again\n";
        assert_eq!(fenced_lines(text), [3, 4, 5, 6, 7, 8]);
        let dir = std::env::temp_dir().join(format!("codedeck-markers-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("a.md"), text).unwrap();
        let mut found = parse("a.md\x001\x00@ai real\na.md\x004\x00<!-- @ai: example -->\na.md\x009\x00@ai real again\nb.txt\x004\x00@ai other file\n");
        in_documents(&mut found, &dir);
        let _ = std::fs::remove_dir_all(&dir);
        assert_eq!(found.iter().map(|m| (m.path.as_str(), m.line)).collect::<Vec<_>>(), [("a.md", 1), ("a.md", 9), ("b.txt", 4)]);
    }

    #[test]
    fn a_ticked_comment_is_found_as_done_and_an_unknown_state_is_open() {
        let m = parse("a.md\x001\x00<!-- @ai#erledigt: tighter -->\npage.html\x002\x00<li><!-- @AI#Erledigt: bold --><p>\nb.rs\x003\x00// @ai#foo: still open\n");
        let got: Vec<_> = m.iter().map(|m| (m.path.as_str(), m.text.as_str(), m.done)).collect();
        assert_eq!(got, [("a.md", "tighter", true), ("page.html", "bold", true), ("b.rs", "still open", false)]);
        let lines = ["<!-- @ai#erledigt: über", "zwei Zeilen -->"];
        assert_eq!(comment_text(&lines, 1, false).as_deref(), Some("über zwei Zeilen"));
    }

    #[test]
    fn comments_in_table_cells_name_their_row_or_column() {
        let m = parse(concat!(
            "a.md\x001\x00| Obst<!-- @ai[spalte]: nach Alphabet --> | Preis<!-- @AI#Erledigt[spalte]: runden --> |\n",
            "a.md\x003\x00> | Apfel<!-- @ai[zeile]: a \\| b --><!-- @me[zeile]: mine --> | 3 |\n",
            "a.md\x004\x00Birne<!-- @ai#foo[zeile] --> | 4\n",
            "a.md\x005\x00| `<!-- @ai[zeile]: quoted -->` | ``a ` <!-- @ai[zeile]: too --> `` |\n",
            "a.md\x006\x00Text <!-- @ai[zeile]: no table -->\n",
            "b.rs\x007\x00x | y <!-- @ai[zeile]: no markdown -->\n",
        ));
        let got: Vec<_> = m.iter().map(|m| (m.line, m.text.as_str(), m.done)).collect();
        assert_eq!(got, [(1, "[spalte] nach Alphabet", false), (1, "[spalte] runden", true), (3, "[zeile] a | b", false), (4, "[zeile] (no text)", false)]);
    }

    #[test]
    fn done_is_seen_open_then_gone_or_ticked_until_the_next_commit() {
        let m = |path: &str, line: u32, text: &str, done: bool| ("".to_string(), Marker { path: path.into(), line, text: text.into(), done, by: None });
        let head = |h: &str| vec![("".to_string(), h.to_string())];
        let tally = |shown: &[Marker]| shown.iter().map(|m| format!("{}:{}{}{}", m.path, m.text, if m.done { " done" } else { "" }, m.by.as_deref().map(|b| format!(" by {b}")).unwrap_or_default())).collect::<Vec<_>>();
        let nobody = |_: &str, _: u64| None;
        let mut t = Tally::default();
        // Three comments; one ticked that was never seen open does not count
        let shown = t.step(&head("c1"), vec![m("a.rs", 3, "one", false), m("a.rs", 9, "two", false), m("b.md", 1, "three", false), m("b.md", 5, "old", true)], 10, nobody);
        assert_eq!(tally(&shown), ["a.rs:one", "a.rs:two", "b.md:three"]);
        // A session deletes one and the line of the other moves; the user ticks the third
        let by_a1 = |path: &str, since: u64| (path == "a.rs" && since <= 20).then(|| "a1".to_string());
        let shown = t.step(&head("c1"), vec![m("a.rs", 5, "two", false), m("b.md", 1, "three", true)], 20, by_a1);
        assert_eq!(tally(&shown), ["a.rs:two", "a.rs:one done by a1", "b.md:three done"]);
        assert_eq!(shown[0].line, 5);
        // The writer heard of only later still counts
        let mut late = Tally::default();
        late.step(&head("c1"), vec![m("x.rs", 1, "x", false)], 10, nobody);
        late.step(&head("c1"), vec![], 20, nobody);
        let shown = late.step(&head("c1"), vec![], 30, |_: &str, since: u64| (since == 10).then(|| "a2".to_string()));
        assert_eq!(tally(&shown), ["x.rs:x done by a2"]);
        // The commit takes the done ones along; the open one stays
        let shown = t.step(&head("c2"), vec![m("a.rs", 5, "two", false)], 30, nobody);
        assert_eq!(tally(&shown), ["a.rs:two"]);
        // Opened again before the commit: open, no longer done
        let mut again = Tally::default();
        again.step(&head("c1"), vec![m("a.rs", 1, "x", false)], 10, nobody);
        again.step(&head("c1"), vec![m("a.rs", 1, "x", true)], 20, nobody);
        let shown = again.step(&head("c1"), vec![m("a.rs", 1, "x", false)], 30, nobody);
        assert_eq!(tally(&shown), ["a.rs:x"]);
    }

    #[test]
    fn a_comment_is_written_over_its_line_in_the_form_of_the_language() {
        let w = |path: &str, file: &str, line: u32, code: &str| write_comment(path, file, line, code, "name it --> better */ now").map(|(t, n)| (t, n));
        assert_eq!(w("a.rs", "fn a() {\n    let x = 1;\n}\n", 2, "    let x = 1;").unwrap(), ("fn a() {\n    // @ai: name it --> better */ now\n    let x = 1;\n}\n".into(), 2));
        assert_eq!(w("b.py", "x = 1\r\ny = 2", 2, "y = 2").unwrap().0, "x = 1\r\n# @ai: name it --> better */ now\r\ny = 2");
        assert_eq!(w("c.json", "{\n  \"a\": 1\n}\n", 2, "  \"a\": 1").unwrap().0, "{\n  /* @ai: name it --> better * / now */\n  \"a\": 1\n}\n");
        assert_eq!(w("d.html", "<ul>\n  <li>x</li>\n</ul>\n", 2, "  <li>x</li>").unwrap().0, "<ul>\n  <!-- @ai: name it -- > better */ now -->\n  <li>x</li>\n</ul>\n");
        // The line moved: found by its text; gone: refused, as is a kind without known comments
        assert_eq!(w("a.rs", "// new\nfn a() {}\nlet x = 1;\n", 2, "let x = 1;").unwrap().1, 3);
        assert!(w("a.rs", "fn a() {}\n", 1, "fn b() {}").is_err());
        assert!(w("photo.bin", "x\n", 1, "x").is_err());
        // What was written is read as a marker again
        let (text, n) = w("a.rs", "fn a() {}\n", 1, "fn a() {}").unwrap();
        assert_eq!(marker_text(text.lines().nth(n as usize - 1).unwrap()).as_deref(), Some("name it --> better */ now"));
    }

    #[test]
    fn in_markdown_a_comment_goes_where_the_rendering_stays_the_same() {
        let w = |file: &str, line: u32| {
            let code = file.lines().nth(line as usize - 1).unwrap().to_string();
            write_comment("doc.md", file, line, &code, "x").unwrap()
        };
        // In the middle of a paragraph: before its first line, a blank line after
        assert_eq!(w("# Title\n\nOne\ntwo\nthree\n", 4), ("# Title\n\n<!-- @ai: x -->\n\nOne\ntwo\nthree\n".into(), 3));
        // A heading
        assert_eq!(w("Intro\n\n## Part\n", 3).0, "Intro\n\n<!-- @ai: x -->\n\n## Part\n");
        // A list item: its first line, at the height of its text
        assert_eq!(w("- one\n- two\n  more\n", 3).0, "- one\n- <!-- @ai: x -->\n  two\n  more\n");
        assert_eq!(w("1. one\n2. two\n", 2).0, "1. one\n2. <!-- @ai: x -->\n   two\n");
        // A quote keeps its prefix
        assert_eq!(w("> a\n> b\n", 2).0, "> <!-- @ai: x -->\n>\n> a\n> b\n");
        // In a fence: before the fence
        assert_eq!(w("Text\n\n```rust\nlet a = 1;\n```\n", 4).0, "Text\n\n<!-- @ai: x -->\n\n```rust\nlet a = 1;\n```\n");
        // Never in front matter
        assert_eq!(w("---\ntitle: a\n---\nText\n", 2).0, "---\ntitle: a\n---\n<!-- @ai: x -->\n\nText\n");
        // And taken out again as it was
        for (file, line) in [("# Title\n\nOne\ntwo\n", 4), ("- one\n- two\n  more\n", 3), ("> a\n> b\n", 2), ("1. one\n2. two\n", 2)] {
            let (written, _) = w(file, line);
            assert_eq!(remove_comment("doc.md", &written, "x").unwrap(), file, "{written}");
        }
        let (written, _) = write_comment("a.rs", "fn a() {}\n", 1, "fn a() {}", "y").unwrap();
        assert_eq!(remove_comment("a.rs", &written, "y").unwrap(), "fn a() {}\n");
    }
}
