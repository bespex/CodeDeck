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
