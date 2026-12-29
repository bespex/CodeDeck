// The conversations of the shown project in the window (docs/GESPRAECH.md): one store per session,
// filled from the backend once and kept current by what the holder tells; every part that shows a
// conversation reads the same one.

import { useEffect, useState, useSyncExternalStore } from "react";
import { onTalkChanged, onTalkTold, setMachineSetting, talkHeard, talkSay, type AssistantState, type Session } from "./backend";
import { followMachine } from "./machine";
import { store, type Store } from "./store";
import { openView } from "./view";
import { recall, remember, shownProject } from "./projectMemory";
import { EMPTY_TALK, isOwn, offeredByAll, pagesIn, resultsOf, sessionToShow, takeOffer, taken, talkOf, waitingOn, type Choice, type ModelChanges, type ToolOffer, type Request, type Said, type Talk } from "./talkModel";
import { relativeTo } from "./paths";

export interface TalkState {
  talk: Talk;
  /** A holder runs: the session can be talked to */
  open: boolean;
  /** Its holder takes a message into a running turn */
  interject?: boolean;
  /** Read from the backend at least once */
  known: boolean;
  /** The place of the latest message taken in: one told twice (read and heard) counts once */
  upTo: number;
}

const NONE: TalkState = { talk: EMPTY_TALK, open: false, known: false, upTo: -1 };
const talks = new Map<string, Store<TalkState>>();
let listening = false;

/** Streamed text comes in dozens of pieces a second, and each drew the conversation: gathered this long (ms). */
const PIECES_FOR = 80;
const pieces = new Map<string, { text: string; timer: ReturnType<typeof setTimeout> }>();

/** The pieces gathered for a session go into its conversation, before anything told after them. */
function takePieces(session: string) {
  const held = pieces.get(session);
  if (!held) return;
  dropPieces(session);
  storeOf(session).set((was) => ({ ...was, talk: taken(was.talk, { kind: "piece", text: held.text, parent: null }) }));
}

/** Read whole again: what was gathered before belongs to the state replaced. */
function dropPieces(session: string) {
  clearTimeout(pieces.get(session)?.timer);
  pieces.delete(session);
}

function storeOf(session: string): Store<TalkState> {
  let s = talks.get(session);
  if (!s) talks.set(session, (s = store(NONE)));
  return s;
}

function read(session: string) {
  void talkHeard(session)
    .then((heard) => {
      dropPieces(session);
      storeOf(session).set((was) =>
        // Heard live in the meantime, further than this answer: it is the older one
        was.known && was.upTo > heard.told.length - 1 ? { ...was, open: heard.open, interject: !!heard.interject } : { talk: talkOf(heard.told), open: heard.open, interject: !!heard.interject, known: true, upTo: heard.told.length - 1 },
      );
    })
    .catch((e) => console.warn("conversation not read", session, e));
}

/** One listener for the window, started with the first conversation shown. */
function listen() {
  if (listening) return;
  listening = true;
  onTalkTold(({ session, n, told }) => {
    const s = talks.get(session);
    // Not shown yet: it reads everything when it is
    if (!s || !s.get().known) return;
    if (told.kind === "piece") {
      // A subagent's words are not the answer being written (`taken`)
      if (told.parent) return;
      const held = pieces.get(session);
      if (held) held.text += told.text;
      else pieces.set(session, { text: told.text, timer: setTimeout(() => takePieces(session), PIECES_FOR) });
      return;
    }
    takePieces(session);
    const was = s.get();
    if (n !== null && n <= was.upTo) return;
    // One is missing between what was read and this (it came while reading): read it whole again
    if (n !== null && n > was.upTo + 1) return read(session);
    const talk = taken(was.talk, told);
    s.set({ ...was, talk, upTo: n ?? was.upTo });
    // What waited and was not asked goes back to whoever wrote it, also while another session is shown
    const back = talk.back.slice(was.talk.back.length);
    if (n !== null && back.length) giveBack(session, n, back.map((b) => b.text));
  });
  // Held anew (a session continued) or no longer: what it told may have gaps, read it whole
  onTalkChanged(({ session, open }) => {
    const known = talks.has(session);
    if (known) read(session);
    // The one just started or continued in the deck: its conversation comes to the front and focuses the input.
    // Ignore unrelated reconnects of already-known sessions unless that exact session id was resumed.
    if (open && awaited && awaited.mode === "deck" && Date.now() < awaited.until && (!known || awaited.id === session)) {
      awaited = null;
      showSession(session, true);
      requestComposerFocus();
    }
  });
}

// Pending focus/selection for a session that was just started or resumed
interface AwaitedStart {
  mode: "deck" | "remote";
  tmux: string | null;
  id: string | null;
  before: Set<string>;
  until: number;
}
let awaited: AwaitedStart | null = null;

// Incremented when a newly started deck session opens and should put the cursor right into its composer
const composerFocus = store(0);

/** Requests keyboard focus for the conversation composer once it is mounted and open. */
export const requestComposerFocus = () => composerFocus.set((n) => n + 1);

/** Counter that increments whenever the composer should grab focus. */
export const useComposerFocusRequest = () => composerFocus.use();

/** A session was just started or resumed: remember how it should take focus once it reports.
 *  Deck sessions open the Conversation tab and focus the composer; remote sessions are only selected. */
export function awaitSessionStart(mode: "deck" | "remote", existingIds: string[], id: string | null = null) {
  if (mode === "deck") listen();
  awaited = { mode, tmux: null, id, before: new Set(existingIds), until: Date.now() + 30_000 };
}

/** Attaches the tmux session name returned by `startSession` to the currently awaited start. */
export function bindAwaitedTmux(tmux: string) {
  if (awaited && !awaited.tmux) awaited.tmux = tmux;
}

/** Cancels any pending post-start auto-focus (e.g. when the user manually clicks another session). */
export function cancelAwaitedStart() {
  awaited = null;
}

/** Matches a newly reported or resumed session against the awaited start and applies selection / focus. */
export function matchAwaitedSession(sessions: Session[]): string | null {
  if (!awaited) return null;
  if (Date.now() >= awaited.until) {
    awaited = null;
    return null;
  }
  const target = awaited;
  const hit = sessions.find((s) => {
    if (s.status === "ended") return false;
    // A known session goes on (continued or moved): only that one, not whichever other one runs
    if (target.id) return s.id === target.id;
    if (target.tmux && s.place?.tmux?.session === target.tmux) return true;
    return !target.before.has(s.id);
  });
  if (!hit) return null;
  if (target.mode === "deck") {
    // Wait until it is actually usable in the deck (holder attached)
    if (hit.doors[0] !== "deck") return null;
    awaited = null;
    showSession(hit.id, true);
    requestComposerFocus();
    return hit.id;
  }
  // Remote: only select the session in the list; keep the user's current deck tab
  awaited = null;
  showSession(hit.id, false);
  return hit.id;
}

/** What opens after a remote start: its terminal, the desktop app once it is reachable there, or nothing. */
export type OpensAfter = "terminal" | "desktop" | "none";

// For this computer: the place a new session started in last (the start of a prepared prompt takes it;
// the two buttons in the session column each start at their own place), the tools for which leading
// from the deck is switched off altogether, and what the start fields remember
interface DeckSettings {
  start: boolean;
  off: string[];
  /** The mode last chosen per tool: a new session in the deck starts in it (`tmux.rs` reads it) */
  modes: Record<string, string>;
  /** The model a new session in the deck starts with, per tool; none or "default": the tool's own */
  models: Record<string, string>;
  /** The modes and models a tool offered in its last conversation: the start field offers them before
   *  any session of it runs (the tool tells them only once it runs) */
  known: Record<string, { modes: Choice[]; models: Choice[] }>;
  /** The same per account (its folder): accounts of one tool may be offered different models */
  offers: Record<string, ToolOffer>;
  /** Pinned favourite model ids per tool: shown directly in start field and composer, rest under "More" */
  favorites: Record<string, string[]>;
  /** Last detected model changes per tool (with timestamp), so Settings can re-open the summary */
  lastChanges: Record<string, { at: number; changes: ModelChanges }>;
  /** What opens after a remote start */
  after: OpensAfter;
}
const DECK_KEY = "deckTalk";
const DECK_DEFAULTS: DeckSettings = { start: false, off: [], modes: {}, models: {}, known: {}, offers: {}, favorites: {}, lastChanges: {}, after: "terminal" };
const deck = store<DeckSettings>(DECK_DEFAULTS);
let deckRead = false;
followMachine((m) => {
  deckRead = true;
  deck.set({ ...DECK_DEFAULTS, ...((m[DECK_KEY] as Partial<DeckSettings> | undefined) ?? {}) });
});

export const useDeckSettings = () => deck.use();

/** What an account's tool offers, else what is known of the tool from its other accounts. */
export const offeredTo = (settings: DeckSettings, harness: string, account: string | null | undefined) =>
  (account ? settings.offers?.[account] : undefined) ?? settings.known?.[harness];

export function setDeckSettings(change: Partial<DeckSettings>) {
  const next = { ...deck.get(), ...change };
  deck.set(next);
  void setMachineSetting(DECK_KEY, next);
}

export interface ModelNotice {
  harness: string;
  models: Choice[];
  changes: ModelChanges;
  /** Unix ms when the change was seen; set when re-opened from Settings */
  at?: number;
}

const modelNotice = store<ModelNotice | null>(null);

/** Pending notice when a tool's offered models changed since its last conversation. */
export const useModelNotice = () => modelNotice.use();

/** Opens the model-changes dialog (e.g. from Settings → Coding agents). */
export const openModelNotice = (notice: ModelNotice) => modelNotice.set(notice);

export const dismissModelNotice = () => modelNotice.set(null);

/** Keeps what a tool offers an account (from a conversation), for the start field. `at`: when the tool
 *  said so; without it (a holder or log from before it was told) it counts only while nothing is known. */
export function rememberChoices(harness: string, account: string | null, at: number | null, modes: Choice[], models: Choice[]) {
  // Before the settings are read, writing would put the defaults in their place
  if (!deckRead || !harness || (modes.length === 0 && models.length === 0)) return;
  const current = deck.get();
  const known = current.known ?? {};
  if (at === null) {
    if (!known[harness]) setDeckSettings({ known: { ...known, [harness]: { modes, models } } });
    return;
  }
  const took = takeOffer(current.offers ?? {}, account ?? harness, { harness, at, modes, models });
  if (!took) return;
  const now = offeredByAll(took.offers, harness) ?? { modes, models };
  const next = { offers: took.offers, known: { ...known, [harness]: now } };
  if (!took.changes) return setDeckSettings(next);
  const seen = Date.now();
  setDeckSettings({ ...next, lastChanges: { ...(current.lastChanges ?? {}), [harness]: { at: seen, changes: took.changes } } });
  modelNotice.set({ harness, models: now.models, changes: took.changes, at: seen });
}

/** Whether a new session of this tool starts in the deck, as things are chosen now. */
export const startsInDeck = (harness: string, converse: boolean) => converse && deck.get().start && !deck.get().off.includes(harness);

/** The conversation of a session, kept current while a component shows it. */
export function useTalk(session: string | null): TalkState {
  useEffect(() => {
    if (!session) return;
    listen();
    read(session);
  }, [session]);
  return storeOf(session ?? "").use();
}

/** One fact of a conversation (a word, a number), drawn again only when it changes: for parts that must not
 *  draw with every piece of streamed text, like the tab. */
export function useTalkFact<T extends string | number | boolean | null>(session: string | null, fact: (state: TalkState) => T): T {
  useEffect(() => {
    if (!session) return;
    listen();
    if (!storeOf(session).get().known) read(session);
  }, [session]);
  const s = storeOf(session ?? "");
  return useSyncExternalStore(s.subscribe, () => fact(s.get()));
}

// Drafts and pages a turn laid out that were looked at, per session: `<turn>:<folder or address>` (T123).
// Kept on this computer; a draft seen in one window is seen in all
const SEEN = "codedeck.talk.seen.";
const seenDrafts = store(0);

function seenIn(session: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(SEEN + session) ?? "[]");
  } catch {
    return [];
  }
}

/** Whether a draft (its folder) or a page (its address) of a turn was looked at; and how to say it was. */
export function useDraftSeen(session: string): { seen: (turn: number, what: string) => boolean; see: (turn: number, what: string) => void } {
  seenDrafts.use();
  const list = seenIn(session);
  return {
    seen: (turn, what) => list.includes(`${turn}:${what}`),
    see: (turn, what) => {
      const key = `${turn}:${what}`;
      const now = seenIn(session);
      if (now.includes(key)) return;
      try {
        localStorage.setItem(SEEN + session, JSON.stringify([...now, key].slice(-200)));
      } catch {
        // Without storage it is seen for as long as the window shows it
      }
      seenDrafts.set((n) => n + 1);
    },
  };
}

/** Whether a draft or page of a turn was looked at, outside React. */
export const draftSeen = (session: string, turn: number, what: string) => seenIn(session).includes(`${turn}:${what}`);

/** Whether the last turn, finished, laid out a draft or page not looked at yet: the tab says "View draft". */
export function unseenDraftIn(session: string, talk: Talk, root: string, pages: { url: string; session: string; at: number }[]): boolean {
  const at = talk.turns.length - 1;
  if (at < 0 || !talk.turns[at].done) return false;
  const drafts = resultsOf(talk, at, (path) => relativeTo(root, path)).drafts.map((d) => d.folder);
  const urls = pagesIn(talk, at, session, pages).map((p) => p.url);
  return [...drafts, ...urls].some((what) => !draftSeen(session, at, what));
}

/** Hears that a draft was looked at somewhere (the tab says "View draft" until then). */
export const onDraftSeen = (heard: () => void) => seenDrafts.subscribe(heard);

// The session whose conversation the deck shows. The sessions column chooses it (docs/GESPRAECH.md 5):
// the column is the list, the tab is the sheet
const shown = store<string | null>(null);

/** The session the conversation tab shows (`sessionToShow`); none while the state still tells of the project
 *  the window showed before. */
export function shownIn(state: AssistantState, chosen: string | null): Session | null {
  const project = shownProject();
  return state.root && project && state.root !== project ? null : sessionToShow(state.sessions, chosen);
}

/** The session chosen for the conversation tab; `null`: none yet. */
export const useShownSession = () => shown.use();

/** The window goes from one project to another: the session chosen stays with its project and comes back with
 *  it. Kept across, one of the project above would show in the next one, whose list has it too. Only one of the project's own comes back (user, 2026-12-24): one of
 *  another project shows for as long as one looks at it. `sessions`: those of the project left. */
export function shownSessionMoves(from: string | null, to: string, sessions: Session[]) {
  const chosen = sessions.find((s) => s.id === shown.get());
  remember(from, "shownSession", chosen && !isOwn(chosen) ? null : shown.get());
  // A start still awaited belongs to the project left: any session of the next one would pass for it
  cancelAwaitedStart();
  shown.set(recall<string | null>(to, "shownSession") ?? null);
}

/** Chooses the session the conversation tab shows; with `open` the tab comes to the front. */
export function showSession(session: string, open = false) {
  shown.set(session);
  if (open) openView("conversation");
}

/** Shows a session's conversation with what it asks in sight: "Answer" on its card, "Show" in an interjection (T113). */
export function showRequestOf(session: string) {
  showSession(session, true);
  // Once the tab has drawn it: the band at the running turn
  setTimeout(() => document.querySelector('[data-event="waiting"]')?.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
}

/** What a session asks right now, from its conversation as this window heard it; `null`: nothing, or not heard yet. */
export function useOpenRequest(session: string | null): Request | null {
  const id = useTalkFact(session, (st) => waitingOn(st.talk)?.id ?? null);
  return id && session ? waitingOn(storeOf(session).get().talk) : null;
}

// What one left in a conversation, so that going back to it finds it as it was (docs/GESPRAECH.md 5.1):
// where one read and which turns were opened. For the life of the window; the text written stays longer (below)
interface Left {
  /** Scrolled to, or `null`: at the end, where what comes is followed */
  top: number | null;
  opened: Set<string>;
}
const left = new Map<string, Left>();

function leftOf(session: string): Left {
  let l = left.get(session);
  if (!l) left.set(session, (l = { top: null, opened: new Set() }));
  return l;
}

/** Where one read in this conversation; `null`: at its end. */
export const placeIn = (session: string) => leftOf(session).top;

export function keepPlace(session: string, top: number | null) {
  leftOf(session).top = top;
}

/** Whether a part of a conversation (a turn, its work) is open; it stays so while one looks at other sessions. */
export function useOpenedIn(session: string, part: string): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(() => leftOf(session).opened.has(part));
  return [
    open,
    (next: boolean) => {
      const opened = leftOf(session).opened;
      if (next) opened.add(part);
      else opened.delete(part);
      setOpen(next);
    },
  ];
}

const DRAFTS = "codedeck.talk.draft.";
const GIVEN = "codedeck.talk.given.";
const draftHeard = new Set<(session: string) => void>();

/** Prompts that waited and were not asked (`Talk.back`) go into the text being written to the session, once:
 *  `n` is the place of the message that gave them back, so a second window or a second hearing adds nothing. */
function giveBack(session: string, n: number, texts: string[]) {
  try {
    const given: number[] = JSON.parse(localStorage.getItem(GIVEN + session) ?? "[]");
    if (given.includes(n)) return;
    localStorage.setItem(GIVEN + session, JSON.stringify([...given, n].slice(-50)));
  } catch {
    // Without storage: given once per window, as heard
  }
  keepDraft(session, [draftOf(session).trim(), ...texts].filter(Boolean).join("\n\n"));
}

/** Hears that a session's draft changed: prompts given back into it, or written in another field of the same
 *  session (the overview lies over the project, or stands in a window of its own). Else the field left behind
 *  would still hold what was sent from the other one. */
export function onDraftChanged(session: string, heard: () => void): () => void {
  const here = (changed: string) => changed === session && heard();
  const elsewhere = (e: StorageEvent) => e.key === DRAFTS + session && heard();
  draftHeard.add(here);
  window.addEventListener("storage", elsewhere);
  return () => {
    draftHeard.delete(here);
    window.removeEventListener("storage", elsewhere);
  };
}

/** What was being written to a session, kept across a restart. */
export function draftOf(session: string): string {
  try {
    return localStorage.getItem(DRAFTS + session) ?? "";
  } catch {
    return "";
  }
}

export function keepDraft(session: string, text: string) {
  if (text === draftOf(session)) return;
  try {
    if (text) localStorage.setItem(DRAFTS + session, text);
    else localStorage.removeItem(DRAFTS + session);
  } catch {
    // Without storage the draft lives as long as the window
    return;
  }
  draftHeard.forEach((heard) => heard(session));
}

/** Says something to a session; the answer comes through what it tells. */
export function say(session: string, said: Said): Promise<void> {
  return talkSay(session, said);
}
