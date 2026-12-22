//! Shared Agent Client Protocol (ACP) adapter helpers for leading a session over JSON-RPC 2.0 on
//! stdio (docs/GESPRAECH.md). Used by Antigravity CLI (`agy acp`) and ready for any other ACP
//! harness (Gemini CLI, OpenCode, …).
//!
//! Handshake sequence:
//! 1. `greeting()` sends `initialize` (`id = 1`).
//! 2. On `initialize` response, `read()` sends `session/new` (or `session/load` when resuming).
//! 3. On `session/new` / `session/load` response, `read()` emits `Told::Bound` + `Told::Facts`,
//!    applies any initial `--read-only` / `--model` preference, and sets `Out::ready = true`.

use serde_json::{Value, json};

use super::Context;
use super::conversation::{Ask, Choice, Command, ModeKind, Offer, OfferKind, Opt, Out, Question, Reply, Said, StepKind, Told};
use super::Launch;

/// How much of a step's output is passed on: the windows show its beginning, not a build log.
const OUTPUT_KEPT: usize = 8000;

/// Allocates the next JSON-RPC request id in `memory`.
fn next_id(memory: &mut Value) -> u64 {
    if !memory.is_object() {
        *memory = json!({});
    }
    let id = memory["next_id"].as_u64().unwrap_or(2);
    memory["next_id"] = json!(id + 1);
    id
}

/// Starts the ACP handshake (`initialize`) and remembers launch parameters needed for
/// `session/new` or `session/load` once `initialize` returns.
pub fn greeting(launch: &Launch, memory: &mut Value) -> Vec<String> {
    let cwd = std::env::current_dir().map(|p| p.display().to_string()).unwrap_or_else(|_| ".".into());
    *memory = json!({
        "next_id": 2,
        "init_id": 1,
        "resume": launch.resume,
        "resume_id": launch.own_id.unwrap_or(launch.id),
        "read_only": launch.read_only,
        "initial_model": launch.model,
        "cwd": cwd,
    });
    vec![
        json!({
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": 1,
                "clientCapabilities": {},
                "clientInfo": { "name": "CodeDeck", "version": env!("CARGO_PKG_VERSION") }
            }
        })
        .to_string(),
    ]
}

/// Translates one JSON-RPC line from an ACP agent into neutral [`Told`] messages and/or follow-up
/// protocol lines (`Out::send`).
pub fn read(line: &str, memory: &mut Value) -> Out {
    let Ok(m) = serde_json::from_str::<Value>(line) else { return Out::default() };
    if !memory.is_object() {
        *memory = json!({});
    }

    // 1. JSON-RPC response to a request we sent
    if m.get("id").is_some() && m.get("method").is_none() {
        return handle_response(&m, memory);
    }

    // 2. Server -> Client JSON-RPC request (expects a response with the same `id`)
    if m.get("id").is_some() && m.get("method").is_some() {
        return handle_request(&m, memory);
    }

    // 3. Server -> Client notification
    if m["method"] == "session/update" {
        return handle_update(&m["params"]["update"], memory);
    }

    Out::default()
}

/// Translates a neutral [`Said`] command from CodeDeck into ACP JSON-RPC lines.
pub fn write(said: &Said, memory: &mut Value) -> Out {
    let Some(sid) = memory["session_id"].as_str().map(String::from) else {
        return Out::default();
    };
    match said {
        Said::Prompt { text, images } | Said::Interject { text, images } => {
            let is_interject = matches!(said, Said::Interject { .. });
            if !is_interject {
                memory["stopping"] = json!(false);
                memory["writing"] = json!("");
            } else if let Some(prev) = memory["prompt_id"].as_u64() {
                // `agy acp` closes the superseded `session/prompt` RPC immediately while the running
                // turn continues under the new prompt id; remember it so its response does not end the turn.
                let mut sup = memory["superseded_prompts"].as_array().cloned().unwrap_or_default();
                sup.push(json!(prev));
                memory["superseded_prompts"] = json!(sup);
            }
            let id = next_id(memory);
            memory["prompt_id"] = json!(id);
            let mut prompt: Vec<Value> = images.iter().map(|i| json!({ "type": "image", "mimeType": i.media, "data": i.data })).collect();
            prompt.push(json!({ "type": "text", "text": text }));
            Out::send(vec![
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "method": "session/prompt",
                    "params": { "sessionId": sid, "prompt": prompt }
                })
                .to_string(),
            ])
        }
        Said::Answer { request, reply } => {
            let asked = memory["requests"][request.as_str()].clone();
            if asked.is_null() {
                return Out::default();
            }
            if let Some(reqs) = memory["requests"].as_object_mut() {
                reqs.remove(request.as_str());
            }
            // Structured `ask_question` turned into a deck Request: answer by sending a follow-up prompt,
            // or close the turn as stopped if the user declined to answer.
            if asked["kind"] == "question" {
                return match reply {
                    Reply::Chosen { answers } => {
                        let qs = asked["questions"].as_array().cloned().unwrap_or_default();
                        let reply_text = format_answers(&qs, answers);
                        if reply_text.is_empty() {
                            return Out::told(vec![Told::TurnDone { ok: true, stopped: true, error: None, at: None }]);
                        }
                        write(&Said::Prompt { text: reply_text, images: Vec::new() }, memory)
                    }
                    Reply::Deny { .. } => Out::told(vec![Told::TurnDone { ok: true, stopped: true, error: None, at: None }]),
                    Reply::Allow { .. } => write(&Said::Prompt { text: "Yes".into(), images: Vec::new() }, memory),
                };
            }
            let rpc_id = asked["rpc_id"].clone();
            let options = asked["options"].as_array().cloned().unwrap_or_default();
            let outcome = match reply {
                Reply::Allow { offer: Some(opt_id) } => json!({ "outcome": "selected", "optionId": opt_id }),
                Reply::Allow { offer: None } => pick_option(&options, &["allow_once", "allow_always"])
                    .map(|id| json!({ "outcome": "selected", "optionId": id }))
                    .unwrap_or_else(|| json!({ "outcome": "cancelled" })),
                Reply::Deny { .. } => pick_option(&options, &["reject_once", "reject_always"])
                    .map(|id| json!({ "outcome": "selected", "optionId": id }))
                    .unwrap_or_else(|| json!({ "outcome": "cancelled" })),
                Reply::Chosen { .. } => json!({ "outcome": "cancelled" }),
            };
            Out::send(vec![json!({ "jsonrpc": "2.0", "id": rpc_id, "result": { "outcome": outcome } }).to_string()])
        }
        Said::Stop => {
            // If waiting on a deferred `ask_question` (no active RPC prompt), close the turn directly
            if memory["prompt_id"].is_null()
                && memory["requests"].as_object().is_some_and(|r| r.values().any(|v| v["kind"] == "question"))
            {
                if let Some(obj) = memory.as_object_mut() {
                    obj.remove("requests");
                    obj.remove("pending_question");
                }
                return Out::told(vec![Told::TurnDone { ok: true, stopped: true, error: None, at: None }]);
            }
            memory["stopping"] = json!(true);
            Out::send(vec![json!({ "jsonrpc": "2.0", "method": "session/cancel", "params": { "sessionId": sid } }).to_string()])
        }
        Said::Model { model } => {
            let id = next_id(memory);
            memory["models_asked"][id.to_string()] = json!(model);
            Out::send(vec![
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "method": "session/set_model",
                    "params": { "sessionId": sid, "modelId": model }
                })
                .to_string(),
            ])
        }
        Said::Mode { mode } => {
            let id = next_id(memory);
            memory["modes_asked"][id.to_string()] = json!(mode);
            Out::send(vec![
                json!({
                    "jsonrpc": "2.0",
                    "id": id,
                    "method": "session/set_mode",
                    "params": { "sessionId": sid, "modeId": mode }
                })
                .to_string(),
            ])
        }
        Said::Unqueue { .. } => Out::default(),
    }
}

fn handle_response(m: &Value, memory: &mut Value) -> Out {
    let id = &m["id"];

    // Response to `initialize` -> open or resume the session
    if *id == memory["init_id"] {
        if let Some(err) = m.get("error") {
            return Out::told(vec![Told::Trouble { text: format!("ACP initialize failed: {}", error_text(err)) }]);
        }
        if !m["result"]["protocolVersion"].is_number() {
            return Out::told(vec![Told::Trouble { text: "The tool did not answer ACP initialize as expected.".into() }]);
        }
        let open_id = next_id(memory);
        memory["open_id"] = json!(open_id);
        let cwd = memory["cwd"].as_str().unwrap_or(".").to_string();
        let resume_id = (memory["resume"] == true).then(|| memory["resume_id"].as_str().filter(|s| !s.is_empty()).map(String::from)).flatten();
        let req = if let Some(resume_id) = resume_id {
            // ACP replays past history as `session/update` notifications while `session/load` runs;
            // ignore those so continued deck sessions do not duplicate earlier turns.
            memory["loading"] = json!(true);
            json!({
                "jsonrpc": "2.0",
                "id": open_id,
                "method": "session/load",
                "params": { "sessionId": resume_id, "cwd": cwd, "mcpServers": [] }
            })
        } else {
            json!({
                "jsonrpc": "2.0",
                "id": open_id,
                "method": "session/new",
                "params": { "cwd": cwd, "mcpServers": [] }
            })
        };
        return Out::send(vec![req.to_string()]);
    }

    // Response to `session/new` or `session/load` -> bind id, emit facts, mark ready
    if *id == memory["open_id"] {
        memory["loading"] = json!(false);
        if let Some(err) = m.get("error") {
            return Out {
                told: vec![Told::Trouble { text: format!("Could not open ACP session: {}", error_text(err)) }],
                send: Vec::new(),
                ready: true,
            };
        }
        let res = &m["result"];
        let sid = res["sessionId"].as_str().or_else(|| memory["resume_id"].as_str()).unwrap_or_default().to_string();
        if sid.is_empty() {
            return Out::told(vec![Told::Trouble { text: "ACP session opened without a sessionId.".into() }]);
        }
        memory["session_id"] = json!(sid);

        let models = parse_models(&res["models"]);
        let current_model = res["models"]["currentModelId"].as_str().map(String::from);
        let modes = parse_modes(&res["modes"]);
        let current_mode = res["modes"]["currentModeId"].as_str().map(String::from);

        memory["facts"] = json!({
            "models": models,
            "modes": modes,
            "model": current_model,
            "mode": current_mode,
        });

        let mut send = Vec::new();
        // Honor `--read-only` by switching to plan mode when offered
        if memory["read_only"] == true && modes.iter().any(|m| m.kind == Some(ModeKind::Plan)) {
            if let Some(plan) = modes.iter().find(|m| m.kind == Some(ModeKind::Plan)) {
                let req_id = next_id(memory);
                memory["modes_asked"][req_id.to_string()] = json!(plan.id);
                send.push(
                    json!({
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "method": "session/set_mode",
                        "params": { "sessionId": sid, "modeId": plan.id }
                    })
                    .to_string(),
                );
            }
        }
        // Honor `--model` chosen in the deck's start field
        if let Some(wanted) = memory["initial_model"].as_str().filter(|m| !m.is_empty()).map(String::from)
            && current_model.as_deref() != Some(wanted.as_str())
        {
            let req_id = next_id(memory);
            memory["models_asked"][req_id.to_string()] = json!(wanted);
            send.push(
                json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "method": "session/set_model",
                    "params": { "sessionId": sid, "modelId": wanted }
                })
                .to_string(),
            );
        }

        return Out {
            told: vec![
                Told::Bound { id: sid },
                Told::Facts { models, modes, model: current_model, mode: current_mode, commands: Vec::new(), at: None },
            ],
            send,
            ready: true,
        };
    }

    // Ignore responses to prompts that were superseded by an in-turn interjection
    if let Some(sup) = memory["superseded_prompts"].as_array_mut()
        && let Some(pos) = sup.iter().position(|v| v == id)
    {
        sup.remove(pos);
        return Out::default();
    }

    // Response to `session/prompt` -> flush buffered text and close turn
    let is_prompt_response = if !memory["prompt_id"].is_null() {
        *id == memory["prompt_id"]
    } else {
        m["result"]["stopReason"].is_string()
    };
    if is_prompt_response {
        memory["prompt_id"] = Value::Null;
        if let Some(obj) = memory.as_object_mut() {
            obj.remove("requests");
        }
        let mut told = Vec::new();
        if let Some(text) = flush_writing(memory) {
            told.push(text);
        }
        let was_stopping = memory["stopping"] == true;
        memory["stopping"] = json!(false);
        let pending_q = memory.as_object_mut().and_then(|o| o.remove("pending_question"));
        if let Some(err) = m.get("error") {
            let error = (!was_stopping).then(|| error_text(err));
            told.push(Told::TurnDone { ok: was_stopping, stopped: was_stopping, error, at: None });
        } else {
            let stop_reason = m["result"]["stopReason"].as_str().unwrap_or("end_turn");
            let stopped = was_stopping || stop_reason == "cancelled";
            // `ask_question` in ACP finishes the RPC turn and waits for the user's reply as the next prompt:
            // surface it as a real `Told::Request(Ask::Question)` and keep the turn open until answered.
            if !stopped
                && let Some(pq) = pending_q
                && let Some(req_id) = pq["id"].as_str().map(String::from)
                && let Ok(questions) = serde_json::from_value::<Vec<Question>>(pq["questions"].clone())
                && !questions.is_empty()
            {
                memory["requests"][req_id.as_str()] = json!({ "kind": "question", "questions": pq["questions"] });
                told.push(Told::Request { id: req_id, step: None, ask: Ask::Question { questions }, at: None });
            } else {
                told.push(Told::TurnDone { ok: true, stopped, error: None, at: None });
            }
        }
        return Out::told(told);
    }

    // Response to `session/set_model`
    if let Some(key) = id_key(id) {
        if let Some(model) = memory["models_asked"].as_object_mut().and_then(|o| o.remove(&key)).and_then(|v| v.as_str().map(String::from)) {
            if let Some(err) = m.get("error") {
                return Out::told(vec![Told::Trouble { text: format!("The tool refused a model change: {}", error_text(err)) }]);
            }
            memory["facts"]["model"] = json!(model);
            return Out::told(vec![Told::State { model: Some(model), mode: None }]);
        }
        if let Some(mode) = memory["modes_asked"].as_object_mut().and_then(|o| o.remove(&key)).and_then(|v| v.as_str().map(String::from)) {
            if let Some(err) = m.get("error") {
                return Out::told(vec![Told::Trouble { text: format!("The tool refused a mode change: {}", error_text(err)) }]);
            }
            memory["facts"]["mode"] = json!(mode);
            return Out::told(vec![Told::State { model: None, mode: Some(mode) }]);
        }
    }

    Out::default()
}

fn handle_request(m: &Value, memory: &mut Value) -> Out {
    let rpc_id = m["id"].clone();
    let Some(method) = m["method"].as_str() else { return Out::default() };
    if method != "session/request_permission" {
        let reply = json!({
            "jsonrpc": "2.0",
            "id": rpc_id,
            "error": { "code": -32601, "message": format!("Method not supported by CodeDeck: {method}") }
        })
        .to_string();
        return Out {
            told: vec![Told::Trouble { text: format!("The tool asked something CodeDeck does not know ({method}).") }],
            send: vec![reply],
            ready: false,
        };
    }

    let req_id = id_key(&rpc_id).unwrap_or_else(|| "req".into());
    let params = &m["params"];
    let tc = &params["toolCall"];
    let options = params["options"].as_array().cloned().unwrap_or_default();
    memory["requests"][req_id.as_str()] = json!({ "rpc_id": rpc_id, "options": options });

    let step = tc["toolCallId"].as_str().map(String::from);
    let title = tc["title"].as_str().or_else(|| tc["kind"].as_str()).unwrap_or("Permission").to_string();
    let file = file_of(tc);
    let text = input_field(tc, &["command", "CommandLine", "file_path", "path", "Path"])
        .or_else(|| file.clone())
        .unwrap_or_else(|| title.clone());
    let reason = input_field(tc, &["description", "reason"]);
    let offers = options
        .iter()
        .filter(|o| o["kind"] == "allow_always")
        .filter_map(|o| {
            let id = o["optionId"].as_str()?.to_string();
            let label = o["name"].as_str().map(String::from);
            Some(Offer { id, what: OfferKind::Rule, text: label })
        })
        .collect();

    Out::told(vec![Told::Request {
        id: req_id,
        step,
        ask: Ask::Permission { title, text, file, reason, offers, no_reason: true },
        at: None,
    }])
}

fn handle_update(u: &Value, memory: &mut Value) -> Out {
    if memory["loading"] == true {
        return Out::default();
    }
    let Some(kind) = u["sessionUpdate"].as_str() else { return Out::default() };
    match kind {
        "agent_message_chunk" => {
            if u["content"]["type"] != "text" {
                return Out::default();
            }
            // Suppress the plain-text echo of an `ask_question` tool call; the RequestBand shows it
            if !memory["pending_question"].is_null() {
                return Out::default();
            }
            let Some(piece) = u["content"]["text"].as_str().filter(|s| !s.is_empty()) else {
                return Out::default();
            };
            let mut buf = memory["writing"].as_str().unwrap_or_default().to_string();
            buf.push_str(piece);
            memory["writing"] = json!(buf);
            Out::told(vec![Told::Piece { text: piece.into(), parent: None }])
        }
        "tool_call" => {
            let Some(id) = u["toolCallId"].as_str().map(String::from) else { return Out::default() };
            // `ask_question` is a user question, not a work step
            if u["name"] == "ask_question" && u["status"] != "failed" {
                let raw = if u["rawInput"]["questions"].is_array() { &u["rawInput"]["questions"] } else { &u["args"]["questions"] };
                let questions = parse_questions(raw);
                if !questions.is_empty() {
                    let mut asked = memory["asked_ids"].as_array().cloned().unwrap_or_default();
                    asked.push(json!(id));
                    memory["asked_ids"] = json!(asked);
                    memory["pending_question"] = json!({ "id": format!("ask-{id}"), "questions": questions });
                    return Out::told(flush_writing(memory).into_iter().collect());
                }
            }
            let mut told = Vec::new();
            if let Some(text) = flush_writing(memory) {
                told.push(text);
            }
            let what = if u["name"] == "invoke_subagent" { StepKind::Agent } else { step_kind(u["kind"].as_str().unwrap_or_default()) };
            let file = file_of(u);
            let title = u["title"]
                .as_str()
                .filter(|s| !s.is_empty())
                .map(String::from)
                .or_else(|| file.as_deref().and_then(|p| p.rsplit('/').next()).map(String::from))
                .unwrap_or_else(|| u["kind"].as_str().unwrap_or("step").to_string());
            let detail = input_field(u, &["description"]);
            told.push(Told::Step { id: id.clone(), parent: None, what, title, file, detail });
            if let Some(status) = u["status"].as_str().filter(|s| *s == "completed" || *s == "failed") {
                told.push(Told::StepDone { id, output: output_of(u), failed: status == "failed" });
            }
            Out::told(told)
        }
        "tool_call_update" => {
            let Some(id) = u["toolCallId"].as_str().map(String::from) else { return Out::default() };
            if memory["asked_ids"].as_array().is_some_and(|a| a.iter().any(|x| x == id.as_str())) {
                return Out::default();
            }
            let Some(status) = u["status"].as_str().filter(|s| *s == "completed" || *s == "failed") else {
                return Out::default();
            };
            Out::told(vec![Told::StepDone { id, output: output_of(u), failed: status == "failed" }])
        }
        "current_mode_update" => match u["currentModeId"].as_str() {
            Some(mode) => {
                memory["facts"]["mode"] = json!(mode);
                Out::told(vec![Told::State { model: None, mode: Some(mode.into()) }])
            }
            None => Out::default(),
        },
        "available_commands_update" => {
            let commands: Vec<Command> = u["availableCommands"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|c| {
                    let name = c["name"].as_str()?.trim_start_matches('/').to_string();
                    if name.is_empty() {
                        return None;
                    }
                    let about = c["description"].as_str().filter(|s| !s.is_empty()).map(String::from);
                    let hint = c["input"]["hint"].as_str().filter(|s| !s.is_empty()).map(String::from);
                    Some(Command { name, about, hint })
                })
                .collect();
            let models: Vec<Choice> = serde_json::from_value(memory["facts"]["models"].clone()).unwrap_or_default();
            let modes: Vec<Choice> = serde_json::from_value(memory["facts"]["modes"].clone()).unwrap_or_default();
            let model = memory["facts"]["model"].as_str().map(String::from);
            let mode = memory["facts"]["mode"].as_str().map(String::from);
            Out::told(vec![Told::Facts { models, modes, model, mode, commands, at: None }])
        }
        "usage_update" => {
            let used = u["used"].as_u64().unwrap_or(0);
            let window = u["size"].as_u64().filter(|&w| w > 0);
            if used == 0 && window.is_none() {
                return Out::default();
            }
            Out::told(vec![Told::Measured { limits: Vec::new(), context: Some(Context { used, window }) }])
        }
        _ => Out::default(),
    }
}

/// Emits accumulated streamed chunks as one persisted [`Told::Text`] and resets the buffer.
fn flush_writing(memory: &mut Value) -> Option<Told> {
    let text = memory["writing"].as_str().unwrap_or_default().to_string();
    memory["writing"] = json!("");
    (!text.trim().is_empty()).then(|| Told::Text { text, parent: None })
}

fn parse_models(models: &Value) -> Vec<Choice> {
    models["availableModels"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let id = m["modelId"].as_str()?.to_string();
            let label = m["name"].as_str().unwrap_or(&id).to_string();
            Some(Choice { id, label, more: false, kind: None, standard: false })
        })
        .collect()
}

fn parse_modes(modes: &Value) -> Vec<Choice> {
    modes["availableModes"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let id = m["id"].as_str()?.to_string();
            let label = m["name"].as_str().unwrap_or(&id).to_string();
            let kind = Some(mode_kind(&id));
            Some(Choice { id, label, more: false, kind, standard: false })
        })
        .collect()
}

fn mode_kind(id: &str) -> ModeKind {
    match id {
        "plan" => ModeKind::Plan,
        "default" | "ask" => ModeKind::Ask,
        "accept-edits" | "acceptEdits" | "edit" => ModeKind::EditsFree,
        "auto" | "bypassPermissions" => ModeKind::Auto,
        _ => ModeKind::Other,
    }
}

fn step_kind(kind: &str) -> StepKind {
    match kind {
        "read" => StepKind::Read,
        "edit" | "delete" | "move" => StepKind::Write,
        "execute" => StepKind::Command,
        "search" => StepKind::Search,
        "fetch" => StepKind::Web,
        _ => StepKind::Other,
    }
}

fn file_of(tc: &Value) -> Option<String> {
    tc["locations"]
        .as_array()
        .and_then(|l| l.first())
        .and_then(|l| l["path"].as_str())
        .map(String::from)
        .or_else(|| input_field(tc, &["file_path", "path", "Path"]))
}

fn input_field(tc: &Value, keys: &[&str]) -> Option<String> {
    let input = &tc["rawInput"];
    keys.iter().find_map(|k| input[*k].as_str().filter(|s| !s.is_empty()).map(String::from))
}

fn output_of(u: &Value) -> Option<String> {
    let text = if let Some(arr) = u["content"].as_array() {
        arr.iter()
            .filter_map(|item| {
                item["content"]["text"]
                    .as_str()
                    .or_else(|| item["text"].as_str())
                    .or_else(|| item["path"].as_str())
            })
            .collect::<Vec<_>>()
            .join("\n")
    } else if let Some(s) = u["rawOutput"].as_str() {
        s.to_string()
    } else if let Some(obj) = u["rawOutput"].as_object() {
        ["output", "stdout", "text", "content", "result"]
            .iter()
            .find_map(|k| obj.get(*k).and_then(Value::as_str).map(String::from))
            .unwrap_or_default()
    } else {
        String::new()
    };
    let cut = text.char_indices().nth(OUTPUT_KEPT).map_or(text.len(), |(at, _)| at);
    (!text.is_empty()).then(|| text[..cut].to_string())
}

fn parse_questions(raw: &Value) -> Vec<Question> {
    raw.as_array()
        .into_iter()
        .flatten()
        .filter_map(|q| {
            let text = q["question"].as_str()?.to_string();
            let header = q["header"].as_str().map(String::from);
            let multi = q["is_multi_select"].as_bool().or_else(|| q["multiSelect"].as_bool()).unwrap_or(false);
            let options = q["options"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|o| match o {
                    Value::String(s) => Some(Opt { label: s.clone(), description: None }),
                    Value::Object(_) => Some(Opt {
                        label: o["label"].as_str()?.to_string(),
                        description: o["description"].as_str().map(String::from),
                    }),
                    _ => None,
                })
                .collect();
            Some(Question { text, header, options, multi })
        })
        .collect()
}

fn format_answers(questions: &[Value], answers: &[super::conversation::Answered]) -> String {
    let parts: Vec<String> = questions
        .iter()
        .zip(answers)
        .filter_map(|(q, a)| {
            let chosen: Vec<&str> = a
                .labels
                .iter()
                .map(String::as_str)
                .chain(a.text.as_deref().map(str::trim).filter(|t| !t.is_empty()))
                .collect();
            if chosen.is_empty() {
                return None;
            }
            let joined = chosen.join(", ");
            if questions.len() == 1 {
                Some(joined)
            } else {
                Some(format!("{}: {joined}", q["text"].as_str().unwrap_or("Answer")))
            }
        })
        .collect();
    parts.join("\n")
}

fn pick_option(options: &[Value], preferred_kinds: &[&str]) -> Option<String> {
    for kind in preferred_kinds {
        if let Some(id) = options.iter().find(|o| o["kind"] == *kind).and_then(|o| o["optionId"].as_str()) {
            return Some(id.to_string());
        }
    }
    None
}

fn id_key(id: &Value) -> Option<String> {
    id.as_str().map(String::from).or_else(|| id.as_u64().map(|n| n.to_string())).or_else(|| id.as_i64().map(|n| n.to_string()))
}

fn error_text(err: &Value) -> String {
    err["message"].as_str().unwrap_or("unknown ACP error").to_string()
}

#[cfg(test)]
pub fn samples() -> Vec<(&'static str, Vec<Told>)> {
    vec![
        (
            r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1,"agentCapabilities":{"loadSession":true}}}"#,
            vec![],
        ),
        (
            r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"acp-s1","models":{"availableModels":[{"modelId":"gemini-4-neon-medium","name":"Gemini Neon (Medium)"}],"currentModelId":"gemini-4-neon-medium"},"modes":{"currentModeId":"default","availableModes":[{"id":"default","name":"Default"},{"id":"accept-edits","name":"Accept edits"},{"id":"auto","name":"Auto"},{"id":"plan","name":"Plan"}]}}}"#,
            vec![
                Told::Bound { id: "acp-s1".into() },
                Told::Facts {
                    models: vec![Choice { id: "gemini-4-neon-medium".into(), label: "Gemini Neon (Medium)".into(), more: false, kind: None, standard: false }],
                    modes: vec![
                        Choice { id: "default".into(), label: "Default".into(), more: false, kind: Some(ModeKind::Ask), standard: false },
                        Choice { id: "accept-edits".into(), label: "Accept edits".into(), more: false, kind: Some(ModeKind::EditsFree), standard: false },
                        Choice { id: "auto".into(), label: "Auto".into(), more: false, kind: Some(ModeKind::Auto), standard: false },
                        Choice { id: "plan".into(), label: "Plan".into(), more: false, kind: Some(ModeKind::Plan), standard: false },
                    ],
                    model: Some("gemini-4-neon-medium".into()),
                    mode: Some("default".into()),
                    commands: vec![],
                    at: None,
                },
            ],
        ),
        (
            r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"acp-s1","update":{"sessionUpdate":"available_commands_update","availableCommands":[{"name":"compact","description":"Compact context"}]}}}"#,
            vec![Told::Facts {
                models: vec![Choice { id: "gemini-4-neon-medium".into(), label: "Gemini Neon (Medium)".into(), more: false, kind: None, standard: false }],
                modes: vec![
                    Choice { id: "default".into(), label: "Default".into(), more: false, kind: Some(ModeKind::Ask), standard: false },
                    Choice { id: "accept-edits".into(), label: "Accept edits".into(), more: false, kind: Some(ModeKind::EditsFree), standard: false },
                    Choice { id: "auto".into(), label: "Auto".into(), more: false, kind: Some(ModeKind::Auto), standard: false },
                    Choice { id: "plan".into(), label: "Plan".into(), more: false, kind: Some(ModeKind::Plan), standard: false },
                ],
                model: Some("gemini-4-neon-medium".into()),
                mode: Some("default".into()),
                commands: vec![Command { name: "compact".into(), about: Some("Compact context".into()), hint: None }],
                at: None,
            }],
        ),
        (
            r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"acp-s1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Let me check."}}}}"#,
            vec![Told::Piece { text: "Let me check.".into(), parent: None }],
        ),
        (
            r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"acp-s1","update":{"sessionUpdate":"tool_call","toolCallId":"tc-1","title":"Read Cargo.toml","kind":"read","status":"in_progress","locations":[{"path":"/p/Cargo.toml"}]}}}"#,
            vec![
                Told::Text { text: "Let me check.".into(), parent: None },
                Told::Step { id: "tc-1".into(), parent: None, what: StepKind::Read, title: "Read Cargo.toml".into(), file: Some("/p/Cargo.toml".into()), detail: None },
            ],
        ),
        (
            r#"{"jsonrpc":"2.0","id":99,"method":"session/request_permission","params":{"sessionId":"acp-s1","toolCall":{"toolCallId":"tc-2","title":"Run cargo test","kind":"execute","rawInput":{"command":"cargo test"}},"options":[{"optionId":"once","name":"Allow once","kind":"allow_once"},{"optionId":"always","name":"Always allow","kind":"allow_always"},{"optionId":"deny","name":"Reject","kind":"reject_once"}]}}"#,
            vec![Told::Request {
                id: "99".into(),
                step: Some("tc-2".into()),
                ask: Ask::Permission {
                    title: "Run cargo test".into(),
                    text: "cargo test".into(),
                    file: None,
                    reason: None,
                    offers: vec![Offer { id: "always".into(), what: OfferKind::Rule, text: Some("Always allow".into()) }],
                    no_reason: true,
                },
                at: None,
            }],
        ),
        (
            r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"acp-s1","update":{"sessionUpdate":"tool_call_update","toolCallId":"tc-1","status":"completed","content":[{"type":"content","content":{"type":"text","text":"[package]"}}]}}}"#,
            vec![Told::StepDone { id: "tc-1".into(), output: Some("[package]".into()), failed: false }],
        ),
        (
            r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"acp-s1","update":{"sessionUpdate":"usage_update","used":12000,"size":1048576}}}"#,
            vec![Told::Measured { limits: vec![], context: Some(Context { used: 12000, window: Some(1048576) }) }],
        ),
        (
            r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"acp-s1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"All good."}}}}"#,
            vec![Told::Piece { text: "All good.".into(), parent: None }],
        ),
        (
            r#"{"jsonrpc":"2.0","id":3,"result":{"stopReason":"end_turn"}}"#,
            vec![
                Told::Text { text: "All good.".into(), parent: None },
                Told::TurnDone { ok: true, stopped: false, error: None, at: None },
            ],
        ),
        ("not json", vec![]),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handshake_sequences_initialize_then_new_or_load_and_marks_ready() {
        let mut memory = Value::Null;
        let first = greeting(&Launch { id: "cd-1", ..Default::default() }, &mut memory);
        let init: Value = serde_json::from_str(&first[0]).unwrap();
        assert_eq!(init["method"], "initialize");

        let step2 = read(r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}"#, &mut memory);
        assert!(!step2.ready && step2.told.is_empty());
        let new_req: Value = serde_json::from_str(&step2.send[0]).unwrap();
        assert_eq!(new_req["method"], "session/new");

        let step3 = read(
            r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"agy-42","models":{"availableModels":[],"currentModelId":null},"modes":{"availableModes":[],"currentModeId":null}}}"#,
            &mut memory,
        );
        assert!(step3.ready);
        assert!(matches!(&step3.told[0], Told::Bound { id } if id == "agy-42"));

        // Resume uses `session/load` with `own_id`
        let mut resume_mem = Value::Null;
        let _ = greeting(&Launch { id: "cd-1", resume: true, own_id: Some("agy-42"), ..Default::default() }, &mut resume_mem);
        let load = read(r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}"#, &mut resume_mem);
        let load_req: Value = serde_json::from_str(&load.send[0]).unwrap();
        assert_eq!(load_req["method"], "session/load");
        assert_eq!(load_req["params"]["sessionId"], "agy-42");
    }

    #[test]
    fn prompt_flushes_streamed_text_and_ends_turn_on_response() {
        let mut memory = Value::Null;
        let _ = greeting(&Launch { id: "cd-1", ..Default::default() }, &mut memory);
        read(r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}"#, &mut memory);
        read(r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"agy-1","models":{"availableModels":[]},"modes":{"availableModes":[]}}}"#, &mut memory);

        let sent = write(&Said::Prompt { text: "Hi".into(), images: vec![] }, &mut memory);
        let req: Value = serde_json::from_str(&sent.send[0]).unwrap();
        assert_eq!(req["method"], "session/prompt");
        let pid = req["id"].as_u64().unwrap();

        let p1 = read(r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"agy-1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Hel"}}}}"#, &mut memory);
        let p2 = read(r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"agy-1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"lo"}}}}"#, &mut memory);
        assert_eq!(p1.told, [Told::Piece { text: "Hel".into(), parent: None }]);
        assert_eq!(p2.told, [Told::Piece { text: "lo".into(), parent: None }]);

        let done = read(&json!({ "jsonrpc": "2.0", "id": pid, "result": { "stopReason": "end_turn" } }).to_string(), &mut memory);
        assert_eq!(
            done.told,
            [
                Told::Text { text: "Hello".into(), parent: None },
                Told::TurnDone { ok: true, stopped: false, error: None, at: None },
            ]
        );
    }

    #[test]
    fn permission_answer_picks_matching_option_and_answers_once() {
        let mut memory = json!({ "session_id": "agy-1" });
        let req_line = r#"{"jsonrpc":"2.0","id":7,"method":"session/request_permission","params":{"sessionId":"agy-1","toolCall":{"toolCallId":"tc-1","title":"Run","kind":"execute","rawInput":{"command":"ls"}},"options":[{"optionId":"o1","name":"Allow once","kind":"allow_once"},{"optionId":"o2","name":"Always","kind":"allow_always"},{"optionId":"o3","name":"Reject","kind":"reject_once"}]}}"#;
        let out = read(req_line, &mut memory);
        assert!(matches!(&out.told[0], Told::Request { id, .. } if id == "7"));

        let allow = write(&Said::Answer { request: "7".into(), reply: Reply::Allow { offer: None } }, &mut memory);
        let msg: Value = serde_json::from_str(&allow.send[0]).unwrap();
        assert_eq!(msg["id"], 7);
        assert_eq!(msg["result"]["outcome"], json!({ "outcome": "selected", "optionId": "o1" }));
        // Answered once
        assert!(write(&Said::Answer { request: "7".into(), reply: Reply::Allow { offer: None } }, &mut memory).send.is_empty());
    }

    #[test]
    fn ask_question_surfaces_as_request_and_answers_via_follow_up_prompt() {
        let mut memory = json!({ "session_id": "agy-1", "next_id": 5, "prompt_id": 4 });
        let q_line = r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"agy-1","update":{"sessionUpdate":"tool_call","toolCallId":"c-q","name":"ask_question","status":"in_progress","kind":"other","rawInput":{"questions":[{"question":"Tea or coffee?","options":["Tea","Coffee"],"is_multi_select":false}]}}}}"#;
        assert!(read(q_line, &mut memory).told.is_empty());
        // Plain-text echo of the question is suppressed
        let echo = r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"agy-1","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"Tea or coffee?"}}}}"#;
        assert!(read(echo, &mut memory).told.is_empty());
        // End of RPC prompt surfaces `Told::Request(Ask::Question)` instead of closing the turn
        let end = read(r#"{"jsonrpc":"2.0","id":4,"result":{"stopReason":"end_turn"}}"#, &mut memory);
        assert!(matches!(&end.told[0], Told::Request { id, ask: Ask::Question { questions }, .. } if id == "ask-c-q" && questions.len() == 1));
        // Answering sends a follow-up `session/prompt`
        let ans = write(
            &Said::Answer {
                request: "ask-c-q".into(),
                reply: Reply::Chosen { answers: vec![super::super::conversation::Answered { labels: vec!["Tea".into()], text: None }] },
            },
            &mut memory,
        );
        let msg: Value = serde_json::from_str(&ans.send[0]).unwrap();
        assert_eq!(msg["method"], "session/prompt");
        assert_eq!(msg["params"]["prompt"][0]["text"], "Tea");
    }

    #[test]
    fn session_load_ignores_history_replay_updates() {
        let mut memory = Value::Null;
        let _ = greeting(&Launch { id: "cd-1", resume: true, own_id: Some("agy-9"), ..Default::default() }, &mut memory);
        let _ = read(r#"{"jsonrpc":"2.0","id":1,"result":{"protocolVersion":1}}"#, &mut memory);
        assert_eq!(memory["loading"], true);
        let replay = read(
            r#"{"jsonrpc":"2.0","method":"session/update","params":{"sessionId":"agy-9","update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":"old"}}}}"#,
            &mut memory,
        );
        assert!(replay.told.is_empty());
        let loaded = read(r#"{"jsonrpc":"2.0","id":2,"result":{"sessionId":"agy-9","models":{"availableModels":[]},"modes":{"availableModes":[]}}}"#, &mut memory);
        assert!(loaded.ready);
        assert_eq!(memory["loading"], false);
    }

    #[test]
    fn interject_supersedes_active_prompt_id_without_ending_turn_early() {
        let mut memory = json!({ "session_id": "agy-1", "next_id": 3 });
        let p1 = write(&Said::Prompt { text: "first".into(), images: vec![] }, &mut memory);
        let id1 = serde_json::from_str::<Value>(&p1.send[0]).unwrap()["id"].as_u64().unwrap();
        let p2 = write(&Said::Interject { text: "redirect".into(), images: vec![] }, &mut memory);
        let id2 = serde_json::from_str::<Value>(&p2.send[0]).unwrap()["id"].as_u64().unwrap();
        assert_ne!(id1, id2);
        // Server closes superseded prompt id1 immediately: must NOT emit TurnDone
        let superseded = read(&json!({ "jsonrpc": "2.0", "id": id1, "result": { "stopReason": "end_turn" } }).to_string(), &mut memory);
        assert!(superseded.told.is_empty());
        // Final response to id2 closes the turn
        let done = read(&json!({ "jsonrpc": "2.0", "id": id2, "result": { "stopReason": "end_turn" } }).to_string(), &mut memory);
        assert_eq!(done.told, [Told::TurnDone { ok: true, stopped: false, error: None, at: None }]);
    }
}
