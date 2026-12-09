//! Small helpers the adapters share: they know no tool, only text the tools hand over.

use std::path::PathBuf;

/// A shell command as it is shown while the session asks to run it: its first line, shortened.
pub fn detail_of(command: &str) -> String {
    let first = command.trim().lines().next().unwrap_or_default();
    let mut shown: String = first.chars().take(200).collect();
    if shown.len() < first.len() || command.trim().lines().nth(1).is_some() {
        shown.push('…');
    }
    shown
}

/// The files a shell command names as its output: after `>`, `>>` and `tee`, absolute or from
/// the home folder. Only a guess from the text; what does not appear on disk is never shown.
pub fn shell_outputs(command: &str) -> Vec<String> {
    let home = std::env::home_dir().unwrap_or_default();
    let words: Vec<&str> = command.split_whitespace().collect();
    let mut found = Vec::new();
    for (i, word) in words.iter().enumerate() {
        // `>file` and `> file`; `2>`, `&>` and `>&2` alike
        let target = if let Some(at) = word.find('>') {
            let after = word[at..].trim_start_matches('>');
            if after.is_empty() { words.get(i + 1).copied() } else { Some(after) }
        } else if *word == "tee" {
            words[i + 1..].iter().find(|w| !w.starts_with('-')).copied()
        } else {
            None
        };
        let Some(target) = target.map(|t| t.trim_matches(|c| c == '"' || c == '\'' || c == ';')) else { continue };
        let path = match target.strip_prefix("~/") {
            Some(rest) => home.join(rest),
            None if target.starts_with('/') => PathBuf::from(target),
            None => continue,
        };
        let path = path.to_string_lossy().into_owned();
        if !found.contains(&path) {
            found.push(path);
        }
    }
    found
}

/// `2026-11-13T14:48:56.098Z` to Unix milliseconds; only that form (UTC), as the tools write it.
pub fn iso_ms(text: &str) -> Option<u64> {
    let b = text.as_bytes();
    if b.len() < 20 || b[4] != b'-' || b[10] != b'T' || !text.ends_with('Z') {
        return None;
    }
    let num = |r: std::ops::Range<usize>| text.get(r)?.parse::<i64>().ok();
    let (y, m, d) = (num(0..4)?, num(5..7)?, num(8..10)?);
    let (h, min, s) = (num(11..13)?, num(14..16)?, num(17..19)?);
    let ms = if b.get(19) == Some(&b'.') { num(20..23).unwrap_or(0) } else { 0 };
    // Days since 1970-01-01 for a date in the proleptic Gregorian calendar
    let (y, m) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let doy = (153 * m + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146_097 + doe - 719_468;
    u64::try_from(((days * 24 + h) * 60 + min) * 60 + s).ok().map(|secs| secs * 1000 + ms as u64)
}

/// A tool's JSON settings file as it is: an empty or missing file is an empty object; one that is not
/// valid JSON is an error and is left alone (never overwritten with what CodeDeck would put there).
pub fn read_json(path: &std::path::Path) -> Result<serde_json::Value, String> {
    match std::fs::read_to_string(path) {
        Ok(text) if text.trim().is_empty() => Ok(serde_json::json!({})),
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("{}: not valid JSON ({e}); left alone", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(serde_json::json!({})),
        Err(e) => Err(format!("{}: {e}", path.display())),
    }
}

/// Writes a tool's JSON settings file in `dir`, unless nothing changed. `before` is the file as it
/// was; with `keep` it is kept next to it once (`.before-codedeck`). Only into a folder that exists:
/// a new one would be a configuration the tool never reads. The new file replaces the old in one go.
pub fn write_json(dir: &std::path::Path, path: &std::path::Path, before: Option<&str>, value: &serde_json::Value, keep: bool) -> Result<(), String> {
    let text = serde_json::to_string_pretty(value).map_err(|e| e.to_string())? + "\n";
    if before == Some(text.as_str()) {
        return Ok(());
    }
    if !dir.is_dir() {
        return Err(format!("{}: no such folder", dir.display()));
    }
    if let Some(before) = before.filter(|_| keep) {
        let backup = path.with_extension("json.before-codedeck");
        if !backup.exists() {
            std::fs::write(&backup, before).map_err(|e| format!("{}: {e}", backup.display()))?;
        }
    }
    let tmp = path.with_extension("json.codedeck-tmp");
    std::fs::write(&tmp, text).map_err(|e| format!("{}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| format!("{}: {e}", path.display()))
}

/// The program of a hook command CodeDeck wrote, its arguments (`suffix`) taken off: bare, or in
/// single quotes with `'\''` for a quote, as `hook::command` writes it.
pub fn program_in(command: &str, suffix: &str) -> std::path::PathBuf {
    let program = command.trim_end().strip_suffix(suffix).unwrap_or(command).trim();
    let unquoted = program.strip_prefix('\'').and_then(|p| p.strip_suffix('\'')).map(|p| p.replace(r"'\''", "'")).unwrap_or_else(|| program.to_string());
    std::path::PathBuf::from(unquoted)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn takes_the_program_out_of_a_hook_command() {
        assert_eq!(program_in("/usr/bin/codedeck hook", " hook"), PathBuf::from("/usr/bin/codedeck"));
        assert_eq!(program_in(r"'/home/a b/it'\''s/codedeck' hook --harness x", " hook --harness x"), PathBuf::from("/home/a b/it's/codedeck"));
    }

    #[test]
    fn writes_settings_only_when_changed_keeps_the_old_once_and_never_makes_a_folder() {
        let dir = std::env::temp_dir().join(format!("codedeck-common-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        let path = dir.join("settings.json");
        // No folder: no configuration to write into
        assert!(write_json(&dir, &path, None, &json!({"a": 1}), true).is_err());
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(&path, "{\"mine\": true}\n").unwrap();
        let before = std::fs::read_to_string(&path).unwrap();
        write_json(&dir, &path, Some(&before), &json!({"mine": true, "ours": 1}), true).unwrap();
        let backup = path.with_extension("json.before-codedeck");
        assert_eq!(std::fs::read_to_string(&backup).unwrap(), before);
        // A second change keeps the first backup
        let now = std::fs::read_to_string(&path).unwrap();
        write_json(&dir, &path, Some(&now), &json!({"ours": 2}), true).unwrap();
        assert_eq!(std::fs::read_to_string(&backup).unwrap(), before);
        // Unchanged: not written at all
        let modified = std::fs::metadata(&path).unwrap().modified().unwrap();
        let now = std::fs::read_to_string(&path).unwrap();
        write_json(&dir, &path, Some(&now), &json!({"ours": 2}), true).unwrap();
        assert_eq!(std::fs::metadata(&path).unwrap().modified().unwrap(), modified);
        // Broken JSON is an error, not an empty object to overwrite
        std::fs::write(&path, "{broken").unwrap();
        assert!(read_json(&path).is_err());
        assert_eq!(read_json(&dir.join("missing.json")).unwrap(), json!({}));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
