// A conversation led from CodeDeck (docs/GESPRAECH.md) as the deck shows it: turns built from what
// the holder tells (`Told`, the neutral messages of `harness/conversation.rs`). Pure, without React
// or the backend, so that `tools/talk-test.mjs` can run it.

export type StepKind = "read" | "write" | "command" | "search" | "web" | "agent" | "other";

/** What a mode lets the session do without asking, as CodeDeck tells modes apart (`ModeKind` in the backend). */
export type ModeKind = "plan" | "ask" | "edits_free" | "auto" | "other";

export interface Choice {
  /** The tool's word for it, said back to the tool */
  id: string;
  /** As the tool names it: shown for a model, and for a mode of the kind "other" */
  label: string;
  more: boolean;
  /** For a mode: what it is, in CodeDeck's words */
  kind?: ModeKind | null;
  /** A model: the tool's own default; `label` names the model it stands for now, empty if unknown */
  standard?: boolean;
}

/** What changed in the models a tool offers since its last conversation. */
export interface ModelChanges {
  added: Choice[];
  removed: Choice[];
  renamed: { id: string; from: string; to: string }[];
  standardChanged: { from: string; to: string } | null;
}

/**
 * Compares a tool's previously known models with the ones it offers now. Returns `null` when
 * nothing changed or when there was no previous list yet (first conversation of that tool).
 */
export function diffModels(before: Choice[], after: Choice[]): ModelChanges | null {
  if (before.length === 0 || after.length === 0) return null;
  const plain = (list: Choice[]) => list.filter((m) => !m.standard);
  const prevById = new Map(plain(before).map((m) => [m.id, m]));
  const nextById = new Map(plain(after).map((m) => [m.id, m]));
  const added = plain(after).filter((m) => !prevById.has(m.id));
  const removed = plain(before).filter((m) => !nextById.has(m.id));
  const renamed = plain(after)
    .filter((m) => {
      const old = prevById.get(m.id);
      return old && old.label !== m.label;
    })
    .map((m) => ({ id: m.id, from: prevById.get(m.id)!.label || m.id, to: m.label || m.id }));
  const prevStd = before.find((m) => m.standard)?.label?.trim() || null;
  const nextStd = after.find((m) => m.standard)?.label?.trim() || null;
  const standardChanged = prevStd && nextStd && prevStd !== nextStd ? { from: prevStd, to: nextStd } : null;
  if (added.length === 0 && removed.length === 0 && renamed.length === 0 && !standardChanged) return null;
  return { added, removed, renamed, standardChanged };
}

/** What an account's tool offered when it last said so. The accounts of one tool may differ. */
export interface ToolOffer {
  harness: string;
  /** Unix ms, when the tool said so */
  at: number;
  modes: Choice[];
  models: Choice[];
}

/** What the accounts of a tool offer together, the newest word first; `null`: nothing known. */
export function offeredByAll(offers: Record<string, ToolOffer>, harness: string): { modes: Choice[]; models: Choice[] } | null {
  const own = Object.values(offers)
    .filter((o) => o.harness === harness)
    .sort((a, b) => b.at - a.at);
  if (own.length === 0) return null;
  const merged = (lists: Choice[][]) => lists.flat().filter((c, i, all) => all.findIndex((x) => x.id === c.id) === i);
  return { modes: merged(own.map((o) => o.modes)), models: merged(own.map((o) => o.models)) };
}

/**
 * Takes in what an account's tool offers. `null` when it is no newer than what is known: a
 * conversation of yesterday, shown again, tells of yesterday's models. `changes` compares with the
 * same account only, and leaves out what another account of the tool made known already.
 */
export function takeOffer(offers: Record<string, ToolOffer>, account: string, offer: ToolOffer): { offers: Record<string, ToolOffer>; changes: ModelChanges | null } | null {
  const before = offers[account];
  if (before && before.at >= offer.at) return null;
  const next = { ...offers, [account]: offer };
  const all = before ? diffModels(before.models, offer.models) : null;
  if (!all) return { offers: next, changes: null };
  const others = Object.entries(offers)
    .filter(([dir, o]) => dir !== account && o.harness === offer.harness)
    .flatMap(([, o]) => o.models);
  const elsewhere = (id: string) => others.some((m) => m.id === id);
  const changes: ModelChanges = {
    added: all.added.filter((m) => !elsewhere(m.id)),
    removed: all.removed.filter((m) => !elsewhere(m.id)),
    renamed: all.renamed.filter((r) => !others.some((m) => m.id === r.id && m.label === r.to)),
    standardChanged: all.standardChanged && others.some((m) => m.standard && m.label.trim() === all.standardChanged!.to) ? null : all.standardChanged,
  };
  const none = changes.added.length === 0 && changes.removed.length === 0 && changes.renamed.length === 0 && !changes.standardChanged;
  return { offers: next, changes: none ? null : changes };
}

/**
 * Groups model variants sharing a base name (`Gemini Neon (Low)`, `Gemini Neon (High)` →
 * `Gemini Neon (Low, High)`) so a change notice stays concise.
 */
export function compactModelNames(models: Choice[]): string[] {
  const order: string[] = [];
  const variants = new Map<string, string[]>();
  const single = new Map<string, string>();
  for (const m of models) {
    const label = m.label || m.id;
    const match = /^(.+?)\s*\(([^()]+)\)$/.exec(label);
    if (match) {
      const base = match[1].trim();
      const variant = match[2].trim();
      if (!variants.has(base)) {
        variants.set(base, []);
        order.push(base);
      }
      const list = variants.get(base)!;
      if (!list.includes(variant)) list.push(variant);
    } else if (!single.has(label)) {
      single.set(label, label);
      order.push(`\0${label}`);
    }
  }
  return order.map((key) => {
    if (key.startsWith("\0")) return key.slice(1);
    const list = variants.get(key)!;
    return `${key} (${list.join(", ")})`;
  });
}

/**
 * Splits a tool's offered models into those shown directly (`primary`) and those tucked under
 * "More" (`more`). When the user pinned favourites for the tool, those (plus the active model) come
 * first; otherwise the tool's own `more` flag decides.
 */
export function splitModels(models: Choice[], favorites: readonly string[] | undefined, activeId: string | null): { primary: Choice[]; more: Choice[] } {
  const favs = (favorites ?? []).filter((id) => models.some((m) => m.id === id));
  if (favs.length > 0) {
    const favSet = new Set(favs);
    const primary = models.filter((m) => favSet.has(m.id) || (activeId !== null && m.id === activeId));
    const primaryIds = new Set(primary.map((m) => m.id));
    return { primary, more: models.filter((m) => !primaryIds.has(m.id)) };
  }
  const primary = models.filter((m) => !m.more || (activeId !== null && m.id === activeId));
  const primaryIds = new Set(primary.map((m) => m.id));
  return { primary, more: models.filter((m) => !primaryIds.has(m.id)) };
}

/**
 * Groups models by base name (`Gemini Neon (High)` → group `Gemini Neon`, variant `High`) for a
 * tidy selector in Settings; models without a parenthesised variant stay in a single flat group
 * (`base: null`).
 */
export function groupModelChoices(models: Choice[]): { base: string | null; items: { choice: Choice; short: string }[] }[] {
  const groups: { base: string | null; items: { choice: Choice; short: string }[] }[] = [];
  const byBase = new Map<string, { base: string | null; items: { choice: Choice; short: string }[] }>();
  let plain: { base: string | null; items: { choice: Choice; short: string }[] } | null = null;
  for (const choice of models) {
    const label = choice.label || choice.id;
    const match = /^(.+?)\s*\(([^()]+)\)$/.exec(label);
    if (match) {
      const base = match[1].trim();
      const short = match[2].trim();
      let g = byBase.get(base);
      if (!g) {
        g = { base, items: [] };
        byBase.set(base, g);
        groups.push(g);
      }
      g.items.push({ choice, short });
    } else {
      if (!plain) {
        plain = { base: null, items: [] };
        groups.push(plain);
      }
      plain.items.push({ choice, short: label });
    }
  }
  return groups;
}

export interface Offer {
  id: string;
  what: "edits_free" | "rule";
  text: string | null;
}

export interface Question {
  text: string;
  header: string | null;
  options: { label: string; description: string | null }[];
  multi: boolean;
}

export type Ask =
  | { about: "permission"; title: string; text: string; file: string | null; reason: string | null; offers: Offer[]; no_reason?: boolean }
  | { about: "question"; questions: Question[] }
  | { about: "plan"; text: string; offers: Offer[] };

/** What a conversation tells, as the backend sends it. */
export type Told =
  | { kind: "facts"; models: Choice[]; modes: Choice[]; model: string | null; mode: string | null; commands?: Command[]; at?: number | null }
  | { kind: "asked"; text: string; images: number; at?: number | null }
  /** `now`: meant for the running turn, goes in at its next step */
  | { kind: "queued"; id: string; text: string; now?: boolean }
  /** Went into the running turn, read at its next step */
  | { kind: "interjected"; text: string; images: number; at?: number | null }
  | { kind: "unqueued"; id: string; back?: boolean }
  | { kind: "piece"; text: string; parent: string | null }
  | { kind: "text"; text: string; parent: string | null }
  | { kind: "step"; id: string; parent: string | null; what: StepKind; title: string; file: string | null; detail: string | null }
  | { kind: "step_done"; id: string; output: string | null; failed: boolean }
  | { kind: "request"; id: string; step: string | null; ask: Ask; at?: number | null }
  | { kind: "settled"; id: string }
  | { kind: "state"; model: string | null; mode: string | null }
  | { kind: "turn_done"; ok: boolean; stopped: boolean; error: string | null; at?: number | null }
  | { kind: "trouble"; text: string }
  | { kind: "ended"; error: string | null }
  /** The tool's own id of the conversation: only for the holder, nothing to show */
  | { kind: "bound"; id: string }
  /** Holder, at the end of a turn: what changed in `.scratch/` meanwhile, also by a command; `beside`: the top
   *  of a folder there in which only something further down changed */
  | { kind: "scratched"; changed: string[]; beside?: string[] }
  /** Holder: the conversation came here from its terminal; what ran there is not told here */
  | { kind: "arrived"; at: number };

export type Reply = { is: "allow"; offer?: string | null } | { is: "deny"; why?: string | null } | { is: "chosen"; answers: { labels: string[]; text?: string | null }[] };

/** What is said to a session. */
export type Said =
  | { kind: "prompt"; text: string; images?: { media: string; data: string }[] }
  /** Into the running turn (`Capabilities.interject`); between turns it is a prompt */
  | { kind: "interject"; text: string; images?: { media: string; data: string }[] }
  | { kind: "answer"; request: string; reply: Reply }
  | { kind: "stop" }
  | { kind: "model"; model: string }
  | { kind: "mode"; mode: string }
  /** Back into the field; with `discard` it is gone */
  | { kind: "unqueue"; id: string; discard?: boolean };

export interface Step {
  id: string;
  /** The step of the subagent it belongs to */
  parent: string | null;
  what: StepKind;
  title: string;
  file: string | null;
  detail: string | null;
  done: boolean;
  failed: boolean;
  output: string | null;
}

export interface Request {
  id: string;
  step: string | null;
  ask: Ask;
  /** Unix milliseconds, when it asked; `null` where it is not known */
  at: number | null;
  /** Still waiting for an answer */
  open: boolean;
}

/** One turn: what was asked, what the session did, what it said. */
export interface Turn {
  prompt: string;
  /** Unix milliseconds, when the prompt went out; `null` where it is not known */
  at: number | null;
  images: number;
  steps: Step[];
  /** What it said in the order it said it; the last one of the session itself is the answer */
  texts: { text: string; parent: string | null }[];
  /** Text being written right now, not whole yet */
  writing: string;
  /** What went into the turn while it ran; `after`: how many of its steps there were then */
  interjected: { text: string; images: number; at: number | null; after: number }[];
  requests: Request[];
  /** What changed in `.scratch/` while it ran, by the files' times (also what a command wrote), and the top
   *  of a folder there changed only further down; absolute, as the holder tells them */
  scratched: string[];
  beside: string[];
  /** `null` while it runs */
  done: { ok: boolean; stopped: boolean; error: string | null; at?: number | null } | null;
}

/** A slash command or skill of the tool, typed as `/<name>` at the start of a prompt. */
export interface Command {
  name: string;
  about?: string | null;
  hint?: string | null;
}

export interface Talk {
  turns: Turn[];
  /** Where it came into the deck from its terminal: before which turn (its count of turns then), and when */
  arrivals: { before: number; at: number }[];
  /** Prompts waiting for the running turn; `now`: meant for it, they go in at its next step */
  queued: { id: string; text: string; now?: boolean }[];
  /** Prompts that waited and were not asked (taken back, the turn before stopped, the session ended):
   *  they go back into the field */
  back: { id: string; text: string }[];
  models: Choice[];
  modes: Choice[];
  model: string | null;
  mode: string | null;
  /** Its slash commands and skills */
  commands: Command[];
  /** When the tool said what it offers (Unix ms); `null`: not known */
  offeredAt: number | null;
  /** What the adapter did not understand */
  trouble: string[];
  /** The tool's process is gone (the conversation can be continued) */
  ended: boolean;
}

export const EMPTY_TALK: Talk = { turns: [], arrivals: [], queued: [], back: [], models: [], modes: [], model: null, mode: null, commands: [], offeredAt: null, trouble: [], ended: false };

const newTurn = (prompt: string, images: number, at: number | null = null): Turn => ({ prompt, at, images, steps: [], texts: [], writing: "", interjected: [], requests: [], scratched: [], beside: [], done: null });

/** The conversation after one more message. Gives a new object, changes nothing in place. */
export function taken(talk: Talk, told: Told): Talk {
  // What is told about a turn goes to the running one; something told before any prompt (a
  // session continued, a slash command's echo) opens one without a prompt
  const inTurn = (change: (turn: Turn) => Turn): Talk => {
    const last = talk.turns[talk.turns.length - 1];
    const open = last && !last.done ? last : null;
    const turns = open ? talk.turns.slice(0, -1) : talk.turns;
    return { ...talk, ended: false, turns: [...turns, change(open ?? newTurn("", 0))] };
  };
  switch (told.kind) {
    case "facts":
      return { ...talk, ended: false, models: told.models, modes: told.modes, model: told.model ?? talk.model, mode: told.mode ?? talk.mode, commands: told.commands ?? talk.commands, offeredAt: told.at ?? null };
    case "state":
      return { ...talk, model: told.model ?? talk.model, mode: told.mode ?? talk.mode };
    case "asked":
      return { ...talk, ended: false, turns: [...talk.turns, newTurn(told.text, told.images, told.at ?? null)] };
    case "queued":
      return { ...talk, queued: [...talk.queued, { id: told.id, text: told.text, ...(told.now ? { now: true } : {}) }] };
    case "interjected":
      return inTurn((t) => ({ ...t, interjected: [...t.interjected, { text: told.text, images: told.images, at: told.at ?? null, after: t.steps.length }] }));
    case "unqueued":
      return { ...talk, queued: talk.queued.filter((q) => q.id !== told.id), back: told.back ? [...talk.back, ...talk.queued.filter((q) => q.id === told.id)] : talk.back };
    case "piece":
      // A subagent's words are not the answer being written
      return told.parent ? talk : inTurn((t) => ({ ...t, writing: t.writing + told.text }));
    case "text":
      return inTurn((t) => ({ ...t, writing: told.parent ? t.writing : "", texts: [...t.texts, { text: told.text, parent: told.parent }] }));
    case "step":
      return inTurn((t) => ({ ...t, steps: [...t.steps, { id: told.id, parent: told.parent, what: told.what, title: told.title, file: told.file, detail: told.detail, done: false, failed: false, output: null }] }));
    case "step_done":
      return inTurn((t) => ({ ...t, steps: t.steps.map((s) => (s.id === told.id ? { ...s, done: true, failed: told.failed, output: told.output } : s)) }));
    case "request":
      return inTurn((t) => ({ ...t, requests: [...t.requests, { id: told.id, step: told.step, ask: told.ask, at: told.at ?? null, open: true }] }));
    case "settled":
      return { ...talk, turns: talk.turns.map((t) => (t.requests.some((r) => r.id === told.id && r.open) ? { ...t, requests: t.requests.map((r) => (r.id === told.id ? { ...r, open: false } : r)) } : t)) };
    case "arrived":
      return { ...talk, arrivals: [...talk.arrivals, { before: talk.turns.length, at: told.at }] };
    case "scratched":
      return inTurn((t) => ({ ...t, scratched: [...new Set([...t.scratched, ...told.changed])], beside: [...new Set([...t.beside, ...(told.beside ?? [])])] }));
    case "turn_done":
      return inTurn((t) => closed(t, { ok: told.ok, stopped: told.stopped, error: told.error, at: told.at ?? null }));
    case "trouble":
      return { ...talk, trouble: talk.trouble.includes(told.text) ? talk.trouble : [...talk.trouble, told.text] };
    case "ended": {
      // Nothing waits for a process that is gone
      const last = talk.turns[talk.turns.length - 1];
      const turns = last && !last.done ? [...talk.turns.slice(0, -1), closed(last, { ok: false, stopped: false, error: told.error })] : talk.turns;
      return { ...talk, turns, queued: [], back: [...talk.back, ...talk.queued], ended: true };
    }
    default:
      // A kind a newer backend tells: left out, not an error
      return talk;
  }
}

/** A turn that is over: nothing in it is still being written, asked or done. */
function closed(turn: Turn, done: NonNullable<Turn["done"]>): Turn {
  const rest = turn.writing.trim() ? [...turn.texts, { text: turn.writing, parent: null }] : turn.texts;
  return { ...turn, done, writing: "", texts: rest, requests: turn.requests.map((r) => ({ ...r, open: false })), steps: turn.steps.map((s) => (s.done ? s : { ...s, done: true })) };
}

/** The conversation from everything told. */
export function talkOf(told: Told[]): Talk {
  return told.reduce(taken, EMPTY_TALK);
}

/** What the session answered in a turn: its last own words (not a subagent's). */
export function answerOf(turn: Turn): string | null {
  const own = turn.texts.filter((t) => !t.parent);
  return own.length ? own[own.length - 1].text : null;
}

/** What it said on the way, before its answer: shown with the work, not as the answer. */
export function asidesOf(turn: Turn): string[] {
  const own = turn.texts.filter((t) => !t.parent);
  return own.slice(0, -1).map((t) => t.text);
}

/** The files a turn wrote, each once, in the order of the first write. */
export function writtenIn(turn: Turn): string[] {
  const files = turn.steps.filter((s) => s.what === "write" && s.file && !s.failed).map((s) => s.file as string);
  return [...new Set(files)];
}

/** A draft a turn laid out to be looked at (I27): a folder right below `.scratch/`, as the workbench counts it,
 *  or below the `.scratch/` of a folder in the project (a project in a folder of several). */
export interface TurnDraft {
  /** `.scratch/<name>` or `<folder>/.scratch/<name>`, project-relative */
  folder: string;
  /** The folder whose `.scratch/` holds it, when not the project's own */
  within?: string;
  /** What it wrote at the folder's top that one looks at, index.* first */
  entries: string[];
  /** Its pictures (icons, screenshots), at the top or below */
  pictures: string[];
  /** An earlier turn of this conversation wrote into it already */
  revised: boolean;
}

const VIEWABLE = /\.(html?|md|markdown|txt|pdf|tsx|jsx|csv|tsv|png|jpe?g|gif|webp|svg)$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|svg)$/i;
/** CodeDeck's own folders in `.scratch/`: no drafts */
const OWN = ["handovers", "reviews", "prompts"];

/**
 * The drafts among the files a turn wrote (project-relative): each folder right below `.scratch/` it
 * wrote something to look at into, at its top, or anything at all further down: then `beside` names its top
 * (it was there before, so the draft is revised). `before`: what earlier turns wrote, for "revised".
 */
export function draftsIn(files: string[], before: string[] = [], beside: string[] = []): TurnDraft[] {
  const folderOf = (path: string) => {
    const parts = path.split("/");
    const at = parts.indexOf(".scratch");
    if (at < 0 || parts.length < at + 3 || parts.slice(0, at).some((p) => p.startsWith(".") || p === "node_modules")) return null;
    return OWN.includes(parts[at + 1]) ? null : parts.slice(0, at + 2).join("/");
  };
  const folders = new Map<string, string[]>();
  for (const f of files) {
    const folder = folderOf(f);
    if (folder) folders.set(folder, [...(folders.get(folder) ?? []), f]);
  }
  const index = (p: string) => (/\/index\.[^/]+$/i.test(p) ? 0 : 1);
  const drafts: TurnDraft[] = [];
  for (const [folder, wrote] of folders) {
    const kept = beside.filter((f) => folderOf(f) === folder);
    const list = [...new Set([...wrote, ...kept])];
    const entries = list.filter((f) => !f.slice(folder.length + 1).includes("/") && VIEWABLE.test(f)).sort((a, b) => index(a) - index(b) || a.localeCompare(b, undefined, { numeric: true }));
    const pictures = list.filter((f) => PICTURE.test(f));
    if (entries.length === 0) continue;
    const within = folder.startsWith(".scratch/") ? undefined : folder.slice(0, folder.indexOf("/.scratch/"));
    drafts.push({ folder, ...(within ? { within } : {}), entries, pictures, revised: kept.length > 0 || before.some((f) => folderOf(f) === folder) });
  }
  return drafts;
}

/** What a turn laid out to be looked at: its drafts (project-relative, via `rel`) and what it read and ran. */
export interface TurnResults {
  drafts: TurnDraft[];
  /** What it wrote outside its drafts, project-relative, each once */
  written: string[];
  /** Files it read and folders it searched, project-relative, each once, not those it wrote */
  read: string[];
  /** Its commands, with how they ended */
  commands: { title: string; failed: boolean; done: boolean }[];
  /** What it asked and was answered (or that went with the end of the turn) */
  asked: string[];
}

/** The results of turn `at`; `rel` makes a tool's path project-relative. */
export function resultsOf(talk: Talk, at: number, rel: (path: string) => string): TurnResults {
  const turn = talk.turns[at];
  const files = writtenIn(turn).map(rel);
  // What a command changed in `.scratch/` counts for the drafts too (the holder tells it at the turn's end)
  const touched = (t: Turn) => [...writtenIn(t), ...(t.scratched ?? [])].map(rel);
  const before = talk.turns.slice(0, at).flatMap(touched);
  const drafts = draftsIn([...new Set(touched(turn))], before, (turn.beside ?? []).map(rel));
  const inDraft = (f: string) => drafts.some((d) => f.startsWith(`${d.folder}/`));
  const read = [...new Set(turn.steps.filter((s) => (s.what === "read" || s.what === "search") && s.file).map((s) => rel(s.file as string)))].filter((f) => !files.includes(f));
  const asked = turn.requests.filter((r) => !r.open).map((r) => (r.ask.about === "permission" ? r.ask.text : r.ask.about === "plan" ? "plan" : (r.ask.questions[0]?.text ?? "")));
  return {
    drafts,
    written: files.filter((f) => !inDraft(f)),
    read,
    commands: turn.steps.filter((s) => s.what === "command").map((s) => ({ title: s.title, failed: s.failed, done: s.done })),
    asked,
  };
}

/** Pages a session published during a turn: named between its prompt and shortly after its end (the end
 *  of a turn is when CodeDeck reads the links), and before the next turn began. */
export function pagesIn<P extends { session: string; at: number }>(talk: Talk, at: number, session: string, pages: P[]): P[] {
  const turn = talk.turns[at];
  if (turn.at === null || !turn.done) return [];
  const next = talk.turns[at + 1]?.at ?? Infinity;
  const until = Math.min((turn.done.at ?? turn.at) + 120_000, next);
  return pages.filter((p) => p.session === session && p.at >= turn.at! && p.at <= until);
}

/** The work of a turn in numbers, for its one line. */
export function workOf(turn: Turn): { steps: number; files: number; commands: number; agents: number; running: Step | null } {
  const running = [...turn.steps].reverse().find((s) => !s.done) ?? null;
  return {
    steps: turn.steps.length,
    files: writtenIn(turn).length,
    commands: turn.steps.filter((s) => s.what === "command").length,
    agents: turn.steps.filter((s) => s.what === "agent").length,
    running: turn.done ? null : running,
  };
}

/** The request a conversation waits on, if any: the oldest still open. */
export function waitingOn(talk: Talk): Request | null {
  for (const turn of talk.turns) {
    const open = turn.requests.find((r) => r.open);
    if (open) return open;
  }
  return null;
}

/** How long something took, as the line between turns says it: "40 s", "3 min", "1 h 5 min". `words`
 *  gives the units, so that this stays free of the interface's language. */
export function spanOf(ms: number, words: { s: string; min: string; h: string } = { s: "s", min: "min", h: "h" }): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} ${words.s}`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} ${words.min}`;
  return min % 60 ? `${Math.floor(min / 60)} ${words.h} ${min % 60} ${words.min}` : `${min / 60} ${words.h}`;
}

/** A running time on a clock: "0:42", "12:05", "1:02:05". */
export function clockOf(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${Math.floor(s / 60)}:${two(s % 60)}`;
}

/** Whether a session is the project's own: neither started in a folder outside it nor in a listed project
 *  inside it. The folder is project-relative inside the project, absolute outside it. */
export const isOwn = (s: { cwd: string; home?: string | null; foreign?: boolean }) => !s.foreign && !(s.home ?? s.cwd).startsWith("/");

/** The session the conversation shows: the one chosen, else the latest led from the deck that belongs to the
 *  project. One that runs in another folder ("From folders outside", "From projects inside") shows only when it was chosen: a project
 *  opened with the conversation of the project above it (user, 2026-12-19). */
export function sessionToShow<S extends { id: string; doors: string[]; started: number; cwd: string; home?: string | null; foreign?: boolean }>(sessions: S[], chosen: string | null): S | null {
  const found = sessions.find((s) => s.id === chosen);
  if (found) return found;
  const own = sessions.filter((s) => s.doors[0] === "deck" && isOwn(s));
  return own.reduce<S | null>((best, s) => (!best || s.started > best.started ? s : best), null);
}

/** What "Continue" says to a session whose turn the account's limit cut off (not translated: the AI reads it). */
export const GO_ON = "My usage limit cut off your last turn. It has reset since: please go on where you left off.";

/** Whether a turn runs right now. */
export function busy(talk: Talk): boolean {
  const last = talk.turns[talk.turns.length - 1];
  return !!last && !last.done;
}
