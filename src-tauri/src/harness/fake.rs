//! A tool that does not exist, for tests: it proves that the core needs nothing of a real one.
//! Its messages look unlike any real tool's on purpose (`who`, `did`, `in`, `path`, `text`).

use std::path::Path;

use serde_json::Value;

use super::conversation::{Ask, Choice, Interject, Out, Reply, Said, Told};
use super::{Capabilities, Connection, Event, EventKind, Harness, Launch, SessionInfo};

pub struct Fake;

impl Harness for Fake {
    fn id(&self) -> &'static str {
        "fake"
    }

    fn name(&self) -> &'static str {
        "Fake Tool"
    }

    fn short_name(&self) -> &'static str {
        "Fake"
    }

    /// No start, no background, no desktop app: what a tool lacks must not be offered
    fn declared(&self) -> Capabilities {
        Capabilities {
            live_status: true,
            before_write: true,
            start_rules: true,
            past_sessions: true,
            usage: false,
            desktop_profiles: false,
            launch: false,
            background: false,
            desktop: false,
            read_only: false,
            report: false,
            converse: false,
            interject: false,
        }
    }

    fn connections(&self) -> Vec<Connection> {
        Vec::new()
    }

    fn connect(&self, account: &str, _on: bool) -> Result<(), String> {
        Err(format!("{account}: nothing to connect"))
    }

    fn translate(&self, raw: &Value) -> Option<Event> {
        let kind = match raw["did"].as_str()? {
            "started" => EventKind::SessionStarted,
            "asked" => EventKind::PromptSubmitted,
            "will-write" => EventKind::BeforeWrite,
            "wrote" => EventKind::AfterWrite,
            "asks" => EventKind::Waiting,
            "done" => EventKind::TurnDone,
            "left" => EventKind::SessionEnded,
            _ => return None,
        };
        let text = |key: &str| raw[key].as_str().map(String::from);
        let asked = kind == EventKind::PromptSubmitted;
        Some(Event {
            harness: self.id().to_string(),
            session: text("who")?,
            kind,
            home: None,
            cwd: text("in"),
            file: text("path"),
            tool: text("with"),
            prompt: text("text").filter(|_| asked),
            message: text("text").filter(|_| !asked),
            report: text("said"),
            log: None,
            writes: raw["out"].as_array().into_iter().flatten().filter_map(|v| v.as_str().map(String::from)).collect(),
            resumed: raw["again"] == true,
            background: raw["tasks"].as_array().map(|ids| {
                ids.iter().filter_map(|v| v.as_str()).map(|id| super::Background { id: id.into(), kind: "shell".into(), text: id.into() }).collect()
            }),
            task_ended: text("ended"),
            detail: text("detail"),
            account: text("account"),
            model: None,
            place: None,
        })
    }

    fn reply(&self, _event: &Event, _handed: &[String]) -> Option<String> {
        None
    }

    #[cfg(test)]
    fn samples(&self) -> Vec<Value> {
        ["started", "asked", "will-write", "wrote", "asks", "done", "left"]
            .iter()
            .map(|did| serde_json::json!({ "who": "a1", "did": did, "in": "/p", "path": "/p/a.rs", "text": "x" }))
            .collect()
    }

    /// One session that worked in the project's `docs` folder before.
    fn past_sessions(&self, project: &Path) -> Vec<SessionInfo> {
        vec![SessionInfo {
            id: "old".to_string(),
            cwd: Some(project.join("docs")),
            last: 2,
            title: Some("Earlier work".to_string()),
            model: Some("fake-1".to_string()),
            account: Some("/fake/account".to_string()),
            context: Some(super::Context { used: 1200, window: None }),
            prompt: Some("Write notes".to_string()),
            writes: vec![(project.join("docs/notes.md"), 1)],
            report: None,
            remote: None,
        }]
    }

    fn read_log(&self, _log: &Path) -> Option<SessionInfo> {
        None
    }
}

/// The test tool, but one CodeDeck can start: its command is `fake-tool <id>`.
pub struct Starter;

impl Harness for Starter {
    fn id(&self) -> &'static str {
        "starter"
    }
    fn name(&self) -> &'static str {
        "Starter Tool"
    }
    fn short_name(&self) -> &'static str {
        "Starter"
    }
    fn declared(&self) -> Capabilities {
        Fake.declared()
    }
    fn connections(&self) -> Vec<Connection> {
        Vec::new()
    }
    fn connect(&self, account: &str, on: bool) -> Result<(), String> {
        Fake.connect(account, on)
    }
    fn translate(&self, raw: &Value) -> Option<Event> {
        Fake.translate(raw)
    }
    fn reply(&self, _event: &Event, _handed: &[String]) -> Option<String> {
        None
    }
    fn past_sessions(&self, _project: &Path) -> Vec<SessionInfo> {
        Vec::new()
    }
    fn read_log(&self, _log: &Path) -> Option<SessionInfo> {
        None
    }
    fn launcher(&self) -> Option<&dyn super::Launcher> {
        Some(self)
    }
    fn conversation(&self) -> Option<&dyn super::Conversation> {
        Some(self)
    }
}

/// The made-up tool as a program to talk to: a shell loop that answers words with words. `say x`
/// is answered at once, `ask x` asks first and waits for `yes` or `no`, `stop` ends the turn. `work x`
/// opens a step and waits; `also x` is an interjection, answered within the turn, which then ends (`also late`:
/// as if it came just after the step, the tool ends the turn and begins one of its own with it).
const TALKING_TOOL: &str = r#"while read -r verb rest; do case "$verb" in
  facts) echo "facts fake-1 fake-2";;
  say) echo "part $rest"; echo "text $rest"; echo done;;
  ask) echo "wants r1 $rest";;
  yes) echo "text allowed"; echo done;;
  no) echo "text refused $rest"; echo done;;
  stop) echo stopped;;
  bind) echo "bound again-$rest";;
  leave) exit 3;;
  work) echo "step w1 $rest";;
  also) if [ "$rest" = late ]; then echo "stepdone w1"; echo done; echo "text late"; echo done; else echo "text also $rest"; echo "stepdone w1"; echo done; fi;;
esac; done"#;

impl super::Conversation for Starter {
    fn command(&self, _launch: &super::Launch) -> super::Launched {
        super::Launched { argv: vec!["sh".into(), "-c".into(), TALKING_TOOL.into()], env: Vec::new(), keeps_id: true }
    }

    /// Like a tool that names its conversations itself: a continued one is opened under the id it had
    /// (and says so, a little changed, for the test to see it went that way)
    fn greeting(&self, launch: &Launch, _memory: &mut Value) -> Vec<String> {
        std::iter::once("facts".to_string()).chain(launch.own_id.map(|id| format!("bind {id}"))).collect()
    }

    fn read(&self, line: &str, memory: &mut Value) -> Out {
        let (verb, rest) = line.split_once(' ').unwrap_or((line, ""));
        Out::told(match verb {
            "facts" => {
                let models = rest.split(' ').map(|m| Choice { id: m.into(), label: m.into(), more: false, kind: None, standard: false }).collect();
                vec![Told::Facts { models, modes: Vec::new(), model: None, mode: None, commands: Vec::new(), at: None }]
            }
            "part" => vec![Told::Piece { text: rest.into(), parent: None }],
            "text" => vec![Told::Text { text: rest.into(), parent: None }],
            "wants" => {
                let (id, what) = rest.split_once(' ').unwrap_or((rest, ""));
                *memory = serde_json::json!({ "open": id });
                vec![Told::Request { at: None, id: id.into(), step: None, ask: Ask::Permission { title: "Do".into(), text: what.into(), file: None, reason: None, offers: Vec::new(), no_reason: false } }]
            }
            "done" => vec![Told::TurnDone { ok: true, stopped: false, error: None, at: None }],
            "stopped" => vec![Told::TurnDone { ok: true, stopped: true, error: None, at: None }],
            "bound" => vec![Told::Bound { id: rest.into() }],
            "step" => {
                let (id, what) = rest.split_once(' ').unwrap_or((rest, ""));
                vec![Told::Step { id: id.into(), parent: None, what: super::conversation::StepKind::Command, title: what.into(), file: None, detail: None }]
            }
            "stepdone" => vec![Told::StepDone { id: rest.into(), output: None, failed: false }],
            _ => Vec::new(),
        })
    }

    fn write(&self, said: &Said, memory: &mut Value) -> Out {
        Out::send(match said {
            Said::Prompt { text, .. } => vec![text.clone()],
            Said::Answer { request, reply } if memory["open"] == request.as_str() => {
                *memory = Value::Null;
                vec![match reply {
                    Reply::Deny { why } => format!("no {request} {}", why.as_deref().unwrap_or_default()),
                    _ => format!("yes {request}"),
                }]
            }
            Said::Interject { text, .. } => vec![format!("also {text}")],
            Said::Stop => vec!["stop".into()],
            Said::Model { model } => vec![format!("model {model}")],
            _ => Vec::new(),
        })
    }

    fn interjects(&self) -> Interject {
        Interject::DuringStep
    }

    fn samples(&self) -> Vec<(&'static str, Vec<Told>)> {
        let permission = Ask::Permission { title: "Do".into(), text: "it".into(), file: None, reason: None, offers: Vec::new(), no_reason: false };
        vec![
            ("facts fake-1", vec![Told::Facts { models: vec![Choice { id: "fake-1".into(), label: "fake-1".into(), more: false, kind: None, standard: false }], modes: Vec::new(), model: None, mode: None, commands: Vec::new(), at: None }]),
            ("part Hel", vec![Told::Piece { text: "Hel".into(), parent: None }]),
            ("text Hello", vec![Told::Text { text: "Hello".into(), parent: None }]),
            ("wants r1 it", vec![Told::Request { at: None, id: "r1".into(), step: None, ask: permission }]),
            ("done", vec![Told::TurnDone { ok: true, stopped: false, error: None, at: None }]),
            ("hums", vec![]),
        ]
    }
}

impl super::Launcher for Starter {
    fn launch(&self, launch: &super::Launch) -> super::Launched {
        let env = launch.account.map(|a| ("FAKE_ACCOUNT".to_string(), a.to_string())).into_iter().collect();
        super::Launched { argv: vec!["fake-tool".into(), launch.id.into()], env, keeps_id: true }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Messages as the made-up tool sends them.
    #[test]
    fn translates_its_own_messages() {
        let raw = [
            r#"{"who":"a1","did":"asked","in":"/p","text":"Tidy up"}"#,
            r#"{"who":"a1","did":"will-write","in":"/p","path":"/p/a.rs","with":"patch"}"#,
            r#"{"who":"a1","did":"asks","in":"/p","text":"May I?"}"#,
            r#"{"who":"a1","did":"thinks","in":"/p"}"#,
        ];
        let events: Vec<Option<Event>> = raw.iter().map(|r| Fake.translate(&serde_json::from_str(r).unwrap())).collect();
        assert_eq!(events[0].as_ref().map(|e| (e.kind, e.prompt.as_deref(), e.message.as_deref())), Some((EventKind::PromptSubmitted, Some("Tidy up"), None)));
        assert_eq!(events[1].as_ref().map(|e| (e.kind, e.file.as_deref(), e.tool.as_deref())), Some((EventKind::BeforeWrite, Some("/p/a.rs"), Some("patch"))));
        assert_eq!(events[2].as_ref().map(|e| (e.kind, e.message.as_deref())), Some((EventKind::Waiting, Some("May I?"))));
        assert!(events[3].is_none());
        assert_eq!(Fake.reply(events[0].as_ref().unwrap(), &["text".to_string()]), None);
    }
}
