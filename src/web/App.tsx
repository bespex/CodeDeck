// The web view (docs/WEBZUGRIFF.md 5, dummy design/click-dummy/web.html): areas on a rail (bottom bar
// on a phone), the sessions in the deck, the conversation of one with its requests and the field for
// the next prompt; on a wide screen beside it what the turn wrote.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  ExternalLink,
  FileText,
  Image,
  ImagePlus,
  LayoutTemplate,
  Link2,
  Menu,
  MessagesSquare,
  Gauge,
  Layers,
  Monitor,
  Moon,
  Sun,
  SunMoon,
  MoreHorizontal,
  Pencil,
  Power,
  RefreshCw,
  Smartphone,
  Send,
  Square,
  Unplug,
  WifiOff,
  Play,
  Undo2,
  X,
} from "lucide-react";
import { MarkdownText } from "../components/MarkdownText";
import {
  answerOf,
  busy,
  EMPTY_TALK,
  GO_ON,
  taken,
  talkOf,
  waitingOn,
  workOf,
  resultsOf,
  type Command,
  type Request,
  type Said,
  type Step,
  type Talk,
  type Turn,
  type TurnResults,
} from "../talkModel";
import { inLanguage } from "../userLanguage";
import * as api from "./api";
import { fitHeight } from "../fieldHeight";
import { activeProjects, projectOrder } from "./order";
import type { Hello, WebSession } from "./api";
import { ago, clock, lang, plural, setLang, t } from "./i18n";
import { blockedUntil, limitsOf, resetAt, span, worst, type Limit } from "./usage";
import { setTheme, theme, type Theme } from "./theme";

/** As `--color-session-<n>` in the windows */
const TONES = [
  "#7f95ff",
  "#c08cf5",
  "#4fc9bd",
  "#e391d0",
  "#62b6ee",
  "#c3cf6c",
];

type Width = "phone" | "tablet" | "wide";

const widthOf = (w: number): Width =>
  w < 700 ? "phone" : w < 1100 ? "tablet" : "wide";

function useWidth(): Width {
  const [width, setWidth] = useState(() => widthOf(window.innerWidth));
  useEffect(() => {
    const on = () => setWidth(widthOf(window.innerWidth));
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return width;
}

/** A finished turn the user has not looked at, or a question: it waits for them. */
const waits = (s: WebSession) =>
  s.state === "asking" ||
  (s.state === "idle" && !!s.info?.turnDone && !s.info.goesOn && !s.info.seen);

interface AndroidBridge {
  setTheme?: (dark: boolean) => void;
  repair?: () => void;
  switchServer?: () => void;
  isBackgroundNotifyEnabled?: () => boolean;
  setBackgroundNotify?: (enabled: boolean) => void;
}
const android = () =>
  (window as unknown as { CodeDeckAndroid?: AndroidBridge }).CodeDeckAndroid;

/** Stack of in-app back handlers (sheets, preview, conversation → list) for Android's back gesture. */
const backStack: (() => boolean)[] = [];
(window as unknown as { __codedeckBack?: () => boolean }).__codedeckBack = () => {
  for (let i = backStack.length - 1; i >= 0; i--) {
    if (backStack[i]()) return true;
  }
  return false;
};

function useBackHandler(handler: () => boolean) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const fn = () => ref.current();
    backStack.push(fn);
    return () => {
      const at = backStack.lastIndexOf(fn);
      if (at >= 0) backStack.splice(at, 1);
    };
  }, []);
}

export function App() {
  const width = useWidth();
  const [me, setMe] = useState<Hello | null>(null);
  const [list, setList] = useState<WebSession[] | null>(null);
  const [live, setLive] = useState(true);
  const [unpaired, setUnpaired] = useState(false);
  const [open, setOpen] = useState<string | null>(() =>
    new URLSearchParams(location.search).get("session"),
  );
  const openRef = useRef(open);
  openRef.current = open;
  const [talks, setTalks] = useState<Record<string, Talk>>({});
  const [, redraw] = useState(0);

  useEffect(() => {
    void api.hello().then(
      (h) => {
        setLang(h.language);
        setMe(h);
        redraw((n) => n + 1);
      },
      (e) => {
        if (e instanceof api.UnpairedError) {
          setUnpaired(true);
          setLive(false);
        }
      },
    );
  }, []);

  // Without an answer the list stays as it was: the installed app opens with what it knew
  const reload = useCallback(
    () =>
      void api.sessions().then(
        (sessions) => {
          setUnpaired(false);
          setList(sessions);
        },
        (e) => {
          if (e instanceof api.UnpairedError) setUnpaired(true);
          setLive(false);
        },
      ),
    [],
  );
  // Read again shortly after something happened, once for a burst
  const soon = useRef<number | null>(null);
  const reloadSoon = useCallback(() => {
    if (soon.current) return;
    soon.current = window.setTimeout(() => {
      soon.current = null;
      reload();
    }, 400);
  }, [reload]);

  // The conversation of a session, read whole when opened or after reconnecting/waking up
  const readTalk = useCallback((session: string) => {
    void api.heard(session).then(
      (h) => setTalks((all) => ({ ...all, [session]: talkOf(h.told) })),
      (e) => {
        if (e instanceof api.UnpairedError) {
          setUnpaired(true);
          setLive(false);
        }
      },
    );
  }, []);

  useEffect(() => {
    reload();
    const stop = api.follow({
      told: ({ session, told }) => {
        setTalks((all) =>
          all[session] ? { ...all, [session]: taken(all[session], told) } : all,
        );
        if (told.kind !== "piece") reloadSoon();
        // Whether the limit cut the turn off is known only once CodeDeck looked into the log, seconds later
        if (told.kind === "turn_done") window.setTimeout(reload, 5000);
        if (told.kind === "request") navigator.vibrate?.([80, 60, 80]);
      },
      changed: () => {
        reload();
        setTalks({});
      },
      live: (now) => {
        setLive(now);
        if (now) {
          setUnpaired(false);
          reload();
          // Refresh the open conversation so nothing missed while offline stays missing
          if (openRef.current) readTalk(openRef.current);
        }
      },
      unpaired: () => {
        setUnpaired(true);
        setLive(false);
      },
    });
    // Waking up from phone standby or returning to the tab: catch up right away
    const wake = () => {
      if (document.visibilityState === "hidden") return;
      reload();
      if (openRef.current) readTalk(openRef.current);
    };
    (window as unknown as { __codedeckResume?: () => void }).__codedeckResume = wake;
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    // What the events do not carry (a title changed at the computer) comes with this
    const every = window.setInterval(reload, 30_000);
    return () => {
      stop();
      delete (window as unknown as { __codedeckResume?: () => void }).__codedeckResume;
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
      window.clearInterval(every);
    };
  }, [reload, reloadSoon, readTalk]);

  useEffect(() => {
    if (open && !talks[open]) readTalk(open);
  }, [open, talks, readTalk]);

  const markSeen = useCallback((session: string) => {
    setList((all) =>
      all?.map((s) =>
        s.session === session && s.info ? { ...s, info: { ...s.info, seen: true } } : s,
      ) ?? null,
    );
  }, []);

  // The tab's title counts what waits, as the windows' title does
  const waiting = (list ?? []).filter(waits).length;
  useEffect(() => {
    document.title = waiting ? `(${waiting}) CodeDeck` : "CodeDeck";
  }, [waiting]);

  const shown = list?.find((s) => s.session === open) ?? null;
  const talk = open ? talks[open] : undefined;
  const otherWaiting = shown
    ? (list ?? []).filter((s) => s.session !== shown.session && waits(s)).length
    : 0;

  const choose = (session: string | null) => {
    const wasOpen = open;
    setOpen(session);
    const url = new URL(location.href);
    if (session) url.searchParams.set("session", session);
    else url.searchParams.delete("session");
    if (width === "phone" && session && !wasOpen) history.pushState({ session }, "", url);
    else history.replaceState({ session }, "", url);
  };

  useEffect(() => {
    const onPop = () => {
      const next = new URLSearchParams(location.search).get("session");
      setOpen(next);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  let main;
  {
    const sessionList = (
      <SessionList list={list} open={open} onOpen={choose} me={me} live={live} width={width} />
    );
    const conversation = shown ? (
      <Conversation
        key={shown.session}
        session={shown}
        talk={talk}
        live={live && !unpaired}
        width={width}
        otherWaiting={otherWaiting}
        onSeen={markSeen}
        onBack={() => choose(null)}
      />
    ) : null;
    if (width === "phone") main = conversation ?? sessionList;
    else
      main = (
        <>
          {sessionList}
          {conversation ?? <Nothing />}
        </>
      );
  }

  return (
    <div className={`app ${width}`} lang={lang}>
      <div className="col" style={{ flex: 1, minWidth: 0 }}>
        {unpaired ? (
          <div className="conn bad">
            <Unplug className="i s" />
            <span style={{ flex: 1 }}>
              {t("This device is no longer paired.")}
            </span>
            {android()?.repair && (
              <button className="btn" onClick={() => android()?.repair?.()}>
                {t("Pair again")}
              </button>
            )}
          </div>
        ) : (
          !live && (
            <div className="conn bad">
              <WifiOff className="i s" />
              <span style={{ flex: 1 }}>
                {t("Connection lost. Trying again…")}
              </span>
            </div>
          )
        )}
        <div className="main">{main}</div>
      </div>
    </div>
  );
}

/** Its turn was cut off by the limit and nothing went on since. */
const isCutOff = (s: WebSession) => s.state === "idle" && !!s.info?.turnDone && !!s.info.cutOff;

/** When the used up limit of its account starts over, as a clock time; `null` while there is some left. */
function resetOf(s: WebSession): string | null {
  const now = Date.now();
  const until = blockedUntil(s.usage, now, s.info?.model);
  return until === null ? null : resetAt(until, now, lang === "de" ? "de-DE" : "en-GB");
}

/** Its frame is red while its account's limit is used up, as at the computer. */
function Badge({ s }: { s: WebSession }) {
  const color = TONES[(s.info?.color ?? 0) % TONES.length];
  return (
    <span className={`badge ${resetOf(s) ? "blocked" : ""}`} style={{ background: color }}>
      {s.info?.short ?? "?"}
    </span>
  );
}

const titleOf = (s: WebSession) =>
  s.info?.title || s.info?.prompt || s.project.name;

function State({ s }: { s: WebSession }) {
  if (s.state === "asking")
    return (
      <span className="st ask">
        <span className="pulse" />
        {t("asks")}
      </span>
    );
  // Only with work left: a finished one keeps its own state (as on the card in the windows)
  if (resetOf(s) && (s.state === "working" || isCutOff(s)))
    return <span className="st blocked">{t("waits for reset")}</span>;
  if (isCutOff(s)) return <span className="st ask">{t("cut off")}</span>;
  if (s.state === "working")
    return (
      <span className="st run">
        <span className="pulse" />
        {t("working")}
      </span>
    );
  if (s.state === "idle" && s.info?.goesOn)
    return <span className="st run">{t("still running")}</span>;
  if (waits(s)) return <span className="st done">{t("done")}</span>;
  return (
    <span className="st idle">
      {(s.worked ?? s.info?.last) ? ago((s.worked ?? s.info?.last)!) : t("idle")}
    </span>
  );
}

/** What the card says about it: the question, the step it does, its last words. */
function whatOf(s: WebSession): string | null {
  if (s.state === "asking") return s.asks ?? s.info?.message ?? null;
  if (s.state === "working") return s.info?.step ?? s.info?.prompt ?? null;
  return s.info?.report ?? s.info?.prompt ?? null;
}

function SessionList({
  list,
  open,
  onOpen,
  me,
  live,
  width,
}: {
  list: WebSession[] | null;
  open: string | null;
  onOpen: (s: string) => void;
  me: Hello | null;
  live: boolean;
  width: Width;
}) {
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const groups = useMemo(() => {
    const all = list ?? [];
    const first = all.filter(waits);
    const rest = all.filter((s) => !waits(s));
    const byProject = new Map<
      string,
      { name: string; color: string; sessions: WebSession[] }
    >();
    for (const s of rest) {
      const g = byProject.get(s.project.path) ?? {
        name: s.project.name,
        color: s.project.color,
        sessions: [],
      };
      g.sessions.push(s);
      byProject.set(s.project.path, g);
    }
    // Waiting sessions stand above, but count for where their project comes
    const projects = projectOrder(all).flatMap((path) => {
      const g = byProject.get(path);
      return g ? [{ path, ...g }] : [];
    });
    return { first, projects, active: activeProjects(all) };
  }, [list]);

  const card = (s: WebSession, withProject: boolean) => {
    const what = whatOf(s);
    const reset = resetOf(s);
    return (
      <div
        key={s.session}
        className={`sc ${groups.active.has(s.project.path) ? "active" : ""} ${waits(s) ? "wait" : ""} ${open === s.session ? "sel" : ""}`}
        style={{ "--project": s.project.color } as React.CSSProperties}
        onClick={() => onOpen(s.session)}
      >
        {withProject && (
          <div className="proj">
            <span className="dot" />
            {s.project.name}
          </div>
        )}
        <div className="top">
          <Badge s={s} />
          <span className="ttl">{titleOf(s)}</span>
          <State s={s} />
        </div>
        {what && <div className="what">{what}</div>}
        <div className="who">
          {s.account && <span>{s.account.name}</span>}
          {s.info?.model && <span>{s.info.model}</span>}
          {/* In words: a touch screen has no tooltip for the red frame */}
          {reset && <span className="until">{t("Used up until {time}", { time: reset })}</span>}
        </div>
      </div>
    );
  };

  return (
    <div className="col list">
      <TopBar title="CodeDeck">
        <button
          className="ib"
          title={t("Menu")}
          aria-label={t("Menu")}
          onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())}
        >
          <Menu className="i" />
        </button>
      </TopBar>
      {menu && <AppMenu anchor={menu} width={width} me={me} live={live} onClose={() => setMenu(null)} />}
      <div className="scroll">
        {list === null && <div className="empty">…</div>}
        {list?.length === 0 && (
          <div className="empty">
            <MessagesSquare className="i" />
            <div>{t("No session in the deck right now.")}</div>
            <div className="small">
              {t(
                "Sessions started “In the deck” at the computer show up here.",
              )}
            </div>
          </div>
        )}
        {groups.first.length > 0 && (
          <>
            <div className="sect wait-head">{t("Waiting for you")}</div>
            {groups.first.map((s) => card(s, true))}
          </>
        )}
        {groups.projects.map((g) => (
          <div key={g.path}>
            <div className="phead" style={{ "--project": g.color } as React.CSSProperties}>
              <span className="dot" />
              <span className="name">{g.name}</span>
              <span className="n">{g.sessions.length}</span>
            </div>
            {g.sessions.map((s) => card(s, false))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Nothing() {
  return (
    <div className="col talk">
      <div className="empty" style={{ margin: "auto" }}>
        <MessagesSquare className="i" />
        <div>{t("Choose a session to follow it.")}</div>
      </div>
    </div>
  );
}

function Conversation({
  session,
  talk,
  live,
  width,
  otherWaiting,
  onSeen,
  onBack,
}: {
  session: WebSession;
  talk: Talk | undefined;
  live: boolean;
  width: Width;
  otherWaiting: number;
  onSeen: (session: string) => void;
  onBack: () => void;
}) {
  const shown = talk ?? EMPTY_TALK;
  const scroller = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"talk" | "results">("talk");
  const [preview, setPreview] = useState<string | null>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [renaming, setRenaming] = useState(false);
  const seenTurn = useRef<number | null>(null);
  // Tell the computer that this finished turn was read here, so it no longer waits
  useEffect(() => {
    const doneAt = session.state === "idle" && session.info?.turnDone && !session.info.seen ? session.info.turnDone : null;
    if (!doneAt) return;
    const tell = () => {
      if (document.visibilityState === "hidden" || seenTurn.current === doneAt) return;
      seenTurn.current = doneAt;
      onSeen(session.session);
      void api.seen(session.session).catch(() => {
        seenTurn.current = null;
      });
    };
    tell();
    document.addEventListener("visibilitychange", tell);
    return () => document.removeEventListener("visibilitychange", tell);
  }, [session.session, session.state, session.info?.turnDone, session.info?.seen, onSeen]);
  useBackHandler(() => {
    if (preview) {
      setPreview(null);
      return true;
    }
    if (tab === "results") {
      setTab("talk");
      return true;
    }
    if (width === "phone") {
      onBack();
      return true;
    }
    return false;
  });
  const [toast, setToastNow] = useState<string | null>(null);
  const setToast = (text: string) => {
    setToastNow(text);
    window.setTimeout(() => setToastNow((now) => (now === text ? null : now)), 2500);
  };
  const rel = useCallback(
    (path: string) => relIn(session.project.path, path),
    [session.project.path],
  );
  // What the latest turn with something to look at laid out: it stands beside the conversation
  const latest = useMemo(() => {
    for (let at = shown.turns.length - 1; at >= 0; at--) {
      const results = resultsOf(shown, at, rel);
      if (results.drafts.length || results.written.length)
        return { at, results };
    }
    return null;
  }, [shown, rel]);
  const count = latest
    ? latest.results.drafts.reduce((n, d) => n + d.entries.length, 0) +
      latest.results.written.length
    : 0;
  const open = (path: string) => {
    setPreview(rel(path));
  };

  // Stay at the end while it is read there; who scrolled up reads on undisturbed
  useEffect(() => {
    const el = scroller.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [shown]);
  const onScroll = () => {
    const el = scroller.current;
    if (el)
      atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
  };

  /** Says it; whether it went (if not, the reason shows above the field) */
  const sayIt = (said: Said) =>
    api.say(session.session, said).then(
      () => {
        setError(null);
        return true;
      },
      (e: Error) => {
        setError(e.message);
        return false;
      },
    );

  const request = waitingOn(shown);
  const reset = resetOf(session);
  // A tap counts once: until the turn it starts is told, the button must not send it again
  const [wentOn, setWentOn] = useState<number | null>(null);
  const cutOff = isCutOff(session) && !busy(shown) && wentOn !== session.info?.turnDone;
  const goOn = () => {
    setWentOn(session.info?.turnDone ?? null);
    void sayIt({ kind: "prompt", text: inLanguage(lang, GO_ON) }).then((went) => went || setWentOn(null));
  };
  const wide = width === "wide";
  const results = (
    <ResultsPane
      latest={latest}
      n={latest ? latest.at + 1 : 0}
      selected={preview}
      onOpen={open}
    />
  );
  const previewPane = preview && (
    <Preview
      session={session}
      path={preview}
      onClose={() => setPreview(null)}
    />
  );
  return (
    <>
      <div className="col talk">
        <TopBar
          title={session.project.name}
          color={session.project.color}
          onBack={width === "phone" ? onBack : undefined}
          backBadge={otherWaiting}
        >
          <UsageChip session={session} width={width} />
          <button
            className="ib"
            title={t("Session menu")}
            aria-label={t("Session menu")}
            onClick={(e) => setMenu(e.currentTarget.getBoundingClientRect())}
          >
            <MoreHorizontal className="i" />
          </button>
        </TopBar>
        <div className="srow">
          <Badge s={session} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div className="stitle">{titleOf(session)}</div>
            <div className="small muted ell">
              {[session.account?.name, session.info?.model].filter(Boolean).join(" · ")}
            </div>
          </div>
          <State s={session} />
        </div>
        {menu && (
          <SessionMenu
            anchor={menu}
            width={width}
            session={session}
            onClose={() => setMenu(null)}
            onRename={() => setRenaming(true)}
            onDone={setToast}
          />
        )}
        {renaming && <RenameDialog session={session} width={width} onClose={() => setRenaming(false)} onDone={setToast} />}
        {toast && <div className="toast">{toast}</div>}
        {!wide && (
          <div className="tabs">
            <button
              className={`tab ${tab === "talk" ? "on" : ""}`}
              onClick={() => setTab("talk")}
            >
              {t("Conversation")}
            </button>
            <button
              className={`tab ${tab === "results" ? "on" : ""}`}
              onClick={() => setTab("results")}
            >
              {t("Results")}
              {count > 0 && <span className="n">{count}</span>}
            </button>
          </div>
        )}
        {!wide && tab === "results" ? (
          <div className="scroll">{results}</div>
        ) : (
          <div className="scroll" ref={scroller} onScroll={onScroll}>
            <div className="flow">
              {!talk && <div className="empty">…</div>}
              {shown.turns.map((turn, i) => (
                <TurnBlock
                  key={i}
                  turn={turn}
                  n={i + 1}
                  results={turn.done ? resultsOf(shown, i, rel) : null}
                  onOpen={open}
                />
              ))}
              {shown.trouble.slice(-1).map((text) => (
                <div className="trouble" key={text}>
                  {text}
                </div>
              ))}
              {shown.ended && (
                <div className="trouble">
                  {t("The session ended. Continue it at the computer.")}
                </div>
              )}
            </div>
          </div>
        )}
        <div className="bottom">
          {error && <div className="trouble">{error}</div>}
          {(reset || cutOff) && (
            <div className={`limitnote ${reset ? "bad" : ""}`}>
              <Gauge className="i s" />
              <span>
                {[
                  cutOff && `${t("The limit of its account cut its turn off: there is work left")}.`,
                  reset && t("The limit of its account is used up. It can go on from {time}.", { time: reset }),
                ]
                  .filter(Boolean)
                  .join(" ")}
              </span>
              {cutOff && !reset && !shown.ended && (
                <button disabled={!live} onClick={goOn}>
                  <Play className="i s" />
                  {t("Continue")}
                </button>
              )}
            </div>
          )}
          {request && (
            <RequestBand
              key={request.id}
              request={request}
              disabled={!live}
              onOpen={open}
              onReply={(reply) =>
                sayIt({ kind: "answer", request: request.id, reply })
              }
            />
          )}
          {shown.queued.map((q) => (
            <div className="queued" key={q.id}>
              <span className="qtext">
                {q.now ? t("Goes in at the next step:") : t("Waits for the turn:")} <b>{q.text}</b>
              </span>
              <button
                disabled={!live}
                title={t("Back into the field, to change it or send it later")}
                onClick={() => void sayIt({ kind: "unqueue", id: q.id })}
              >
                <Undo2 className="i s" />
                {t("Get it back")}
              </button>
              <button
                className="drop"
                disabled={!live}
                title={t("Discard it: it is not sent, the field stays as it is")}
                aria-label={t("Discard it: it is not sent, the field stays as it is")}
                onClick={() => {
                  discarded.add(`${session.session} ${q.id}`);
                  void sayIt({ kind: "unqueue", id: q.id, discard: true });
                }}
              >
                <X className="i s" />
              </button>
            </div>
          ))}
          <Composer
            session={session.session}
            interjects={!!session.interject}
            talk={shown}
            disabled={!live || shown.ended}
            onSay={sayIt}
          />
        </div>
      </div>
      {wide && (
        <div className="col side">
          <div className="head">
            <h2>{t("This turn")}</h2>
          </div>
          <div className={previewPane ? "side-list" : "scroll"}>{results}</div>
          {previewPane}
        </div>
      )}
      {!wide && previewPane && <div className="layer">{previewPane}</div>}
    </>
  );
}

/** A tool's path relative to the project's folder (tools give absolute ones). */
function relIn(root: string, path: string): string {
  return path.startsWith(root + "/")
    ? path.slice(root.length + 1)
    : path.replace(/^\.\//, "");
}

const sec = (ms: number) => {
  const min = Math.round(ms / 60_000);
  return min < 1 ? `${Math.max(1, Math.round(ms / 1000))} s` : `${min} min`;
};

/** A step in a few words: what a command is for where the tool says it, else its first line. */
const stepLine = (s: Step) =>
  (s.what === "command" && s.detail) || s.title.trim().split("\n")[0];

/** One line per step: a command can be a whole script. A tap shows it in full. */
function StepRow({ step: s }: { step: Step }) {
  const [whole, setWhole] = useState(false);
  return (
    <div
      className={whole ? "whole" : ""}
      style={s.failed ? { color: "var(--bad)" } : undefined}
      onClick={() => setWhole(!whole)}
    >
      {whole ? [s.detail, s.title].filter(Boolean).join("\n") : stepLine(s)}
    </div>
  );
}

function TurnBlock({
  turn,
  n,
  results,
  onOpen,
}: {
  turn: Turn;
  n: number;
  results: TurnResults | null;
  onOpen: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const work = workOf(turn);
  const answer = answerOf(turn);
  const took = turn.at && turn.done?.at ? sec(turn.done.at - turn.at) : null;
  return (
    <div>
      <div className="turnline">
        {[t("Turn {n}", { n }), turn.at ? clock(turn.at) : null, took]
          .filter(Boolean)
          .join(" · ")}
      </div>
      <div className="prompt">
        {turn.prompt}
        {turn.images > 0 && (
          <span className="from">{plural(turn.images, "picture")}</span>
        )}
      </div>
      {work.steps > 0 && (
        <div className="work" onClick={() => setOpen(!open)}>
          {open ? (
            <ChevronDown className="i s" />
          ) : (
            <ChevronRight className="i s" />
          )}
          <span className="count">
            {[
              plural(work.steps, "step"),
              work.files ? plural(work.files, "file") : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {work.running && <span className="now">{stepLine(work.running)}</span>}
        </div>
      )}
      {open && (
        <div className="worklist">
          {turn.steps.map((s) => (
            <StepRow key={s.id} step={s} />
          ))}
        </div>
      )}
      {turn.interjected.map((i, k) => (
        <div className="prompt also" key={k}>
          <span className="from">
            {[t("Interjected"), i.after > 0 ? t("after step {n}", { n: i.after }) : null, i.at ? clock(i.at) : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {i.text}
          {i.images > 0 && <span className="from">{plural(i.images, "picture")}</span>}
        </div>
      ))}
      {answer && (
        <MarkdownText className="answer" text={answer} onPath={onOpen} />
      )}
      {results && results.drafts.length > 0 && (
        <div className="rcards">
          {results.drafts.map((d) => (
            <button
              key={d.folder}
              className="rcard"
              onClick={() => onOpen(d.entries[0])}
            >
              <span className="k">
                <LayoutTemplate className="i" />
              </span>
              <span style={{ minWidth: 0, textAlign: "left" }}>
                <b>{baseName(d.folder)}</b>
                <span>{d.entries.map(baseName).join(" · ")}</span>
              </span>
            </button>
          ))}
        </div>
      )}
      {answer && turn.done && (
        <CopyButton text={answer} title={t("Copy the answer as Markdown")} />
      )}
      {!turn.done && turn.writing && (
        <MarkdownText className="answer" text={turn.writing} />
      )}
      {!turn.done && !turn.writing && (
        <div className="foot">
          <span className="typing">
            <i />
            <i />
            <i />
          </span>
        </div>
      )}
      {turn.done?.stopped && <div className="foot muted">{t("Stopped.")}</div>}
      {turn.done?.error && <div className="trouble">{turn.done.error}</div>}
    </div>
  );
}

function RequestBand({
  request,
  disabled,
  onOpen,
  onReply,
}: {
  request: Request;
  disabled: boolean;
  onOpen: (path: string) => void;
  onReply: (reply: Extract<Said, { kind: "answer" }>["reply"]) => Promise<boolean>;
}) {
  const ask = request.ask;
  const [sent, setSent] = useState(false);
  const [why, setWhy] = useState("");
  const [chosen, setChosen] = useState<string[][]>(() =>
    ask.about === "question" ? ask.questions.map(() => []) : [],
  );
  const [own, setOwn] = useState<string[]>(() =>
    ask.about === "question" ? ask.questions.map(() => "") : [],
  );
  const busyNow = disabled || sent;
  const reply = (r: Extract<Said, { kind: "answer" }>["reply"]) => {
    if (busyNow) return;
    setSent(true);
    void onReply(r).then((went) => {
      if (!went) setSent(false);
    });
  };

  if (ask.about === "question") {
    const complete = ask.questions.every(
      (_, i) => (chosen[i]?.length ?? 0) > 0 || (own[i] ?? "").trim().length > 0,
    );
    const submit = () => {
      if (!complete) return;
      reply({
        is: "chosen",
        answers: ask.questions.map((_, i) => ({
          labels: chosen[i] ?? [],
          text: (own[i] ?? "").trim() || null,
        })),
      });
    };
    return (
      <div className={`req ${sent ? "sending" : ""}`}>
        {ask.questions.map((q, i) => (
          <div
            key={q.text}
            style={{ display: "flex", flexDirection: "column", gap: 8 }}
          >
            <div className="q">{q.text}</div>
            {q.options.map((o) => {
              const on = (chosen[i] ?? []).includes(o.label);
              return (
                <button
                  key={o.label}
                  className={`opt ${on ? "on" : ""}`}
                  aria-pressed={on}
                  disabled={busyNow}
                  onClick={() =>
                    setChosen((all) =>
                      all.map((c, j) =>
                        j !== i
                          ? c
                          : q.multi
                            ? on
                              ? c.filter((l) => l !== o.label)
                              : [...c, o.label]
                            : on
                              ? []
                              : [o.label],
                      ),
                    )
                  }
                >
                  <div>
                    <b>{o.label}</b>
                    {o.description && <span>{o.description}</span>}
                  </div>
                </button>
              );
            })}
            <input
              className="why"
              value={own[i] ?? ""}
              disabled={busyNow}
              placeholder={t("Your own answer…")}
              onChange={(e) =>
                setOwn((all) =>
                  all.map((w, j) => (j === i ? e.target.value : w)),
                )
              }
              onKeyDown={(e) => e.key === "Enter" && submit()}
            />
          </div>
        ))}
        <div className="row">
          <button
            className="btn pri big"
            disabled={busyNow || !complete}
            onClick={submit}
          >
            {t("Answer")}
          </button>
          <button
            className="btn big"
            disabled={busyNow}
            onClick={() => reply({ is: "deny", why: null })}
          >
            {t("Do not answer")}
          </button>
        </div>
      </div>
    );
  }

  const isPlan = ask.about === "plan";
  const allowReason = !(ask.about === "permission" && ask.no_reason);
  const deny = () =>
    reply({ is: "deny", why: allowReason ? why.trim() || null : null });
  return (
    <div className={`req ${sent ? "sending" : ""}`}>
      <div className="q">
        {isPlan ? t("A plan to approve") : t("May the session do this?")}
      </div>
      {ask.about === "permission" && ask.reason && (
        <div className="small muted">{ask.reason}</div>
      )}
      {isPlan ? (
        <div className="plan-box">
          <MarkdownText className="answer" text={ask.text} onPath={onOpen} />
        </div>
      ) : (
        <pre>{ask.text}</pre>
      )}
      <div className="row">
        <button
          className="btn pri big"
          disabled={busyNow}
          onClick={() => reply({ is: "allow" })}
        >
          {isPlan ? t("Carry out") : t("Allow")}
        </button>
        <button className="btn big" disabled={busyNow} onClick={deny}>
          {isPlan ? t("Keep planning") : t("Deny")}
        </button>
      </div>
      {allowReason && (
        <input
          className="why"
          value={why}
          disabled={busyNow}
          placeholder={
            isPlan
              ? t("What should be different")
              : t("… and tell the session why")
          }
          onChange={(e) => setWhy(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && why.trim() && deny()}
        />
      )}
      {ask.offers.map((o) => (
        <button
          key={o.id}
          className="action-text small"
          style={{ alignSelf: "flex-start" }}
          disabled={busyNow}
          onClick={() => reply({ is: "allow", offer: o.id })}
        >
          {o.what === "edits_free"
            ? isPlan
              ? t("Carry out, change files without asking")
              : t("Change files without asking from now on")
            : t("From now on without asking: {rule}", { rule: o.text ?? "" })}
        </button>
      ))}
    </div>
  );
}

/** Copies a text; a tick says it went. */
function CopyButton({ text, title }: { text: string; title: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="tools">
      <button
        className="ib"
        title={title}
        aria-label={title}
        onClick={() =>
          void navigator.clipboard.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1500);
          })
        }
      >
        {done ? (
          <Check className="i s" style={{ color: "var(--ok)" }} />
        ) : (
          <Copy className="i s" />
        )}
      </button>
    </div>
  );
}

/** What is typed stays per session in this browser, also when the connection is lost. */
const draftKey = (session: string) => `codedeck.web.draft.${session}`;

interface Picture {
  media: string;
  data: string;
  /** For the thumbnail */
  url: string;
}

/** The kinds of picture the tools take, as in the deck (T118). */
const PICTURES = ["image/png", "image/jpeg", "image/gif", "image/webp"];
/** A phone's photo is large: longer sides beyond this are scaled down, which also keeps it under the
 *  tools' 5 MB and the server's 8 MB for a request. */
const PICTURE_SIDE = 2000;
const PICTURE_MAX = 3_500_000;

async function pictureOf(file: File): Promise<Picture> {
  const asIs = PICTURES.includes(file.type) && file.size <= PICTURE_MAX;
  let blob: Blob = file;
  if (!asIs || file.type === "image/jpeg") {
    const bitmap = await createImageBitmap(file).catch(() => null);
    if (!bitmap)
      throw new Error(
        t("{name}: only PNG, JPEG, GIF and WebP pictures go along", {
          name: file.name || t("picture"),
        }),
      );
    const scale = Math.min(
      1,
      PICTURE_SIDE / Math.max(bitmap.width, bitmap.height),
    );
    if (!asIs || scale < 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(bitmap.width * scale);
      canvas.height = Math.round(bitmap.height * scale);
      canvas
        .getContext("2d")
        ?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error("canvas"))),
          "image/jpeg",
          0.85,
        ),
      );
    }
  }
  if (blob.size > PICTURE_MAX)
    throw new Error(
      t("{name}: larger than 5 MB", { name: file.name || t("picture") }),
    );
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
  return { media: blob.type, data, url: URL.createObjectURL(blob) };
}

/** The commands that fit what is typed: only while the field holds `/` and a word, as in the deck. */
function commandsFor(text: string, commands: Command[]): Command[] {
  const typed = /^\/([\w:.-]*)$/.exec(text);
  if (!typed) return [];
  const word = typed[1].toLowerCase();
  return commands
    .filter((c) => c.name.toLowerCase().startsWith(word))
    .slice(0, 8);
}

/** Waiting prompts thrown away here: a holder started before it knew `discard` gives them back all the same. */
const discarded = new Set<string>();

function Composer({
  session,
  interjects,
  talk,
  disabled,
  onSay,
}: {
  session: string;
  interjects: boolean;
  talk: Talk;
  disabled: boolean;
  onSay: (said: Said) => Promise<boolean>;
}) {
  const [text, setText] = useState(
    () => localStorage.getItem(draftKey(session)) ?? "",
  );
  const [pictures, setPictures] = useState<Picture[]>([]);
  const [failed, setFailed] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const running = busy(talk);
  const offered = commandsFor(text, talk.commands);
  useEffect(() => {
    if (text) localStorage.setItem(draftKey(session), text);
    else localStorage.removeItem(draftKey(session));
  }, [session, text]);
  // A prompt that waited and was not asked comes back into the field
  // Only what was seen waiting here: the conversation read anew also tells what came back long ago
  const before = useRef(talk);
  useEffect(() => {
    const was = before.current;
    before.current = talk;
    const back = talk.back
      .slice(was.back.length)
      .filter((b) => was.queued.some((q) => q.id === b.id) && !discarded.delete(`${session} ${b.id}`))
      .map((b) => b.text);
    if (back.length) setText((now) => [now.trim(), ...back].filter(Boolean).join("\n\n"));
  }, [talk, session]);
  // As tall as its text, up to a third of the screen
  useLayoutEffect(() => {
    if (field.current) fitHeight(field.current);
  }, [text]);

  const add = (files: File[]) => {
    for (const file of files)
      pictureOf(file).then(
        (p) => setPictures((all) => [...all, p]),
        (e: Error) => setFailed(e.message),
      );
  };
  // During a turn both ways stand there in words (user, 2026-12-19: behind a long press nobody found "Interject")
  const canChoose = running && interjects;
  const empty = !text.trim() && !pictures.length;
  const send = (into = false) => {
    const said = text.trim();
    if ((!said && !pictures.length) || disabled) return;
    const going = pictures;
    setText("");
    setPictures([]);
    setFailed(null);
    void onSay({
      kind: into && running && interjects ? "interject" : "prompt",
      text: said,
      images: going.map(({ media, data }) => ({ media, data })),
    }).then((went) => {
      if (went) going.forEach((p) => URL.revokeObjectURL(p.url));
      else {
        // Not lost: back in the field
        setText(said);
        setPictures(going);
      }
    });
  };
  return (
    <div className="comp">
      {offered.length > 0 && (
        <div className="cmds">
          {offered.map((c) => (
            <button
              key={c.name}
              className="cmd"
              onClick={() => {
                setText(`/${c.name} `);
                field.current?.focus();
              }}
            >
              <b>/{c.name}</b>
              {c.hint && <span className="muted"> {c.hint}</span>}
              {c.about && <small>{c.about}</small>}
            </button>
          ))}
        </div>
      )}
      {pictures.length > 0 && (
        <div className="pics">
          {pictures.map((p, i) => (
            <span className="pic" key={p.url}>
              <img src={p.url} alt="" />
              <button
                title={t("Remove")}
                onClick={() =>
                  setPictures((all) => all.filter((_, j) => j !== i))
                }
              >
                <X className="i s" />
              </button>
            </span>
          ))}
        </div>
      )}
      {failed && (
        <div className="trouble" style={{ padding: "6px 12px 0" }}>
          {failed}
        </div>
      )}
      <textarea
        ref={field}
        rows={2}
        value={text}
        disabled={disabled}
        placeholder={
          running ? t("Next prompt, waits for the turn…") : t("Next prompt…")
        }
        onChange={(e) => setText(e.target.value)}
        onPaste={(e) => {
          const files = [...e.clipboardData.files].filter((f) =>
            f.type.startsWith("image/"),
          );
          if (files.length) {
            e.preventDefault();
            add(files);
          }
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey || e.altKey)) {
            e.preventDefault();
            send(e.altKey);
          } else if (
            (e.key === "Tab" || e.key === "Enter") &&
            offered.length &&
            !e.shiftKey
          ) {
            e.preventDefault();
            setText(`/${offered[0].name} `);
          }
        }}
      />
      <div className="bar">
        <input
          ref={picker}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            add([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        <button
          className="ib"
          disabled={disabled}
          title={t("Add a picture")}
          aria-label={t("Add a picture")}
          onClick={() => picker.current?.click()}
        >
          <ImagePlus className="i s" />
        </button>
        {talk.modes.length > 0 && (
          <select
            className="mode-sel"
            value={talk.mode ?? ""}
            disabled={disabled}
            onChange={(e) => void onSay({ kind: "mode", mode: e.target.value })}
            title={t("Mode")}
          >
            {talk.modes.map((m) => (
              <option key={m.id} value={m.id}>
                {modeWord(m.kind, m.label)}
              </option>
            ))}
          </select>
        )}
        {talk.models.length > 0 && (
          <select
            className="mode-sel"
            value={talk.model ?? talk.models[0].id}
            disabled={disabled}
            onChange={(e) =>
              void onSay({ kind: "model", model: e.target.value })
            }
            title={t("Model")}
          >
            {talk.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.standard ? (m.label ? t("Default · {model}", { model: m.label }) : t("Default")) : m.label}
              </option>
            ))}
          </select>
        )}
        <span className="sp" />
        {running && (
          <button
            className="send stop"
            disabled={disabled}
            title={t("Stop the turn")}
            onClick={() => void onSay({ kind: "stop" })}
          >
            <Square className="i s" />
          </button>
        )}
        {!(canChoose && !empty) && (
          <button
            className="send"
            disabled={disabled || empty}
            title={running ? t("Queue") : t("Send")}
            onClick={(e) => send(e.altKey)}
          >
            <Send className="i s" />
          </button>
        )}
      </div>
      {canChoose && !empty && (
        <div className="ways">
          <button disabled={disabled} onClick={() => send(false)}>
            <b>{t("Queue")}</b>
            <small>{t("After this turn")}</small>
          </button>
          <button disabled={disabled} onClick={() => send(true)}>
            <b>{t("Interject")}</b>
            <small>{t("Into this turn")}</small>
          </button>
        </div>
      )}
    </div>
  );
}

/** Modes in CodeDeck's words, as the deck names them (`modeWords` in Composer.tsx). */
function modeWord(kind: string | null | undefined, label: string): string {
  switch (kind) {
    case "plan":
      return t("Plan");
    case "ask":
      return t("Ask");
    case "edits_free":
      return t("Edit files");
    case "auto":
      return t("Auto");
    default:
      return label;
  }
}

const baseName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

type Look = "html" | "picture" | "markdown" | "pdf" | "text";
function lookOf(path: string): Look {
  const ext = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (ext === "html" || ext === "htm") return "html";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg"].includes(ext))
    return "picture";
  if (ext === "md" || ext === "markdown") return "markdown";
  if (ext === "pdf") return "pdf";
  return "text";
}

function FileRow({
  path,
  selected,
  onOpen,
}: {
  path: string;
  selected: boolean;
  onOpen: (path: string) => void;
}) {
  const cut = path.lastIndexOf("/");
  const Icon =
    lookOf(path) === "picture"
      ? Image
      : lookOf(path) === "html"
        ? LayoutTemplate
        : FileText;
  return (
    <div
      className={`frow ${selected ? "sel" : ""}`}
      onClick={() => onOpen(path)}
    >
      <Icon className="i s" />
      <span className="nm">
        {cut >= 0 && <span className="dir">{path.slice(0, cut + 1)}</span>}
        {path.slice(cut + 1)}
      </span>
    </div>
  );
}

/** What the latest turn with results laid out: its drafts, then what else it wrote. */
function ResultsPane({
  latest,
  n,
  selected,
  onOpen,
}: {
  latest: { results: TurnResults } | null;
  n: number;
  selected: string | null;
  onOpen: (path: string) => void;
}) {
  if (!latest)
    return <div className="pane small muted">{t("Nothing written yet.")}</div>;
  const { drafts, written } = latest.results;
  return (
    <div className="pane">
      <div className="small muted">{t("Turn {n}", { n })}</div>
      {drafts.map((d) => (
        <div
          key={d.folder}
          style={{ display: "flex", flexDirection: "column", gap: 4 }}
        >
          <h4>
            <LayoutTemplate className="i s" />
            {baseName(d.folder)}
          </h4>
          <div className="flist">
            {d.entries.map((f) => (
              <FileRow
                key={f}
                path={f.slice(d.folder.length + 1)}
                selected={selected === f}
                onOpen={() => onOpen(f)}
              />
            ))}
            {d.pictures
              .filter((p) => !d.entries.includes(p))
              .map((f) => (
                <FileRow
                  key={f}
                  path={f.slice(d.folder.length + 1)}
                  selected={selected === f}
                  onOpen={() => onOpen(f)}
                />
              ))}
          </div>
        </div>
      ))}
      {written.length > 0 && (
        <>
          <h4>{t("Written")}</h4>
          <div className="flist">
            {written.map((f) => (
              <FileRow
                key={f}
                path={f}
                selected={selected === f}
                onOpen={onOpen}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** A file to look at: a page in a sandboxed frame, a picture, Markdown as text, else its lines. */
function Preview({
  session,
  path,
  onClose,
}: {
  session: WebSession;
  path: string;
  onClose: () => void;
}) {
  const url = api.fileUrl(session, path);
  const look = lookOf(path);
  const [text, setText] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  useEffect(() => {
    setText(null);
    setFailed(null);
    if (look !== "markdown" && look !== "text") return;
    let gone = false;
    fetch(url)
      .then(async (res) => {
        if (!res.ok)
          throw new Error(
            res.status === 404 ? t("Not found.") : `${res.status}`,
          );
        const body = await res.text();
        if (!gone)
          setText(
            body.length > 400_000 ? body.slice(0, 400_000) + "\n…" : body,
          );
      })
      .catch((e: Error) => !gone && setFailed(e.message));
    return () => {
      gone = true;
    };
  }, [url, look]);
  return (
    <div className="preview">
      <div className="ph">
        <span className="nm" title={path}>
          {path}
        </span>
        <a
          className="ib"
          href={url}
          target="_blank"
          rel="noreferrer"
          title={t("Open in its own tab")}
        >
          <ExternalLink className="i s" />
        </a>
        <button className="ib" onClick={onClose} title={t("Close")}>
          <X className="i s" />
        </button>
      </div>
      <div className="pb">
        {failed && <div className="pane trouble">{failed}</div>}
        {look === "html" && (
          <iframe
            src={url}
            sandbox="allow-scripts allow-forms allow-popups allow-modals"
            title={path}
          />
        )}
        {look === "picture" && (
          <div className="imgbox">
            <img src={url} alt={path} />
          </div>
        )}
        {look === "pdf" && (
          <div className="pane">
            <a className="btn" href={url} target="_blank" rel="noreferrer">
              {t("Open in its own tab")}
            </a>
          </div>
        )}
        {look === "markdown" && text !== null && (
          <MarkdownText className="md answer" text={text} />
        )}
        {look === "text" && text !== null && (
          <pre className="lines">
            {text.split("\n").map((line, i) => (
              <div key={i}>
                <span>{i + 1}</span>
                {line || " "}
              </div>
            ))}
          </pre>
        )}
      </div>
    </div>
  );
}

/** The bar at the top of a column: CodeDeck's mark, what it shows, its menu on the right. */
function TopBar({
  title,
  color,
  onBack,
  backBadge = 0,
  children,
}: {
  title: string;
  color?: string;
  onBack?: () => void;
  backBadge?: number;
  children?: React.ReactNode;
}) {
  const backLabel = backBadge > 0
    ? t("Back ({n} waiting)", { n: backBadge })
    : t("Back");
  return (
    <header className="topbar">
      {onBack && (
        <button className="ib" onClick={onBack} title={backLabel} aria-label={backLabel}>
          <ArrowLeft className="i" />
          {backBadge > 0 && <span className="back-badge">{backBadge}</span>}
        </button>
      )}
      <img className="mark" src="/web-icon-192.png" alt="" />
      {color && <span className="dot" style={{ background: color }} />}
      <h1>{title}</h1>
      <span className="sp" />
      {children}
    </header>
  );
}

/** A menu: below its button on a larger screen, from the bottom on a phone. */
function Sheet({
  anchor,
  width,
  onClose,
  children,
}: {
  anchor: DOMRect | null;
  width: Width;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useBackHandler(() => {
    onClose();
    return true;
  });
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  // From the top, below the bar (user, 2026-12-17): under its button on a larger screen, across the
  // width on a phone; a dialog without a button stays near the top, above the keyboard
  const top = anchor ? anchor.bottom + 4 : 60;
  const placed: React.CSSProperties =
    width === "phone"
      ? { position: "fixed", top, left: 8, right: 8, width: "auto" }
      : anchor
        ? { position: "fixed", top, right: Math.max(8, window.innerWidth - anchor.right), width: 300 }
        : { position: "fixed", top, left: "50%", transform: "translateX(-50%)", width: 420 };
  return (
    <div className="scrim drop" onClick={onClose}>
      <div className="sheet" style={placed} onClick={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

function Item({
  icon: Icon,
  label,
  sub,
  danger,
  onClick,
}: {
  icon: typeof Menu;
  label: string;
  sub?: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button className={`mi ${danger ? "danger" : ""}`} onClick={onClick}>
      <Icon className="i" />
      <span>
        {label}
        {sub && <small>{sub}</small>}
      </span>
    </button>
  );
}

/** Chrome's offer to install the page as an app, kept for the menu (T139). */
let installOffer: (Event & { prompt: () => Promise<void> }) | null = null;
window.addEventListener("beforeinstallprompt", (e) => {
  installOffer = e as typeof installOffer;
});
window.addEventListener("appinstalled", () => {
  installOffer = null;
});

/** ☰: the connection to the computer and this device. */
function AppMenu({
  anchor,
  width,
  me,
  live,
  onClose,
}: {
  anchor: DOMRect;
  width: Width;
  me: Hello | null;
  live: boolean;
  onClose: () => void;
}) {
  const [gone, setGone] = useState(false);
  const [bgNotify, setBgNotify] = useState(() => Boolean(android()?.isBackgroundNotifyEnabled?.()));
  useEffect(() => {
    const sync = () => setBgNotify(Boolean(android()?.isBackgroundNotifyEnabled?.()));
    (window as unknown as { __codedeckNotifyChanged?: () => void }).__codedeckNotifyChanged = sync;
    return () => {
      delete (window as unknown as { __codedeckNotifyChanged?: () => void }).__codedeckNotifyChanged;
    };
  }, []);
  return (
    <Sheet anchor={anchor} width={width} onClose={onClose}>
      <div className="mhead">
        <Monitor className="i" />
        <span>
          <b>{me?.computer ?? "…"}</b>
          <small style={{ color: live ? "var(--ok)" : "var(--bad)" }}>
            {live ? t("Connected, live.") : t("Connection lost. Trying again…")}
          </small>
        </span>
      </div>
      <div className="mhead">
        <Smartphone className="i" />
        <span>
          <b>{me?.device ?? "…"}</b>
          <small>{gone ? t("This device is no longer paired.") : t("This device")}</small>
        </span>
      </div>
      <div className="sep" />
      {installOffer && (
        <Item
          icon={Smartphone}
          label={t("Install as an app")}
          onClick={() => {
            void installOffer?.prompt();
            onClose();
          }}
        />
      )}
      <Appearance />
      {android()?.setBackgroundNotify && (
        <Item
          icon={bgNotify ? Bell : BellOff}
          label={bgNotify ? t("Background notifications: on") : t("Background notifications: off")}
          sub={t("Alerts in your Wi-Fi when the screen is locked")}
          onClick={() => android()?.setBackgroundNotify?.(!bgNotify)}
        />
      )}
      <div className="sep" />
      <Item icon={RefreshCw} label={t("Reload")} onClick={() => location.reload()} />
      {android()?.switchServer && (
        <Item
          icon={Monitor}
          label={t("Switch computer…")}
          onClick={() => {
            onClose();
            android()?.switchServer?.();
          }}
        />
      )}
      {!gone && (
        <Item
          icon={Unplug}
          label={t("Unpair this device")}
          sub={t("To come back, pair it again at the computer.")}
          danger
          onClick={() => {
            if (!confirm(t("Unpair this device? To come back, pair it again at the computer."))) return;
            void api.unpair().then(() => {
              if (android()?.repair) android()?.repair?.();
              else setGone(true);
            });
          }}
        />
      )}
    </Sheet>
  );
}

/** What another session is told to look at for this one, as the deck's "Copy reference" (`sessionReference`). */
function referenceOf(s: WebSession): string {
  const name = s.info?.title ? `"${s.info.title}"` : s.session.replace(/-/g, "").slice(-8);
  const who = s.info?.short ? `session ${s.info.short} ${name}` : `session ${name}`;
  const touched = [...(s.info?.touched ?? [])].sort((a, b) => b.at - a.at).map((x) => x.path);
  const files = [...new Set(touched)];
  if (!files.length) return who;
  return `the changes of ${who} in these files (git diff shows what is not committed yet):\n${files.map((f) => `- ${f}`).join("\n")}`;
}

/** ⋯ of a session: what one does with it, as its card's menu at the computer. */
function SessionMenu({
  anchor,
  width,
  session,
  onClose,
  onRename,
  onDone,
}: {
  anchor: DOMRect;
  width: Width;
  session: WebSession;
  onClose: () => void;
  onRename: () => void;
  onDone: (text: string) => void;
}) {
  return (
    <Sheet anchor={anchor} width={width} onClose={onClose}>
      <div className="mhead mtitle">
        <Badge s={session} />
        <span style={{ minWidth: 0 }}>
          <b className="ell">{titleOf(session)}</b>
          <small className="ell">
            {[session.project.name, session.account?.name, session.info?.model].filter(Boolean).join(" · ")}
          </small>
        </span>
      </div>
      <div className="sep" />
      <Item
        icon={Pencil}
        label={t("Rename…")}
        sub={t("Title, short name and colour")}
        onClick={() => {
          onClose();
          onRename();
        }}
      />
      <Item
        icon={Link2}
        label={t("Copy reference")}
        sub={t("To point another session to this one")}
        onClick={() => {
          onClose();
          void navigator.clipboard.writeText(referenceOf(session)).then(() => onDone(t("Copied.")));
        }}
      />
      <div className="sep" />
      <Item
        icon={Monitor}
        label={t("Show at the computer")}
        sub={t("Brings its project window to the front")}
        onClick={() => {
          onClose();
          void api.show(session.session).then(
            () => onDone(t("Shown at the computer.")),
            (e: Error) => onDone(e.message),
          );
        }}
      />
      {session.state !== "working" && (
        <>
          <div className="sep" />
          <Item
            icon={Power}
            label={t("End the session")}
            sub={t("Ends the process; the conversation is kept")}
            danger
            onClick={() => {
              if (!confirm(t("End this session? The process stops, the conversation is kept."))) return;
              onClose();
              void api.stop(session.session).then(
                () => onDone(t("Session ended.")),
                (e: Error) => onDone(e.message),
              );
            }}
          />
        </>
      )}
    </Sheet>
  );
}

function RenameDialog({
  session,
  width,
  onClose,
  onDone,
}: {
  session: WebSession;
  width: Width;
  onClose: () => void;
  onDone: (text: string) => void;
}) {
  const [title, setTitle] = useState(session.info?.title ?? "");
  const [short, setShort] = useState(session.info?.short ?? "");
  const [color, setColor] = useState(session.info?.color ?? 0);
  const save = () => {
    const body: api.Restyle = { title };
    if (short.trim() && short.trim() !== session.info?.short) body.short = short.trim();
    if (color !== session.info?.color) body.color = color;
    void api.restyle(session.session, body).then(
      () => {
        onClose();
        onDone(t("Saved."));
      },
      (e: Error) => onDone(e.message),
    );
  };
  return (
    <Sheet anchor={null} width={width} onClose={onClose}>
      <div className="dlg">
        <h3>{t("Rename session")}</h3>
        <label className="small muted">
          {t("Title")}
          <input
            type="text"
            value={title}
            autoFocus
            placeholder={t("Empty: the tool's title")}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && save()}
          />
        </label>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-end" }}>
          <label className="small muted" style={{ width: 90 }}>
            {t("Short name")}
            <input type="text" value={short} maxLength={3} onChange={(e) => setShort(e.target.value)} />
          </label>
          <div className="swatches">
            {TONES.map((tone, i) => (
              <button
                key={tone}
                className={`swatch ${color === i ? "on" : ""}`}
                style={{ background: tone }}
                title={t("Colour {n}", { n: i + 1 })}
                onClick={() => setColor(i)}
              />
            ))}
          </div>
        </div>
        <div className="row">
          <button className="btn" onClick={onClose}>
            {t("Cancel")}
          </button>
          <button className="btn pri" onClick={save}>
            {t("Save")}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/** Light, dark or as the device has it (user, 2026-12-17), kept in this browser. */
function Appearance() {
  const [now, setNow] = useState<Theme>(theme());
  const choices: { k: Theme; icon: typeof Sun; label: string }[] = [
    { k: "light", icon: Sun, label: t("Light") },
    { k: "dark", icon: Moon, label: t("Dark") },
    { k: "system", icon: SunMoon, label: t("As the device") },
  ];
  return (
    <div className="appearance">
      <span className="small muted">{t("Appearance")}</span>
      <div className="seg">
        {choices.map(({ k, icon: Icon, label }) => (
          <button
            key={k}
            className={now === k ? "on" : ""}
            onClick={() => {
              setTheme(k);
              setNow(k);
            }}
          >
            <Icon className="i s" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

const STANDING_WORD: Record<string, string> = {
  limit: "limit reached",
  pace: "won't last until the reset",
  near: "almost used up",
};

/** How full the session's context is, as a share where the window is known. */
function contextShare(s: WebSession): number | null {
  const c = s.info?.context;
  return c?.window ? Math.round((c.used / c.window) * 100) : null;
}

const kTokens = (n: number) => (n >= 1000 ? `${Math.round(n / 1000)}k` : String(n));

/** Beside ⋯: the tightest limit of the session's account and how full its context is; a tap opens the details. */
function UsageChip({ session, width }: { session: WebSession; width: Width }) {
  const [open, setOpen] = useState<DOMRect | null>(null);
  const now = Date.now();
  const limits = limitsOf(session.usage, now, session.info?.model);
  const top = limits.reduce<Limit | null>((m, l) => (!m || l.window.used > m.window.used ? l : m), null);
  const share = contextShare(session);
  const context = session.info?.context;
  if (!top && !context) return null;
  return (
    <>
      <button
        className="uchip"
        title={t("Tokens and context")}
        aria-label={t("Tokens and context")}
        onClick={(e) => setOpen(e.currentTarget.getBoundingClientRect())}
      >
        {top && (
          <span className={`u ${worst(limits)}`}>
            <Gauge className="i s" />
            {Math.round(top.window.used)}%
          </span>
        )}
        {context && (
          <span className={`u ${share !== null && share >= 80 ? "near" : ""}`}>
            <Layers className="i s" />
            {share !== null ? `${share}%` : kTokens(context.used)}
          </span>
        )}
      </button>
      {open && (
        <Sheet anchor={open} width={width} onClose={() => setOpen(null)}>
          <div className="upanel">
            {limits.length > 0 && (
              <section>
                <h4>
                  <Gauge className="i s" />
                  {t("Tokens")}
                  {session.account && <span className="muted"> · {session.account.name}</span>}
                </h4>
                {limits.map((l) => (
                  <LimitRow key={l.key} limit={l} now={now} />
                ))}
                {session.usage && <div className="small muted">{t("As of {when}", { when: clock(session.usage.seen) })}</div>}
              </section>
            )}
            {context && (
              <section>
                <h4>
                  <Layers className="i s" />
                  {t("Context of this session")}
                </h4>
                <div className="lrow">
                  <span>{context.window ? t("{used} of {window} tokens", { used: kTokens(context.used), window: kTokens(context.window) }) : t("{used} tokens", { used: kTokens(context.used) })}</span>
                  {share !== null && <b>{share} %</b>}
                </div>
                {share !== null && (
                  <span className="ubar">
                    <span className={share >= 80 ? "near" : "fine"} style={{ width: `${Math.min(100, share)}%` }} />
                  </span>
                )}
                {share !== null && share >= 80 && <div className="small muted">{t("Getting full: /compact or hand it on to a fresh session.")}</div>}
              </section>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}

/** One limit as in CodeDeck's usage panel: share, bar with the marker for the time that is over, reset. */
function LimitRow({ limit: l, now }: { limit: Limit; now: number }) {
  const word = STANDING_WORD[l.standing];
  return (
    <div className="limit">
      <div className="lrow">
        <span>{l.groupName ? `${l.groupName} · ${l.label}` : l.label}</span>
        <b className={l.standing}>
          {Math.round(l.window.used)} %{word && ` · ${t(word)}`}
        </b>
      </div>
      <span className="ubar">
        <span className={l.standing} style={{ width: `${Math.min(100, l.window.used)}%` }} />
        {!l.unstarted && <i style={{ left: `${Math.round(l.elapsed * 100)}%` }} />}
      </span>
      {l.unstarted ? (
        <div className="small muted">{t("not started yet: begins with the first use")}</div>
      ) : (
        <div className="lrow small muted">
          <span>{t("resets in {time} · {at}", { time: span(l.left), at: resetAt(l.window.resetsAt, now, lang === "de" ? "de-DE" : "en-GB") })}</span>
          <span>{t("{n} % of the time is over", { n: Math.round(l.elapsed * 100) })}</span>
        </div>
      )}
    </div>
  );
}
