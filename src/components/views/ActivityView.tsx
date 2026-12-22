// Activity (roadmap U11): looking back. What the AI sessions did in the last day or days, what
// came of each request, how you worked with the AI and what it cost. Cards like the Workbench's
// (`zones.tsx`); the figures come from the journal (`src/activity.ts`), nothing is estimated.

import { useEffect, useMemo, useRef, useState } from "react";
import { FileText, Gauge, GitCompareArrows, Hourglass, ListOrdered, MessageSquareQuote, Sparkles, Timer, Users, ZoomIn, ZoomOut, RotateCcw, CircleHelp } from "lucide-react";
import { openFile, type AssistantState, type Snapshot } from "../../backend";
import { projectHarness, shortId, useSessionMarks } from "../../assistant";
import type { GitView } from "../../git";
import { useFold } from "../blocks";
import { SessionBadge } from "../SessionBadge";
import { LOCALE } from "../../i18n";
import { UsageCards } from "../UsagePanel";
import { HoverTools, SignsWithTools, Tool } from "../RowTools";
import { Tooltip, ToolTipBody } from "../Tooltip";
import { plural, snapshotLabel, t } from "../../i18n";
import { lanesOf, spanOf, ticksIn, useJournal, zoomed, type Day, type Lane } from "../../timeline";
import { asksOf, docsOf, RANGE_MS, RANGES, statsOf, type Ask, type Range } from "../../activity";
import { showTurn, turnsOf, type Turn } from "../../turns";
import { MoreButton, Zone, ZoneEmpty, ZoneHead } from "./zones";

const clock = (ms: number) => new Date(ms).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
const MIN = 60_000;

/** How long, in hours and minutes. */
function lengthOf(ms: number): string {
  const minutes = Math.round(ms / MIN);
  if (minutes < 1) return t("under a minute");
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")} min`;
}

/** A time of day, with the date when it is not today. */
const whenOf = (ms: number, now: number) =>
  new Date(ms).toDateString() === new Date(now).toDateString() ? clock(ms) : `${new Date(ms).toLocaleDateString(LOCALE, { day: "numeric", month: "short" })} ${clock(ms)}`;

/** The heading over a day's requests: Today, Yesterday, else weekday and date. */
function dayName(ms: number, now: number): string {
  const day = (x: number) => new Date(new Date(x).toDateString()).getTime();
  const back = Math.round((day(now) - day(ms)) / (24 * 3600_000));
  if (back === 0) return t("Today");
  if (back === 1) return t("Yesterday");
  return new Date(ms).toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" });
}

/** The current time, moved on every half minute so that "now" keeps up. */
function useNow(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

const RANGE_KEY = "codedeck.activityRange";
const RANGE_LABEL: Record<Range, () => string> = { "2h": () => t("2 h"), "6h": () => t("6 h"), "24h": () => t("24 h"), "48h": () => t("48 h"), "3d": () => t("3 days"), "7d": () => t("7 days") };

/** The stretch looked back on, kept per machine: the journal keeps a week, so a week at most. */
function useRange(): [Range, (r: Range) => void] {
  const [range, setRange] = useState<Range>(() => {
    const kept = localStorage.getItem(RANGE_KEY) as Range | null;
    return kept && RANGES.includes(kept) ? kept : "24h";
  });
  return [
    range,
    (r) => {
      localStorage.setItem(RANGE_KEY, r);
      setRange(r);
    },
  ];
}

/** What have the sessions done, and what did it cost? */
export function ActivityView({ assistant, git, snapshots }: { assistant: AssistantState; git: GitView; snapshots: Snapshot[] }) {
  const [range, setRange] = useRange();
  const now = useNow();
  // Rounded to ten minutes, so the journal is not read again every half minute
  const from = Math.floor((now - RANGE_MS[range]) / (10 * MIN)) * 10 * MIN;
  const span: Day = { from, to: Infinity, offset: 0 };
  const lines = useJournal(assistant, span);
  const live = new Set(assistant.sessions.filter((s) => s.status === "working" || s.status === "waiting").map((s) => s.id));
  const liveKey = [...live].join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asks = useMemo(() => asksOf(lines, from, live), [lines, from, liveKey]);
  const turns = turnsOf(git.repos, snapshots, assistant.sessions);
  // Every tool that states a usage, named in the text: "Claude", or "Claude / Codex"
  const usageTools = assistant.harnesses.filter((h) => h.capabilities.usage);
  const usageTool = usageTools.length ? usageTools.map((h) => h.shortName).join(" / ") : projectHarness(assistant).shortName;
  const rangePicker = (
    <span className="flex items-center gap-2 text-[12px]">
      <span className="text-slate-500">{t("Looking back on")}</span>
      <span className="flex rounded-md border border-line bg-base p-0.5" role="radiogroup" aria-label={t("Looking back on")}>
        {RANGES.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={r === range}
            onClick={() => setRange(r)}
            className={`rounded px-2 py-0.5 ${r === range ? "bg-raised font-medium text-slate-100" : "text-slate-400 hover:text-slate-100"}`}
          >
            {RANGE_LABEL[r]()}
          </button>
        ))}
      </span>
    </span>
  );
  return (
    <div className="flex min-h-full flex-col">
      <div className="flex flex-col">
        <Zone section="quiet">
          <ZoneHead
            icon={Gauge}
            title={t("Usage and what is left")}
            says={t("Your accounts' allowance as {tool} states it; the outlook works with your pace so far.", { tool: usageTool })}
            help={t("How much of each account's allowance is used, as {tool} states it: percent of the limit, and when it starts over. Nothing is estimated; only the warning (amber) is worked out: at the pace so far the limit would be used up before it starts over. The figures are the account's, not this project's, and come with a running session.", { tool: usageTool })}
          />
          <UsageCards assistant={assistant} onlySetUp />
        </Zone>
        <Requests asks={asks} turns={turns} now={now} assistant={assistant} rangePicker={rangePicker}>
          <Timeline assistant={assistant} snapshots={snapshots} lines={lines} span={span} now={now} />
        </Requests>
        <HowYouWorked asks={asks} from={from} now={now} />
      </div>
    </div>
  );
}

/** The turn under Changes that a request made, when it is still there (not committed yet). */
function turnOf(a: Ask, turns: Turn[]): Turn | undefined {
  const mine = turns.filter((t) => t.session === a.session);
  if (a.end === null) return mine.find((t) => t.to === null);
  return mine.find((t) => t.to !== null && Math.abs(t.at * 1000 - a.end!) < 2 * MIN);
}

const FIRST = 8;

/** Every prompt of every session, newest first, by day; the timeline above them. */
function Requests({ asks, turns, now, assistant, rangePicker, children }: { asks: Ask[]; turns: Turn[]; now: number; assistant: AssistantState; rangePicker: React.ReactNode; children: React.ReactNode }) {
  const [all, setAll] = useState(false);
  const shown = all ? asks : asks.slice(0, FIRST);
  return (
    <Zone section="ai">
      <ZoneHead
        icon={MessageSquareQuote}
        title={t("Your requests")}
        count={asks.length}
        says={t("Every prompt of every AI session, the newest on top, with what came of it.")}
        aside={rangePicker}
        help={t("A request runs from your prompt until the AI session reports that it is done. Its last words are those it said at the end. Only what CodeDeck heard while it was connected counts.")}
      />
      {children}
      {asks.length === 0 ? (
        <ZoneEmpty icon={MessageSquareQuote}>{t("No request in this time. Each prompt you send an AI session shows up here, with what came of it.")}</ZoneEmpty>
      ) : (
        <ul className="flex flex-col">
          {shown.map((a, i) => {
            const day = dayName(a.at, now);
            const newDay = i === 0 || dayName(shown[i - 1].at, now) !== day;
            return (
              <li key={`${a.session}:${a.at}`}>
                {newDay && <div className={`px-1.5 pb-1 text-[11px] font-semibold tracking-wide text-slate-500 uppercase ${i ? "mt-1 border-t border-line/60 pt-2" : ""}`}>{day}</div>}
                <AskRow ask={a} turn={turnOf(a, turns)} now={now} assistant={assistant} first={newDay} />
              </li>
            );
          })}
        </ul>
      )}
      {asks.length > FIRST && <MoreButton all={all} count={asks.length} onClick={() => setAll(!all)} />}
    </Zone>
  );
}

function AskRow({ ask: a, turn, now, assistant, first }: { ask: Ask; turn?: Turn; now: number; assistant: AssistantState; first: boolean }) {
  const marks = useSessionMarks();
  const mark = marks.of(a.session);
  const running = a.end === null;
  const docs = docsOf(a);
  const name = mark?.title ?? assistant.sessions.find((s) => s.id === a.session)?.title ?? t("session {id}", { id: shortId(a.session) });
  return (
    <div className={`group relative flex gap-3 rounded-md px-1.5 py-2 hover:bg-raised/60 ${first ? "" : "border-t border-line/40"}`} title={name}>
      <span className="flex w-11 shrink-0 flex-col items-center gap-1 pt-0.5">
        {mark && <SessionBadge mark={mark} />}
        <span className="text-[11px] text-slate-400 tabular-nums">{clock(a.at)}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className={`line-clamp-2 text-[13px] ${running ? "font-medium text-slate-100" : "text-slate-200"}`}>„{a.text}“</span>
        {a.report && <span className="mt-0.5 line-clamp-1 border-l-2 border-ai/50 pl-2 text-[12px] text-slate-400">{a.report}</span>}
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          {docs.map((d) => (
            <button key={d} type="button" onClick={() => void openFile(d, "view")} className="action-text flex items-center gap-1 font-mono text-slate-300">
              <FileText className="size-3" />
              {d}
            </button>
          ))}
          {a.waited >= MIN && (
            <span className="flex items-center gap-1 text-changed">
              <Hourglass className="size-3" />
              {a.asked.length ? t("waited {time} for your permission: {what}", { time: lengthOf(a.waited), what: a.asked.join(", ") }) : t("waited {time} for you", { time: lengthOf(a.waited) })}
            </span>
          )}
        </span>
      </span>
      {/* The tool left of the numbers: they stay where they are when it comes (docs/ZEILENWERKZEUGE.md) */}
      <SignsWithTools
        className="self-start"
        tools={
          turn && (
            <HoverTools>
              <Tool icon={GitCompareArrows} label={t("Show this turn under Changes")} onClick={() => showTurn(turn.key)} />
            </HoverTools>
          )
        }
      >
        <span className="flex w-32 flex-col items-end gap-0.5 pt-0.5 text-[11px] tabular-nums">
          {running ? <span className="text-brand-soft">{t("running for {time}", { time: lengthOf(now - a.at) })}</span> : <span className="text-slate-400">{lengthOf(a.end! - a.at)}</span>}
          <span className="text-slate-500">{a.files.length ? plural(a.files.length, "file") : t("no file written")}</span>
        </span>
      </SignsWithTools>
    </div>
  );
}

/** Rhythm, waiting and parallel sessions over the stretch looked back on. */
function HowYouWorked({ asks, from, now }: { asks: Ask[]; from: number; now: number }) {
  const s = statsOf(asks, from, now);
  const top = Math.max(1, ...s.rhythm);
  const facts: [typeof ListOrdered, string, string][] = [
    [ListOrdered, plural(s.asks, "request"), t("in {sessions}", { sessions: plural(s.sessions, "AI session") })],
    [Sparkles, lengthOf(s.worked), t("the AI worked")],
    [Timer, s.typical === null ? "–" : lengthOf(s.typical), t("a request takes, typically")],
    [
      Users,
      s.parallel.mean ? s.parallel.mean.toLocaleString(LOCALE, { maximumFractionDigits: 1 }) : "–",
      // "at most" only when it says more than the mean
      s.parallel.most > Math.round(s.parallel.mean * 10) / 10 ? t("sessions at once on average, at most {n}", { n: s.parallel.most }) : s.parallel.most <= 1 ? t("session at a time") : t("sessions at once on average"),
    ],
    [Hourglass, lengthOf(s.waited), s.waitedForPermission ? t("sessions waited for you, {time} of it for permissions", { time: lengthOf(s.waitedForPermission) }) : t("sessions waited for you")],
  ];
  // On full hours: "03:01" under a bar reads like an event, not like a scale; a few hours back on quarter hours
  const unit = now - from <= 6 * 3_600_000 ? 900_000 : 3_600_000;
  const ticks = [0, 0.25, 0.5, 0.75].map((f) => Math.round((from + f * (now - from)) / unit) * unit);
  return (
    <Zone section="quiet">
      <ZoneHead icon={Sparkles} title={t("How you worked with the AI")} says={t("When, how much, and where work waited for you.")} />
      {s.asks === 0 ? (
        <ZoneEmpty icon={Sparkles}>{t("Nothing to count yet in this time.")}</ZoneEmpty>
      ) : (
        <>
          {/* Figures side by side, apart by room: no boxes in the card (KONZEPT 4.7) */}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(118px,1fr))] gap-x-4 gap-y-3 px-1">
            {facts.map(([Icon, big, small], i) => (
              <div key={i}>
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-100">
                  <Icon className="size-4 text-slate-400" />
                  {big}
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-slate-500">{small}</div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex h-10 items-end gap-px" aria-hidden>
            {s.rhythm.map((v, i) => (
              <span key={i} title={`${whenOf(from + i * s.slot, now)}: ${plural(v, "request")}`} className={`flex-1 rounded-sm ${v ? "bg-ai/70" : "bg-raised/40"}`} style={{ height: v ? `${25 + (v / top) * 75}%` : "8%" }} />
            ))}
          </div>
          <div className="mt-1 flex text-[10px] text-slate-500 tabular-nums">
            {ticks.map((x) => (
              <span key={x} className="flex-1">
                {whenOf(x, now)}
              </span>
            ))}
            <span>{t("now")}</span>
          </div>
          {s.permissions.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-x-1.5 text-[12px] text-slate-400">
              <Hourglass className="size-3.5 text-changed" />
              {t("Waited most often for permission to run:")}
              {s.permissions.map(([what, n], i) => (
                <span key={what}>
                  <span className="font-mono text-slate-300">{what}</span> ({n}×){i < s.permissions.length - 1 ? "," : ""}
                </span>
              ))}
            </div>
          )}
        </>
      )}
    </Zone>
  );
}

/** One row per session: when it worked, when it waited for you, where its snapshots were taken. */
function Timeline({ assistant, snapshots, lines, span: day, now }: { assistant: AssistantState; snapshots: Snapshot[]; lines: import("../../backend").JournalLine[]; span: Day; now: number }) {
  const marks = useSessionMarks();
  const lanes: Lane[] = lanesOf(lines, assistant.sessions, now, day);
  const full = spanOf(lanes, now, day);
  // Zoom: a stretch, or the whole of it (`null`). Ctrl + wheel zooms at the pointer, a drag moves it.
  const [zoom, setZoom] = useState<{ from: number; to: number } | null>(null);
  useEffect(() => setZoom(null), [day.from]);
  const span = zoom ? { ...zoom, ticks: ticksIn(zoom.from, zoom.to) } : full;
  const len = span.to - span.from;
  const at = (ms: number) => `${((ms - span.from) / len) * 100}%`;
  const width = (from: number, to: number) => `${(Math.max(to - from, 0) / len) * 100}%`;
  const inView = (ms: number) => ms >= span.from && ms <= span.to;
  const zoomAt = (factor: number, anchor: number) => setZoom(zoomed(full, anchor - ((anchor - span.from) / len) * len * factor, len * factor));
  const help = useFold("activity.help", false);
  const grid = useRef<HTMLDivElement>(null);
  const spanRef = useRef({ span, full });
  spanRef.current = { span, full };
  useEffect(() => {
    const el = grid.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      const { span: cur, full: whole } = spanRef.current;
      const box = el.getBoundingClientRect();
      const track = Math.max(box.width - 170, 1);
      const ratio = Math.min(Math.max((e.clientX - box.left - 170) / track, 0), 1);
      const factor = e.deltaY < 0 ? 0.8 : 1.25;
      const nextLen = (cur.to - cur.from) * factor;
      setZoom(zoomed(whole, cur.from + ratio * (cur.to - cur.from) * (1 - factor), nextLen));
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [lanes.length > 0]);
  const drag = useRef<{ x: number; from: number } | null>(null);
  const nameOf = (id: string) => marks.of(id)?.title ?? t("session {id}", { id: shortId(id) });
  // Over more than a day the ticks need the date
  const tick = (ms: number) => (len > 20 * 3600_000 ? whenOf(ms, now) : clock(ms));
  if (lanes.length === 0) return null;
  return (
    <div className="deck-well mb-2 px-2 pt-1 pb-1.5">
      <div
        ref={grid}
        className={`grid touch-pan-y grid-cols-[170px_minmax(0,1fr)] items-center gap-y-1 pt-1 ${zoom ? "cursor-grab active:cursor-grabbing" : ""}`}
        onPointerDown={(e) => {
          if (zoom && e.button === 0) {
            drag.current = { x: e.clientX, from: zoom.from };
            e.currentTarget.setPointerCapture(e.pointerId);
          }
        }}
        onPointerMove={(e) => {
          if (!drag.current || !zoom) return;
          const track = Math.max(e.currentTarget.getBoundingClientRect().width - 170, 1);
          setZoom(zoomed(full, drag.current.from - ((e.clientX - drag.current.x) / track) * len, len));
        }}
        onPointerUp={() => (drag.current = null)}
        onDoubleClick={() => setZoom(null)}
      >
        <div
          // The tools sit in the empty cell left of the time axis; their clicks must not start a drag or a reset
          className="-ml-1 flex items-center gap-0.5"
          onPointerDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <ZoomButton label={t("Zoom out")} onClick={() => zoomAt(1.5, span.from + len / 2)} disabled={!zoom}><ZoomOut className="size-3.5" /></ZoomButton>
          <ZoomButton label={t("Zoom in")} onClick={() => zoomAt(1 / 1.5, span.from + len / 2)}><ZoomIn className="size-3.5" /></ZoomButton>
          <ZoomButton label={t("Show all")} onClick={() => setZoom(null)} disabled={!zoom}><RotateCcw className="size-3.5" /></ZoomButton>
          <button
            type="button"
            aria-label={t("What do these terms mean?")}
            aria-expanded={help.open}
            title={t("What do these terms mean?")}
            onClick={help.toggle}
            className={`rounded p-1 hover:bg-raised hover:text-slate-100 ${help.open ? "bg-raised text-slate-100" : "text-slate-400"}`}
          >
            <CircleHelp className="size-3.5" />
          </button>
                </div>
        <div className="relative h-4 text-[10px] text-slate-500">
          {span.ticks.filter(inView).map((x) => (
            <span key={x} className="absolute top-0 -translate-x-1/2 whitespace-nowrap tabular-nums" style={{ left: at(x) }}>
              {tick(x)}
            </span>
          ))}
        </div>
        {lanes.map((lane) => {
          const mark = marks.of(lane.session);
          const session = assistant.sessions.find((s) => s.id === lane.session);
          const status = session?.status;
          const startedAt = session?.started ?? null;
          const sum = (phase: "working" | "waiting") => lane.blocks.filter((b) => b.phase === phase).reduce((n, b) => n + (b.to - b.from), 0);
          return (
            <LaneRow
              key={lane.session}
              label={
                <Tooltip
                  className="block min-w-0"
                  content={
                    <ToolTipBody
                      label={nameOf(lane.session)}
                      says={
                        <span className="flex flex-col">
                          {startedAt !== null && <span>{t("Started: {when}", { when: whenOf(startedAt, now) })}</span>}
                          <span>{t("Last activity: {when}", { when: whenOf(lane.last, now) })}</span>
                          <span>{t("Worked: {time}", { time: lengthOf(sum("working")) })}</span>
                          <span>{t("Waited for you: {time}", { time: lengthOf(sum("waiting")) })}</span>
                        </span>
                      }
                    />
                  }
                >
                  <div className="flex items-center gap-1.5">
                    {mark && <SessionBadge mark={mark} />}
                    <span className="truncate text-[12px] text-slate-300">{nameOf(lane.session)}</span>
                  </div>
                </Tooltip>
              }
            >
              <span className="absolute inset-x-0 top-1/2 h-px bg-line" />
              {lane.blocks.filter((b) => b.to >= span.from && b.from <= span.to).map((b) => (
                <div key={b.from} className="absolute top-[8px] h-2" style={{ left: at(b.from), width: `max(3px, ${width(b.from, b.to)})` }}>
                  <Tooltip
                    className="block size-full"
                    content={
                      <ToolTipBody
                        label={b.phase === "working" ? t("Working") : b.phase === "waiting" ? t("Waiting for you") : b.end === "known" ? t("Running in the background") : t("Running in the background, end not known")}
                        says={
                          b.phase === "background" && b.end === "unknown"
                            ? `${clock(b.from)}– · ${b.text ?? ""}`
                            : `${whenOf(b.from, now)}–${b.to >= now - 60_000 && status !== "idle" ? t("now") : clock(b.to)}${b.text ? ` · ${b.text}` : ""}`
                        }
                      />
                    }
                  >
                    <span
                      className={`block size-full ${b.phase === "working" ? "bg-ai/80" : b.phase === "waiting" ? "border border-changed bg-changed/15" : b.end === "known" ? "bg-ai/30" : ""}`}
                      style={b.phase === "background" && b.end === "unknown" ? FADE_STYLE : undefined}
                    />
                  </Tooltip>
                </div>
              ))}
              {snapshots
                .filter((s) => s.session === lane.session && inView(s.at * 1000) && !s.back && !s.turnFrom)
                .map((s) => (
                  <div key={s.hash} className="absolute bottom-0 flex h-2.5 -translate-x-1/2 items-end" style={{ left: at(s.at * 1000) }}>
                    <Tooltip className="flex items-end" content={<ToolTipBody label={t("Snapshot before a turn")} says={`${clock(s.at * 1000)} · ${snapshotLabel(s.label)}`} />}>
                      <span className="inline-block border-x-4 border-b-[7px] border-x-transparent border-b-slate-300" />
                    </Tooltip>
                  </div>
                ))}
              {inView(now) && <span className="pointer-events-none absolute inset-y-0 w-px bg-brand/70" style={{ left: at(now) }} />}
            </LaneRow>
          );
        })}
      </div>
      {/* The legend below the lanes, flush with the time axis: read after the picture, as its key */}
      <div className="mt-1.5 pl-[170px]">
        <Legend />
      </div>
      {/* The full key, under the short one it explains */}
      {help.open && <div className="mt-3"><TimelineHelp /></div>}
    </div>
  );
}

/** The legend of the timeline: what a bar, a frame, a triangle and the line mean. */
function Legend() {
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
      <span className="flex items-center gap-1.5"><span className="inline-block h-1.5 w-3 bg-ai/80" />{t("working")}</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-1.5 w-3 border border-changed bg-changed/15" />{t("asks")}</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-1.5 w-3" style={FADE_STYLE} />{t("in the background")}</span>
      <span className="flex items-center gap-1.5"><span className="inline-block border-x-[3px] border-b-[6px] border-x-transparent border-b-slate-400" />{t("snapshot before a turn")}</span>
      <span className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-px bg-brand/70" />{t("now")}</span>
    </span>
  );
}

function ZoomButton(props: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip content={<span>{props.label}</span>}>
      <button
        type="button"
        aria-label={props.label}
        disabled={props.disabled}
        onClick={props.onClick}
        className="rounded p-1 text-slate-400 hover:bg-raised hover:text-slate-100 disabled:opacity-30 disabled:hover:bg-transparent"
      >
        {props.children}
      </button>
    </Tooltip>
  );
}

function LaneRow({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <>
      <div className="min-w-0 pr-2.5">{label}</div>
      <div className="relative h-6 overflow-hidden">{children}</div>
    </>
  );
}

/** A stretch of unknown end: full at its start, gone after a while. */
const FADE_STYLE = { background: "linear-gradient(to right, color-mix(in srgb, var(--color-ai) 70%, transparent), transparent)" };
const SWATCH_BACKGROUND = <span className="inline-block h-2 w-5" style={FADE_STYLE} />;
const SWATCH_WORKING = <span className="inline-block h-2 w-5 bg-ai/80" />;
const SWATCH_WAITING = <span className="inline-block h-2 w-5 border border-changed bg-changed/15" />;
const SWATCH_ANCHOR = <span className="inline-block border-x-4 border-b-[6px] border-x-transparent border-b-slate-500" />;
const SWATCH_NOW = <span className="inline-block h-3 w-px bg-brand/70" />;
const SWATCH_GAP = <span className="inline-block h-px w-5 bg-line" />;

/**
 * The terms of the timeline and how they hang together, with the signs it uses; opened by the "?"
 * in the heading. The same words and signs as Earlier states in Changes.
 */
function TimelineHelp() {
  const sign = (swatch: React.ReactNode, name: string, text: string) => (
    <div className="flex gap-2.5">
      <span className="flex w-6 shrink-0 items-center justify-center pt-1.5">{swatch}</span>
      <p>
        <span className="font-semibold text-slate-200">{name}.</span> {text}
      </p>
    </div>
  );
  const term = (name: string, text: string) => (
    <p>
      <span className="font-semibold text-slate-200">{name}.</span> {text}
    </p>
  );
  return (
    <div className="mb-3 flex flex-col gap-2 border-l-2 border-line pl-3 text-[12px] leading-relaxed text-slate-300">
      {term(t("Turn"), t("One prompt of yours, until the AI session reports that it is done."))}
      {term(
        t("Snapshot"),
        t("A saved copy of your project files. CodeDeck takes one just before an AI session first writes in a turn, and one at the end of the turn if files changed. What lies between the two is what the turn changed."),
      )}
      {term(
        t("Going back"),
        t("Puts the files back as they were in a snapshot; files created since then are deleted. The present is saved as a snapshot first, so you can undo it."),
      )}
      {term(
        t("In Git terms"),
        t("A snapshot is a commit of the working folder under its own ref, refs/codedeck/snapshots/, like the one git stash makes but on no branch and never pushed. It needs a Git repository."),
      )}
      <p className="pt-1 font-semibold text-slate-100">{t("The signs")}</p>
      {sign(SWATCH_WORKING, t("Working"), t("The AI session is busy with a turn."))}
      {sign(SWATCH_WAITING, t("Waiting for you"), t("It asked you something or needs your permission."))}
      {sign(SWATCH_BACKGROUND, t("Running in the background"), t("The turn is over, but something it started goes on (a build, a helper) and may wake the session. A hard end: it announced that it finished. A fading one: nothing says when."))}
      {sign(SWATCH_GAP, t("Gap"), t("Nothing runs: it waits for your next prompt."))}
      {sign(SWATCH_ANCHOR, t("Snapshot before a turn"), t("The point you can go back to. Under Changes, Earlier states, it is ⚓, the one at the end of a turn ⚑, the one before going back ↶."))}
      {sign(SWATCH_NOW, t("Now"), t("The current time."))}
      <p>
        <span className="font-semibold text-slate-200">{t("Zoom")}.</span> {t("Ctrl and the mouse wheel zoom at the pointer, dragging moves the view, a double click shows everything again.")}
      </p>
    </div>
  );
}
