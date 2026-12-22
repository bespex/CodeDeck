//! The two ports of web access: HTTPS for the page and its API, plain HTTP beside it only for what a
//! device needs before it trusts CodeDeck (the authority to install, the first step of pairing).
//!
//! Every request must come from a private address and name this computer as its host (no other site
//! can reach in by pointing a name at it); everything but pairing needs a paired device's cookie, and
//! what changes something must come from CodeDeck's own page (`Origin`).

use std::convert::Infallible;
use std::net::{IpAddr, SocketAddr};
use std::pin::Pin;
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::Duration;

use bytes::Bytes;
use http_body_util::{BodyExt, Full, combinators::BoxBody};
use hyper::body::{Frame, Incoming};
use hyper::header::{self, HeaderValue};
use hyper::service::service_fn;
use hyper::{Method, Request, Response, StatusCode};
use hyper_util::rt::TokioIo;
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};
use tokio::net::TcpListener;
use tokio::sync::{broadcast, mpsc, watch};
use tokio_rustls::TlsAcceptor;
use tokio_rustls::rustls;

use super::{devices, pages};

type Body = BoxBody<Bytes, Infallible>;

/// What every request handler knows.
pub struct Ctx {
    pub app: AppHandle,
    /// Host names a request may give: this computer's addresses and `.local` name
    pub hosts: Vec<String>,
    pub port: u16,
    /// The address devices are sent to
    pub address: String,
    pub bus: broadcast::Sender<String>,
    pub stop: watch::Receiver<bool>,
}

/// Binds both ports, the HTTPS one at `port` or the next free pair after it; the port it got.
pub async fn bind(port: u16) -> Result<(TcpListener, TcpListener, u16), String> {
    let mut last = String::new();
    for p in (port..port.saturating_add(20)).step_by(2) {
        match (TcpListener::bind(("0.0.0.0", p)).await, TcpListener::bind(("0.0.0.0", p + 1)).await) {
            (Ok(tls), Ok(plain)) => return Ok((tls, plain, p)),
            (Err(e), _) | (_, Err(e)) => last = e.to_string(),
        }
    }
    Err(format!("No free port from {port} on: {last}"))
}

/// Serves both ports until `stop` turns true.
pub async fn serve(tls: TcpListener, plain: TcpListener, cert: super::certs::ServerCert, ctx: Arc<Ctx>) -> Result<(), String> {
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let mut config = rustls::ServerConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .map_err(|e| e.to_string())?
        .with_no_client_auth()
        .with_single_cert(vec![cert.cert.into()], rustls::pki_types::PrivateKeyDer::Pkcs8(cert.key.into()))
        .map_err(|e| e.to_string())?;
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    let acceptor = TlsAcceptor::from(Arc::new(config));
    let plain_ctx = ctx.clone();
    tokio::spawn(accept(plain, plain_ctx, None));
    accept(tls, ctx, Some(acceptor)).await;
    Ok(())
}

async fn accept(listener: TcpListener, ctx: Arc<Ctx>, tls: Option<TlsAcceptor>) {
    let mut stop = ctx.stop.clone();
    loop {
        let (stream, peer) = tokio::select! {
            got = listener.accept() => match got { Ok(got) => got, Err(_) => continue },
            _ = stop.changed() => return,
        };
        if !private(peer.ip()) {
            continue;
        }
        let (ctx, tls) = (ctx.clone(), tls.clone());
        tokio::spawn(async move {
            let service = {
                let ctx = ctx.clone();
                let secure = tls.is_some();
                service_fn(move |req| {
                    let ctx = ctx.clone();
                    async move { Ok::<_, Infallible>(handle(req, peer, secure, &ctx).await) }
                })
            };
            let builder = hyper::server::conn::http1::Builder::new();
            match tls {
                Some(tls) => {
                    // The handshake happens here, in the connection's own task: a client that opens a
                    // connection and stays silent holds up nobody else (probe, docs/WEBZUGRIFF.md 3.1)
                    let Ok(Ok(stream)) = tokio::time::timeout(Duration::from_secs(10), tls.accept(stream)).await else { return };
                    let _ = builder.serve_connection(TokioIo::new(stream), service).await;
                }
                None => {
                    let _ = builder.serve_connection(TokioIo::new(stream), service).await;
                }
            }
        });
    }
}

/// Addresses of the local network (and this computer): the only ones answered.
pub fn private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => v4.is_private() || v4.is_loopback() || v4.is_link_local(),
        IpAddr::V6(v6) => {
            if let Some(v4) = v6.to_ipv4_mapped() {
                return private(IpAddr::V4(v4));
            }
            let first = v6.segments()[0];
            v6.is_loopback() || (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80
        }
    }
}

async fn handle(req: Request<Incoming>, peer: SocketAddr, secure: bool, ctx: &Ctx) -> Response<Body> {
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or_default();
    if !host_allowed(host, &ctx.hosts) {
        return text(StatusCode::MISDIRECTED_REQUEST, "Unknown host");
    }
    let path = req.uri().path().to_string();
    let query = req.uri().query().unwrap_or_default().to_string();
    if !secure {
        return match path.as_str() {
            "/codedeck-ca.crt" => match super::certs::authority_pem() {
                Ok(pem) => respond(StatusCode::OK, "application/x-x509-ca-cert", pem.into_bytes()),
                Err(e) => text(StatusCode::INTERNAL_SERVER_ERROR, &e),
            },
            _ => html(pages::install(&ctx.address, ctx.port, param(&query, "code").as_deref())),
        };
    }
    let now = crate::now_ms();
    let given = cookie(&req);
    let device = given.as_deref().and_then(|c| devices::check(c, now));
    let changes = req.method() == Method::POST;
    if changes && !same_origin(&req, host) {
        return text(StatusCode::FORBIDDEN, "Not from CodeDeck's page");
    }
    if req.method() == Method::GET && let Some(rest) = path.strip_prefix("/f/") {
        // A project's file: the grant in the address is the key, a draft's frame has no cookie
        return file(&decode(rest, false), now);
    }
    if req.method() == Method::GET && INSTALL.contains(&path.as_str()) {
        // What makes the page an app: browsers fetch the manifest without the cookie
        return asset(ctx, &path);
    }
    if req.method() == Method::GET && path.starts_with("/assets/") {
        // The page's scripts and styles: nothing in them is secret, a page before pairing may need them
        return asset(ctx, &path);
    }
    match (req.method().clone(), path.as_str(), device) {
        (Method::GET, "/pair", _) => html(pages::pair(param(&query, "code").as_deref())),
        (Method::POST, "/api/pair", _) => {
            let Some(body) = json_body(req).await else { return text(StatusCode::BAD_REQUEST, "Bad request") };
            match devices::pair(body["code"].as_str().unwrap_or_default(), body["name"].as_str().unwrap_or_default(), now) {
                Ok((cookie, device)) => {
                    super::changed(&ctx.app);
                    eprintln!("codedeck: web access: paired {} from {}", device.name, peer.ip());
                    let mut res = json_response(json!({ "ok": true }));
                    set_cookie(&mut res, &cookie);
                    res
                }
                Err(e) => json_status(StatusCode::FORBIDDEN, json!({ "error": e })),
            }
        }
        (_, _, None) => {
            if path == "/" {
                eprintln!("codedeck: web access: page asked {} from {}", if given.is_some() { "with an unknown device" } else { "without a device" }, peer.ip());
            }
            if path.starts_with("/api/") {
                text(StatusCode::UNAUTHORIZED, "Not paired")
            } else {
                html(pages::not_paired())
            }
        }
        (Method::GET, "/", Some(_)) => {
            // Written anew each time the page opens: it stays a year from the last use, and a cookie
            // from before T139 (SameSite=Strict) becomes one the installed app gets
            let mut res = page(ctx);
            if let Some(given) = &given {
                set_cookie(&mut res, given);
            }
            res
        }
        (Method::GET, "/api/hello", Some(device)) => json_response(super::hello(&device.name)),
        (Method::GET, "/api/sessions", Some(_)) => json_response(super::sessions(&ctx.app)),
        (Method::GET, "/api/talk", Some(_)) => match param(&query, "session") {
            Some(session) => {
                let heard = ctx.app.state::<crate::talks::Talks>().heard(&ctx.app, &session);
                json_response(serde_json::to_value(heard).unwrap_or(Value::Null))
            }
            None => text(StatusCode::BAD_REQUEST, "Which session?"),
        },
        (Method::POST, "/api/say", Some(device)) => {
            let Some(session) = param(&query, "session") else { return text(StatusCode::BAD_REQUEST, "Which session?") };
            let Some(body) = json_body(req).await else { return text(StatusCode::BAD_REQUEST, "Bad request") };
            let Ok(said) = serde_json::from_value::<crate::harness::conversation::Said>(body) else { return text(StatusCode::BAD_REQUEST, "Not understood") };
            eprintln!("codedeck: web access: {} speaks to {session}", device.name);
            match ctx.app.state::<crate::talks::Talks>().say(&ctx.app, &session, &said) {
                Ok(()) => json_response(json!({ "ok": true })),
                Err(e) => json_status(StatusCode::CONFLICT, json!({ "error": e })),
            }
        }
        (Method::POST, "/api/restyle", Some(device)) => {
            let Some(session) = param(&query, "session") else { return text(StatusCode::BAD_REQUEST, "Which session?") };
            let Some(body) = json_body(req).await else { return text(StatusCode::BAD_REQUEST, "Bad request") };
            eprintln!("codedeck: web access: {} restyles {session}", device.name);
            match super::restyle(&ctx.app, &session, &body) {
                Ok(()) => json_response(json!({ "ok": true })),
                Err(e) => json_status(StatusCode::CONFLICT, json!({ "error": e })),
            }
        }
        (Method::POST, "/api/show", Some(_)) => {
            let Some(session) = param(&query, "session") else { return text(StatusCode::BAD_REQUEST, "Which session?") };
            match super::show(&ctx.app, &session) {
                Ok(()) => json_response(json!({ "ok": true })),
                Err(e) => json_status(StatusCode::CONFLICT, json!({ "error": e })),
            }
        }
        (Method::POST, "/api/seen", Some(_)) => {
            let Some(session) = param(&query, "session") else { return text(StatusCode::BAD_REQUEST, "Which session?") };
            super::seen(&ctx.app, &session);
            json_response(json!({ "ok": true }))
        }
        (Method::POST, "/api/stop", Some(device)) => {
            let Some(session) = param(&query, "session") else { return text(StatusCode::BAD_REQUEST, "Which session?") };
            eprintln!("codedeck: web access: {} stops {session}", device.name);
            match super::stop_session(&ctx.app, &session) {
                Ok(()) => json_response(json!({ "ok": true })),
                Err(e) => json_status(StatusCode::CONFLICT, json!({ "error": e })),
            }
        }
        (Method::POST, "/api/unpair", Some(device)) => {
            let _ = devices::remove(Some(&device.id));
            super::removed();
            super::changed(&ctx.app);
            json_response(json!({ "ok": true }))
        }
        (Method::GET, "/api/events", Some(device)) => events(ctx, device.id),
        _ => text(StatusCode::NOT_FOUND, "Not found"),
    }
}

/// The files that make the web view installable as an app (T139), from `public/`.
const INSTALL: [&str; 6] = ["/manifest.webmanifest", "/web-sw.js", "/web-icon-192.png", "/web-icon-512.png", "/web-icon-maskable.png", "/web-icon-apple.png"];

/// The cookie that names a paired device.
const COOKIE: &str = "codedeck_device";

/// Names the device in the browser for a little over a year (as long as browsers keep a cookie at
/// most). `Lax`, not `Strict`: an installed app is opened by Android like a link from another app, and
/// a strict cookie does not go with that. What changes something checks `Origin` anyway.
fn set_cookie(res: &mut Response<Body>, value: &str) {
    let line = format!("{COOKIE}={value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=34560000");
    if let Ok(v) = HeaderValue::from_str(&line) {
        res.headers_mut().insert(header::SET_COOKIE, v);
    }
}

fn cookie(req: &Request<Incoming>) -> Option<String> {
    req.headers().get_all(header::COOKIE).iter().filter_map(|v| v.to_str().ok()).flat_map(|v| v.split(';')).find_map(|pair| {
        let (name, value) = pair.trim().split_once('=')?;
        (name == COOKIE).then(|| value.to_string())
    })
}

/// The request comes from a page of this server: the browser says so in `Origin`.
fn same_origin(req: &Request<Incoming>, host: &str) -> bool {
    req.headers().get(header::ORIGIN).and_then(|o| o.to_str().ok()).is_some_and(|o| o == format!("https://{host}"))
}

fn host_allowed(host: &str, hosts: &[String]) -> bool {
    let name = match host.rsplit_once(':') {
        // An IPv6 address in brackets, or a name with a port
        Some((name, port)) if port.chars().all(|c| c.is_ascii_digit()) => name,
        _ => host,
    };
    let name = name.trim_start_matches('[').trim_end_matches(']');
    hosts.iter().any(|h| h.eq_ignore_ascii_case(name))
}

fn param(query: &str, key: &str) -> Option<String> {
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key).then(|| decode(v, true))
    })
}

/// `%xx` decoded; `+` is a space in a query, itself in a path.
fn decode(s: &str, plus_is_space: bool) -> String {
    let bytes = s.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => match u8::from_str_radix(std::str::from_utf8(&bytes[i + 1..i + 3]).unwrap_or(""), 16) {
                Ok(b) => {
                    out.push(b);
                    i += 3;
                    continue;
                }
                Err(_) => out.push(b'%'),
            },
            b'+' if plus_is_space => out.push(b' '),
            b => out.push(b),
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// A request's JSON body, at most 8 MB (a prompt may carry an image).
async fn json_body(req: Request<Incoming>) -> Option<Value> {
    let limited = http_body_util::Limited::new(req.into_body(), 8 << 20);
    let bytes = limited.collect().await.ok()?.to_bytes();
    serde_json::from_slice(&bytes).ok()
}

/// What the holders tell, as it happens (Server-Sent Events): until the device is unpaired or the
/// server stops. A comment every 20 s keeps the line open through phones' and routers' timeouts.
fn events(ctx: &Ctx, device: String) -> Response<Body> {
    let (tx, rx) = mpsc::channel::<Bytes>(64);
    let mut bus = ctx.bus.subscribe();
    let mut stop = ctx.stop.clone();
    tokio::spawn(async move {
        if tx.send(Bytes::from_static(b"retry: 3000\n\n")).await.is_err() {
            return;
        }
        let mut tick = tokio::time::interval(Duration::from_secs(20));
        let mut seen = super::REMOVED.load(std::sync::atomic::Ordering::Relaxed);
        loop {
            let line = tokio::select! {
                got = bus.recv() => match got {
                    Ok(line) => line,
                    // Too slow to keep up: start over, the page reads everything anew
                    Err(broadcast::error::RecvError::Lagged(_)) => "event: reload\ndata: {}\n\n".to_string(),
                    Err(broadcast::error::RecvError::Closed) => return,
                },
                _ = tick.tick() => {
                    if !devices::paired(&device) {
                        return;
                    }
                    ": still here\n\n".to_string()
                }
                _ = stop.changed() => return,
            };
            let now = super::REMOVED.load(std::sync::atomic::Ordering::Relaxed);
            if now != seen {
                seen = now;
                if !devices::paired(&device) {
                    return;
                }
            }
            if tx.send(Bytes::from(line)).await.is_err() {
                return;
            }
        }
    });
    let mut res = Response::new(Events(rx).boxed());
    let headers = res.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static("text/event-stream"));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

/// A body that is what the channel sends, for as long as it sends.
struct Events(mpsc::Receiver<Bytes>);

impl hyper::body::Body for Events {
    type Data = Bytes;
    type Error = Infallible;

    fn poll_frame(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<Option<Result<Frame<Bytes>, Infallible>>> {
        self.0.poll_recv(cx).map(|got| got.map(|bytes| Ok(Frame::data(bytes))))
    }
}

fn respond(status: StatusCode, kind: &'static str, body: Vec<u8>) -> Response<Body> {
    let mut res = Response::new(Full::new(Bytes::from(body)).boxed());
    *res.status_mut() = status;
    let headers = res.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert("x-content-type-options", HeaderValue::from_static("nosniff"));
    headers.insert("referrer-policy", HeaderValue::from_static("no-referrer"));
    headers.insert("x-frame-options", HeaderValue::from_static("DENY"));
    res
}

fn html(page: String) -> Response<Body> {
    let mut res = respond(StatusCode::OK, "text/html; charset=utf-8", page.into_bytes());
    // Only what the page itself brings: no scripts from elsewhere, no framing
    res.headers_mut().insert(
        "content-security-policy",
        HeaderValue::from_static("default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"),
    );
    res
}

/// The web view (`web.html`, built with the windows' frontend and bundled with it).
fn page(ctx: &Ctx) -> Response<Body> {
    let Some(found) = ctx.app.asset_resolver().get("web.html".into()) else {
        return text(StatusCode::SERVICE_UNAVAILABLE, "The web view is missing from this build (npx vite build).");
    };
    let mut res = respond(StatusCode::OK, "text/html; charset=utf-8", found.bytes);
    res.headers_mut().insert(
        "content-security-policy",
        HeaderValue::from_static("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"),
    );
    res
}

/// A file of the built frontend; names carry a hash, so it may be kept for long.
fn asset(ctx: &Ctx, path: &str) -> Response<Body> {
    if path.contains("..") {
        return text(StatusCode::NOT_FOUND, "Not found");
    }
    let Some(found) = ctx.app.asset_resolver().get(path.to_string()) else { return text(StatusCode::NOT_FOUND, "Not found") };
    let kind = match path.rsplit('.').next() {
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("woff2") => "font/woff2",
        Some("webmanifest") => "application/manifest+json",
        _ => "application/octet-stream",
    };
    let mut res = respond(StatusCode::OK, kind, found.bytes);
    // Only what carries a hash in its name stays for long; the service worker and the manifest are
    // asked anew, so that a new build reaches the device
    if path.starts_with("/assets/") {
        res.headers_mut().insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=31536000, immutable"));
    }
    res
}

/// A file of a project a device was granted (files.rs). HTML and SVG come sandboxed: a draft's scripts
/// run, but as nobody, never as CodeDeck's page.
fn file(rest: &str, now: u64) -> Response<Body> {
    let path = match super::files::find(rest, now) {
        Ok(path) => path,
        Err(why) => return text(StatusCode::NOT_FOUND, why),
    };
    let Ok(bytes) = std::fs::read(&path) else { return text(StatusCode::NOT_FOUND, "Not found") };
    let kind = super::files::kind_of(&path);
    let mut res = respond(StatusCode::OK, kind, bytes);
    let headers = res.headers_mut();
    headers.remove("x-frame-options");
    headers.insert(
        "content-security-policy",
        HeaderValue::from_static("sandbox allow-scripts allow-forms allow-popups allow-modals allow-downloads; frame-ancestors 'self'"),
    );
    res
}

fn text(status: StatusCode, text: &str) -> Response<Body> {
    respond(status, "text/plain; charset=utf-8", text.as_bytes().to_vec())
}

fn json_response(value: Value) -> Response<Body> {
    json_status(StatusCode::OK, value)
}

fn json_status(status: StatusCode, value: Value) -> Response<Body> {
    respond(status, "application/json", value.to_string().into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_local_network_is_answered() {
        for ip in ["192.168.1.182", "10.0.0.5", "172.20.0.1", "127.0.0.1", "169.254.1.1", "fe80::1", "fd12::1", "::1", "::ffff:192.168.1.2"] {
            assert!(private(ip.parse().unwrap()), "{ip}");
        }
        for ip in ["8.8.8.8", "100.64.0.1", "2a00:20::1", "::ffff:8.8.8.8"] {
            assert!(!private(ip.parse().unwrap()), "{ip}");
        }
    }

    #[test]
    fn a_request_must_name_this_computer() {
        let hosts = vec!["box.local".to_string(), "192.168.1.165".to_string()];
        assert!(host_allowed("192.168.1.165:7420", &hosts));
        assert!(host_allowed("BOX.local:7420", &hosts));
        assert!(!host_allowed("evil.example:7420", &hosts));
        assert!(!host_allowed("", &hosts));
    }

    #[test]
    fn query_parameters_are_decoded() {
        assert_eq!(param("a=1&session=ab%2Dc+d", "session").as_deref(), Some("ab-c d"));
        assert_eq!(param("x=%", "x").as_deref(), Some("%"));
        assert_eq!(param("x=1", "y"), None);
    }
}
