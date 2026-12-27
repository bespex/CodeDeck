//! Sessions and handovers as the window asks for them: starting, resuming, stopping, entering a
//! session, and handing work over to one. Kept out of the command list in `lib.rs` (docs/ANALYSE.md 4.2).

use std::path::Path;

use tauri::AppHandle;

use crate::*;

/// How the message begins when a session CodeDeck started earlier has not reported yet.
const SILENT_START: &str = "A session started earlier";

/// Starts a session of a project in tmux (docs/SITZUNGEN.md B2), with the project's AI
/// configuration and Remote Control. `fresh`: a new conversation; else the latest one that did not
/// end is continued, and nothing starts while one runs already. The tmux session's name.
fn start_in(app: &AppHandle, root: &Path, fresh: bool, with: &tmux::StartWith) -> Result<Option<String>, String> {
    let bridge = windows::bridge_for(app, root);
    let (running, resume) = bridge.start_info();
    if running && !fresh {
        return Ok(None);
    }
    // Started by CodeDeck earlier and silent so far: the tool probably waits for a question, e.g.
    // whether to trust the folder. Another one would only wait beside it (user, 2026-11-18: eight)
    if !fresh {
        let ours = tmux::started_for(root);
        // One of them reported: it runs, even if its log says nothing of it yet
        if ours.iter().any(|s| bridge.knows(&s.id)) {
            return Ok(None);
        }
        if let Some(silent) = ours.first() {
            let name = &silent.name;
            return Err(format!("{SILENT_START} ({name}) has not reported yet. It probably waits for a question, e.g. whether to trust this folder: open it with  tmux attach -t {name}"));
        }
    }
    // The project's tool, not simply the first one (docs/SITZUNGEN-PRUEFUNG.md K6)
    let (tool, account) = projects::start_with(root)?;
    let (_, name, id) = tmux::start(root, tool, account.as_deref(), if fresh { None } else { resume.as_deref() }, with)?;
    started(app);
    if with.deck {
        crate::talks::follow_soon(app, id);
    }
    Ok(Some(name))
}

/// Writes a handover's file (`.scratch/handovers/<file>.md`: a request, or a result), where the user
/// sees it in the Workbench. Its project-relative path.
fn write_handover(root: &Path, file: &str, text: &str) -> Result<String, String> {
    // A plain name, inside the folder: it comes from the interface, still it names a path
    let stem: String = file.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c.to_ascii_lowercase() } else { '-' }).collect();
    let stem = stem.trim_matches('-');
    let relative = format!("{}/handovers/{}.md", scratch::DIR, if stem.is_empty() { "handover" } else { stem });
    let path = root.join(&relative);
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| format!("{}: {e}", dir.display()))?;
    }
    std::fs::write(&path, text).map_err(|e| format!("{}: {e}", path.display()))?;
    Ok(relative)
}

/// A handover as the interface asks for it (docs/ARBEITSMODI.md 3).
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HandoverRequest {
    /// `review`, `recheck`, `plan`, `checkPlan`, `build`, `accept`, `relieve`, `return`
    kind: String,
    /// The role of the session that takes it, if any
    role: Option<String>,
    /// Start it only reading (where its tool can)
    read_only: bool,
    /// What it is about, for the interface; also the new session's title
    subject: String,
    /// The title the new session gets, e.g. `Review: Config defaults`
    title: Option<String>,
    /// What the work is for, in the user's words
    purpose: Option<String>,
    /// The session whose work it is
    from: Option<String>,
    /// Its first prompt (a sentence in the user's language), `{file}` standing for the request's file
    prompt: String,
    /// The request's text, for the file
    text: String,
    /// The file's name, without folder and `.md`
    file: String,
    /// The new session runs as a report, without a window ([`harness::Capabilities::report`])
    #[serde(default)]
    report: bool,
    /// The new session is led from the deck (docs/GESPRAECH.md), where its tool can be; never a report
    #[serde(default)]
    deck: bool,
    /// Optional model override; `Some("")` means the tool's own default, `None` falls back to the account's default model
    #[serde(default)]
    model: Option<String>,
}

fn handover_of(r: &HandoverRequest, file: &str, to: &str, stage: handovers::Stage) -> handovers::Handover {
    let now = bridge::now_ms();
    handovers::Handover {
        id: Path::new(file).file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(),
        at: now,
        kind: r.kind.clone(),
        role: r.role.clone(),
        subject: r.subject.clone(),
        purpose: r.purpose.clone().map(|p| p.chars().take(200).collect()),
        from: r.from.clone(),
        to: Some(to.to_string()),
        file: file.to_string(),
        result: None,
        stage,
        returned_to: None,
        changed: now,
        report: r.report,
    }
}

/// Starts a session that takes a handover (docs/ARBEITSMODI.md 3): in the account the user chose,
/// in its role (with the role's brief after the start rules), only reading where asked and its tool
/// can, titled after the handover, at once with its first prompt, which names the request's file in
/// `.scratch/handovers/`: a long text has no room in a tmux command. The handover's id.
#[tauri::command]
pub async fn start_handover(project: String, account: String, request: HandoverRequest, app: AppHandle) -> Result<String, String> {
    if request.text.trim().is_empty() || !request.prompt.contains("{file}") {
        return Err("say what is to be done".into());
    }
    let root = Project::open(Path::new(&project))?.root;
    let harness = accounts::list().into_iter().find(|a| a.dir == account).map(|a| a.harness).ok_or("that account is not known")?;
    let tool = harness::by_id(Some(harness)).ok_or("the account belongs to an unknown tool")?;
    let capabilities = tool.capabilities();
    if !capabilities.launch {
        return Err(format!("CodeDeck cannot start sessions of {}", tool.name()));
    }
    let relative = write_handover(&root, &request.file, &request.text)?;
    let first = request.prompt.trim().replace("{file}", &relative);
    let bridge = windows::bridge_for(&app, &root);
    let id = tmux::new_id()?;
    let title = request.title.clone().unwrap_or_else(|| request.subject.clone());
    if let Some(role) = request.role.as_deref() {
        bridge.expect_role(&id, role, Some(&title));
    }
    let report = request.report && capabilities.report;
    // A report works without anyone at it: it has no conversation to lead
    let deck = request.deck && !report && capabilities.converse;
    let model = match request.model.as_deref() {
        Some(m) if m.trim().is_empty() => None,
        Some(m) => Some(m.to_string()),
        None => accounts::default_model(&account),
    };
    let with = tmux::StartWith {
        role: request.role.as_deref(),
        read_only: request.read_only && capabilities.read_only,
        prompt: Some(&first),
        id: Some(&id),
        model: model.as_deref(),
        subject: Some(&title),
        report,
        deck,
        from_terminal: false,
    };
    let (_, _, holder) = tmux::start(&root, tool, Some(&account), None, &with)?;
    if deck {
        crate::talks::follow_soon(&app, holder);
    }
    let handover = handover_of(&request, &relative, &id, handovers::Stage::Given);
    let hid = handover.id.clone();
    bridge.add_handover(&app, handover);
    started(&app);
    Ok(hid)
}

/// Gives a handover to a session that runs already: its request goes into a file, and what to paste
/// there (its first prompt, naming the file) comes back for the clipboard. CodeDeck never types into
/// a session; the handover waits until a prompt of that session names the file.
#[tauri::command]
pub async fn give_handover(project: String, session: String, request: HandoverRequest, app: AppHandle) -> Result<String, String> {
    if request.text.trim().is_empty() || !request.prompt.contains("{file}") {
        return Err("say what is to be done".into());
    }
    let root = Project::open(Path::new(&project))?.root;
    let relative = write_handover(&root, &request.file, &request.text)?;
    let bridge = windows::bridge_for(&app, &root);
    bridge.add_handover(&app, handover_of(&request, &relative, &session, handovers::Stage::Pasting));
    Ok(request.prompt.trim().replace("{file}", &relative))
}

/// Keeps a handover's result as the user edited it, next to its request (`<id>-result.md`). Its
/// project-relative path.
#[tauri::command]
pub async fn keep_handover_result(project: String, id: String, text: String, app: AppHandle) -> Result<String, String> {
    let root = Project::open(Path::new(&project))?.root;
    let relative = write_handover(&root, &format!("{id}-result"), &text)?;
    let kept = relative.clone();
    windows::bridge_for(&app, &root).change_handover(&app, &id, |h| h.result = Some(kept))?;
    Ok(relative)
}

/// The text of a handover's request, to paste it whole into the session that takes it.
#[tauri::command]
pub async fn handover_text(project: String, id: String, app: AppHandle) -> Result<String, String> {
    let root = Project::open(Path::new(&project))?.root;
    let file = windows::bridge_for(&app, &root).state_handover_file(&id).ok_or("that handover is not known (any more)")?;
    // Only a handover's own file, inside the project
    if !file.starts_with(&format!("{}/handovers/", scratch::DIR)) || file.contains("..") {
        return Err("not a handover's file".into());
    }
    std::fs::read_to_string(root.join(&file)).map_err(|e| format!("{file}: {e}"))
}

/// A handover moves on by the user's hand: its result went on to `to`, or it is let go (`dropped`).
#[tauri::command]
pub async fn handover_stage(project: String, id: String, stage: handovers::Stage, to: Option<String>, app: AppHandle) -> Result<(), String> {
    let root = Project::open(Path::new(&project))?.root;
    windows::bridge_for(&app, &root).change_handover(&app, &id, |h| {
        h.stage = stage;
        if to.is_some() {
            h.returned_to = to;
        }
    })
}

/// What a session said at the end of its latest turn, in full (a reviewer's findings).
#[tauri::command]
pub async fn session_report(project: String, session: String, app: AppHandle) -> Option<String> {
    windows::known_bridge(&app, Path::new(&project))?.full_report(&session)
}

/// What a session was asked since `since` (Unix milliseconds), word for word from its log, oldest
/// first: the task its reviewer checks the work against.
#[tauri::command]
pub async fn session_prompts(project: String, session: String, since: u64, app: AppHandle) -> Vec<String> {
    windows::known_bridge(&app, Path::new(&project)).map(|b| b.prompts_of(&session, since)).unwrap_or_default()
}

/// The conversation of a session that is, or was, led from CodeDeck (docs/GESPRAECH.md): everything
/// told so far. What comes after it arrives as the event `talk_told`.
#[tauri::command]
pub async fn talk_heard(session: String, app: AppHandle, window: tauri::WebviewWindow) -> crate::talks::Heard {
    let talks = app.state::<crate::talks::Talks>();
    // Before it is read: what is said in between is told rather than missed
    talks.read_by(&session, window.label());
    talks.heard(&app, &session)
}

/// Says something to a session led from CodeDeck: a prompt, the answer to what it asked, stop.
#[tauri::command]
pub async fn talk_say(session: String, said: crate::harness::conversation::Said, app: AppHandle) -> Result<(), String> {
    app.state::<crate::talks::Talks>().say(&app, &session, &said)
}

/// How big the kept conversation of a session is (bytes), for "Clean up…"; `None`: none kept.
#[tauri::command]
pub async fn talk_log_size(session: String) -> Option<u64> {
    crate::talk::log_size(&session)
}

/// Deletes the kept conversation of a session no longer held ("Clean up…" under "Whole session").
#[tauri::command]
pub async fn talk_forget(session: String) -> Result<(), String> {
    crate::talk::forget(&session)
}

/// Tells every window that a session was started in tmux: its "Starting…" row shows at once, not
/// at the next look at tmux.
fn started(app: &AppHandle) {
    let _ = app.emit("sessions_started", ());
}

/// Starts a session in one project: `fresh` a new conversation, else the last one continues.
/// `None` when one runs there already (and `fresh` is false). A new one may get its first prompt and
/// start only reading (the start field of the session column, U13.0).
/// `deck`: led from the Conversation tab instead of a terminal (docs/GESPRAECH.md, unofficial).
#[tauri::command]
pub async fn start_session(project: String, fresh: bool, prompt: Option<String>, read_only: Option<bool>, deck: Option<bool>, model: Option<String>, app: AppHandle) -> Result<Option<String>, String> {
    let root = Project::open(Path::new(&project))?.root;
    let prompt = prompt.filter(|p| fresh && !p.trim().is_empty());
    // `None`: caller did not choose a model -> fall back to the account's configured default model.
    // `Some("")`: caller explicitly chose the tool's own default -> pass no `--model` flag.
    let model = if !fresh {
        None
    } else {
        match model {
            Some(m) if m.trim().is_empty() => None,
            Some(m) => Some(m),
            None => projects::start_with(&root).ok().and_then(|(_, acc)| acc.as_deref().and_then(accounts::default_model)),
        }
    };
    let with = tmux::StartWith { prompt: prompt.as_deref(), read_only: fresh && read_only.unwrap_or(false), deck: fresh && deck.unwrap_or(false), model: model.as_deref(), ..Default::default() };
    start_in(&app, &root, fresh, &with)
}

/// Continues one conversation of a project in tmux, the one the user picked (not, as
/// [`start_session`] does, the latest): in its own tool and account, else the project's.
#[tauri::command]
pub async fn resume_session(project: String, session: String, app: AppHandle) -> Result<String, String> {
    let root = Project::open(Path::new(&project))?.root;
    let bridge = windows::bridge_for(&app, &root);
    if !bridge.ways_of(&session).unwrap_or_default().actions.contains(&doors::Action::Continue) {
        return Err("this session cannot be continued from here".into());
    }
    // Already being continued: a second process of the same conversation would only get in the
    // way. Most likely the first waits for an answer before it reports, so show it instead
    let holder_id = crate::talk::resolve(&session);
    if let Some(running) = tmux::started_for(&root).into_iter().find(|s| s.id == session || s.id == holder_id) {
        let place = harness::Place { tmux: Some(harness::Tmux { pane: String::new(), session: Some(running.name.clone()) }), ..Default::default() };
        doors::terminal(&place, None)?;
        return Ok(running.name);
    }
    // One the tool keeps in the background goes on there: joining it brings it back
    if let Some((tool, account, Some(place))) = bridge.session_place(&session).filter(|(_, _, p)| p.as_ref().is_some_and(|p| p.background.is_some())) {
        let job = place.background.clone().unwrap_or_default();
        let attach = harness::by_id(Some(tool)).and_then(|t| Some(t.background()?.attach(&job, account.as_deref())));
        doors::terminal(&place, attach)?;
        return Ok(job);
    }
    let (tool, account) = bridge.resume_info(&session)?;
    let tool = harness::by_id(Some(tool)).ok_or("unknown tool")?;
    let account = account_to_go_on(&root, account);
    let with = go_on_as(tool, &session, None);
    let (_, name, id) = tmux::start(&root, tool, account.as_deref(), Some(&session), &with)?;
    started(&app);
    if with.deck {
        crate::talks::follow_soon(&app, id);
    }
    Ok(name)
}

/// How a conversation goes on: where `deck` says, else where it last ran (and in the deck only
/// where its tool can be led from there).
fn go_on_as<'a>(tool: &dyn harness::Harness, session: &str, deck: Option<bool>) -> tmux::StartWith<'a> {
    tmux::StartWith { deck: tool.capabilities().converse && deck.unwrap_or_else(|| crate::talk::in_deck_last(session)), ..Default::default() }
}

/// Waits for a stopped tmux session and any deck holder of `session` to exit, so a restart or move
/// does not race the old holder's socket.
async fn wait_stopped(session: &str, tmux_name: &str) {
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(4);
    while std::time::Instant::now() < deadline {
        let tmux_alive = std::process::Command::new("tmux")
            .args(["has-session", "-t", &format!("={tmux_name}")])
            .output()
            .is_ok_and(|o| o.status.success());
        if !tmux_alive && !crate::talk::holds(session) {
            return;
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
}

/// Ends the process of a session that is to go on elsewhere; its conversation is kept by the tool. `Ok` only
/// once nothing of it runs any more: two processes would write to the same conversation.
async fn end_to_move(root: &Path, session: &str, place: Option<&harness::Place>) -> Result<(), String> {
    let runs = || place.and_then(crate::place::alive) == Some(true);
    let name = place.and_then(|p| p.tmux.as_ref()?.session.clone()).filter(|name| tmux::started_for(root).iter().any(|s| s.name == *name));
    match name {
        Some(name) => {
            tmux::stop(&name)?;
            wait_stopped(session, &name).await;
        }
        None if runs() => return Err("CodeDeck did not start this session: end it where it runs".into()),
        None => return Ok(()),
    }
    // The tool may take a moment longer than its tmux session, to write what it has
    for _ in 0..100 {
        if !runs() && !crate::talk::holds(session) {
            return Ok(());
        }
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    Err("the session was ended but its process has not gone yet: continue it in a moment".into())
}

/// Moves a session to the other place (user, 2026-12-18): led from the deck or in its terminal. A
/// running one CodeDeck started is ended and its conversation continued there, an ended one is
/// continued there. Not while it works, like ending it.
#[tauri::command]
pub async fn move_session(project: String, session: String, deck: bool, app: AppHandle) -> Result<String, String> {
    let root = Project::open(Path::new(&project))?.root;
    let bridge = windows::bridge_for(&app, &root);
    let wanted = if deck { doors::Action::ToDeck } else { doors::Action::ToTerminal };
    if !bridge.ways_of(&session).unwrap_or_default().actions.contains(&wanted) {
        return Err(if deck { "this session cannot go on in the deck from here" } else { "this session cannot go on in a terminal from here" }.into());
    }
    // Not `resume_info`: that one refuses a session that still runs, which is what is moved here
    let (tool, account, place) = bridge.session_place(&session).ok_or("this session is not known (any more)")?;
    let tool = harness::by_id(Some(tool)).ok_or("unknown tool")?;
    end_to_move(&root, &session, place.as_ref()).await?;
    let account = account_to_go_on(&root, account);
    // Into the deck after its terminal: the conversation there says that what ran before is not shown
    let from_terminal = deck && !crate::talk::in_deck_last(&session);
    let with = tmux::StartWith { from_terminal, ..go_on_as(tool, &session, Some(deck)) };
    let (_, name, id) = tmux::start(&root, tool, account.as_deref(), Some(&session), &with)?;
    started(&app);
    if with.deck {
        crate::talks::follow_soon(&app, id);
    }
    Ok(name)
}

/// The account a conversation goes on in: its own, where the tool keeps it; the project's only when
/// the session's is not known. Continuing and restarting chose the other way round before, and a
/// restart in a project with another account began a conversation the tool did not have.
fn account_to_go_on(root: &Path, own: Option<String>) -> Option<String> {
    own.or_else(|| projects::list().into_iter().find(|p| p.path == root).and_then(|p| p.account))
}

/// Stops a session CodeDeck started in tmux; its conversation is kept. With `restart`, the same
/// conversation starts again in a fresh process (B6). A session in a tmux session the user made is
/// refused by [`tmux::stop`]: ending it would end the user's other work there.
#[tauri::command]
pub async fn stop_session(project: String, session: String, restart: bool, app: AppHandle) -> Result<(), String> {
    let root = Project::open(Path::new(&project))?.root;
    let bridge = windows::bridge_for(&app, &root);
    let (harness_id, account, place) = bridge.session_place(&session).ok_or("this session is not known (any more)")?;
    // Only what the interface offers: sessions CodeDeck started, not while they work
    let actions = bridge.ways_of(&session).unwrap_or_default().actions;
    if !actions.contains(if restart { &doors::Action::Restart } else { &doors::Action::Stop }) {
        return Err("CodeDeck did not start this session: end it where it runs".into());
    }
    let name = place
        .and_then(|p| p.tmux)
        .and_then(|t| t.session)
        .ok_or("it does not run in tmux: end it where it runs")?;
    tmux::stop(&name)?;
    if restart {
        wait_stopped(&session, &name).await;
        let tool = harness::by_id(Some(harness_id)).ok_or("unknown tool")?;
        let account = account_to_go_on(&root, account);
        let with = go_on_as(tool, &session, None);
        let (_, _, id) = tmux::start(&root, tool, account.as_deref(), Some(&session), &with)?;
        started(&app);
        if with.deck {
            crate::talks::follow_soon(&app, id);
        }
    }
    Ok(())
}

/// A session CodeDeck started in tmux that has not reported yet: it may wait for a question (e.g.
/// whether to trust the folder), and without a report it would not be seen at all.
#[derive(serde::Serialize)]
pub struct Pending {
    /// The tmux session's name
    name: String,
    /// The id of the session it will become
    id: String,
    /// When it was started, Unix milliseconds: at first it is starting, later it probably waits
    since: u64,
    /// The command it was started with, if CodeDeck kept it
    command: Option<String>,
    /// It can be opened in a terminal here (a terminal program was found)
    door: bool,
    /// Its tool started and waits for the first prompt, before which it reports nothing
    ready: bool,
    /// Started led from the deck: nothing to answer in its terminal, its conversation shows in the deck
    deck: bool,
    /// The role it was started in and the title CodeDeck gave it, for a handover: its card says
    /// what it is for from the start
    role: Option<String>,
    subject: Option<String>,
}

/// The sessions started in tmux for a project that nothing was heard of yet.
// Async: asked every few seconds, and tmux and /proc must not hold up the window
#[tauri::command]
pub async fn pending_sessions(project: String, app: AppHandle) -> Vec<Pending> {
    let root = Path::new(&project);
    let Some(bridge) = windows::known_bridge(&app, root) else { return Vec::new() };
    tmux::started_for(root)
        .into_iter()
        // Not `knows`: a continued conversation keeps its id, and its new process may wait for an
        // answer (trust the folder?) while the card still shows the ended one
        .filter(|s| !bridge.heard_since(&s.id, s.since))
        .map(|s| {
            let tool = harness::all().iter().find(|h| h.id() == s.harness);
            let ready = tool.and_then(|h| h.launcher()).is_some_and(|l| l.waits_for_prompt(&s.title));
            let deck = crate::talk::holds(&s.id) || crate::talk::in_deck_last(&s.id);
            Pending { command: tmux::command_of(&s.name), name: s.name, id: s.id, since: s.since, door: platform::get().terminal.is_some(), ready, deck, role: s.role, subject: s.subject }
        })
        .collect()
}

/// Opens such a session in a terminal (to see its question and answer it), or ends it.
#[tauri::command]
pub async fn pending_session(project: String, name: String, end: bool) -> Result<(), String> {
    // Only what CodeDeck started for this project: never an arbitrary tmux session
    if !tmux::started_for(Path::new(&project)).iter().any(|s| s.name == name) {
        return Err("that session is not one CodeDeck started here (any more)".into());
    }
    if end {
        return tmux::stop(&name);
    }
    doors::terminal(&harness::Place { tmux: Some(harness::Tmux { pane: String::new(), session: Some(name) }), ..Default::default() }, None)
}

/// How a session CodeDeck started in tmux was started, and how it is ended (nothing happens out of
/// sight, docs/SITZUNGEN.md A3). `None` for a session CodeDeck did not start.
#[derive(serde::Serialize)]
pub struct Commands {
    /// `None` when CodeDeck started it before it kept the command
    start: Option<String>,
    /// The tool's part of it, to be read at a glance
    tool: Option<String>,
    stop: String,
}

#[tauri::command]
pub async fn session_commands(project: String, name: String) -> Option<Commands> {
    // Only what CodeDeck started for this project: never an arbitrary tmux session
    if !tmux::started_for(Path::new(&project)).iter().any(|s| s.name == name) {
        return None;
    }
    Some(Commands { start: tmux::command_of(&name), tool: tmux::tool_command_of(&name), stop: tmux::stop_command(&name) })
}

/// Goes into a session of a project: `door` is "desktop" (the tool's desktop app) or "terminal".
// Async, so not on the main thread: it may read the session's log first and starts programs
#[tauri::command]
pub async fn open_session(project: String, session: String, door: String, app: AppHandle) -> Result<(), String> {
    enter_session(&app, Path::new(&project), &session, &door)
}

/// Goes into a session, from the list or from a click on its notification: see [`open_session`].
pub fn enter_session(app: &AppHandle, project: &Path, session: &str, door: &str) -> Result<(), String> {
    let bridge = windows::known_bridge(app, project).ok_or("this project is not one CodeDeck hears")?;
    // Going into it is looking at it: a finished turn waits no longer
    bridge.seen(app, session);
    // A fresh session has not told its link yet: its log may have it already
    if door != "terminal" {
        bridge.discover_remote(app, session);
    }
    let (harness, account, place) = bridge.session_place(session).ok_or("this session is not known (any more)")?;
    let place = place.ok_or("this session has not said where it runs yet")?;
    // The same decision the interface shows (docs/SITZUNGEN-PRUEFUNG.md K2); `auto` (a double
    // click) takes the first: the desktop app where the session is reachable there, else its terminal
    let ways = bridge.ways_of(session).unwrap_or_default();
    let chosen = match door {
        "auto" => ways.doors.first().copied(),
        "terminal" => ways.doors.iter().copied().find(|d| d.is_terminal()),
        "desktop" => ways.doors.iter().copied().find(|d| *d == doors::Door::Desktop),
        "browser" => ways.doors.iter().copied().find(|d| *d == doors::Door::Browser),
        _ => return Err(format!("{door}: no such way in")),
    };
    let Some(chosen) = chosen else {
        return Err(match (door, ways.no_door) {
            ("desktop", _) => "not reachable from the desktop app: Remote Control is off or not connected",
            ("browser", _) => "not reachable in the browser: Remote Control is off or not connected",
            (_, Some(doors::NoDoor::NoTerminal)) => "no terminal program was found on this computer",
            (_, Some(doors::NoDoor::OwnTerminal)) => "its terminal window cannot be brought to the front on this desktop",
            _ => "there is no way into this session from here",
        }
        .into());
    };
    if chosen == doors::Door::Deck {
        // The window that shows the project opens its Conversation tab itself; from elsewhere there is nothing to open
        return Err("this session is led in CodeDeck: choose it in the Conversation tab of its project window".into());
    }
    if chosen == doors::Door::Browser {
        use tauri_plugin_opener::OpenerExt;
        let remote = place.remote.filter(|r| r.starts_with("https://")).ok_or("not reachable in the browser: Remote Control is off or not connected")?;
        return app.opener().open_url(remote, None::<&str>).map_err(|e| e.to_string());
    }
    match if chosen.is_terminal() { "terminal" } else { "desktop" } {
        "terminal" => {
            // A session in the background is opened by its tool, in its account
            let attach = place.background.as_deref().and_then(|job| Some(harness::by_id(Some(harness))?.background()?.attach(job, account.as_deref())));
            doors::terminal(&place, attach)
        }
        "desktop" => {
            let remote = place.remote.as_deref().ok_or("not reachable from the desktop app: Remote Control is off or not connected")?;
            let tool = harness::by_id(Some(harness)).ok_or("unknown tool")?;
            // The app's data folder for the session's account, as set under Settings → Accounts
            let profile = account.as_deref().and_then(accounts::desktop_profile);
            let command = tool.desktop().and_then(|d| d.command(remote, profile.as_deref())).ok_or("this tool has no desktop app to open it in")?;
            let mut start = std::process::Command::new(&command[0]);
            start.args(&command[1..]);
            apps::detach(start)
        }
        _ => Err(format!("{door}: no such way in")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A running session was refused before it was ended (user, 2026-12-25): moving never worked while it ran.
    #[test]
    fn a_running_session_is_ended_to_be_moved_and_one_of_the_users_is_left_alone() {
        if crate::platform::need_tmux().is_err() {
            return;
        }
        let tmux = |args: &[&str]| {
            let out = std::process::Command::new("tmux").args(args).output().unwrap();
            assert!(out.status.success(), "{}", String::from_utf8_lossy(&out.stderr));
            String::from_utf8_lossy(&out.stdout).trim().to_string()
        };
        let root = std::env::temp_dir().join(format!("codedeck-move-{}", std::process::id()));
        let place_of = |name: &str| {
            let pid: u32 = tmux(&["list-panes", "-t", &format!("={name}:"), "-F", "#{pane_pid}"]).parse().unwrap();
            let stat = std::fs::read_to_string(format!("/proc/{pid}/stat")).unwrap();
            // The start time is field 22, the 20th after the command's name
            let since = stat[stat.rfind(')').unwrap() + 1..].split_whitespace().nth(19).unwrap().parse().unwrap();
            harness::Place { pid: Some(pid), since: Some(since), tmux: Some(harness::Tmux { pane: String::new(), session: Some(name.into()) }), ..Default::default() }
        };
        let run = |place: &harness::Place| tauri::async_runtime::block_on(end_to_move(&root, "moved", Some(place)));

        let (ours, theirs) = (format!("codedeck-test-ours-{}", std::process::id()), format!("codedeck-test-theirs-{}", std::process::id()));
        for name in [&ours, &theirs] {
            tmux(&["new-session", "-d", "-s", name, "-e", "CODEDECK_SESSION=moved", "--", "sleep", "60"]);
        }
        tmux(&["set-option", "-t", &format!("={ours}:"), "@codedeck", "moved"]);
        tmux(&["set-option", "-t", &format!("={ours}:"), "@codedeck-project", &root.display().to_string()]);
        let (a, b) = (place_of(&ours), place_of(&theirs));
        assert_eq!((crate::place::alive(&a), crate::place::alive(&b)), (Some(true), Some(true)));

        let (moved, refused) = (run(&a), run(&b));
        let left = crate::place::alive(&b);
        tmux(&["kill-session", "-t", &format!("={theirs}")]);
        assert_eq!((moved, crate::place::alive(&a)), (Ok(()), Some(false)));
        assert!(refused.is_err());
        assert_eq!(left, Some(true));
        // One that ended already goes on without more ado
        assert_eq!(run(&a), Ok(()));
    }
}
