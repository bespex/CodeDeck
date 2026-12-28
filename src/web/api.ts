// What the web view asks CodeDeck's web server (src-tauri/src/web/server.rs): plain `fetch` and one
// event stream. Served over plain HTTP it is the Vite preview: then made-up sessions answer.
import type { Said, Told } from "../talkModel";

export interface Hello {
  device: string;
  language: string;
  computer: string;
}

/** What CodeDeck's window knows of a session (`bridge::Session`), as far as the web view shows it. */
export interface Info {
  id: string;
  title?: string | null;
  color: number;
  short: string;
  model?: string | null;
  report?: string | null;
  message?: string | null;
  step?: string | null;
  prompt?: string | null;
  last: number;
  turnDone?: number | null;
  /** That turn is over only for now: something it started still runs and wakes it */
  goesOn?: boolean;
  /** Its account's limit cut that turn off: it is over, its work is not */
  cutOff?: boolean;
  seen: boolean;
  /** How full its context is; `window` only where the tool says it */
  context?: { used: number; window?: number | null } | null;
  /** Files it wrote, project-relative */
  touched?: { path: string; at: number }[];
}

export interface WebSession {
  session: string;
  folder: string;
  harness: string;
  state: "working" | "asking" | "idle";
  asks: string | null;
  /** A message can go into a running turn (T140) */
  interject?: boolean;
  /** When it last worked (Unix ms); `info.last` also moves when CodeDeck restarts */
  worked?: number | null;
  project: { path: string; name: string; color: string };
  info: Info | null;
  account: { name: string; color: string } | null;
  /** What its account used of its limits */
  usage: import("./usage").AccountUsage | null;
  /** Where the project's files are read, `/f/<grant>/` (src-tauri/src/web/files.rs) */
  files: string;
}

export interface Heard {
  told: Told[];
  open: boolean;
  harness: string;
}

export interface TalkTold {
  session: string;
  n: number | null;
  told: Told;
}

export const PREVIEW = location.protocol === "http:";

/** Thrown when the server rejects requests with HTTP 401 (device was unpaired). */
export class UnpairedError extends Error {
  constructor() {
    super("Not paired");
  }
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: "same-origin" });
  if (res.status === 401) throw new UnpairedError();
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json() as Promise<T>;
}

async function post(path: string, body: unknown): Promise<void> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401) throw new UnpairedError();
  if (!res.ok) {
    const text = await res.text();
    let error = text;
    try {
      error = (JSON.parse(text) as { error?: string }).error ?? text;
    } catch {
      /* plain text */
    }
    throw new Error(error);
  }
}

export function hello(): Promise<Hello> {
  if (PREVIEW) return mock().then((m) => m.hello);
  return get("/api/hello");
}

export function sessions(): Promise<WebSession[]> {
  if (PREVIEW) return mock().then((m) => m.sessions());
  return get("/api/sessions");
}

export function heard(session: string): Promise<Heard> {
  if (PREVIEW) return mock().then((m) => m.heard(session));
  return get(`/api/talk?session=${encodeURIComponent(session)}`);
}

export function say(session: string, said: Said): Promise<void> {
  if (PREVIEW) return mock().then((m) => m.say(session, said));
  return post(`/api/say?session=${encodeURIComponent(session)}`, said);
}

/** The address of a project file, `rel` relative to the project's folder. */
export function fileUrl(s: WebSession, rel: string): string {
  if (PREVIEW) return previewFiles?.(rel) ?? "";
  return s.files + rel.split("/").map(encodeURIComponent).join("/");
}

/** A new title (empty: the tool's), short name or colour for a session. */
export interface Restyle {
  title?: string;
  short?: string;
  color?: number;
}

export function restyle(session: string, body: Restyle): Promise<void> {
  if (PREVIEW) return mock().then((m) => m.restyle(session, body));
  return post(`/api/restyle?session=${encodeURIComponent(session)}`, body);
}

/** Brings the session's project window to the front at the computer. */
export function show(session: string): Promise<void> {
  if (PREVIEW) return Promise.resolve();
  return post(`/api/show?session=${encodeURIComponent(session)}`, {});
}

/** Marks a session's finished turn as seen so it no longer waits. */
export function seen(session: string): Promise<void> {
  if (PREVIEW) return mock().then((m) => m.seen(session));
  return post(`/api/seen?session=${encodeURIComponent(session)}`, {});
}

/** Ends a held session in tmux; its conversation is kept. */
export function stop(session: string): Promise<void> {
  if (PREVIEW) return mock().then((m) => m.stop(session));
  return post(`/api/stop?session=${encodeURIComponent(session)}`, {});
}

export function unpair(): Promise<void> {
  if (PREVIEW) return Promise.resolve();
  return post("/api/unpair", {});
}

export interface Listeners {
  told: (told: TalkTold) => void;
  /** A session came or went, or everything should be read again */
  changed: () => void;
  live: (live: boolean) => void;
  /** Server rejected the device cookie (HTTP 401): stop reconnecting */
  unpaired?: () => void;
}

/** Follows what CodeDeck tells; the browser connects again by itself. Returns how to stop. */
export function follow(on: Listeners): () => void {
  if (PREVIEW) {
    let off = () => {};
    void mock().then((m) => {
      on.live(true);
      off = m.follow(on);
    });
    return () => off();
  }
  let stopped = false;
  const events = new EventSource("/api/events");
  events.onopen = () => on.live(true);
  events.onerror = () => {
    on.live(false);
    // Distinguish a lost connection from an unpaired device (HTTP 401 stops EventSource)
    void fetch("/api/hello", { credentials: "same-origin" })
      .then((res) => {
        if (!stopped && res.status === 401) {
          events.close();
          on.unpaired?.();
        }
      })
      .catch(() => {});
  };
  events.addEventListener("told", (e) =>
    on.told(JSON.parse((e as MessageEvent).data) as TalkTold),
  );
  events.addEventListener("changed", () => on.changed());
  events.addEventListener("reload", () => on.changed());
  return () => {
    stopped = true;
    events.close();
  };
}

// The preview's made-up sessions are loaded only there
let mocked: Promise<typeof import("./mock")> | null = null;
let previewFiles: ((rel: string) => string) | null = null;
function mock() {
  mocked ??= import("./mock").then((m) => {
    previewFiles = m.fileUrl;
    return m;
  });
  return mocked;
}
