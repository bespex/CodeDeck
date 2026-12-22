//! Leading a session from CodeDeck (docs/GESPRAECH.md): what a tool says in a conversation and what
//! it is told, in neutral words. A tool that offers an interface for programs (lines in, lines
//! out) gets a [`Conversation`] in its adapter; `codedeck talk` runs the tool and passes these
//! messages on, the windows show them. CodeDeck never types into a terminal: a tool without such an
//! interface has no conversation here.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{Launch, Launched};

/// Whether, and when, a message written while a turn runs goes into that turn rather than starting
/// a turn of its own after it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Interject {
    None,
    /// Only while a step of the turn is open (e.g. Claude Code: without one it starts a new turn)
    DuringStep,
    /// Any time while a turn runs (e.g. Codex `turn/steer`)
    Anytime,
}

/// What an adapter does with one line from the tool ([`Conversation::read`]) or one message from a
/// window ([`Conversation::write`]): messages for the windows (`told`), lines to write back to the
/// tool (`send`), and whether a multi-step handshake just finished (`ready`).
#[derive(Default, Clone, Debug, PartialEq)]
pub struct Out {
    pub told: Vec<Told>,
    pub send: Vec<String>,
    /// Set once when the session is ready for prompts/settings after a multi-step handshake
    pub ready: bool,
}

impl Out {
    pub fn told(told: Vec<Told>) -> Self {
        Self { told, ..Default::default() }
    }

    pub fn send(send: Vec<String>) -> Self {
        Self { send, ..Default::default() }
    }
}

/// The part of an adapter that leads a session, see [`super::Harness::conversation`].
pub trait Conversation: Send + Sync {
    /// The command that runs the session for a program to talk to. A first prompt is not part of
    /// it: it is said like every later one.
    fn command(&self, launch: &Launch) -> Launched;
    /// Whether the holder must wait for [`Out::ready`] before sending mode, model or prompts (e.g.
    /// ACP / JSON-RPC tools that need `initialize` → `session/new` first).
    fn waits_until_ready(&self) -> bool {
        false
    }
    /// Lines to write right after the start, before anything is said (e.g. asking for the facts, or
    /// opening the conversation where the tool wants that said rather than given on its command line).
    fn greeting(&self, _launch: &Launch, _memory: &mut Value) -> Vec<String> {
        Vec::new()
    }
    /// One line of the tool, as what it tells and any protocol lines to send back. `memory` is the
    /// adapter's own, kept between lines and shared with [`Self::write`] (e.g. what an open request
    /// asked, to answer it in full).
    fn read(&self, line: &str, memory: &mut Value) -> Out;
    /// What to write to the tool (and any immediate state to tell the windows) for what is said to
    /// the session; empty: the tool has no word for it.
    fn write(&self, said: &Said, memory: &mut Value) -> Out;
    /// Whether, and when, a message written while a turn runs goes into that turn rather than
    /// starting a turn of its own after it. Then [`Self::write`] takes [`Said::Interject`].
    fn interjects(&self) -> Interject {
        Interject::None
    }
    /// Lines as the tool writes them, with what they must tell: the conformance test of all
    /// adapters reads them in this order with one memory.
    #[cfg(test)]
    fn samples(&self) -> Vec<(&'static str, Vec<Told>)>;
}

/// What a conversation tells: from the tool through its adapter, or from `codedeck talk` itself
/// (marked "holder"). The windows build the conversation from these alone.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Told {
    /// What the session offers, once after the start
    Facts {
        models: Vec<Choice>,
        modes: Vec<Choice>,
        model: Option<String>,
        mode: Option<String>,
        /// Its slash commands and skills, as typed after `/` (T118); a prompt starting with one runs it
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        commands: Vec<Command>,
        /// Holder: Unix milliseconds, when the tool said so. A log shown again later tells of then, not of now
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<u64>,
    },
    /// Holder: this prompt went to the session, a turn begins
    Asked {
        text: String,
        images: usize,
        /// Unix milliseconds, when it went to the session: the time a turn is known by
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<u64>,
    },
    /// Holder: this prompt waits for the running turn to end. `now`: it was meant for the running
    /// turn and goes in at its next step; if the turn ends first, it is the next prompt
    Queued {
        id: String,
        text: String,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        now: bool,
    },
    /// Holder: this message went into the running turn (the tool does not tell it back)
    Interjected {
        text: String,
        images: usize,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<u64>,
    },
    /// Holder: a waiting prompt left the queue. `back`: it was not asked (taken back, or the turn
    /// before it was stopped) and goes back to whoever wrote it; else it is asked now (an
    /// [`Told::Asked`] follows)
    Unqueued {
        id: String,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        back: bool,
    },
    /// A piece of text as it is written. Not kept: the whole follows as [`Told::Text`]
    Piece { text: String, parent: Option<String> },
    /// Text of the answer, whole; replaces the pieces since the last one. `parent`: the step (a
    /// subagent) it belongs to
    Text { text: String, parent: Option<String> },
    /// The session does something
    Step { id: String, parent: Option<String>, what: StepKind, title: String, file: Option<String>, detail: Option<String> },
    StepDone { id: String, output: Option<String>, failed: bool },
    /// The session asks and waits; `step` is the step it asks about. `at`: Unix ms when it asked, set
    /// by the holder (how long it waits); none from an adapter
    Request {
        id: String,
        step: Option<String>,
        ask: Ask,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<u64>,
    },
    /// A request is no longer open: answered (holder) or withdrawn by the tool
    Settled { id: String },
    /// Model or mode as they are now; `None`: unchanged
    State { model: Option<String>, mode: Option<String> },
    /// The turn is over. `stopped`: because the user stopped it
    /// `at`: Unix ms when it ended, set by the holder (the duration of a turn); none from an adapter
    TurnDone {
        ok: bool,
        stopped: bool,
        error: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        at: Option<u64>,
    },
    /// The adapter met something it does not understand (a newer version of the tool): the
    /// conversation may be incomplete
    Trouble { text: String },
    /// Holder: the tool's process is gone
    Ended { error: Option<String> },
    /// What the tool said about its account's limits and the session's context, where it says it in
    /// the conversation (a session led from CodeDeck has no status line to say it). Not part of the
    /// conversation: CodeDeck takes it into the account's usage and the session's context. Not kept:
    /// an old figure must not come back when a window reads the conversation later
    Measured {
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        limits: Vec<crate::usage::Window>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        context: Option<super::Context>,
    },
    /// The tool's own id of this conversation, where it chose one itself and not CodeDeck's
    /// ([`super::Launched::keeps_id`] false). Kept like everything told, so that a later holder can
    /// continue that conversation ([`super::Launch::own_id`]); the windows do nothing with it
    Bound { id: String },
    /// Holder, at the end of a turn, just before [`Told::TurnDone`]: what changed in the session's
    /// `.scratch/` while the turn ran, by the files' times, so also what a command wrote there.
    /// `beside`: the files at the top of a folder right below `.scratch/` in which only something
    /// further down changed (a draft revised in its assets is still that draft). Absolute paths
    /// Holder: the conversation came here from its terminal (moved to the deck). What ran there is
    /// not told here, the tool still knows all of it. `at`: Unix ms
    Arrived { at: u64 },
    Scratched {
        changed: Vec<String>,
        #[serde(default, skip_serializing_if = "Vec::is_empty")]
        beside: Vec<String>,
    },
}

impl Told {
    /// Whether a window that comes later must still hear it.
    pub fn kept(&self) -> bool {
        !matches!(self, Told::Piece { .. } | Told::Measured { .. })
    }
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum StepKind {
    Read,
    Write,
    Command,
    Search,
    Web,
    /// A subagent: its own steps name it as their parent
    Agent,
    Other,
}

/// A slash command or skill of the tool: typed as `/<name>` at the start of a prompt.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Command {
    pub name: String,
    /// What it does, in the tool's words
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub about: Option<String>,
    /// What may follow it, in the tool's words (`<file>`)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

/// One of several to choose from (a model, a mode): `id` is the tool's word for it.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Choice {
    pub id: String,
    /// As the tool names it, shown as it is (a model's name); for a mode of a known [`ModeKind`] the
    /// windows use their own words, so that no adapter writes texts the interface must translate
    pub label: String,
    /// Not among the first to offer (an older model)
    #[serde(default)]
    pub more: bool,
    /// What a mode is, in CodeDeck's words; `None` for a model
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<ModeKind>,
    /// A model: the tool's own default rather than one by name. The windows call it "Default" in
    /// their own words; `label` then names the model it stands for now, empty if the tool does not say
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub standard: bool,
}

/// What a mode lets the session do without asking, as far as CodeDeck tells modes apart. A tool's
/// mode that is none of these is [`ModeKind::Other`] and shows under the tool's own label.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum ModeKind {
    /// Reads and plans, changes nothing until the plan is approved
    Plan,
    /// Asks before every change and every command
    Ask,
    /// Changes files without asking, asks before commands
    EditsFree,
    /// Decides itself what is safe, asks only before what is risky
    Auto,
    Other,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "about", rename_all = "snake_case")]
pub enum Ask {
    /// May it do this? `text` is the command or what it wants to do, `reason` why (as the session
    /// says it), `offers` what the tool proposes beyond a plain yes. `no_reason`: the tool's
    /// protocol has no field for a denial reason (hide the "why" input in the UI).
    Permission {
        title: String,
        text: String,
        file: Option<String>,
        reason: Option<String>,
        offers: Vec<Offer>,
        #[serde(default, skip_serializing_if = "std::ops::Not::not")]
        no_reason: bool,
    },
    Question { questions: Vec<Question> },
    /// A plan (Markdown) to approve before it is carried out
    Plan { text: String, offers: Vec<Offer> },
}

/// A yes that goes further than this once.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Offer {
    pub id: String,
    pub what: OfferKind,
    /// For a rule: the rule as the tool words it
    pub text: Option<String>,
}

#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq)]
#[serde(rename_all = "snake_case")]
pub enum OfferKind {
    /// From now on files are changed without asking
    EditsFree,
    /// From now on what the rule names is allowed
    Rule,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Question {
    pub text: String,
    pub header: Option<String>,
    pub options: Vec<Opt>,
    pub multi: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Opt {
    pub label: String,
    pub description: Option<String>,
}

/// What is said to a session.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Said {
    Prompt {
        text: String,
        #[serde(default)]
        images: Vec<Image>,
    },
    Answer { request: String, reply: Reply },
    /// Stop the running turn
    Stop,
    Model { model: String },
    Mode { mode: String },
    /// Into the running turn, read at its next step ([`Conversation::interjects`]); between turns
    /// the holder asks it as a prompt, with a tool that cannot it waits like a prompt
    Interject {
        text: String,
        #[serde(default)]
        images: Vec<Image>,
    },
    /// Holder: take a waiting prompt back, into the field; with `discard` it is gone
    Unqueue {
        id: String,
        #[serde(default)]
        discard: bool,
    },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Image {
    /// E.g. `image/png`
    pub media: String,
    /// Base64
    pub data: String,
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(tag = "is", rename_all = "snake_case")]
pub enum Reply {
    /// Yes; with `offer` the further yes of that id
    Allow {
        #[serde(default)]
        offer: Option<String>,
    },
    /// No; `why` goes to the session
    Deny {
        #[serde(default)]
        why: Option<String>,
    },
    /// The answers to a question, one per question in its order
    Chosen { answers: Vec<Answered> },
}

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Answered {
    /// The options chosen, by label
    #[serde(default)]
    pub labels: Vec<String>,
    /// The user's own words instead of, or besides, an option
    #[serde(default)]
    pub text: Option<String>,
}
