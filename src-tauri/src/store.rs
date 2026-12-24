//! The one way CodeDeck reads and writes its own JSON files (project list, accounts, marks, sessions,
//! settings, state): [`read`], [`write`] and [`update`].
//!
//! What they promise, for every file alike:
//! - A file that is not there reads as the default.
//! - A file that cannot be understood is never read as "empty" and then written over: it is moved
//!   aside as `<name>.corrupt` and reported ([`problems`]), and only then does the default take its place.
//! - A write replaces the file in one rename, through a temporary file of its own, so that two
//!   writers never share one and no reader sees half a file.
//! - [`update`] reads, changes and writes under a lock of that file: two threads that change the
//!   same file (two projects, each its part of `sessions.json`) do not lose each other's change.
//!   Another CodeDeck process is not held off by it; it reads again just before it writes, as before.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use serde::de::DeserializeOwned;
use serde::Serialize;

use crate::Locked;

/// A file that could not be understood and was moved aside.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Problem {
    /// The file as CodeDeck uses it
    pub file: PathBuf,
    /// Where its content is now; `None` if it could not be moved (it then stays, and is not written over)
    pub kept_as: Option<PathBuf>,
    /// What the parser said
    pub error: String,
}

static PROBLEMS: Mutex<Vec<Problem>> = Mutex::new(Vec::new());
static TELL: OnceLock<Box<dyn Fn(&Problem) + Send + Sync>> = OnceLock::new();

/// The files moved aside since the start, oldest first.
pub fn problems() -> Vec<Problem> {
    PROBLEMS.locked().clone()
}

/// Who is told about each new problem (the windows); set once at the start.
pub fn on_problem(tell: impl Fn(&Problem) + Send + Sync + 'static) {
    let _ = TELL.set(Box::new(tell));
}

/// The lock of one file, for [`update`].
fn lock_of(file: &Path) -> Arc<Mutex<()>> {
    static LOCKS: Mutex<Option<HashMap<PathBuf, Arc<Mutex<()>>>>> = Mutex::new(None);
    LOCKS.locked().get_or_insert_with(HashMap::new).entry(file.to_path_buf()).or_default().clone()
}

/// What the file holds and its text as read; the default (and no text) when it is not there, or was
/// moved aside. `Err` only when a broken file could not be moved: it must not be written over then.
fn load<T: DeserializeOwned + Default>(file: &Path) -> Result<(T, Option<Vec<u8>>), String> {
    let bytes = match std::fs::read(file) {
        Ok(bytes) => bytes,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((T::default(), None)),
        // Not readable right now (rights, a folder in its place): nothing to move, nothing to write over
        Err(e) => return Err(format!("{}: {e}", file.display())),
    };
    // Empty counts as not there: a file cut short by a full disk holds nothing to keep
    if bytes.iter().all(u8::is_ascii_whitespace) {
        return Ok((T::default(), None));
    }
    match serde_json::from_slice(&bytes) {
        Ok(value) => Ok((value, Some(bytes))),
        Err(e) => {
            let aside = aside_for(file);
            let moved = std::fs::rename(file, &aside).is_ok();
            let problem = Problem { file: file.to_path_buf(), kept_as: moved.then_some(aside), error: e.to_string() };
            eprintln!("codedeck: {} is not valid ({}), {}", file.display(), problem.error, if moved { "moved aside" } else { "left as it is" });
            let known = {
                let mut problems = PROBLEMS.locked();
                let known = problems.contains(&problem);
                if !known {
                    problems.push(problem.clone());
                }
                known
            };
            if !known
                && let Some(tell) = TELL.get()
            {
                tell(&problem);
            }
            if moved { Ok((T::default(), None)) } else { Err(format!("{}: {}", file.display(), problem.error)) }
        }
    }
}

/// `<name>.corrupt`, or `<name>.corrupt-2`, … when an earlier one is still there: none is lost.
fn aside_for(file: &Path) -> PathBuf {
    let name = file.file_name().map_or_else(|| "file".into(), |n| n.to_string_lossy().into_owned());
    let first = file.with_file_name(format!("{name}.corrupt"));
    if !first.exists() {
        return first;
    }
    (2..100).map(|n| file.with_file_name(format!("{name}.corrupt-{n}"))).find(|p| !p.exists()).unwrap_or(first)
}

/// What the file holds; the default when it is not there or cannot be used (see the module).
pub fn read<T: DeserializeOwned + Default>(file: &Path) -> T {
    load(file).map(|(value, _)| value).unwrap_or_default()
}

/// Replaces the file with `value`.
pub fn write<T: Serialize + ?Sized>(file: &Path, value: &T) -> Result<(), String> {
    crate::config::write(file, &serde_json::to_vec_pretty(value).map_err(|e| e.to_string())?)
}

/// Reads the file, lets `change` alter what it holds, and writes it back if that made a difference;
/// all under the file's lock. An error from `change` leaves the file as it is.
pub fn update<T, R>(file: &Path, change: impl FnOnce(&mut T) -> Result<R, String>) -> Result<R, String>
where
    T: DeserializeOwned + Default + Serialize,
{
    let lock = lock_of(file);
    let _held = lock.locked();
    let (mut value, before) = load::<T>(file)?;
    let result = change(&mut value)?;
    let after = serde_json::to_vec_pretty(&value).map_err(|e| e.to_string())?;
    if before.as_deref() != Some(after.as_slice()) {
        crate::config::write(file, &after)?;
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dir(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("codedeck-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn a_missing_file_is_the_default_and_a_change_is_kept() {
        let dir = dir("plain");
        let file = dir.join("sub/list.json");
        assert_eq!(read::<Vec<String>>(&file), Vec::<String>::new());
        update(&file, |list: &mut Vec<String>| {
            list.push("a".into());
            Ok(())
        }).unwrap();
        assert_eq!(update(&file, |list: &mut Vec<String>| Ok(list.len())).unwrap(), 1);
        assert_eq!(read::<Vec<String>>(&file), ["a"]);
        // An error changes nothing
        assert!(update(&file, |list: &mut Vec<String>| { list.clear(); Err::<(), _>("no".to_string()) }).is_err());
        assert_eq!(read::<Vec<String>>(&file), ["a"]);
        // Nothing changed: not written again
        let written = std::fs::metadata(&file).unwrap().modified().unwrap();
        std::thread::sleep(std::time::Duration::from_millis(20));
        update(&file, |_: &mut Vec<String>| Ok(())).unwrap();
        assert_eq!(std::fs::metadata(&file).unwrap().modified().unwrap(), written);
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn a_broken_file_is_moved_aside_not_written_over() {
        let dir = dir("broken");
        let file = dir.join("projects.json");
        std::fs::write(&file, r#"[{"path": "/p/a"}, {"path": "/p/b"#).unwrap();
        update(&file, |list: &mut Vec<String>| {
            list.push("new".into());
            Ok(())
        }).unwrap();
        // The new list is there, and so is everything the broken file held
        assert_eq!(read::<Vec<String>>(&file), ["new"]);
        let aside = dir.join("projects.json.corrupt");
        assert!(std::fs::read_to_string(&aside).unwrap().contains("/p/b"));
        assert!(problems().iter().any(|p| p.file == file && p.kept_as.as_deref() == Some(aside.as_path())));
        // A second time, the first copy stays
        std::fs::write(&file, "{").unwrap();
        assert_eq!(read::<Vec<String>>(&file), Vec::<String>::new());
        assert!(dir.join("projects.json.corrupt-2").exists() && aside.exists());
        // An empty file is no problem
        std::fs::write(&file, "").unwrap();
        assert_eq!(read::<Vec<String>>(&file), Vec::<String>::new());
        assert!(file.exists());
        let _ = std::fs::remove_dir_all(dir);
    }

    #[test]
    fn changes_from_many_threads_all_arrive() {
        let dir = dir("threads");
        let file = dir.join("sessions.json");
        std::thread::scope(|scope| {
            for i in 0..16 {
                let file = &file;
                scope.spawn(move || update(file, |all: &mut HashMap<String, u32>| Ok(all.insert(format!("p{i}"), i))).unwrap());
            }
        });
        assert_eq!(read::<HashMap<String, u32>>(&file).len(), 16);
        let _ = std::fs::remove_dir_all(dir);
    }
}
