// What CodeDeck hears from coding assistants: the sessions in the project, whether their tools
// are connected. No tool is named here or in the
// components: names and what is offered come from `HarnessInfo` and its capabilities.

import { createContext, useContext, useEffect, useState } from "react";
import { assistantState, harnessConnections, onAssistantChanged, onConnectionsChanged, type AssistantState, type Connection, type HarnessInfo } from "./backend";
import { store } from "./store";

/** A session's name as the user sees it: the title it was given or took, else its short name. */
export const sessionName = (s: { title?: string | null; short: string }): string => s.title ?? s.short;

const EMPTY: AssistantState = { canStart: false, heard: false, usage: [], harnesses: [], harness: "", sessions: [], identities: [], ruled: null, found: { outside: [], pages: [] }, handovers: [] };

/** Stands in until the backend told which tools there are: no name, nothing on offer. */
const UNKNOWN: HarnessInfo = {
  id: "",
  name: "The assistant",
  shortName: "Assistant",
  capabilities: { liveStatus: false, beforeWrite: false, startRules: false, pastSessions: false, usage: false, desktopProfiles: false, launch: false, background: false, desktop: false, readOnly: false, report: false, converse: false, interject: false },
};

/** The tool texts and offers in the window go by: the project's (`AssistantState.harness`, the one
 *  its sessions start with), else the default one. */
export const projectHarness = (state: AssistantState): HarnessInfo => state.harnesses.find((h) => h.id === state.harness) ?? state.harnesses[0] ?? UNKNOWN;

// The latest state, for a handler that wants it when clicked (the diagnostics) and must not draw
// with every event for that
let latestState: AssistantState = EMPTY;
export const currentAssistant = () => latestState;

export function useAssistant(): AssistantState {
  const [state, setState] = useState<AssistantState>(EMPTY);
  latestState = state;
  useEffect(() => {
    let alive = true;
    assistantState()
      .then((s) => alive && setState(s))
      .catch(() => {});
    // Every hook event of a working session sends the whole state, several a second; each re-rendered
    // the whole window. The first after a quiet moment shows at once, those right after it are taken
    // together, the latest wins (2026-12-04)
    let last = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let latest: AssistantState | null = null;
    const apply = () => {
      timer = undefined;
      last = performance.now();
      if (alive && latest) setState(latest);
    };
    const stop = onAssistantChanged((next) => {
      latest = next;
      if (timer) return;
      const wait = THROTTLE_MS - (performance.now() - last);
      if (wait <= 0) apply();
      else timer = setTimeout(apply, wait);
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      stop();
    };
  }, []);
  return state;
}

/** How often the sessions' state re-renders the window at most, in milliseconds. */
const THROTTLE_MS = 200;

/** The tools' connections per account, shared by every component that shows them. */
export interface Connections {
  /** `null` while asking */
  setups: Connection[] | null;
  /** At least one account reports */
  connected: boolean;
  /** After connecting or disconnecting: the new state for everyone */
  update: (setups: Connection[]) => void;
}

const shared = store<Connection[] | null>(null);
const publish = (setups: Connection[]) => shared.set(setups);

// Another window (the settings, the welcome) connected or disconnected a tool: ask again, once per window
let heard = false;
const hearOthers = () => {
  if (heard) return;
  heard = true;
  onConnectionsChanged(() => void harnessConnections().then(publish).catch(() => {}));
};

export function useConnections(): Connections {
  const setups = shared.use();
  useEffect(() => {
    hearOthers();
    if (!shared.get()) harnessConnections().then(publish).catch(() => {});
  }, []);
  return { setups, connected: !!setups?.some((s) => s.installed), update: publish };
}

/** Files the assistant wrote, project-relative, with the time (ms) of the latest write. */
export function touchedFiles(state: AssistantState): Map<string, number> {
  const touched = new Map<string, number>();
  for (const s of state.sessions) {
    for (const t of s.touched) touched.set(t.path, Math.max(t.at, touched.get(t.path) ?? 0));
  }
  return touched;
}

/** A session's id, short: its end, since ids made from the time (Codex) share their beginning. */
export const shortId = (id: string) => id.replace(/-/g, "").slice(-8);

/** What tells a session apart wherever it shows up. */
export interface SessionMark {
  /** The session's id where its sign may be changed (a right click on it, T5) */
  id?: string;
  /** The user chose its colour or short name */
  styled?: boolean;
  /** A CSS colour */
  color: string;
  short: string;
  title: string | null;
  /** The other listed project the session runs in; `null` for one of this project's own. An umbrella
   *  project like ~/projects/bespex sees the sessions of the projects below it (`below`), and a project
   *  below it those of the umbrella (`above`) */
  elsewhere?: Elsewhere | null;
}

export interface Elsewhere {
  name: string;
  color: string;
  /** `beside`: neither holds the other; the session only changed or visited something here */
  where: "below" | "above" | "beside";
}

/** A project that may hold sessions of projects below it: what is needed to tell them apart. */
export interface SubCandidate {
  path: string;
  name: string;
  color: string;
  listed: boolean;
}

/**
 * The other listed project a session runs in, from its folder (project-relative, or absolute when
 * outside `root`): one below `root` (the innermost) or, failing that, the one outside it that holds
 * the folder (above `root` or beside it). `null` when it runs in `root` itself.
 */
export function elsewhereOf(root: string, cwd: string, projects: SubCandidate[], home?: string): Elsewhere | null {
  if (!cwd) return null;
  const at = cwd.startsWith("/") ? cwd : `${root}/${cwd}`;
  const holds = (p: SubCandidate) => at === p.path || at.startsWith(`${p.path}/`);
  const longest = (list: SubCandidate[]) => list.sort((a, b) => b.path.length - a.path.length)[0];
  const listed = projects.filter((p) => p.listed && p.path !== root);
  const below = longest(listed.filter((p) => p.path.startsWith(`${root}/`) && holds(p)));
  if (below) return { name: below.name, color: below.color, where: "below" };
  // Others only when it runs outside `root`: a subfolder of this project (e.g. `src-tauri`) lies in the
  // umbrella too, but it is this project's (practice test 2026-11-30: after a restart, when the folder came
  // from the log's latest entry, a session in a subfolder said "runs in bespex (above)")
  const inRoot = at === root || at.startsWith(`${root}/`);
  if (inRoot) return null;
  const other = longest(listed.filter(holds));
  if (other) return { name: other.name, color: other.color, where: root.startsWith(`${other.path}/`) ? "above" : "beside" };
  // A folder that is no project on the list (the home folder, a folder of projects): said as its path, so
  // that no such session looks like one of this project's (user, 2026-12-18: one from ~ said nothing)
  const name = home && (at === home || at.startsWith(`${home}/`)) ? `~${at.slice(home.length)}` : at;
  return { name, color: "var(--color-slate-500, #64748b)", where: at === "/" || root.startsWith(`${at}/`) ? "above" : "beside" };
}

/** The sessions' marks for every component, and the session the mouse is on in the list. */
export interface SessionMarks {
  /** The mark of a session, also of one no longer listed; `null` for one never heard of */
  of: (id: string | null) => SessionMark | null;
  /** The session that wrote the file last; for a folder, one that wrote inside it (`hovered` first) */
  writer: (path: string, isDir?: boolean, hovered?: string | null) => string | null;
  /** Sets the session the mouse is on (`useHoveredSession`) */
  hover: (id: string | null) => void;
  /** Whether a session's sign can be changed here: only in a project window, for its own sessions */
  editable: boolean;
}

// The session the mouse is on in the list: what belongs to it stands out and the rest steps back. Kept
// apart from the window's state: moving the mouse over the list drew the whole window with every card
const hovered = store<string | null>(null);
const hoverSession = (id: string | null) => hovered.set(id);

/** The session the mouse is on in the list, if any; draws only the component that asks. */
export const useHoveredSession = (): string | null => hovered.use();

const NO_MARKS: SessionMarks = { of: () => null, writer: () => null, hover: () => {}, editable: false };
export const SessionMarksContext = createContext<SessionMarks>(NO_MARKS);
export const useSessionMarks = () => useContext(SessionMarksContext);

export function sessionMarks(state: AssistantState, elsewhereIn: (cwd: string) => Elsewhere | null = () => null): SessionMarks {
  const marks = new Map<string, SessionMark>(
    state.identities.map((i) => [i.id, { id: i.id, styled: i.styled, color: `var(--color-session-${i.color})`, short: i.short, title: i.title }]),
  );
  // Only sessions still listed know their folder
  for (const s of state.sessions) {
    const elsewhere = elsewhereIn(s.home ?? s.cwd);
    if (!elsewhere) continue;
    const m = marks.get(s.id) ?? { id: s.id, color: `var(--color-session-${s.color})`, short: s.short, title: s.title };
    marks.set(s.id, { ...m, elsewhere });
  }
  const writers = new Map<string, { session: string; at: number }>();
  for (const s of state.sessions) {
    for (const t of s.touched) {
      if (t.at > (writers.get(t.path)?.at ?? 0)) writers.set(t.path, { session: s.id, at: t.at });
    }
  }
  const writer = (path: string, isDir = false, hovered: string | null = null) => {
    if (!isDir) return writers.get(path)?.session ?? null;
    // Of those inside, the hovered session first, so that its folders stand out too
    const inside = [...writers].filter(([file]) => file.startsWith(`${path}/`)).map(([, w]) => w);
    return (inside.find((w) => w.session === hovered) ?? inside.sort((a, b) => b.at - a.at)[0])?.session ?? null;
  };
  return { of: (id) => (id ? (marks.get(id) ?? null) : null), writer, hover: hoverSession, editable: true };
}
