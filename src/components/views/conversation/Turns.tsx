// The conversation as turns in the flow: a quiet line between them, the prompt, the work as one line
// that opens, the answer, and what the session asks at the end of the running turn.

import { Fragment, memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ChevronDown, ChevronRight, Check, Flag, SquareTerminal } from "lucide-react";
import { openUrl, type PublishedPage } from "../../../backend";
import { LOCALE, plural, t } from "../../../i18n";
import { baseName, relativeTo } from "../../../paths";
import { keepPlace, placeIn, say, useDraftSeen, useOpenedIn } from "../../../talk";
import { AnswerTools } from "./AnswerTools";
import { useSessionMarks } from "../../../assistant";
import { answerOf, asidesOf, clockOf, pagesIn, resultsOf, spanOf, workOf, writtenIn, type Step, type Talk, type Turn } from "../../../talkModel";
import { DraftCard, PageCard, draftWord } from "./DraftCard";
import { MarkdownText } from "../../MarkdownText";
import { useGlance, useGoToPath } from "./glance";
import { RequestBand } from "./RequestBand";
import { turnHas, useFindMarks } from "./FindBar";

/** How many of the latest turns stand in full; the ones before shrink to a line that opens. */
const TURNS_IN_FULL = 2;

export function Turns({
  session,
  talk,
  root,
  color,
  onEnd,
  current,
  onCurrent,
  wanted,
  pages,
  find = null,
  onFound,
}: {
  session: string;
  talk: Talk;
  root: string;
  color: string | undefined;
  onEnd: (atEnd: boolean) => void;
  current: number;
  onCurrent: (at: number | null) => void;
  wanted: { at: number; n: number } | null;
  /** Pages the project's sessions published: those of this session go with the turn that named them */
  pages: PublishedPage[];
  /** The search in the conversation (`FindBar`): what is sought, lower case, and the current match */
  find?: { needle: string; index: number } | null;
  onFound?: (count: number, turn: number | null) => void;
}) {
  // At a glance only the last turn, always from its end; where one read in the project stays as it was there
  const glance = useGlance();
  const from = glance ? Math.max(0, talk.turns.length - 1) : 0;
  const box = useRef<HTMLDivElement>(null);
  const needle = find?.needle ?? "";
  const found = useFindMarks(box, needle, find?.index ?? 0, talk);
  useEffect(() => onFound?.(found.count, found.turn), [found.count, found.turn]);
  // The foot of the running turn out of view (one reads further up): a copy of its chip floats at the bottom
  const [footAway, setFootAway] = useState(false);
  const lookAtFoot = () => {
    const el = box.current;
    const foot = el?.querySelector<HTMLElement>("[data-foot]");
    setFootAway(!!el && !!foot && foot.getBoundingClientRect().top > el.getBoundingClientRect().bottom - 10);
  };
  const toEnd = () => {
    const el = box.current;
    if (!el) return;
    atEnd.current = true;
    el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };
  // Follows what is written as long as the end is in view; someone reading further up is left there,
  // also when coming back from another session
  const atEnd = useRef(!!glance || placeIn(session) === null);
  const placed = useRef(false);
  /** The turn being read: the last whose top is above the upper part of the view; at the end, the last */
  const reading = () => {
    const el = box.current;
    if (!el) return;
    if (atEnd.current) return onCurrent(null);
    const top = el.getBoundingClientRect().top + 80;
    let at = 0;
    el.querySelectorAll<HTMLElement>("[data-turn]").forEach((t) => {
      if (t.getBoundingClientRect().top <= top) at = Number(t.dataset.turn);
    });
    onCurrent(at);
  };
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    if (atEnd.current) el.scrollTop = el.scrollHeight;
    else if (!placed.current) el.scrollTop = placeIn(session) ?? el.scrollHeight;
    placed.current = true;
    onEnd(el.scrollHeight - el.scrollTop - el.clientHeight < 40);
    reading();
    lookAtFoot();
  }, [talk]);
  // The field below grows with its text and takes the room from here: the end stays in view
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const watch = new ResizeObserver(() => {
      if (atEnd.current) el.scrollTop = el.scrollHeight;
    });
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  // A turn chosen in the side panel comes into view
  useEffect(() => {
    if (wanted) box.current?.querySelector(`[data-turn="${wanted.at}"]`)?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [wanted]);
  // A new list with every report of any session, mostly with the same pages: the turns keep theirs
  const pagesKey = JSON.stringify(pages.filter((p) => p.session === session));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const ownPages = useMemo(() => pages.filter((p) => p.session === session), [pagesKey]);
  const sessionTitle = useSessionMarks().of(session)?.title ?? t("AI session");
  const full = talk.turns.length - TURNS_IN_FULL;
  const last = talk.turns[talk.turns.length - 1];
  return (
    <div
      ref={box}
      onScroll={(e) => {
        const el = e.currentTarget;
        atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        if (!glance) keepPlace(session, atEnd.current ? null : el.scrollTop);
        onEnd(atEnd.current);
        reading();
        lookAtFoot();
      }}
      // Turns in the flow, no tile each (user, 2026-12-17: tiles made the deck restless): a quiet line between them
      className={`flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pt-2 pb-4 ${glance ? "px-[max(0.75rem,calc(50%-24rem))]" : "px-3"}`}
    >
      {talk.trouble.map((text) => (
        <p key={text} className="pt-3 text-[12px] text-changed">
          {text}
        </p>
      ))}
      {glance && from > 0 && (
        <button type="button" onClick={glance.open} className="action-text ml-3 shrink-0 self-start text-[11.5px] text-slate-500">
          {t("Earlier turns are in the project")}
        </button>
      )}
      {talk.turns.map((turn, i) => i >= from && (
        <Fragment key={i}>
          {talk.arrivals.filter((a) => a.before === i).map((a) => <Arrived key={`a${a.at}`} at={a.at} first={i === 0} />)}
          <TurnBlock talk={talk} turn={turn} at={i} session={session} root={root} small={i < full && !turnHas(turn, needle)} current={i === current} color={color} pages={ownPages} title={sessionTitle} onCurrent={onCurrent} />
        </Fragment>
      ))}
      {talk.arrivals.filter((a) => a.before >= talk.turns.length).map((a) => <Arrived key={`a${a.at}`} at={a.at} first={talk.turns.length === 0} />)}
      {talk.ended && talk.turns.length > 0 && <p className="pt-4 text-center text-[12px] text-slate-500">{t("The session ended here.")}</p>}
      {footAway && last && !last.done && (
        <div className="pointer-events-none sticky bottom-1.5 z-10 flex justify-end">
          <span className="pointer-events-auto">
            <FootChip turn={last} at={talk.turns.length - 1} session={session} floating onClick={toEnd} />
          </span>
        </div>
      )}
    </div>
  );
}

/** Where the conversation came into the deck from its terminal (user, 2026-12-18): what ran there is missing
 *  here, the AI still has all of it. */
function Arrived({ at, first }: { at: number; first: boolean }) {
  return (
    <div className="my-2 flex items-start gap-2.5 rounded-md border border-dashed border-line px-3 py-2 text-[12px] text-slate-400">
      <SquareTerminal className="mt-0.5 size-3.5 shrink-0 text-slate-500" />
      <span>
        <span className="font-medium text-slate-200">{t("From its terminal into the deck · {time}", { time: turnTime(at) })}</span>
        <span className="block">{first ? t("What it did in its terminal is not shown here. The AI knows the whole conversation and goes on from there.") : t("Turns from its terminal since then are not shown here. The AI knows the whole conversation and goes on from there.")}</span>
      </span>
    </div>
  );
}

/** The time of a turn as the line between turns says it: the hour, and the day when it was not today. */
export function turnTime(at: number | null): string {
  if (at === null) return "";
  const when = new Date(at);
  const today = new Date().toDateString() === when.toDateString();
  return when.toLocaleString(LOCALE, today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/** What the side panel will say of a turn, in a word or two: its chip on the line above it. */
function turnChip(turn: Turn): string {
  const files = writtenIn(turn).length;
  // While it runs: only once it wrote something ("0 files" says nothing yet)
  if (!turn.done) return files ? plural(files, "file", "files") : "";
  return files ? plural(files, "file", "files") : t("nothing written");
}

/** Drawn again only when the turn itself changed: with every piece of streamed text the conversation is a new
 *  object, its earlier turns are the same ones (`taken`), and a long conversation drew them all each time. Of
 *  the conversation around it a turn shows only when the next one began (`pagesIn`). */
const TurnBlock = memo(TurnBlockNow, (was, is) => {
  const same = (Object.keys(is) as (keyof typeof is)[]).every((k) => k === "talk" || Object.is(was[k], is[k]));
  return same && was.talk.turns[was.at + 1]?.at === is.talk.turns[is.at + 1]?.at && (was.at === was.talk.turns.length - 1) === (is.at === is.talk.turns.length - 1);
});

function TurnBlockNow({
  talk,
  turn,
  at,
  session,
  root,
  small,
  current,
  color,
  pages,
  title: sessionTitle,
  onCurrent,
}: {
  talk: Talk;
  turn: Turn;
  at: number;
  session: string;
  root: string;
  small: boolean;
  current: boolean;
  color: string | undefined;
  pages: PublishedPage[];
  /** The session's */
  title: string;
  onCurrent: (at: number | null) => void;
}) {
  const onChoose = () => onCurrent(at);
  const glance = useGlance();
  const goToPath = useGoToPath();
  const [opened, setOpened] = useOpenedIn(session, `turn ${at}`);
  const [work, setWork] = useOpenedIn(session, `work ${at}`);
  const answer = answerOf(turn);
  const inProject = (file: string) => relativeTo(root, file);
  const results = resultsOf(talk, at, inProject);
  const published = pagesIn(talk, at, session, pages);
  const { seen, see } = useDraftSeen(session);
  // What it laid out to be looked at names the turn on its line, before what it wrote
  const laidOut = results.drafts.length ? `▣ ${results.drafts.length > 1 ? plural(results.drafts.length, "draft") : draftWord(results.drafts[0])}` : published.length ? `↗ ${plural(published.length, "page")}` : null;
  const chip = laidOut ?? turnChip(turn);
  const took = turn.at !== null && turn.done?.at ? spanOf(turn.done.at - turn.at, { s: t("s"), min: t("min"), h: t("h") }) : null;
  // The one being read lies on a soft surface in the session's colour, its edge a little stronger
  // (user, 2026-12-17: more than a plain stroke); the others on none, so nothing moves when it changes
  const tint = color ?? "var(--color-ai)";
  const stroke = current
    ? {
        background: `color-mix(in srgb, ${tint} 6%, transparent)`,
        boxShadow: `inset 3px 0 0 color-mix(in srgb, ${tint} 70%, transparent)`,
      }
    : undefined;
  const label = (
    <>
      <span className={current ? "font-semibold" : ""}>{t("Turn {n}", { n: at + 1 })}</span>
      {turn.at !== null && ` · ${turnTime(turn.at)}`}
      {took && ` · ${took}`}
    </>
  );
  const line = (
    <div className="flex items-center gap-2.5 pt-3 pb-2 text-[11px] tracking-wide text-slate-500">
      {/* An earlier turn folds and unfolds by its label, both ways (user, 2026-12-17: it only opened, by its prompt).
          Keep `action-text`'s negative horizontal margin so the divider stays flush left while the turn content indents below it. */}
      {small ? (
        <button
          type="button"
          onClick={() => setOpened(!opened)}
          aria-expanded={opened}
          title={opened ? t("Fold this turn") : t("Unfold this turn")}
          className="action-text flex shrink-0 items-center gap-1 uppercase"
          style={current ? { color: tint } : undefined}
        >
          {opened ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
          {label}
        </button>
      ) : (
        <span className="shrink-0 uppercase" style={current ? { color: tint } : undefined}>
          {label}
        </span>
      )}
      <span className="h-px flex-1 bg-line" />
      {chip && (
        <button
          type="button"
          onClick={glance ? (laidOut ? glance.open : glance.changes) : onChoose}
          title={glance ? (laidOut ? t("Open in the project") : t("Show its changes in the project")) : t("Show this turn in the side panel")}
          className={`shrink-0 rounded border px-1.5 leading-[18px] ${laidOut ? "border-ai/50 text-ai" : current ? "border-ai/60 text-slate-200" : "border-line text-slate-500 hover:text-slate-200"}`}
        >
          {chip}
        </button>
      )}
    </div>
  );
  if (small && !opened) {
    return (
      <div data-turn={at} className="shrink-0 rounded-lg px-3 pb-1 transition-colors duration-300" style={stroke}>
        {line}
        <button type="button" onClick={() => setOpened(true)} className="flex w-full items-baseline gap-3 rounded py-1 pl-4 text-left text-[12px] text-slate-400 hover:text-slate-200">
          <span className="max-w-[40%] shrink-0 truncate text-slate-200">{turn.prompt || t("(without a prompt)")}</span>
          <span className="truncate">{(answer ?? "").split("\n")[0]}</span>
        </button>
      </div>
    );
  }
  const request = turn.requests.find((r) => r.open);
  return (
    <article data-turn={at} className="shrink-0 rounded-lg px-3 pb-3 text-[13px] transition-colors duration-300" style={stroke}>
      {line}
      <div className="pl-4">
        {(turn.prompt || turn.images > 0) && (
          <p className="selectable mb-2.5 border-l-2 border-brand pl-2.5 whitespace-pre-wrap text-slate-100">
            <span data-find>{turn.prompt}</span>
            {/* The pictures that went with it are not kept, only how many */}
            {turn.images > 0 && <span className="ml-2 rounded border border-line px-1.5 text-[11px] whitespace-nowrap text-slate-400">▣ {plural(turn.images, "picture")}</span>}
          </p>
        )}
        {turn.steps.length > 0 && <WorkLine turn={turn} open={work || !!request} onToggle={() => setWork(!work)} />}
        {(work || request) && <Steps turn={turn} inProject={inProject} />}
        {/* What went into the turn while it ran (T140): after the work so far, where the turn is now, with the step it came after */}
        {turn.interjected.map((i, n) => (
          <p key={n} className="selectable mb-2.5 ml-3 border-l-2 border-dashed border-brand/70 pl-2.5 whitespace-pre-wrap text-slate-200">
            <span className="mb-0.5 block text-[11px] text-slate-500">
              {t("Interjected")}
              {i.after > 0 && <> · {t("after step {n}", { n: i.after })}</>}
              {i.at !== null && <> · {new Date(i.at).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" })}</>}
            </span>
            <span data-find>{i.text}</span>
            {i.images > 0 && <span className="ml-2 rounded border border-line px-1.5 text-[11px] whitespace-nowrap text-slate-400">▣ {plural(i.images, "picture")}</span>}
          </p>
        ))}
        {answer !== null || turn.writing ? (
          <>
            <MarkdownText find className="mt-2.5" text={turn.writing || answer || ""} opens onPath={(path, e, how) => void goToPath(path, e, how)} onLink={(url) => void openUrl(url)} />
            <AnswerTools text={turn.writing || answer || ""} done={answer} viewKey={`${session}:${at}`} title={`${sessionTitle} · ${t("Turn {n}", { n: at + 1 })}`} />
          </>
        ) : (
          !turn.done && !request && turn.steps.length === 0 && <p className="mt-1 text-[12px] text-ai">{t("thinking…")}</p>
        )}
        {/* Looking at what it laid out is judging: that is done in the project */}
        {glance && laidOut && (
          <button type="button" onClick={glance.open} className="action-text mt-3 text-[12px] text-ai">
            {laidOut} · {t("look at it in the project")}
          </button>
        )}
        {!glance && results.drafts.map((d) => (
          <DraftCard key={d.folder} draft={d} seen={seen(at, d.folder)} onSeen={() => see(at, d.folder)} />
        ))}
        {!glance && published.map((p) => (
          <PageCard key={p.url} page={p} seen={seen(at, p.url)} onSeen={() => see(at, p.url)} />
        ))}
        {turn.done?.stopped && <p className="mt-2 text-[12px] text-slate-500">{t("Stopped by you.")}</p>}
        {turn.done?.error && <p className="selectable mt-2 text-[12px] text-problem">{turn.done.error}</p>}
        {request && <RequestBand key={request.id} session={session} request={request} />}
        {at === talk.turns.length - 1 && (
          <div data-foot className="mt-2 flex justify-end">
            <FootChip turn={turn} at={at} session={session} />
          </div>
        )}
      </div>
    </article>
  );
}

/** Ticks while `on`, so that a running time stays current; the time now otherwise. */
function useNow(on: boolean, every = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(timer);
  }, [on, every]);
  return on ? now : Date.now();
}

/** How long "finished" stays at the foot of a turn that just ended. */
const DONE_SHOWN = 2600;

/**
 * Whether the last turn works, asks or just finished, at its foot (T122, user 2026-12-17): working with its
 * step and its time and a way to stop; asking only as the floating copy (at the foot the question itself
 * stands right above), with how long it waits, a click brings it into view; finished for a moment, then nothing. `floating`: the copy at the bottom of
 * the view for someone reading further up (a click goes to the end).
 */
function FootChip({ turn, at, session, floating = false, onClick }: { turn: Turn; at: number; session: string; floating?: boolean; onClick?: () => void }) {
  const request = turn.requests.find((r) => r.open);
  const justDone = !!turn.done?.at && Date.now() - turn.done.at < DONE_SHOWN;
  const now = useNow(!turn.done || justDone);
  // Gone once "finished" has been shown
  const [, again] = useState(0);
  useEffect(() => {
    if (!justDone || !turn.done?.at) return;
    const timer = setTimeout(() => again((n) => n + 1), DONE_SHOWN - (Date.now() - turn.done.at) + 50);
    return () => clearTimeout(timer);
  }, [justDone, turn.done?.at]);
  const shadow = floating ? "shadow-[0_6px_18px_rgb(0_0_0/0.55)]" : "";
  const base = `inline-flex items-center gap-2 rounded-full border py-[3px] pr-1.5 pl-3 text-[12px] ${shadow}`;
  const turnName = floating ? `${t("Turn {n}", { n: at + 1 })} · ` : "";
  if (request) {
    // At the foot itself the coloured question stands right above it
    if (!floating) return null;
    const show = () => (onClick ? onClick() : document.querySelector(`[data-turn="${at}"] [data-event="waiting"]`)?.scrollIntoView({ block: "center", behavior: "smooth" }));
    return (
      <button type="button" onClick={show} className={`${base} foot-asks border-changed/60 bg-area-wait text-changed`}>
        <Flag className="size-3" />
        {turnName}
        {t("waits for you")}
        {request.at !== null && <span className="pr-1.5 tabular-nums opacity-80">{t("since {time}", { time: clockOf(now - request.at) })}</span>}
        <ArrowDown className="mr-1 size-3" />
      </button>
    );
  }
  if (!turn.done) {
    const work = workOf(turn);
    return (
      <span className={`${base} border-ai/45 text-slate-200 ${floating ? "bg-raised" : "bg-ai/[0.08]"}`}>
        <span className="foot-dots inline-flex gap-[3px]" aria-hidden>
          <i />
          <i />
          <i />
        </span>
        <button type="button" onClick={onClick} disabled={!onClick} className="flex min-w-0 items-center gap-2 text-left">
          <span className="max-w-72 truncate">
            {turnName}
            {work.running ? stepWord(work.running) : t("working")}
          </span>
          {turn.at !== null && <span className="text-slate-500 tabular-nums">{clockOf(now - turn.at)}</span>}
          {floating && <ArrowDown className="size-3 text-slate-400" />}
        </button>
        <button
          type="button"
          onClick={() => void say(session, { kind: "stop" }).catch(() => {})}
          title={t("Stop this turn")}
          className="border-l border-line pr-1 pl-2 text-[11px] text-slate-500 hover:text-problem"
        >
          {t("Halt")}
        </button>
      </span>
    );
  }
  if (justDone && turn.at !== null && turn.done.at) {
    return (
      <span className={`${base} foot-done border-added/50 bg-added/10 pr-3 text-added`}>
        <Check className="size-3" />
        {turn.done.stopped ? t("stopped") : t("finished")} · {clockOf(turn.done.at - turn.at)}
      </span>
    );
  }
  return null;
}

/** The work of a turn as one quiet line; while it runs it names the step going on. */
function WorkLine({ turn, open, onToggle }: { turn: Turn; open: boolean; onToggle: () => void }) {
  const work = workOf(turn);
  const parts = [
    plural(work.steps, "step"),
    work.files > 0 && plural(work.files, "file changed"),
    work.commands > 0 && plural(work.commands, "command"),
    work.agents > 0 && plural(work.agents, "subagent"),
  ].filter(Boolean);
  const Arrow = open ? ChevronDown : ChevronRight;
  return (
    <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-1.5 border-y border-line py-1 text-left text-[12px] text-slate-400 hover:text-slate-200">
      <Arrow className="size-3.5 shrink-0" />
      <span className="truncate">{parts.join(" · ")}</span>
      {work.running && <span className="ml-auto max-w-[50%] shrink-0 truncate text-ai">{stepWord(work.running)}</span>}
    </button>
  );
}

const VERBS: Record<Step["what"], string> = {
  read: "reads",
  write: "writes",
  command: "runs",
  search: "searches",
  web: "looks up",
  agent: "subagent",
  other: "uses",
};

function stepWord(step: Step): string {
  return `${t(VERBS[step.what])} ${step.title}`;
}

function Steps({ turn, inProject }: { turn: Turn; inProject: (file: string) => string }) {
  const goToPath = useGoToPath();
  const asides = asidesOf(turn);
  return (
    <div className="deck-well mt-2 flex flex-col gap-1 px-3 py-2 text-[12px] text-slate-400">
      {turn.steps.map((step) => (
        <div key={step.id} className={step.parent ? "pl-4" : ""}>
          <span className={step.failed ? "text-problem" : !step.done ? "text-ai" : ""}>{t(VERBS[step.what])}</span>{" "}
          {step.file ? (
            <button type="button" onClick={(e) => void goToPath(step.file as string, e)} className="action-text !m-0 !px-1 !py-0 font-mono text-slate-200" title={inProject(step.file)}>
              {baseName(step.file)}
            </button>
          ) : (
            <code className="selectable font-mono text-slate-200">{step.title}</code>
          )}
          {step.detail && <span className="ml-2 text-slate-500">{step.detail}</span>}
          {step.failed && step.output && <pre className="selectable mt-0.5 max-h-24 overflow-auto font-mono text-[11px] whitespace-pre-wrap text-slate-500">{step.output}</pre>}
        </div>
      ))}
      {asides.map((text, i) => (
        <p key={`a${i}`} className="selectable border-t border-line pt-1 text-slate-300">
          {text}
        </p>
      ))}
    </div>
  );
}
