//! Claude Code led from CodeDeck (docs/GESPRAECH.md): the part of the adapter in `claude.rs` that
//! speaks its interface for programs, `claude -p` with `stream-json` in both directions and the
//! permission prompts on the same pipe (`--permission-prompt-tool stdio`). Like everything about
//! Claude Code it is only here and in `claude.rs`.
//!
//! The lines are what the Agent SDK speaks to the program; Anthropic documents them through the SDK
//! only, so they may change with a release (recorded with 2.1.351, 2026-12-17). Whatever is not
//! understood is skipped or told as [`Told::Trouble`], never guessed.

use serde_json::{Value, json};

use super::claude::{Claude, READ_ONLY_DENIED};
use super::conversation::{Ask, Choice, Command, Conversation, Interject, ModeKind, Offer, OfferKind, Opt, Out, Question, Reply, Said, StepKind, Told};
use super::{Launch, Launched};

/// The id of the request for the facts, sent as the greeting.
const INIT: &str = "codedeck-init";
/// How much of a step's output is passed on: the windows show its beginning, not a build log.
const OUTPUT_KEPT: usize = 8000;
/// Its tools that are a question to the user, not a step.
const ASKING: &[&str] = &["AskUserQuestion", "ExitPlanMode"];
/// The mode in which files are changed without asking.
const EDITS_FREE: &str = "acceptEdits";

impl Conversation for Claude {
    /// Under the id CodeDeck chose, or continuing that conversation: the same ids a session in a
    /// terminal has, so it can go on there (and the other way round). The account is the
    /// configuration folder.
    fn command(&self, launch: &Launch) -> Launched {
        let mut argv: Vec<String> = ["claude", "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-prompt-tool", "stdio"]
            .iter()
            .map(|a| a.to_string())
            .collect();
        argv.extend([if launch.resume { "--resume" } else { "--session-id" }.to_string(), launch.id.to_string()]);
        if launch.read_only {
            argv.extend(["--disallowedTools".into(), READ_ONLY_DENIED.into()]);
        }
        if let Some(model) = launch.model {
            argv.extend(["--model".into(), model.into()]);
        }
        let env = launch.account.map(|dir| ("CLAUDE_CONFIG_DIR".to_string(), dir.to_string())).into_iter().collect();
        Launched { argv, env, keeps_id: true }
    }

    fn greeting(&self, _launch: &Launch, _memory: &mut Value) -> Vec<String> {
        vec![json!({ "type": "control_request", "request_id": INIT, "request": { "subtype": "initialize" } }).to_string()]
    }

    fn read(&self, line: &str, memory: &mut Value) -> Out {
        let Ok(m) = serde_json::from_str::<Value>(line) else { return Out::default() };
        let parent = m["parent_tool_use_id"].as_str().map(String::from);
        let text = |v: &Value| v.as_str().map(String::from);
        let told = match m["type"].as_str().unwrap_or_default() {
            "control_response" if m["response"]["request_id"] == INIT => vec![facts(&m["response"]["response"], memory)],
            // A model it took: it states it again only when the next turn begins, the field says it now
            "control_response" if m["response"]["subtype"] == "success" && m["response"]["request_id"].as_str().is_some_and(|id| memory["models_asked"][id].is_string()) => {
                let model = model_asked(memory, &m);
                state(memory, model, None)
            }
            // A change it refused (a model it does not have, a mode not allowed here): the choice beside
            // the field would otherwise stay silently on the old one
            "control_response" if m["response"]["subtype"] == "error" => {
                model_asked(memory, &m);
                let why = m["response"]["error"].as_str().unwrap_or("no reason given");
                vec![Told::Trouble { text: format!("The tool refused a change: {why}") }]
            }
            // It states both at the start of every turn: told only when one changed
            "system" => match m["subtype"].as_str() {
                Some("init") => state(memory, text(&m["model"]), text(&m["permissionMode"])),
                Some("status") if m["permissionMode"].is_string() => state(memory, None, text(&m["permissionMode"])),
                _ => Vec::new(),
            },
            "stream_event" => {
                let delta = &m["event"]["delta"];
                match (m["event"]["type"].as_str(), delta["type"].as_str(), delta["text"].as_str()) {
                    (Some("content_block_delta"), Some("text_delta"), Some(piece)) if !piece.is_empty() => vec![Told::Piece { text: piece.into(), parent }],
                    _ => Vec::new(),
                }
            }
            "assistant" => blocks(&m["message"]["content"])
                .filter_map(|b| match b["type"].as_str()? {
                    "text" => Some(Told::Text { text: b["text"].as_str().filter(|t| !t.trim().is_empty())?.into(), parent: parent.clone() }),
                    "tool_use" => step(b, parent.clone()),
                    _ => None,
                })
                .collect(),
            "user" => blocks(&m["message"]["content"])
                .filter(|b| b["type"] == "tool_result")
                .filter_map(|b| Some(Told::StepDone { id: b["tool_use_id"].as_str()?.into(), output: output(&b["content"]), failed: b["is_error"] == true }))
                // An answered question is no step: nothing was told to be done
                .filter(|done| !matches!(done, Told::StepDone { id, .. } if memory["asked"].as_array().is_some_and(|a| a.iter().any(|x| x == id))))
                .collect(),
            "control_request" => request(&m, memory),
            "control_cancel_request" => match m["request_id"].as_str() {
                Some(id) => {
                    forget(memory, id);
                    vec![Told::Settled { id: id.into() }]
                }
                None => Vec::new(),
            },
            "result" => {
                let stopped = memory["stopping"] == true;
                memory["stopping"] = json!(false);
                if let Some(obj) = memory.as_object_mut() {
                    obj.remove("requests");
                }
                let ok = m["subtype"] == "success" && m["is_error"] != true;
                let error = (!ok && !stopped).then(|| text(&m["result"]).filter(|t| !t.is_empty()).or_else(|| text(&m["subtype"]))).flatten();
                // How full the context is comes first: the turn's end is when the windows look
                let mut told: Vec<Told> = context_of(&m).map(|context| Told::Measured { limits: Vec::new(), context: Some(context) }).into_iter().collect();
                told.push(Told::TurnDone { ok: ok || stopped, stopped, error, at: None });
                told
            }
            // The account's limits, as the status line would show them (probed 2026-12-17, Claude
            // Code with `unifiedWindows`); an event without figures (`{"status":"allowed"}`) says nothing
            "rate_limit_event" => {
                let limits = limits_of(&m["rate_limit_info"]);
                if limits.is_empty() { Vec::new() } else { vec![Told::Measured { limits, context: None }] }
            }
            _ => Vec::new(),
        };
        Out::told(told)
    }

    /// A user message written while the turn runs is taken into it when the model is called next;
    /// after a tool step that is certain, without one it would start a turn of its own (probe
    /// 2026-12-18, docs/NOTIZEN.md)
    fn interjects(&self) -> Interject {
        Interject::DuringStep
    }

    fn write(&self, said: &Said, memory: &mut Value) -> Out {
        let control = |memory: &mut Value, request: Value| {
            let n = memory["sent"].as_u64().unwrap_or(0) + 1;
            memory["sent"] = json!(n);
            json!({ "type": "control_request", "request_id": format!("codedeck-{n}"), "request": request }).to_string()
        };
        let send = match said {
            Said::Prompt { text, images } | Said::Interject { text, images } => {
                // A stop that came after its turn had ended must not mark this one as stopped; an
                // interjection belongs to the running turn, a stop asked for still counts
                if matches!(said, Said::Prompt { .. }) {
                    memory["stopping"] = json!(false);
                }
                let content = if images.is_empty() {
                    json!(text)
                } else {
                    let mut blocks: Vec<Value> = images.iter().map(|i| json!({ "type": "image", "source": { "type": "base64", "media_type": i.media, "data": i.data } })).collect();
                    blocks.push(json!({ "type": "text", "text": text }));
                    json!(blocks)
                };
                vec![json!({ "type": "user", "message": { "role": "user", "content": content }, "parent_tool_use_id": null }).to_string()]
            }
            Said::Answer { request, reply } => {
                let asked = memory["requests"][request.as_str()].clone();
                if asked.is_null() {
                    return Out::default();
                }
                forget(memory, request);
                let plan = asked["tool"] == "ExitPlanMode";
                let mut after = None;
                let response = match reply {
                    Reply::Allow { offer } => {
                        let mut r = json!({ "behavior": "allow", "updatedInput": asked["input"] });
                        match offer.as_deref() {
                            // The plan is accepted first (the tool then leaves the plan mode), the freer mode after it
                            Some(_) if plan => after = Some(control(memory, json!({ "subtype": "set_permission_mode", "mode": EDITS_FREE }))),
                            Some(id) => {
                                if let Some(suggestion) = id.parse::<usize>().ok().and_then(|i| asked["suggestions"].get(i)) {
                                    r["updatedPermissions"] = json!([suggestion]);
                                }
                            }
                            None => {}
                        }
                        r
                    }
                    Reply::Deny { why } => json!({ "behavior": "deny", "message": why.as_deref().map(str::trim).filter(|w| !w.is_empty()).unwrap_or("The user declined.") }),
                    Reply::Chosen { answers } => {
                        // Its own form: the question's text as the key, the chosen labels as one text
                        let chosen: serde_json::Map<String, Value> = blocks(&asked["input"]["questions"])
                            .zip(answers)
                            .filter_map(|(q, a)| {
                                let words: Vec<&str> = a.labels.iter().map(String::as_str).chain(a.text.as_deref().map(str::trim).filter(|t| !t.is_empty())).collect();
                                Some((q["question"].as_str()?.to_string(), json!(words.join(", "))))
                            })
                            .collect();
                        let mut input = asked["input"].clone();
                        input["answers"] = Value::Object(chosen);
                        json!({ "behavior": "allow", "updatedInput": input })
                    }
                };
                let line = json!({ "type": "control_response", "response": { "subtype": "success", "request_id": request, "response": response } }).to_string();
                std::iter::once(line).chain(after).collect()
            }
            Said::Stop => {
                memory["stopping"] = json!(true);
                vec![control(memory, json!({ "subtype": "interrupt" }))]
            }
            Said::Model { model } => {
                // Several of its choices may stand for the same model: the one chosen names it from now on
                memory["chosen"] = json!(model);
                let line = control(memory, json!({ "subtype": "set_model", "model": model }));
                let id = format!("codedeck-{}", memory["sent"]);
                memory["models_asked"][id.as_str()] = json!(model);
                vec![line]
            }
            Said::Mode { mode } => vec![control(memory, json!({ "subtype": "set_permission_mode", "mode": mode }))],
            Said::Unqueue { .. } => Vec::new(),
        };
        Out::send(send)
    }

    #[cfg(test)]
    fn samples(&self) -> Vec<(&'static str, Vec<Told>)> {
        tests::samples()
    }
}

fn blocks(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}

/// The model a change asked for, if this answer is to it; taken out, an answer comes once.
fn model_asked(memory: &mut Value, m: &Value) -> Option<String> {
    let id = m["response"]["request_id"].as_str()?;
    let asked = memory["models_asked"].as_object_mut()?.remove(id)?;
    asked.as_str().map(String::from)
}

/// Model and mode as the tool states them, as far as they differ from what it stated before.
fn state(memory: &mut Value, model: Option<String>, mode: Option<String>) -> Vec<Told> {
    if !memory.is_object() {
        *memory = json!({});
    }
    let model = model.map(|m| choice_of(memory, m));
    let mut changed = |key: &str, value: Option<String>| {
        let new = value.filter(|v| memory[key] != v.as_str())?;
        memory[key] = json!(new);
        Some(new)
    };
    let (model, mode) = (changed("model", model), changed("mode", mode));
    if model.is_none() && mode.is_none() { Vec::new() } else { vec![Told::State { model, mode }] }
}

/// The model as one of its choices: it states the model it runs (`claude-opus-5-5`), the choices
/// are its names for them (`default`, `opus`). The one chosen last counts where several fit; a model
/// that is no choice stays as it is.
fn choice_of(memory: &Value, model: String) -> String {
    let fits = |c: &Value| c["resolved"] == model.as_str() || c["value"] == model.as_str();
    let choices = memory["choices"].as_array().cloned().unwrap_or_default();
    let chosen = memory["chosen"].as_str().and_then(|chosen| choices.iter().find(|c| c["value"] == chosen && fits(c)));
    chosen.or_else(|| choices.iter().find(|c| fits(c))).and_then(|c| c["value"].as_str()).map_or(model.clone(), String::from)
}

/// A model by its id as a person names it: as the tool lists it, else from the id itself
/// (`claude-opus-5-5` → "Opus 5.5", a date at its end left out).
fn model_name(models: &[Value], id: &str) -> String {
    if let Some(name) = models.iter().find(|m| m["value"] == id).and_then(|m| m["displayName"].as_str()) {
        return name.into();
    }
    let mut parts = id.strip_prefix("claude-").unwrap_or(id).split('-').filter(|p| p.len() < 8);
    let family = parts
        .next()
        .map(|f| {
            let mut chars = f.chars();
            chars.next().map_or_else(String::new, |c| format!("{}{}", c.to_uppercase(), chars.as_str()))
        })
        .unwrap_or_default();
    let version = parts.collect::<Vec<_>>().join(".");
    if version.is_empty() { family } else { format!("{family} {version}") }
}

/// What the session offers, from its answer to the greeting. Without the models it is not the
/// answer this adapter knows. The models are remembered, to name the one it runs by its choice.
fn facts(told: &Value, memory: &mut Value) -> Told {
    let Some(models) = told["models"].as_array() else {
        return Told::Trouble { text: "The tool did not say what it offers: this version may not fit.".into() };
    };
    if !memory.is_object() {
        *memory = json!({});
    }
    memory["choices"] = json!(models.iter().map(|m| json!({ "value": m["value"], "resolved": m["resolvedModel"] })).collect::<Vec<_>>());
    let offered = models
        .iter()
        .filter_map(|m| {
            let id = m["value"].as_str()?;
            // "Default (recommended)" says nothing about what runs: named by the model it resolves to
            let standard = id == "default";
            let resolved = m["resolvedModel"].as_str().map(|r| model_name(models, r));
            let label = if standard {
                resolved.unwrap_or_default()
            } else {
                // Some accounts get the bare family ("Opus"), others the version with it ("Opus 5.6"):
                // the same model has one name here
                let shown = m["displayName"].as_str().unwrap_or(id);
                resolved.filter(|r| r.strip_prefix(shown).is_some_and(|rest| rest.starts_with(' '))).unwrap_or_else(|| shown.into())
            };
            Some(Choice { id: id.into(), label, more: m["overflow"] == true, kind: None, standard })
        })
        .collect();
    // Its modes are not told; these are the ones a conversation needs, the last only where a model
    // offers it. What each is, CodeDeck says in its own words (`ModeKind`)
    let auto = models.iter().any(|m| m["supportsAutoMode"] == true).then_some(("auto", ModeKind::Auto));
    let modes = [("plan", ModeKind::Plan), ("default", ModeKind::Ask), (EDITS_FREE, ModeKind::EditsFree)]
        .iter()
        .chain(&auto)
        .map(|(id, kind)| Choice { id: id.to_string(), label: id.to_string(), more: false, kind: Some(*kind), standard: false })
        .collect();
    let commands = told["commands"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|c| {
            let text = |key: &str| c[key].as_str().filter(|s| !s.is_empty()).map(String::from);
            Some(Command { name: c["name"].as_str()?.trim_start_matches('/').into(), about: text("description"), hint: text("argumentHint") })
        })
        .collect();
    Told::Facts { models: offered, modes, model: None, mode: told["current_permission_mode"].as_str().map(String::from), commands, at: None }
}

/// A use of one of its tools as a step; none for the tools that ask the user.
fn step(block: &Value, parent: Option<String>) -> Option<Told> {
    let name = block["name"].as_str()?;
    if ASKING.contains(&name) {
        return None;
    }
    let input = &block["input"];
    let field = |key: &str| input[key].as_str().map(String::from);
    let file_name = |path: &Option<String>| path.as_deref().and_then(|p| p.rsplit('/').next()).unwrap_or(name).to_string();
    let (what, title, file, detail) = match name {
        "Read" => (StepKind::Read, file_name(&field("file_path")), field("file_path"), None),
        "Edit" | "MultiEdit" | "Write" | "NotebookEdit" => {
            let file = field("file_path").or_else(|| field("notebook_path"));
            (StepKind::Write, file_name(&file), file, None)
        }
        "Bash" => (StepKind::Command, field("command").unwrap_or_default(), None, field("description")),
        "Grep" | "Glob" => (StepKind::Search, field("pattern").unwrap_or_default(), field("path"), None),
        "WebFetch" => (StepKind::Web, field("url").unwrap_or_default(), None, None),
        "WebSearch" => (StepKind::Web, field("query").unwrap_or_default(), None, None),
        "Agent" | "Task" => (StepKind::Agent, field("description").unwrap_or_default(), None, field("subagent_type")),
        _ => (StepKind::Other, name.to_string(), None, None),
    };
    Some(Told::Step { id: block["id"].as_str()?.into(), parent, what, title, file, detail })
}

/// The text of a step's result (a text, or blocks of which some are text), cut to its beginning.
fn output(content: &Value) -> Option<String> {
    let text = match content {
        Value::String(s) => s.clone(),
        other => blocks(other).filter_map(|b| b["text"].as_str()).collect::<Vec<_>>().join("\n"),
    };
    let cut = text.char_indices().nth(OUTPUT_KEPT).map_or(text.len(), |(at, _)| at);
    (!text.is_empty()).then(|| text[..cut].to_string())
}

/// A question of the tool to its program. What it asked stays in the memory: the answer must
/// repeat the input, and a further yes names one of its suggestions.
fn request(m: &Value, memory: &mut Value) -> Vec<Told> {
    let (Some(id), r) = (m["request_id"].as_str(), &m["request"]) else { return Vec::new() };
    if r["subtype"] != "can_use_tool" {
        return vec![Told::Trouble { text: format!("The tool asked something CodeDeck does not know ({}).", r["subtype"].as_str().unwrap_or("?")) }];
    }
    let input = &r["input"];
    let name = r["tool_name"].as_str().unwrap_or_default();
    let step = r["tool_use_id"].as_str().map(String::from);
    if !memory.is_object() {
        *memory = json!({});
    }
    memory["requests"][id] = json!({ "input": input, "suggestions": r["permission_suggestions"], "tool": name, "step": step });
    let field = |key: &str| input[key].as_str().map(String::from);
    let ask = match name {
        "AskUserQuestion" => {
            // Its result comes back like a step's: remembered, so that it is not told as one
            let mut asked = memory["asked"].as_array().cloned().unwrap_or_default();
            asked.extend(step.clone().map(Value::String));
            memory["asked"] = json!(asked);
            Ask::Question {
                questions: blocks(&input["questions"])
                    .filter_map(|q| {
                        Some(Question {
                            text: q["question"].as_str()?.into(),
                            header: q["header"].as_str().map(String::from),
                            options: blocks(&q["options"]).filter_map(|o| Some(Opt { label: o["label"].as_str()?.into(), description: o["description"].as_str().map(String::from) })).collect(),
                            multi: q["multiSelect"] == true,
                        })
                    })
                    .collect(),
            }
        }
        "ExitPlanMode" => {
            let mut asked = memory["asked"].as_array().cloned().unwrap_or_default();
            asked.extend(step.clone().map(Value::String));
            memory["asked"] = json!(asked);
            Ask::Plan { text: field("plan").unwrap_or_default(), offers: vec![Offer { id: "edits".into(), what: OfferKind::EditsFree, text: None }] }
        }
        _ => Ask::Permission {
            title: r["display_name"].as_str().unwrap_or(name).to_string(),
            text: field("command").or_else(|| field("file_path")).or_else(|| r["description"].as_str().map(String::from)).unwrap_or_else(|| name.to_string()),
            file: field("file_path"),
            reason: field("description"),
            offers: blocks(&r["permission_suggestions"]).enumerate().filter_map(|(i, s)| offer(i, s)).collect(),
            no_reason: false,
        },
    };
    vec![Told::Request { at: None, id: id.into(), step, ask }]
}

/// One of its suggestions as a further yes; none for a kind this adapter does not know.
fn offer(at: usize, suggestion: &Value) -> Option<Offer> {
    match suggestion["type"].as_str()? {
        "setMode" if suggestion["mode"] == EDITS_FREE => Some(Offer { id: at.to_string(), what: OfferKind::EditsFree, text: None }),
        "addRules" if suggestion["behavior"] == "allow" => {
            let rules: Vec<String> = blocks(&suggestion["rules"])
                .filter_map(|r| {
                    let tool = r["toolName"].as_str()?;
                    Some(match r["ruleContent"].as_str() {
                        Some(content) => format!("{tool}({content})"),
                        None => tool.to_string(),
                    })
                })
                .collect();
            (!rules.is_empty()).then(|| Offer { id: at.to_string(), what: OfferKind::Rule, text: Some(rules.join(", ")) })
        }
        _ => None,
    }
}

fn forget(memory: &mut Value, request: &str) {
    if let Some(requests) = memory["requests"].as_object_mut() {
        requests.remove(request);
    }
}

/// The limits a `rate_limit_event` states: each window with its share used and when it starts over.
fn limits_of(info: &Value) -> Vec<crate::usage::Window> {
    let window = |name: &str, w: &Value| {
        let minutes = match name {
            "five_hour" => 300,
            "seven_day" => 7 * 1440,
            _ => return None,
        };
        Some(crate::usage::Window::new(minutes, w["utilization"].as_f64()? * 100.0, w["resetsAt"].as_u64()?))
    };
    let mut limits: Vec<_> = match info["unifiedWindows"].as_object() {
        Some(all) => all.iter().filter_map(|(name, w)| window(name, w)).collect(),
        // Older events name only the limit they warn about
        None => info["rateLimitType"].as_str().and_then(|name| window(name, info)).into_iter().collect(),
    };
    limits.sort_by_key(|w| w.minutes);
    limits
}

/// How full the context is at a turn's end: what its last request to the model carried, and the
/// model's window. With subagents several models answer; the conversation's own is the one that
/// carried the most.
fn context_of(result: &Value) -> Option<super::Context> {
    let last = result["usage"]["iterations"].as_array().and_then(|i| i.last()).unwrap_or(&result["usage"]);
    let used = super::claude::input_tokens(last)?;
    let carried = |m: &Value| ["inputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"].iter().filter_map(|k| m[*k].as_u64()).sum::<u64>();
    let window = result["modelUsage"].as_object().and_then(|models| models.values().max_by_key(|m| carried(m))).and_then(|m| m["contextWindow"].as_u64()).filter(|w| *w > 0);
    Some(super::Context { used, window })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::harness::conversation::Answered;

    /// Lines as Claude Code 2.1.351 wrote them (2026-12-17), shortened to the fields in use and
    /// with made-up paths and ids.
    pub fn samples() -> Vec<(&'static str, Vec<Told>)> {
        let choice = |id: &str, label: &str, more: bool| Choice { id: id.into(), label: label.into(), more, kind: None, standard: false };
        let mode = |id: &str, kind: ModeKind| Choice { kind: Some(kind), ..choice(id, id, false) };
        vec![
            (
                r#"{"type":"control_response","response":{"subtype":"success","request_id":"codedeck-init","response":{"commands":[{"name":"compact","description":"Free up context"}],"models":[{"value":"default","resolvedModel":"claude-opus-5-5","displayName":"Default (recommended)","supportsAutoMode":true},{"value":"claude-opus-4-6","displayName":"Opus 4.6","overflow":true}],"current_permission_mode":"default"}}}"#,
                vec![Told::Facts {
                    models: vec![Choice { standard: true, ..choice("default", "Opus 5.5", false) }, choice("claude-opus-4-6", "Opus 4.6", true)],
                    modes: vec![
                        mode("plan", ModeKind::Plan),
                        mode("default", ModeKind::Ask),
                        mode("acceptEdits", ModeKind::EditsFree),
                        mode("auto", ModeKind::Auto),
                    ],
                    model: None,
                    mode: Some("default".into()),
                    commands: vec![Command { name: "compact".into(), about: Some("Free up context".into()), hint: None }],
                    at: None,
                }],
            ),
            (r#"{"type":"system","subtype":"hook_started","session_id":"s1"}"#, vec![]),
            // The model it runs, named by the choice that stands for it
            (r#"{"type":"system","subtype":"init","cwd":"/p","session_id":"s1","model":"claude-opus-5-5","permissionMode":"default","slash_commands":["compact"]}"#, vec![Told::State { model: Some("default".into()), mode: Some("default".into()) }]),
            (r#"{"type":"control_response","response":{"subtype":"error","request_id":"codedeck-3","error":"Unknown model: gpt"}}"#, vec![Told::Trouble { text: "The tool refused a change: Unknown model: gpt".into() }]),
            (r#"{"type":"system","subtype":"status","status":"requesting","session_id":"s1"}"#, vec![]),
            // The same again at the next turn says nothing new
            (r#"{"type":"system","subtype":"init","cwd":"/p","session_id":"s1","model":"claude-opus-5-5","permissionMode":"default"}"#, vec![]),
            (r#"{"type":"stream_event","event":{"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"Write","input":{}}},"session_id":"s1","parent_tool_use_id":null}"#, vec![]),
            (r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":""}},"session_id":"s1","parent_tool_use_id":null}"#, vec![]),
            (
                r#"{"type":"assistant","message":{"model":"claude-haiku-5-5","id":"msg_1","type":"message","role":"assistant","content":[{"type":"tool_use","id":"toolu_1","name":"Write","input":{"file_path":"/p/a.txt","content":"one\n"},"caller":{"type":"direct"}}]},"parent_tool_use_id":null,"session_id":"s1"}"#,
                vec![Told::Step { id: "toolu_1".into(), parent: None, what: StepKind::Write, title: "a.txt".into(), file: Some("/p/a.txt".into()), detail: None }],
            ),
            (
                r#"{"type":"control_request","request_id":"r1","request":{"subtype":"can_use_tool","tool_name":"Write","display_name":"Write","input":{"file_path":"/p/a.txt","content":"one\n"},"description":"a.txt","permission_suggestions":[{"type":"setMode","mode":"acceptEdits","destination":"session"}],"tool_use_id":"toolu_1"}}"#,
                vec![Told::Request {
                    at: None,
                    id: "r1".into(),
                    step: Some("toolu_1".into()),
                    ask: Ask::Permission { title: "Write".into(), text: "/p/a.txt".into(), file: Some("/p/a.txt".into()), reason: None, offers: vec![Offer { id: "0".into(), what: OfferKind::EditsFree, text: None }], no_reason: false },
                }],
            ),
            (r#"{"type":"system","subtype":"status","status":null,"permissionMode":"acceptEdits"}"#, vec![Told::State { model: None, mode: Some("acceptEdits".into()) }]),
            (
                r#"{"type":"user","message":{"role":"user","content":[{"tool_use_id":"toolu_1","type":"tool_result","content":"File created successfully at: /p/a.txt"}]},"parent_tool_use_id":null,"session_id":"s1"}"#,
                vec![Told::StepDone { id: "toolu_1".into(), output: Some("File created successfully at: /p/a.txt".into()), failed: false }],
            ),
            (r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed"},"session_id":"s1"}"#, vec![]),
            // As Claude Code sent it (probe 2026-12-17): both windows, the share as a fraction
            (
                r#"{"type":"rate_limit_event","rate_limit_info":{"status":"allowed_warning","resetsAt":1797595200,"rateLimitType":"seven_day","utilization":0.79,"unifiedWindows":{"five_hour":{"utilization":0.2,"resetsAt":1797555600,"status":"allowed"},"seven_day":{"utilization":0.79,"resetsAt":1797595200,"status":"allowed_warning"}}},"session_id":"s1"}"#,
                vec![Told::Measured {
                    limits: vec![
                        crate::usage::Window::new(300, 20.0, 1797555600),
                        crate::usage::Window::new(10080, 79.0, 1797595200),
                    ],
                    context: None,
                }],
            ),
            // A turn's end with what the last request carried and the model's window
            (
                r#"{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s1","usage":{"input_tokens":9,"iterations":[{"input_tokens":2,"cache_read_input_tokens":12450,"cache_creation_input_tokens":26700}]},"modelUsage":{"claude-haiku-5-5":{"inputTokens":2,"cacheReadInputTokens":12450,"cacheCreationInputTokens":26700,"contextWindow":1000000}}}"#,
                vec![
                    Told::Measured { limits: Vec::new(), context: Some(crate::harness::Context { used: 39152, window: Some(1_000_000) }) },
                    Told::TurnDone { ok: true, stopped: false, error: None, at: None },
                ],
            ),
            (
                r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_2","name":"Bash","input":{"command":"ls nosuchfile","description":"List a file"}}]},"parent_tool_use_id":null,"session_id":"s1"}"#,
                vec![Told::Step { id: "toolu_2".into(), parent: None, what: StepKind::Command, title: "ls nosuchfile".into(), file: None, detail: Some("List a file".into()) }],
            ),
            (
                r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"Exit code 2\nls: no such file","is_error":true,"tool_use_id":"toolu_2"}]},"parent_tool_use_id":null}"#,
                vec![Told::StepDone { id: "toolu_2".into(), output: Some("Exit code 2\nls: no such file".into()), failed: true }],
            ),
            (r#"{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"thinking_delta","thinking":"","estimated_tokens":50}},"parent_tool_use_id":null}"#, vec![]),
            (r#"{"type":"stream_event","event":{"type":"content_block_delta","index":1,"delta":{"type":"text_delta","text":"I"}},"session_id":"s1","parent_tool_use_id":null}"#, vec![Told::Piece { text: "I".into(), parent: None }]),
            (r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"thinking","thinking":"","signature":"x"}]},"parent_tool_use_id":null}"#, vec![]),
            (r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"text","text":"I created `a.txt`."}]},"parent_tool_use_id":null}"#, vec![Told::Text { text: "I created `a.txt`.".into(), parent: None }]),
            (r#"{"type":"result","subtype":"success","is_error":false,"result":"I created `a.txt`.","session_id":"s1","num_turns":3}"#, vec![Told::TurnDone { ok: true, stopped: false, error: None, at: None }]),
            (
                r#"{"type":"control_request","request_id":"r2","request":{"subtype":"can_use_tool","tool_name":"AskUserQuestion","display_name":"AskUserQuestion","input":{"questions":[{"question":"Tea or coffee?","header":"Drink","options":[{"label":"Tea","description":"Choose tea"},{"label":"Coffee","description":"Choose coffee"}],"multiSelect":false}]},"tool_use_id":"toolu_3","requires_user_interaction":true}}"#,
                vec![Told::Request {
                    at: None,
                    id: "r2".into(),
                    step: Some("toolu_3".into()),
                    ask: Ask::Question {
                        questions: vec![Question {
                            text: "Tea or coffee?".into(),
                            header: Some("Drink".into()),
                            options: vec![Opt { label: "Tea".into(), description: Some("Choose tea".into()) }, Opt { label: "Coffee".into(), description: Some("Choose coffee".into()) }],
                            multi: false,
                        }],
                    },
                }],
            ),
            // The answer to a question comes back as a result: it is no step that ended
            (r#"{"type":"user","message":{"role":"user","content":[{"type":"tool_result","content":"Your questions have been answered","tool_use_id":"toolu_3"}]},"parent_tool_use_id":null}"#, vec![]),
            (
                r##"{"type":"control_request","request_id":"r3","request":{"subtype":"can_use_tool","tool_name":"ExitPlanMode","input":{"plan":"# Plan\n1. Write the file"},"tool_use_id":"toolu_4"}}"##,
                vec![Told::Request { at: None, id: "r3".into(), step: Some("toolu_4".into()), ask: Ask::Plan { text: "# Plan\n1. Write the file".into(), offers: vec![Offer { id: "edits".into(), what: OfferKind::EditsFree, text: None }] } }],
            ),
            (r#"{"type":"control_cancel_request","request_id":"r3"}"#, vec![Told::Settled { id: "r3".into() }]),
            (
                r#"{"type":"assistant","message":{"role":"assistant","content":[{"type":"tool_use","id":"toolu_6","name":"Bash","input":{"command":"find . -type f"}}]},"parent_tool_use_id":"toolu_5"}"#,
                vec![Told::Step { id: "toolu_6".into(), parent: Some("toolu_5".into()), what: StepKind::Command, title: "find . -type f".into(), file: None, detail: None }],
            ),
            (r#"{"type":"result","subtype":"error_during_execution","is_error":true,"session_id":"s1"}"#, vec![Told::TurnDone { ok: false, stopped: false, error: Some("error_during_execution".into()), at: None }]),
            (r#"{"type":"control_request","request_id":"r9","request":{"subtype":"hook_callback"}}"#, vec![Told::Trouble { text: "The tool asked something CodeDeck does not know (hook_callback).".into() }]),
            (r#"{"type":"control_response","response":{"subtype":"success","request_id":"codedeck-init","response":{}}}"#, vec![Told::Trouble { text: "The tool did not say what it offers: this version may not fit.".into() }]),
            ("not json at all", vec![]),
        ]
    }

    fn written(said: &Said, memory: &mut Value) -> Vec<Value> {
        Claude.write(said, memory).send.iter().map(|l| serde_json::from_str(l).expect("a line of JSON")).collect()
    }

    /// A memory that holds the three requests of the samples.
    fn asked() -> Value {
        let mut memory = Value::Null;
        for (line, _) in samples().iter().filter(|(l, _)| l.contains(r#""can_use_tool""#)) {
            Claude.read(line, &mut memory);
        }
        memory
    }

    #[test]
    fn the_command_keeps_the_session_id_and_can_continue() {
        let new = Conversation::command(&Claude, &Launch { id: "s1", account: Some("/c"), model: Some("haiku"), ..Default::default() });
        assert_eq!(new.argv[..2], ["claude", "-p"]);
        assert!(new.argv.windows(2).any(|w| w == ["--session-id", "s1"]) && new.argv.windows(2).any(|w| w == ["--model", "haiku"]));
        assert!(new.argv.windows(2).any(|w| w == ["--permission-prompt-tool", "stdio"]));
        assert_eq!(new.env, [("CLAUDE_CONFIG_DIR".to_string(), "/c".to_string())]);
        let again = Conversation::command(&Claude, &Launch { id: "s1", resume: true, read_only: true, ..Default::default() });
        assert!(again.argv.windows(2).any(|w| w == ["--resume", "s1"]) && again.argv.contains(&"--disallowedTools".to_string()));
        assert!(new.keeps_id && again.keeps_id);
    }

    #[test]
    fn a_prompt_is_a_user_message_with_its_images_first() {
        let mut memory = Value::Null;
        let plain = written(&Said::Prompt { text: "Hello".into(), images: vec![] }, &mut memory);
        assert_eq!(plain[0]["message"]["content"], "Hello");
        let image = crate::harness::conversation::Image { media: "image/png".into(), data: "AAAA".into() };
        let with = written(&Said::Prompt { text: "What is this?".into(), images: vec![image] }, &mut memory);
        assert_eq!(with[0]["message"]["content"][0]["source"]["media_type"], "image/png");
        assert_eq!(with[0]["message"]["content"][1]["text"], "What is this?");
    }

    #[test]
    fn a_yes_repeats_the_input_and_a_further_yes_names_the_suggestion() {
        let mut memory = asked();
        let once = written(&Said::Answer { request: "r1".into(), reply: Reply::Allow { offer: None } }, &mut memory);
        assert_eq!(once[0]["response"]["request_id"], "r1");
        assert_eq!(once[0]["response"]["response"], json!({ "behavior": "allow", "updatedInput": { "file_path": "/p/a.txt", "content": "one\n" } }));
        // Answered: a second answer to it says nothing
        assert!(written(&Said::Answer { request: "r1".into(), reply: Reply::Allow { offer: None } }, &mut memory).is_empty());

        let mut memory = asked();
        let always = written(&Said::Answer { request: "r1".into(), reply: Reply::Allow { offer: Some("0".into()) } }, &mut memory);
        assert_eq!(always[0]["response"]["response"]["updatedPermissions"], json!([{ "type": "setMode", "mode": "acceptEdits", "destination": "session" }]));
    }

    #[test]
    fn a_no_tells_the_session_why() {
        let mut memory = asked();
        let no = written(&Said::Answer { request: "r1".into(), reply: Reply::Deny { why: Some("Not in this folder".into()) } }, &mut memory);
        assert_eq!(no[0]["response"]["response"], json!({ "behavior": "deny", "message": "Not in this folder" }));
        let mut memory = asked();
        let bare = written(&Said::Answer { request: "r1".into(), reply: Reply::Deny { why: Some("  ".into()) } }, &mut memory);
        assert_eq!(bare[0]["response"]["response"]["message"], "The user declined.");
    }

    #[test]
    fn answers_go_back_under_the_text_of_their_question() {
        let mut memory = asked();
        let reply = Reply::Chosen { answers: vec![Answered { labels: vec!["Tea".into()], text: Some("with milk".into()) }] };
        let line = written(&Said::Answer { request: "r2".into(), reply }, &mut memory);
        let input = &line[0]["response"]["response"]["updatedInput"];
        assert_eq!(input["answers"], json!({ "Tea or coffee?": "Tea, with milk" }));
        assert_eq!(input["questions"][0]["header"], "Drink");
    }

    #[test]
    fn a_plan_accepted_with_free_edits_sets_the_mode_after_it() {
        let mut memory = asked();
        let lines = written(&Said::Answer { request: "r3".into(), reply: Reply::Allow { offer: Some("edits".into()) } }, &mut memory);
        assert_eq!(lines[0]["response"]["response"]["behavior"], "allow");
        assert_eq!(lines[1]["request"], json!({ "subtype": "set_permission_mode", "mode": "acceptEdits" }));
        let mut memory = asked();
        assert_eq!(written(&Said::Answer { request: "r3".into(), reply: Reply::Allow { offer: None } }, &mut memory).len(), 1);
    }

    #[test]
    fn a_stopped_turn_ends_as_stopped_not_as_failed() {
        let mut memory = Value::Null;
        let stop = written(&Said::Stop, &mut memory);
        assert_eq!(stop[0]["request"]["subtype"], "interrupt");
        let done = Claude.read(r#"{"type":"result","subtype":"error_during_execution","is_error":true}"#, &mut memory).told;
        assert_eq!(done, [Told::TurnDone { ok: true, stopped: true, error: None, at: None }]);
        // Only that turn: the next failure is one
        let next = Claude.read(r#"{"type":"result","subtype":"error_during_execution","is_error":true}"#, &mut memory).told;
        assert!(matches!(next[0], Told::TurnDone { ok: false, stopped: false, .. }));
    }

    #[test]
    fn model_and_mode_are_control_requests_with_ids_of_their_own() {
        let mut memory = Value::Null;
        let model = written(&Said::Model { model: "sonnet".into() }, &mut memory);
        let mode = written(&Said::Mode { mode: "plan".into() }, &mut memory);
        assert_eq!(model[0]["request"], json!({ "subtype": "set_model", "model": "sonnet" }));
        assert_eq!(mode[0]["request"], json!({ "subtype": "set_permission_mode", "mode": "plan" }));
        assert_ne!(model[0]["request_id"], mode[0]["request_id"]);
    }

    #[test]
    fn a_model_taken_is_told_at_once_not_only_at_the_next_turn() {
        let mut memory = Value::Null;
        let asked = written(&Said::Model { model: "opus".into() }, &mut memory);
        let id = asked[0]["request_id"].as_str().unwrap().to_string();
        let ok = json!({ "type": "control_response", "response": { "subtype": "success", "request_id": id } }).to_string();
        assert_eq!(Claude.read(&ok, &mut memory).told, vec![Told::State { model: Some("opus".into()), mode: None }]);
        // Its answer comes once; an answer to anything else says nothing of the model
        assert_eq!(Claude.read(&ok, &mut memory).told, vec![]);
    }

    #[test]
    fn a_rule_is_offered_in_the_tools_own_words() {
        let suggestion = json!({ "type": "addRules", "rules": [{ "toolName": "Bash", "ruleContent": "cargo test:*" }], "behavior": "allow", "destination": "localSettings" });
        assert_eq!(offer(1, &suggestion), Some(Offer { id: "1".into(), what: OfferKind::Rule, text: Some("Bash(cargo test:*)".into()) }));
        assert_eq!(offer(0, &json!({ "type": "addDirectories", "directories": ["/x"] })), None);
    }

    #[test]
    fn long_output_is_cut_to_its_beginning() {
        let long = "ä".repeat(OUTPUT_KEPT + 10);
        assert_eq!(output(&json!(long)).map(|t| t.chars().count()), Some(OUTPUT_KEPT));
        assert_eq!(output(&json!([{ "type": "text", "text": "a" }, { "type": "image" }, { "type": "text", "text": "b" }])), Some("a\nb".into()));
        assert_eq!(output(&json!("")), None);
    }

    #[test]
    fn a_bare_family_name_gets_its_version() {
        let told = json!({ "models": [
            { "value": "default", "resolvedModel": "claude-opus-5-6", "displayName": "Default (recommended)" },
            { "value": "opus", "resolvedModel": "claude-opus-5-6", "displayName": "Opus" },
            { "value": "sonnet", "resolvedModel": "claude-sonnet-5-6", "displayName": "Sonnet 5.6" },
            { "value": "opusplan", "resolvedModel": "claude-opus-5-6", "displayName": "Opus Plan Mode" },
        ] });
        let Told::Facts { models, .. } = facts(&told, &mut json!({})) else { panic!("no facts") };
        assert_eq!(models.iter().map(|m| m.label.as_str()).collect::<Vec<_>>(), ["Opus 5.6", "Opus 5.6", "Sonnet 5.6", "Opus Plan Mode"]);
    }
}
