//! Paired devices (docs/WEBZUGRIFF.md 3): each holds a secret of its own as a cookie; CodeDeck keeps
//! only its hash, in `web-devices.json`. Pairing takes a code from CodeDeck's window, valid once and
//! for a few minutes.

use std::path::PathBuf;
use std::sync::Mutex;

use serde::{Deserialize, Serialize};

use crate::Locked;

/// How long a pairing code holds.
pub const CODE_MS: u64 = 5 * 60 * 1000;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    pub id: String,
    /// As the browser named itself, or as the user named it
    pub name: String,
    /// SHA-256 of the device's secret, hex
    hash: String,
    pub paired_ms: u64,
    #[serde(default)]
    pub seen_ms: u64,
}

/// A device as the settings show it: without its hash.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Shown {
    pub id: String,
    pub name: String,
    pub paired_ms: u64,
    pub seen_ms: u64,
}

fn file() -> Option<PathBuf> {
    crate::config::file("web-devices.json")
}

pub fn all() -> Vec<Device> {
    file().map(|f| crate::store::read(&f)).unwrap_or_default()
}

pub fn shown() -> Vec<Shown> {
    all().into_iter().map(|d| Shown { id: d.id, name: d.name, paired_ms: d.paired_ms, seen_ms: d.seen_ms }).collect()
}

/// The open pairing codes and until when each holds.
static CODES: Mutex<Vec<(String, u64)>> = Mutex::new(Vec::new());

/// A new pairing code, `XXXX-XXXX`, without letters that look alike.
pub fn new_code(now: u64) -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let bytes = super::random::<8>();
    let mut code: String = bytes.iter().map(|b| ALPHABET[*b as usize % ALPHABET.len()] as char).collect();
    code.insert(4, '-');
    let mut codes = CODES.locked();
    codes.retain(|(_, until)| *until > now);
    codes.push((code.clone(), now + CODE_MS));
    code
}

/// Takes a code if it is open: it holds only once.
fn take_code(code: &str, now: u64) -> bool {
    let code = code.trim().to_uppercase().replace(' ', "");
    let code = if code.len() == 8 && !code.contains('-') { format!("{}-{}", &code[..4], &code[4..]) } else { code };
    let mut codes = CODES.locked();
    codes.retain(|(_, until)| *until > now);
    let before = codes.len();
    codes.retain(|(c, _)| *c != code);
    codes.len() < before
}

/// Pairs a device with an open code: its cookie (`<id>.<secret>`) and the device, or why not.
pub fn pair(code: &str, name: &str, now: u64) -> Result<(String, Device), String> {
    if !take_code(code, now) {
        return Err("This code is not valid (any more). Ask CodeDeck for a new one.".into());
    }
    let id = hex(&super::random::<6>());
    let secret = hex(&super::random::<32>());
    let name: String = name.trim().chars().take(60).collect();
    let device = Device { id: id.clone(), name: if name.is_empty() { "Device".into() } else { name }, hash: hash(&secret), paired_ms: now, seen_ms: now };
    let file = file().ok_or("no config directory")?;
    let kept = device.clone();
    crate::store::update(&file, move |all: &mut Vec<Device>| {
        all.push(kept);
        Ok(())
    })?;
    Ok((format!("{id}.{secret}"), device))
}

/// The device a cookie belongs to, if it is still paired. Notes when it was seen, once a minute.
pub fn check(cookie: &str, now: u64) -> Option<Device> {
    let (id, secret) = cookie.split_once('.')?;
    let device = all().into_iter().find(|d| d.id == id)?;
    if !same(device.hash.as_bytes(), hash(secret).as_bytes()) {
        return None;
    }
    if now.saturating_sub(device.seen_ms) > 60_000 {
        if let Some(file) = file() {
            let id = device.id.clone();
            let _ = crate::store::update(&file, move |all: &mut Vec<Device>| {
                if let Some(d) = all.iter_mut().find(|d| d.id == id) {
                    d.seen_ms = now;
                }
                Ok(())
            });
        }
    }
    Some(device)
}

/// Whether the device is still paired (an open connection ends when it is not).
pub fn paired(id: &str) -> bool {
    all().iter().any(|d| d.id == id)
}

/// Removes a device, or all of them (`None`).
pub fn remove(id: Option<&str>) -> Result<(), String> {
    let file = file().ok_or("no config directory")?;
    let id = id.map(str::to_string);
    crate::store::update(&file, move |all: &mut Vec<Device>| {
        all.retain(|d| id.as_ref().is_some_and(|id| d.id != *id));
        Ok(())
    })
}

pub fn rename(id: &str, name: &str) -> Result<(), String> {
    let file = file().ok_or("no config directory")?;
    let (id, name) = (id.to_string(), name.trim().chars().take(60).collect::<String>());
    crate::store::update(&file, move |all: &mut Vec<Device>| {
        if let Some(d) = all.iter_mut().find(|d| d.id == id) {
            d.name = name;
        }
        Ok(())
    })
}

/// Equal, in a time that does not tell how much of it was.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn hash(secret: &str) -> String {
    hex(ring::digest::digest(&ring::digest::SHA256, secret.as_bytes()).as_ref())
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_code_holds_once_and_only_for_a_while() {
        let code = new_code(1_000);
        assert_eq!(code.len(), 9);
        assert!(take_code(&code.to_lowercase(), 2_000));
        assert!(!take_code(&code, 2_000));
        let late = new_code(1_000);
        assert!(!take_code(&late, 1_000 + CODE_MS + 1));
        // Typed without the dash
        let typed = new_code(1_000);
        assert!(take_code(&typed.replace('-', ""), 1_500));
    }
}
