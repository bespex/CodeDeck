// Made-up sessions for the web view's preview (`/web.html` on the Vite server). `?ask` lets one of
// them wait for a permission, `?question` for an answer to a question, `?none` shows no session.
import type { Said, Told } from "../talkModel";
import type { Heard, Listeners, WebSession } from "./api";

const query = new URLSearchParams(location.search);
const MIN = 60_000;
const now = Date.now();

export const hello = {
  device: "Pixel 6",
  language: query.get("lang") ?? "de",
  computer: "werkbank",
};

const FACTS: Told = {
  kind: "facts",
  models: [
    { id: "default", label: "Opus 5.5", more: false, standard: true },
    { id: "haiku", label: "Haiku 5.5", more: false },
  ],
  modes: [
    { id: "plan", label: "plan", more: false, kind: "plan" },
    { id: "default", label: "default", more: false, kind: "ask" },
    {
      id: "acceptEdits",
      label: "acceptEdits",
      more: false,
      kind: "edits_free",
    },
  ],
  model: null,
  mode: "default",
  commands: [
    {
      name: "compact",
      about: "Clear conversation history but keep a summary in context",
    },
  ],
};

const ORBIT = {
  path: "/home/me/projects/orbit-api",
  name: "orbit-api",
  color: "#4fc9bd",
};
const SHOP = {
  path: "/home/me/projects/web-shop",
  name: "web-shop",
  color: "#e391d0",
};
const WORK = { name: "Work", color: "#62b6ee" };
const PRIVATE = { name: "Private", color: "#c3cf6c" };

const list: WebSession[] = [
  {
    session: "s1",
    worked: now - 2 * MIN,
    folder: ORBIT.path,
    harness: "claude",
    interject: true,
    state: "working",
    asks: null,
    project: ORBIT,
    account: WORK,
    files: "",
    usage: { account: "/home/me/.claude", limits: [{ minutes: 300, used: 38, resetsAt: Math.floor(now / 1000) + 14400 }, { minutes: 10080, used: 71, resetsAt: Math.floor(now / 1000) + 172800 }], seen: now - 60_000 },
    info: {
      context: { used: 84000, window: 200_000 },
      id: "s1",
      title: "Token refresh",
      color: 0,
      short: "TR",
      model: "Opus 5.5",
      step: "Edit src/keys/rotate.ts",
      last: now - 2 * MIN,
      seen: false,
    },
  },
  {
    session: "s2",
    worked: now - 40 * MIN,
    folder: ORBIT.path,
    harness: "claude",
    interject: true,
    state: "idle",
    asks: null,
    project: ORBIT,
    account: WORK,
    files: "",
    usage: { account: "/home/me/.claude", limits: [{ minutes: 300, used: 38, resetsAt: Math.floor(now / 1000) + 14400 }, { minutes: 10080, used: 71, resetsAt: Math.floor(now / 1000) + 172800 }], seen: now - 60_000 },
    info: {
      context: { used: 31000, window: 200_000 },
      id: "s2",
      title: "Release notes 2.4",
      color: 1,
      short: "RN",
      model: "Sonnet 5.5",
      report: "Release notes are in CHANGELOG.md, waiting for your review",
      last: now - 40 * MIN,
      turnDone: now - 40 * MIN,
      seen: true,
    },
  },
  {
    session: "s3",
    worked: now - 5 * MIN,
    folder: SHOP.path,
    harness: "claude",
    interject: true,
    state: "idle",
    asks: null,
    project: SHOP,
    account: PRIVATE,
    files: "",
    usage: { account: "/home/me/.claude-private", limits: [{ minutes: 300, used: 92, resetsAt: Math.floor(now / 1000) + 3600 }, { minutes: 10080, used: 48, resetsAt: Math.floor(now / 1000) + 259200 }], seen: now - 60_000 },
    info: {
      context: { used: 152000, window: 200_000 },
      id: "s3",
      title: "Checkout layout",
      color: 2,
      short: "CO",
      model: "Opus 5.5",
      report: "Two variants as a draft, with a screenshot of today's page",
      last: now - 5 * MIN,
      turnDone: now - 5 * MIN,
      seen: false,
    },
  },
  {
    session: "s4",
    worked: now - 180 * MIN,
    folder: "/home/me/projects/atlas-docs",
    harness: "claude",
    state: "idle",
    asks: null,
    project: { path: "/home/me/projects/atlas-docs", name: "atlas-docs", color: "#e0a458" },
    account: WORK,
    files: "",
    usage: null,
    info: {
      id: "s4",
      title: "Chapter on backups",
      color: 3,
      short: "CB",
      model: "Sonnet 5.5",
      report: "The chapter is written and linked from the index",
      last: now - 180 * MIN,
      turnDone: now - 180 * MIN,
      seen: true,
    },
  },
];

const talks = new Map<string, Told[]>([
  [
    "s1",
    [
      FACTS,
      {
        kind: "asked",
        text: "The refresh token is renewed on every request. Renew it only when it is older than 10 minutes, and add tests.",
        images: 0,
        at: now - 30 * MIN,
      },
      {
        kind: "step",
        id: "a1",
        parent: null,
        what: "read",
        title: "refresh.ts",
        file: "src/auth/refresh.ts",
        detail: null,
      },
      { kind: "step_done", id: "a1", output: null, failed: false },
      {
        kind: "step",
        id: "a2",
        parent: null,
        what: "write",
        title: "refresh.ts",
        file: "src/auth/refresh.ts",
        detail: null,
      },
      { kind: "step_done", id: "a2", output: null, failed: false },
      {
        kind: "step",
        id: "a3",
        parent: null,
        what: "write",
        title: "refresh.test.ts",
        file: "test/auth/refresh.test.ts",
        detail: null,
      },
      { kind: "step_done", id: "a3", output: null, failed: false },
      {
        kind: "step",
        id: "a4",
        parent: null,
        what: "command",
        title: "npm test",
        file: null,
        detail: "Runs the tests",
      },
      { kind: "step_done", id: "a4", output: "12 passed", failed: false },
      {
        kind: "text",
        text: "The refresh now checks the age of the token first (`src/auth/refresh.ts`, `shouldRenew`). Tests cover fresh, old and missing tokens.",
        parent: null,
      },
      {
        kind: "turn_done",
        ok: true,
        stopped: false,
        error: null,
        at: now - 24 * MIN,
      },
      {
        kind: "asked",
        text: "Good. Now the same for the API keys, they have the same problem.",
        images: 0,
        at: now - 3 * MIN,
      },
      {
        kind: "step",
        id: "b1",
        parent: null,
        what: "read",
        title: "rotate.ts",
        file: "src/keys/rotate.ts",
        detail: null,
      },
      { kind: "step_done", id: "b1", output: null, failed: false },
      {
        kind: "step",
        id: "b2",
        parent: null,
        what: "write",
        title: "rotate.ts",
        file: "src/keys/rotate.ts",
        detail: null,
      },
      { kind: "step_done", id: "b2", output: null, failed: false },
      // A command can be a whole script: one line of it must do
      {
        kind: "step",
        id: "b3",
        parent: null,
        what: "command",
        title: "cd /home/me/projects/orbit-api; python3 - <<'E'\nimport json, pathlib\nfor f in pathlib.Path('keys').glob('*.json'):\n    k = json.loads(f.read_text())\n    print(f.name, k['id'], k['expires'])\nE\nnpm test -- --runInBand src/keys 2>&1 | tail -40",
        file: null,
        detail: null,
      },
    ],
  ],
  [
    "s2",
    [
      FACTS,
      {
        kind: "asked",
        text: "Write the release notes for 2.4 from the commits since v2.3.",
        images: 0,
        at: now - 43 * MIN,
      },
      {
        kind: "step",
        id: "c1",
        parent: null,
        what: "command",
        title: "git log v2.3..HEAD",
        file: null,
        detail: null,
      },
      { kind: "step_done", id: "c1", output: null, failed: false },
      {
        kind: "step",
        id: "c2",
        parent: null,
        what: "write",
        title: "CHANGELOG.md",
        file: "CHANGELOG.md",
        detail: null,
      },
      { kind: "step_done", id: "c2", output: null, failed: false },
      {
        kind: "text",
        text: "Release notes for 2.4 are in `CHANGELOG.md`: 3 features, 5 fixes, one breaking change (the `/v1/keys` route).",
        parent: null,
      },
      {
        kind: "turn_done",
        ok: true,
        stopped: false,
        error: null,
        at: now - 40 * MIN,
      },
    ],
  ],
  [
    "s3",
    [
      FACTS,
      {
        kind: "asked",
        text: "Our checkout is too long. Sketch two variants as HTML so I can compare them on my phone.",
        images: 0,
        at: now - 16 * MIN,
      },
      {
        kind: "step",
        id: "d1",
        parent: null,
        what: "read",
        title: "checkout.tsx",
        file: "src/pages/checkout.tsx",
        detail: null,
      },
      { kind: "step_done", id: "d1", output: null, failed: false },
      {
        kind: "step",
        id: "d2",
        parent: null,
        what: "write",
        title: "index.html",
        file: ".scratch/checkout-variants/index.html",
        detail: null,
      },
      { kind: "step_done", id: "d2", output: null, failed: false },
      {
        kind: "step",
        id: "d3",
        parent: null,
        what: "write",
        title: "notes.md",
        file: ".scratch/checkout-variants/notes.md",
        detail: null,
      },
      { kind: "step_done", id: "d3", output: null, failed: false },
      {
        kind: "text",
        text: "Two variants are in the draft **Checkout variants**:\n\n- **A** puts everything on one page, with the summary on the right.\n- **B** keeps three steps but shows progress.\n\nOn a phone, A gets long; I would take B there. Notes on the trade-offs are in `.scratch/checkout-variants/notes.md`.",
        parent: null,
      },
      {
        kind: "turn_done",
        ok: true,
        stopped: false,
        error: null,
        at: now - 5 * MIN,
      },
    ],
  ],
]);

if (query.has("ask")) {
  list[0].state = "asking";
  list[0].asks = "npm test -- keys";
  talks
    .get("s1")
    ?.push(
      { kind: "step_done", id: "b2", output: null, failed: false },
      {
        kind: "step",
        id: "b3",
        parent: null,
        what: "command",
        title: "npm test -- keys",
        file: null,
        detail: "Runs the key tests",
      },
      {
        kind: "request",
        id: "r1",
        step: "b3",
        at: now - MIN,
        ask: {
          about: "permission",
          title: "Bash",
          text: "npm test -- keys",
          file: null,
          reason: "Runs the key tests",
          offers: [{ id: "0", what: "rule", text: "Bash(npm test:*)" }],
        },
      },
    );
}
if (query.has("question")) {
  list[0].state = "asking";
  list[0].asks = "Which keys first?";
  talks.get("s1")?.push(
    { kind: "step_done", id: "b2", output: null, failed: false },
    {
      kind: "request",
      id: "r2",
      step: null,
      at: now - MIN,
      ask: {
        about: "question",
        questions: [
          {
            text: "Which keys should be renewed first?",
            header: "Keys",
            multi: false,
            options: [
              {
                label: "Service keys",
                description: "Used by the backend, renewed hourly today",
              },
              { label: "User keys", description: "Shown in the account page" },
            ],
          },
        ],
      },
    },
  );
}
if (query.has("plan")) {
  list[0].state = "asking";
  list[0].asks = "Plan to approve";
  talks.get("s1")?.push(
    { kind: "step_done", id: "b2", output: null, failed: false },
    {
      kind: "request",
      id: "r3",
      step: null,
      at: now - MIN,
      ask: {
        about: "plan",
        text: "## Rotate API keys\n\n1. Check key age in `src/keys/rotate.ts`.\n2. Only rotate when older than 10 minutes.\n3. Add unit tests in `test/keys/rotate.test.ts`.",
        offers: [{ id: "0", what: "edits_free", text: null }],
      },
    },
  );
}
// The accounts' limits are used up (`?limit`), or have started over since (`?limit=over`): one turn was cut off
if (query.has("limit"))
  for (const s of list) {
    if (s.usage && query.get("limit") !== "over") s.usage = { ...s.usage, limits: s.usage.limits.map((l, i) => (i === 0 ? { ...l, used: 100 } : l)) };
    if (s.session === "s3" && s.info) s.info = { ...s.info, cutOff: true, report: null, prompt: "Two variants of the checkout page" };
  }
if (query.has("none")) list.length = 0;

const listeners = new Set<Listeners>();
const busy = new Set<string>(
  query.has("ask") || query.has("question") ? [] : ["s1"],
);

function tell(session: string, told: Told) {
  const kept = told.kind !== "piece";
  const talk = talks.get(session) ?? [];
  if (kept) talk.push(told);
  talks.set(session, talk);
  listeners.forEach((l) =>
    l.told({ session, n: kept ? talk.length - 1 : null, told }),
  );
  const s = list.find((x) => x.session === session);
  if (s) {
    s.state =
      told.kind === "request"
        ? "asking"
        : told.kind === "turn_done"
          ? "idle"
          : "working";
    if (s.state !== "asking") s.asks = null;
    if (s.info) s.info.last = Date.now();
    if (told.kind === "turn_done" && s.info) {
      s.info.turnDone = Date.now();
      s.worked = s.info.turnDone;
      s.info.seen = false;
    }
  }
}

function answer(session: string, text: string) {
  const later = (ms: number, told: Told) =>
    setTimeout(() => tell(session, told), ms);
  busy.add(session);
  tell(session, { kind: "asked", text, images: 0, at: Date.now() });
  later(400, {
    kind: "step",
    id: `m${Date.now()}`,
    parent: null,
    what: "read",
    title: "config.rs",
    file: "src/config.rs",
    detail: null,
  });
  const words =
    `Done: ${text.slice(0, 60)}. The change is in src/config.rs.`.split(" ");
  words.forEach((word, i) =>
    later(900 + i * 70, {
      kind: "piece",
      text: (i ? " " : "") + word,
      parent: null,
    }),
  );
  later(900 + words.length * 70, {
    kind: "text",
    text: words.join(" "),
    parent: null,
  });
  setTimeout(
    () => {
      busy.delete(session);
      tell(session, {
        kind: "turn_done",
        ok: true,
        stopped: false,
        error: null,
        at: Date.now(),
      });
    },
    2500 + words.length * 70,
  );
}

const FILES: Record<string, [string, string]> = {
  ".scratch/checkout-variants/index.html": [
    "text/html;charset=utf-8",
    `<!doctype html><html><body style="margin:0;font:14px system-ui;background:#f6f4ef;color:#222"><div style="padding:18px"><h2 style="margin:0 0 12px">Checkout: two variants</h2><div style="display:flex;gap:12px;flex-wrap:wrap"><div style="flex:1;min-width:140px;background:#fff;border-radius:10px;padding:12px;box-shadow:0 2px 8px #0002"><b>A · one page</b><p style="color:#666">Address, shipping and payment on one page.</p><button style="background:#bd4f00;color:#fff;border:0;border-radius:6px;padding:8px 12px">Pay 84,90 €</button></div><div style="flex:1;min-width:140px;background:#fff;border-radius:10px;padding:12px;box-shadow:0 2px 8px #0002"><b>B · three steps</b><p style="color:#666">Address → Shipping → Payment.</p><button style="background:#3a3f46;color:#fff;border:0;border-radius:6px;padding:8px 12px">Continue</button></div></div></div></body></html>`,
  ],
  ".scratch/checkout-variants/notes.md": [
    "text/markdown;charset=utf-8",
    "# Checkout variants\n\nBoth keep the payment providers as they are.\n\n## A · one page\n\n- Fewer clicks, everything visible\n- Long on phones (about 3 screens)\n\n## B · three steps\n\n- Each step fits one screen\n- Needs a back button that keeps the input\n",
  ],
  "CHANGELOG.md": [
    "text/markdown;charset=utf-8",
    "# 2.4.0\n\n## Features\n\n- Keys can be rotated without downtime\n- Rate limits per key\n\n## Breaking\n\n- `/v1/keys` is gone, use `/v2/keys`\n",
  ],
  "src/auth/refresh.ts": [
    "text/plain;charset=utf-8",
    "export function shouldRenew(token: Token, now = Date.now()) {\n  if (!token) return true;\n  // Renewing on every request wrote the session store on every call\n  return now - token.issuedAt > 10 * 60_000;\n}\n",
  ],
};
const urls = new Map<string, string>();

/** A made-up file as a blob, as the server would send it. */
export function fileUrl(rel: string): string {
  const found = FILES[rel] ?? ["text/plain;charset=utf-8", `(${rel}: not in the preview)`];
  if (!urls.has(rel))
    urls.set(
      rel,
      URL.createObjectURL(new Blob([found[1]], { type: found[0] })),
    );
  return urls.get(rel) as string;
}

export function restyle(session: string, body: { title?: string; short?: string; color?: number }) {
  const info = list.find((s) => s.session === session)?.info;
  if (!info) return;
  if (body.title !== undefined) info.title = body.title || null;
  if (body.short) info.short = body.short;
  if (body.color !== undefined) info.color = body.color;
  listeners.forEach((l) => l.changed());
}

export function stop(session: string) {
  const at = list.findIndex((s) => s.session === session);
  if (at >= 0) list.splice(at, 1);
  listeners.forEach((l) => l.changed());
}

export function seen(session: string) {
  const info = list.find((s) => s.session === session)?.info;
  if (info && info.turnDone && !info.seen) info.seen = true;
}

export function sessions(): WebSession[] {
  return structuredClone(list);
}

export function heard(session: string): Heard {
  return {
    told: [...(talks.get(session) ?? [])],
    open: true,
    harness: "claude",
  };
}

export function say(session: string, said: Said) {
  if (said.kind === "interject" && busy.has(session))
    tell(session, { kind: "interjected", text: said.text, images: said.images?.length ?? 0, at: Date.now() });
  else if (said.kind === "prompt" || said.kind === "interject") {
    if (busy.has(session))
      tell(session, { kind: "queued", id: `q${Date.now()}`, text: said.text });
    else answer(session, said.text);
  } else if (said.kind === "stop") {
    busy.delete(session);
    tell(session, {
      kind: "turn_done",
      ok: false,
      stopped: true,
      error: null,
      at: Date.now(),
    });
  } else if (said.kind === "answer") {
    tell(session, { kind: "settled", id: said.request });
    setTimeout(
      () =>
        tell(session, {
          kind: "text",
          text: "Thanks, going on.",
          parent: null,
        }),
      400,
    );
    setTimeout(
      () =>
        tell(session, {
          kind: "turn_done",
          ok: true,
          stopped: false,
          error: null,
          at: Date.now(),
        }),
      1200,
    );
  } else if (said.kind === "mode")
    tell(session, { kind: "state", model: null, mode: said.mode });
  else if (said.kind === "model")
    tell(session, { kind: "state", model: said.model, mode: null });
  else if (said.kind === "unqueue")
    tell(session, { kind: "unqueued", id: said.id, back: !said.discard });
}

export function follow(on: Listeners): () => void {
  listeners.add(on);
  return () => void listeners.delete(on);
}
