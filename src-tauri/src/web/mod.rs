//! Web access (docs/WEBZUGRIFF.md): the sessions in the deck, reachable from a phone or another
//! computer in the local network, while the user wants it (machine setting `webAccess`).
//!
//! The server runs on Tauri's async runtime inside this process, also when only the tray is there.
//! It is one more listener of the holders: what they tell reaches it through [`told`], what a device
//! says goes to [`crate::talks::Talks::say`] like a window's.

mod certs;
mod devices;
mod files;
mod pages;
mod server;

use std::net::{IpAddr, Ipv4Addr, UdpSocket};
use std::sync::{Arc, Mutex, OnceLock};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tauri::{AppHandle, Emitter, Manager};
use tokio::sync::{broadcast, watch};

use crate::Locked;

/// The port asked for unless the user chose another (docs/WEBZUGRIFF.md 8); the plain one is the next.
pub const PORT: u16 = 7420;
/// Every window hears this when something about web access changed: a device paired, the server started.
pub const CHANGED: &str = "web_changed";

/// The machine setting.
#[derive(Serialize, Deserialize, Clone, Default, Debug, PartialEq)]
struct Setting {
    #[serde(default)]
    on: bool,
    #[serde(default)]
    port: Option<u16>,
}

fn setting() -> Setting {
    crate::config::machine_settings().get("webAccess").and_then(|v| serde_json::from_value(v.clone()).ok()).unwrap_or_default()
}

/// What the settings show.
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    on: bool,
    running: bool,
    /// The port asked for
    port: u16,
    /// The port it got (another when that one was taken)
    port_used: Option<u16>,
    host: String,
    /// The address devices are sent to
    address: Option<String>,
    error: Option<String>,
    devices: Vec<devices::Shown>,
}

struct Running {
    stop: watch::Sender<bool>,
    port: u16,
    address: String,
    /// Optional `avahi-publish-service` child announcing `_codedeck._tcp` in the LAN
    mdns: Option<std::process::Child>,
}

impl Drop for Running {
    fn drop(&mut self) {
        if let Some(mut child) = self.mdns.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

/// Announces CodeDeck's web server over mDNS (`_codedeck._tcp`) when `avahi-publish-service` is available.
fn announce_mdns(host: &str, port: u16) -> Option<std::process::Child> {
    use std::process::{Command, Stdio};
    Command::new("avahi-publish-service")
        .args([
            "--no-fail",
            &format!("CodeDeck ({host})"),
            "_codedeck._tcp",
            &port.to_string(),
            &format!("plain={}", port + 1),
            &format!("host={host}"),
        ])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .ok()
}

#[derive(Default)]
pub struct Web {
    running: Mutex<Option<Running>>,
    error: Mutex<Option<String>>,
}

/// Where what the holders tell goes, while a server runs.
static BUS: OnceLock<broadcast::Sender<String>> = OnceLock::new();

/// Counts removals of devices: an open page checks whether its device is still paired when it moved.
static REMOVED: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

/// A device was removed: open pages look at once whether it was theirs.
fn removed() {
    REMOVED.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    // What a removed device was given to read must not outlive it
    files::forget_all();
    if let Some(bus) = BUS.get() {
        let _ = bus.send(": removed\n\n".into());
    }
}

/// What a holder told, or that a session is held or no longer (the events of [`crate::talks`]):
/// passed on to every open page.
pub fn told(event: &str, payload: &Value) {
    if let Some(bus) = BUS.get() {
        let name = if event == crate::talks::TOLD { "told" } else { "changed" };
        let _ = bus.send(format!("event: {name}\ndata: {payload}\n\n"));
    }
}

/// At start: the server runs if the user wants it.
pub fn start_if_on(app: &AppHandle) {
    if setting().on {
        start(app);
    }
}

fn start(app: &AppHandle) {
    let web = app.state::<Web>();
    if web.running.locked().is_some() {
        return;
    }
    let wanted = setting().port.unwrap_or(PORT);
    let (stop_tx, stop_rx) = watch::channel(false);
    let addresses = addresses();
    let address = primary().map(|a| a.to_string()).or_else(|| addresses.first().map(|a| a.to_string())).unwrap_or_else(|| "127.0.0.1".into());
    let names = certs::names_for(&addresses);
    let mut hosts = names.clone();
    hosts.extend(["localhost".to_string(), "127.0.0.1".to_string()]);
    let bus = BUS.get_or_init(|| broadcast::channel(256).0).clone();
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let started = async {
            let cert = certs::server(&names)?;
            let (tls, plain, port) = server::bind(wanted).await?;
            Ok::<_, String>((cert, tls, plain, port))
        }
        .await;
        let web = app.state::<Web>();
        let (cert, tls, plain, port) = match started {
            Ok(got) => got,
            Err(e) => {
                eprintln!("codedeck: web access: {e}");
                *web.error.locked() = Some(e);
                changed(&app);
                return;
            }
        };
        *web.error.locked() = None;
        let mdns = announce_mdns(&certs::host(), port);
        *web.running.locked() = Some(Running { stop: stop_tx, port, address: address.clone(), mdns });
        changed(&app);
        let ctx = Arc::new(server::Ctx { app: app.clone(), hosts, port, address, bus, stop: stop_rx });
        if let Err(e) = server::serve(tls, plain, cert, ctx).await {
            eprintln!("codedeck: web access: {e}");
            *web.error.locked() = Some(e);
            web.running.locked().take();
            changed(&app);
        }
    });
}

fn stop(app: &AppHandle) {
    if let Some(running) = app.state::<Web>().running.locked().take() {
        let _ = running.stop.send(true);
    }
    files::forget_all();
}

/// Tells every window that web access changed.
fn changed(app: &AppHandle) {
    let _ = app.emit(CHANGED, ());
}

/// The sessions in the deck, for a device: which project, what they do.
fn sessions(app: &AppHandle) -> Value {
    let talks = app.state::<crate::talks::Talks>();
    let bridges = app.state::<crate::windows::Bridges>();
    let roots = bridges.roots();
    let listed = crate::projects::list();
    let accounts = crate::accounts::list();
    // What each project's bridge knows of its sessions: title, colour, account, model, last words
    let mut states: Vec<(std::path::PathBuf, Value)> = Vec::new();
    let list: Vec<Value> = talks
        .held()
        .into_iter()
        .map(|(session, folder, harness, now, interject, worked)| {
            let (state, asks) = match now {
                crate::talk::Now::Working => ("working", None),
                crate::talk::Now::Asking(what) => ("asking", Some(what)),
                crate::talk::Now::Idle => ("idle", None),
            };
            // The project is the deepest root the folder is in, else the folder itself
            let root = roots.iter().filter(|r| folder.starts_with(r)).max_by_key(|r| r.as_os_str().len()).cloned().unwrap_or_else(|| folder.clone());
            if !states.iter().any(|(r, _)| *r == root) {
                let state = crate::windows::known_bridge(app, &root).map(|b| serde_json::to_value(b.state()).unwrap_or(Value::Null)).unwrap_or(Value::Null);
                states.push((root.clone(), state));
            }
            let info = states
                .iter()
                .find(|(r, _)| *r == root)
                .and_then(|(_, state)| state["sessions"].as_array()?.iter().find(|s| s["id"] == session.as_str()).cloned())
                .unwrap_or(Value::Null);
            // What the session's account has used of its limits, as the window shows it
            let usage = states
                .iter()
                .find(|(r, _)| *r == root)
                .and_then(|(_, state)| state["usage"].as_array()?.iter().find(|u| u["account"] == info["account"]).cloned())
                .unwrap_or(Value::Null);
            let account = info["account"].as_str().and_then(|dir| accounts.iter().find(|a| a.dir == dir)).map(|a| json!({ "name": a.name, "color": a.color }));
            let mark = listed.iter().find(|l| l.path == root).and_then(|l| l.mark.clone());
            let color = mark.as_ref().and_then(|m| m["color"].as_str().map(str::to_string)).unwrap_or_else(|| {
                let [r, g, b] = crate::icon::project_color(&root);
                format!("#{r:02x}{g:02x}{b:02x}")
            });
            let name = root.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            json!({
                "session": session, "folder": folder, "harness": harness, "state": state, "asks": asks,
                // A message can go into a running turn (T140)
                "interject": interject,
                "worked": worked,
                "project": { "path": root, "name": name, "color": color },
                "info": info, "account": account, "usage": usage,
                "files": format!("/f/{}/", files::grant(&root, crate::now_ms())),
            })
        })
        .collect();
    Value::Array(list)
}

/// The bridge of the project a held session belongs to, and that project's folder.
fn project_of(app: &AppHandle, session: &str) -> Option<(Arc<crate::bridge::Bridge>, std::path::PathBuf)> {
    let bridges = app.state::<crate::windows::Bridges>();
    bridges.roots().into_iter().find_map(|root| {
        let bridge = crate::windows::known_bridge(app, &root)?;
        bridge.knows(session).then_some((bridge, root))
    })
}

/// Renames a session, or gives it another colour and short name, as its card's menu does at the computer.
fn restyle(app: &AppHandle, session: &str, body: &Value) -> Result<(), String> {
    let (bridge, _) = project_of(app, session).ok_or("This session is not known here.")?;
    if let Some(title) = body.get("title") {
        let title = title.as_str().map(str::trim).filter(|t| !t.is_empty());
        bridge.rename(app, session, Some(title.unwrap_or("")), None);
    }
    let color = body.get("color").and_then(Value::as_u64).map(|c| c as u8);
    let short = body.get("short").and_then(Value::as_str).map(str::trim).filter(|s| !s.is_empty());
    if color.is_some() || short.is_some() {
        bridge.restyle(app, session, color, short, false);
    }
    Ok(())
}

/// Brings the session's project window to the front at the computer.
fn show(app: &AppHandle, session: &str) -> Result<(), String> {
    let (_, root) = project_of(app, session).ok_or("This session is not known here.")?;
    crate::windows::show_project(app, &root, None)
}

/// Marks a session's finished turn as seen from a paired device, so it no longer waits.
fn seen(app: &AppHandle, session: &str) {
    if let Some((bridge, _)) = project_of(app, session) {
        bridge.seen(app, session);
    }
}

/// Ends a held session CodeDeck started in tmux; its conversation is kept on disk.
fn stop_session(app: &AppHandle, session: &str) -> Result<(), String> {
    let (bridge, _) = project_of(app, session).ok_or("This session is not known here.")?;
    let (_, _, place) = bridge.session_place(session).ok_or("This session is not known (any more).")?;
    let actions = bridge.ways_of(session).unwrap_or_default().actions;
    if !actions.contains(&crate::doors::Action::Stop) {
        return Err("This session cannot be ended right now.".into());
    }
    let name = place
        .and_then(|p| p.tmux)
        .and_then(|t| t.session)
        .ok_or("This session does not run in tmux.")?;
    crate::tmux::stop(&name)
}

/// What the page needs to know first: who it is and in what language to speak.
fn hello(device: &str) -> Value {
    json!({ "device": device, "language": if crate::tray::german() { "de" } else { "en" }, "computer": certs::host() })
}

/// Random bytes from the system.
fn random<const N: usize>() -> [u8; N] {
    use ring::rand::SecureRandom;
    let mut bytes = [0u8; N];
    ring::rand::SystemRandom::new().fill(&mut bytes).expect("the system has no randomness");
    bytes
}

/// The private IPv4 addresses of this computer's network interfaces, without those of containers
/// and virtual machines (a phone cannot reach them).
fn addresses() -> Vec<IpAddr> {
    let mut found = Vec::new();
    unsafe {
        let mut list: *mut libc::ifaddrs = std::ptr::null_mut();
        if libc::getifaddrs(&mut list) != 0 {
            return found;
        }
        let mut at = list;
        while !at.is_null() {
            let entry = &*at;
            at = entry.ifa_next;
            if entry.ifa_addr.is_null() || (*entry.ifa_addr).sa_family as i32 != libc::AF_INET {
                continue;
            }
            let name = std::ffi::CStr::from_ptr(entry.ifa_name).to_string_lossy();
            if ["lo", "docker", "br-", "virbr", "veth", "vnet", "tailscale", "tun", "wg"].iter().any(|p| name.starts_with(p)) {
                continue;
            }
            let addr = &*(entry.ifa_addr as *const libc::sockaddr_in);
            let ip = Ipv4Addr::from(u32::from_be(addr.sin_addr.s_addr));
            if ip.is_private() && !found.contains(&IpAddr::V4(ip)) {
                found.push(IpAddr::V4(ip));
            }
        }
        libc::freeifaddrs(list);
    }
    found
}

/// The address this computer uses to reach out: the one a phone in the same network reaches it at.
/// Nothing is sent; connecting a UDP socket only picks the route.
fn primary() -> Option<IpAddr> {
    let socket = UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("192.0.2.1:9").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    server::private(ip).then_some(ip).filter(|ip| !ip.is_loopback())
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn web_status(app: AppHandle) -> Status {
    let web = app.state::<Web>();
    let setting = setting();
    let running = web.running.locked();
    Status {
        on: setting.on,
        running: running.is_some(),
        port: setting.port.unwrap_or(PORT),
        port_used: running.as_ref().map(|r| r.port),
        host: certs::host(),
        address: running.as_ref().map(|r| r.address.clone()),
        error: web.error.locked().clone(),
        devices: devices::shown(),
    }
}

/// Switches web access on or off, at a port (`None`: the one set before).
#[tauri::command]
pub fn web_switch(on: bool, port: Option<u16>, app: AppHandle) -> Result<(), String> {
    let mut setting = setting();
    setting.on = on;
    if let Some(port) = port {
        setting.port = (port != PORT).then_some(port);
    }
    crate::config::set_machine_setting("webAccess", serde_json::to_value(&setting).map_err(|e| e.to_string())?)?;
    stop(&app);
    *app.state::<Web>().error.locked() = None;
    if on {
        start(&app);
    }
    changed(&app);
    Ok(())
}

/// A code for pairing a device, with the address to open and that address as a QR code (SVG).
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pairing {
    code: String,
    url: String,
    svg: String,
    until_ms: u64,
}

#[tauri::command]
pub fn web_pair(app: AppHandle) -> Result<Pairing, String> {
    let (address, port) = app.state::<Web>().running.locked().as_ref().map(|r| (r.address.clone(), r.port)).ok_or("Web access is off.")?;
    let now = crate::now_ms();
    let code = devices::new_code(now);
    // The plain port first: a device that does not trust CodeDeck yet can open it without a warning
    let url = format!("http://{address}:{}/?code={code}", port + 1);
    let svg = qrcode::QrCode::new(url.as_bytes())
        .map_err(|e| e.to_string())?
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(200, 200)
        .quiet_zone(true)
        .build();
    Ok(Pairing { code, url, svg, until_ms: now + devices::CODE_MS })
}

/// The address of one session in the web view, and that address as a QR code (SVG): a paired
/// phone scans it at the conversation and is right in it.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionLink {
    url: String,
    svg: String,
}

#[tauri::command]
pub fn web_session_link(session: String, app: AppHandle) -> Result<SessionLink, String> {
    let (address, port) = app.state::<Web>().running.locked().as_ref().map(|r| (r.address.clone(), r.port)).ok_or("Web access is off.")?;
    // Session ids are tool ids (letters, digits, dashes): nothing to escape, but never trust it
    let id: String = session.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    let url = format!("https://{address}:{port}/?session={id}");
    let svg = qrcode::QrCode::new(url.as_bytes())
        .map_err(|e| e.to_string())?
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(160, 160)
        .quiet_zone(true)
        .build();
    Ok(SessionLink { url, svg })
}

/// Removes a paired device, or all of them (`None`): its open page stops within seconds.
#[tauri::command]
pub fn web_unpair(id: Option<String>, app: AppHandle) -> Result<(), String> {
    devices::remove(id.as_deref())?;
    removed();
    changed(&app);
    Ok(())
}

#[tauri::command]
pub fn web_rename_device(id: String, name: String, app: AppHandle) -> Result<(), String> {
    devices::rename(&id, &name)?;
    changed(&app);
    Ok(())
}
