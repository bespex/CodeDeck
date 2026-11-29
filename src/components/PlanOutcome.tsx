import { Overlay } from "./Overlay";
import { useEffect, useState } from "react";
import { ClipboardCheck, FileText, Hammer, Lightbulb, Repeat } from "lucide-react";
import { keepHandoverResult, sessionReport, type AccountUsage, type Handover, type HarnessInfo, type RepoStatus, type Session } from "../backend";
import { limitsOf } from "../usage";
import { changesText } from "../changes";
import { acceptSpec, buildOf, buildSpec, checkPlanSpec, giveBackSpec, planSpec, relayText, relieveSpec, specFileOf } from "../plans";
import { gather } from "../review";
import { t } from "../i18n";
import { HandoverDialog, type HandoverSpec } from "./HandoverDialog";

interface Common {
  sessions: Session[];
  handovers: Handover[];
  harnesses: HarnessInfo[];
  project: string;
  onError: (e: unknown) => void;
}

/** "Plan a feature…": in the head of the Handovers zone, the start of planning and building. */
export function PlanButton(props: Common) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[12px] text-slate-300 hover:bg-raised hover:text-slate-100">
        <Lightbulb className="size-3.5" />
        {t("Plan a feature…")}
      </button>
      {open && <HandoverDialog spec={planSpec(props.sessions)} harnesses={props.harnesses} project={props.project} onError={props.onError} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * On the card of a planner whose turn ended: its specification, to read, change and keep, and from
 * there "Let the plan be checked" (by the builder, before anything is built) and "Let it be built".
 */
export function SpecButton({ session, handover, ...props }: Common & { session: Session; handover: Handover }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("Its specification: read, change, check, build")}
        // In the accent colour while it waits for you; quiet once it went on
        className={`flex h-[20px] items-center gap-1 rounded px-1 font-medium hover:bg-overlay-hover ${handover.stage === "answered" ? "text-brand-soft hover:text-brand" : "text-slate-300 hover:text-slate-50"}`}
      >
        <FileText className="size-3.5 shrink-0" />
        <span>{t("Specification")}</span>
      </button>
      {open && <SpecDialog session={session} handover={handover} {...props} onClose={() => setOpen(false)} />}
    </span>
  );
}

function SpecDialog({ session, handover, sessions, handovers, harnesses, project, onError, onClose }: Common & { session: Session; handover: Handover; onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  const [next, setNext] = useState<HandoverSpec | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    void sessionReport(project, session.id)
      .then((r) => alive && setText(r ?? ""))
      .catch(onError);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, session.id]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && !next && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, next]);
  const subject = handover.subject;
  // The builder that built from an earlier version, if one runs: it is offered first
  const builder = handovers.filter((h) => h.kind === "build" && h.from === session.id).sort((a, b) => b.at - a.at)[0]?.to ?? undefined;
  /** Keeps the specification as edited, then offers the next step with its file. */
  const then = (make: (file: string) => HandoverSpec) => {
    setBusy(true);
    void keepHandoverResult(project, handover.id, text ?? "")
      .then((file) => setNext(make(file)))
      .catch(onError)
      .finally(() => setBusy(false));
  };
  if (next) return <HandoverDialog spec={next} harnesses={harnesses} project={project} onError={onError} onClose={onClose} />;
  return (
    <Overlay>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("Specification")} className="surface-overlay flex max-h-full w-[720px] max-w-full flex-col gap-3 overflow-y-auto rounded-xl p-4 text-[13px] text-slate-300">
        <h2 className="text-[14px] font-semibold text-slate-100">{t("Specification: {subject}", { subject })}</h2>
        <p className="text-[11px] text-slate-500">{t("As the planner wrote it; change it as you like. It is kept as a file next to its request when you go on.")}</p>
        <textarea
          value={text ?? t("Reading…")}
          disabled={text === null}
          onChange={(e) => setText(e.target.value)}
          rows={18}
          aria-label={t("Specification")}
          className="w-full resize-y rounded-md border border-overlay-line bg-base px-2 py-1.5 font-mono text-[12px] text-slate-100 outline-none focus:border-slate-500"
        />
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button type="button" onClick={onClose} className="mr-auto rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {t("Cancel")}
          </button>
          <button
            type="button"
            disabled={busy || !text}
            onClick={() => then((file) => checkPlanSpec(session, file, subject, sessions))}
            title={t("The builder reads it and says what is unclear or not feasible, before anything is built")}
            className="flex items-center gap-1 rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover disabled:opacity-40"
          >
            <ClipboardCheck className="size-3.5" />
            {t("Let the plan be checked")}
          </button>
          <button
            type="button"
            disabled={busy || !text}
            onClick={() => then((file) => buildSpec(session, file, subject, sessions, builder))}
            title={t("You release it: the builder plans the implementation and builds it")}
            className="flex items-center gap-1 rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40"
          >
            <Hammer className="size-3.5" />
            {t("Let it be built")}
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  );
}

/**
 * On the card of a builder whose turn ended after it was given something to build: "Let it be
 * accepted", by the planner of it, against its criteria, with the turn's changes.
 */
export function AcceptButton({ session, repos, ...props }: Common & { session: Session; repos: RepoStatus[] }) {
  const [spec, setSpec] = useState<HandoverSpec | null>(null);
  const build = buildOf(session, props.handovers);
  const planner = build?.from ? props.sessions.find((s) => s.id === build.from && s.status !== "ended") : undefined;
  if (!build || !planner || (session.turnDone ?? 0) <= build.at) return null;
  const open = () =>
    void gather(props.project, { kind: "session", session }, "turn", repos, props.sessions)
      .then((got) => setSpec(acceptSpec(session, planner, specFileOf(build), build.subject, got.refs.length ? changesText(got.refs) : "")))
      .catch(props.onError);
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={open} title={t("The planner checks the work against its acceptance criteria")} className="flex h-[20px] items-center gap-1 rounded px-1 text-slate-300 hover:bg-overlay-hover hover:text-slate-50">
        <ClipboardCheck className="size-3.5 shrink-0" />
        <span className="hidden @[17rem]/card:inline">{t("Let it be accepted")}</span>
      </button>
      {spec && <HandoverDialog spec={spec} harnesses={props.harnesses} project={props.project} onError={props.onError} onClose={() => setSpec(null)} />}
    </span>
  );
}

/** Is an account's allowance nearly or wholly used, so that another should take over? */
export function tight(usage: AccountUsage[], account: string | null | undefined, now: number): boolean {
  // By how full it is, not by the pace: "too fast" alone is no reason to hand the work on
  return limitsOf(usage.find((u) => u.account === account), now).some((l) => l.window.used >= 90);
}

/**
 * The relay (docs/ARBEITSMODI.md 4): "Relieve" on the card of a session whose account runs out,
 * another account goes on with what it was asked, what it said and what is not committed; "Give
 * back" on the relief's card once the first account has its allowance again.
 */
export function RelayButton({ session, repos, usage, ...props }: Common & { session: Session; repos: RepoStatus[]; usage: AccountUsage[] }) {
  const [spec, setSpec] = useState<HandoverSpec | null>(null);
  const now = Date.now();
  const relieved = props.handovers.filter((h) => h.kind === "relieve" && (h.to === session.id || h.to === session.place?.launched)).sort((a, b) => b.at - a.at)[0];
  const original = relieved?.from ? props.sessions.find((s) => s.id === relieved.from && s.status !== "ended") : undefined;
  const back = !!original && !tight(usage, original.account, now);
  const relieve = !relieved && session.status !== "ended" && session.role !== "reviewer" && session.role !== "planner" && tight(usage, session.account, now);
  if (!back && !relieve) return null;
  const open = () =>
    void gather(props.project, { kind: "session", session }, "uncommitted", repos, props.sessions)
      .then((got) => {
        const who = `the session "${session.title ?? session.short}"`;
        const asked = got.asked.find((a) => a.who === (session.title ?? session.short))?.prompts ?? [];
        const report = got.reports.find((r) => r.id === session.id)?.text ?? session.report;
        const extra = relayText(who, asked, report ?? null, got.refs.length ? changesText(got.refs) : "");
        setSpec(back && original ? giveBackSpec(session, original, extra) : relieveSpec(session, extra));
      })
      .catch(props.onError);
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={open}
        title={back ? t("Its allowance is there again: give the work back") : t("Its allowance runs out: let another account go on with this work")}
        className={`flex h-[20px] items-center gap-1 rounded px-1 hover:bg-overlay-hover ${back ? "text-slate-300 hover:text-slate-50" : "text-changed"}`}
      >
        <Repeat className="size-3.5 shrink-0" />
        <span className="hidden @[17rem]/card:inline">{back ? t("Give back") : t("Relieve")}</span>
      </button>
      {spec && <HandoverDialog spec={spec} harnesses={props.harnesses} project={props.project} onError={props.onError} onClose={() => setSpec(null)} />}
    </span>
  );
}
