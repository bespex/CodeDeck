import { useEffect, useRef, useState, type ReactNode } from "react";
import { Overlay } from "./Overlay";
import { ArrowDown, ArrowUp, CircleHelp, Ellipsis, Link2, Pencil, Unlink } from "lucide-react";
import { handoverText, openSession, pairClose, pairRename, resumeSession, type Handover, type HarnessInfo, type Pair, type RepoStatus, type Session } from "../backend";
import { pairState, rolesOf, type PairBroken, type PairNext, type PairStage, type PairStep } from "../pairState";
import { wholePrompt } from "../review";
import { t } from "../i18n";
import { useContextMenu } from "./ContextMenu";
import { WayOfWorking } from "./PartnerDialog";
import { ReviewDialog } from "./ReviewPicker";
import { ResultDialog, useResult } from "./ReviewOutcome";

/** Who does what now, as a sentence: the AI's move quietly, yours as what you do (docs/ARBEITSMODI.md 5). */
const stageWords = (stage: PairStage): string =>
  ({
    starting: t("The reviewer is starting"),
    coderWorking: t("The coder is at work"),
    ready: t("Your move: let the turn be reviewed"),
    pasteReview: t("Your move: paste the request at the reviewer"),
    reviewing: t("The reviewer reviews"),
    answered: t("Your move: look at the findings and pass them to the coder"),
    stale: t("Your move: worked on since the findings, let it be reviewed again"),
    pasteReturn: t("Your move: paste the instruction at the coder"),
    fixing: t("The coder works through the findings"),
    fixed: t("Your move: let it be reviewed again"),
    dropped: t("The review was let go"),
  })[stage];

/** What the mode means, in one line under the pair's name. */
const modeLine = (mode: Pair["mode"]) =>
  ({ review: t("Four eyes: one builds, one checks"), planBuild: t("Plan and build"), relay: t("Relay") })[mode];

const STEPS: PairStep[] = ["build", "review", "findings", "fix"];
const stepName = (step: PairStep) => ({ build: t("Coding"), review: t("Review"), findings: t("Findings"), fix: t("Work through") })[step];

const nextWords = (next: PairNext): string => ({ review: t("Review it"), recheck: t("Review again"), result: t("Look at the findings"), copy: t("Copy again"), resume: t("Continue the partner") })[next];

const brokenWords = (b: PairBroken): string => ({ partnerEnded: t("Partner ended"), partnerMissing: t("Partner missing"), coderEnded: t("Coder ended"), coderMissing: t("Coder missing") })[b];



export interface PairBlockProps {
  pair: Pair;
  sessions: Session[];
  handovers: Handover[];
  repos: RepoStatus[];
  harnesses: HarnessInfo[];
  project: string;
  /** Ids of sessions CodeDeck started that have not reported yet */
  pending: string[];
  /** A session's card, as the column shows it, wearing its role in the pair; `compact`: folded to two lines */
  card: (s: Session, role: string, compact: boolean) => ReactNode;
  /** The "Starting…" row of a session CodeDeck started that has not reported yet, with the way into its terminal */
  startingRow: (id: string) => ReactNode;
  onError: (e: unknown) => void;
}

/**
 * A session pair in the column (docs/ARBEITSMODI.md 4 and 5, U13.2): a head with the task, the mode,
 * where it stands and the one next step; below it the coder's card, and the partner as a short line
 * that becomes its whole card when it waits for you, is done or broken.
 */
export function PairBlock({ pair, sessions, handovers, repos, harnesses, project, pending, card, startingRow, onError }: PairBlockProps) {
  const state = pairState(pair, sessions, handovers, pending);
  const { coder, partner } = state;
  const [dialog, setDialog] = useState<"review" | "result" | "help" | null>(null);
  const [renaming, setRenaming] = useState(false);
  const menu = useContextMenu();
  const result = useResult(project, partner);
  // What waits to be pasted, read beforehand: the clipboard takes text only at the click
  const [request, setRequest] = useState<string | null>(null);
  const pasteId = state.paste?.handover.id ?? null;
  useEffect(() => {
    if (!pasteId) return setRequest(null);
    let alive = true;
    void handoverText(project, pasteId)
      .then((text) => alive && setRequest(text))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [project, pasteId]);
  const pasteTo = state.paste ? (state.paste.to === "coder" ? coder : partner) : null;
  const name = pair.name ?? (coder ? coder.title ?? coder.short : t("Pair"));
  const lastReview = handovers.filter((h) => h.pair === pair.id && (h.kind === "review" || h.kind === "recheck") && h.stage !== "dropped").sort((a, b) => b.at - a.at)[0];
  const act = (which: PairNext | null) => {
    switch (which) {
      case "review":
      case "recheck":
        return setDialog("review");
      case "result":
        return setDialog("result");
      case "copy":
        if (request === null || !pasteTo) return;
        void navigator.clipboard
          .writeText(wholePrompt(request))
          .then(() => openSession(project, pasteTo.id, "auto"))
          .catch(onError);
        return;
      case "resume":
        if (partner) void resumeSession(project, partner.id).catch(onError);
        return;
    }
  };
  const openMenu = (e: React.MouseEvent) =>
    menu.open(e, name, [
      { icon: Pencil, label: t("Name the pair"), run: () => setRenaming(true) },
      { icon: CircleHelp, label: t("How one works in this mode"), run: () => setDialog("help") },
      {
        icon: Unlink,
        label: t("Dissolve the pair"),
        hint: t("its sessions go on alone"),
        divider: true,
        run: () => void pairClose(project, pair.id).catch(onError),
      },
    ]);
  const busyNext = state.next === "copy" && request === null;
  const you = state.turn === "you";
  // One card open, the one at it (or that delivered what waits for you); the other the same card folded, unless it asks
  // you something (user, 2026-11-30: both are active, so both look like cards)
  const member = (s: Session | null, side: "coder" | "partner") => (s ? card(s, side === "coder" ? "coder" : "reviewer", state.focus !== side && s.status !== "waiting") : null);
  const flow = state.flow && (
    <li className="flex items-center gap-1.5 px-2 text-[11px] text-slate-400" aria-label={t("What went between them last")}>
      {state.flow.to === "partner" ? <ArrowDown className="size-3.5 shrink-0 text-ai" /> : <ArrowUp className="size-3.5 shrink-0 text-ai" />}
      <span className="min-w-0 truncate">
        {state.flow.what === "request" ? t("Review request to the reviewer") : t("Findings to the coder")}
        {" · "}
        <span className={state.flow.arrived ? "" : "text-changed"}>{state.flow.arrived ? t("arrived") : t("not pasted yet")}</span>
      </span>
    </li>
  );
  return (
    // Framed and tinted in the AI's colour: one block, not two cards that happen to stand together (user, 2026-11-30)
    <li className="flex flex-col gap-1 rounded-lg border-2 border-ai/45 bg-ai/[0.07] p-1" onContextMenu={openMenu}>
      {/* The head: the task, the cycle, whose move it is, and the one thing to do next */}
      <div className="flex min-w-0 flex-col gap-1 px-1.5 pt-0.5">
        <div className="flex min-w-0 items-center gap-1.5 text-[12px]">
          <Link2 className="size-3.5 shrink-0 text-ai" />
          {renaming ? (
            <RenamePair
              name={pair.name ?? ""}
              placeholder={name}
              onDone={(v) => {
                setRenaming(false);
                if (v !== null) void pairRename(project, pair.id, v).catch(onError);
              }}
            />
          ) : (
            <button type="button" onClick={() => setRenaming(true)} title={t("Name the pair after its task")} className="action-text min-w-0 truncate text-left font-medium text-slate-100">
              {name}
            </button>
          )}
          <span className="flex-1" />
          <button type="button" onClick={() => setDialog("help")} title={t("How one works in this mode")} className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-overlay-hover hover:text-slate-200">
            <CircleHelp className="size-3.5" />
          </button>
          <button type="button" onClick={openMenu} title={t("More (also right click)")} className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-overlay-hover hover:text-slate-200">
            <Ellipsis className="size-3.5" />
          </button>
        </div>
        {/* The mode in words, not as a chip (user, 2026-11-30: "PRÜFEN" confused more than it said) */}
        <span className="text-[11px] text-slate-400">{modeLine(pair.mode)}</span>
        {/* Where in the cycle it stands: build, review, findings, work through; the round beside it */}
        <div className="flex min-w-0 items-center gap-1 overflow-hidden text-[10px] whitespace-nowrap" aria-label={t("Step")}>
          {STEPS.map((step, i) => (
            <span key={step} className="flex items-center">
              {i > 0 && <span className="mr-1 text-slate-600">›</span>}
              <span className={step === state.step ? `rounded px-1 font-semibold ${you ? "bg-changed/20 text-changed" : "bg-ai/20 text-ai"}` : "text-slate-500"}>{stepName(step)}</span>
            </span>
          ))}
          <span className="flex-1" />
          {state.rounds > 0 && <span title={t("round {n}", { n: state.rounds })} className="shrink-0 text-slate-500">{t("R{n}", { n: state.rounds })}</span>}
        </div>
        {/* The sentence takes the line; where it is narrow the button moves under it, to the right */}
        <div className="flex min-w-0 flex-wrap items-center justify-end gap-x-2 gap-y-1 text-[11px]">
          <span className={`min-w-[12rem] flex-1 ${you ? "font-medium text-changed" : "text-ai"}`}>{stageWords(state.stage)}</span>
          {/* A second way, quietly: the open findings while a new look is due */}
          {state.also && (
            <button type="button" onClick={() => act(state.also)} className="action-text shrink-0 text-[11px] text-slate-300">
              {nextWords(state.also)}
            </button>
          )}
          {state.next && (
            <button
              type="button"
              disabled={busyNext}
              onClick={() => act(state.next)}
              className="shrink-0 rounded-md bg-brand-fill px-2 py-0.5 text-[11px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40"
            >
              {nextWords(state.next)}
            </button>
          )}
        </div>
        {/* Not pasted yet: the step one forgets (user, 2026-11-30), said until it is done */}
        {state.paste && pasteTo && (
          <span className="text-[11px] text-changed">
            {pasteTo.doors.includes("desktop")
              ? t("Paste it in the desktop app of “{who}” and send it.", { who: pasteTo.title ?? pasteTo.short })
              : t("Paste it in the terminal of “{who}” and send it.", { who: pasteTo.title ?? pasteTo.short })}
          </span>
        )}
        {state.broken.map((b) => (
          <span key={b} className="flex items-center gap-2 text-[11px] text-problem">
            {brokenWords(b)}
            {b === "coderEnded" && coder && (
              <button type="button" onClick={() => void resumeSession(project, coder.id).catch(onError)} className="action-text">
                {t("Continue")}
              </button>
            )}
            {b === "partnerMissing" && <span className="text-slate-500">{t("Dissolve the pair and give it a new partner.")}</span>}
          </span>
        ))}
      </div>
      {/* Coder above, reviewer below; between them what went which way */}
      <ul className="flex flex-col gap-1">
        {member(coder, "coder")}
        {flow}
        {member(partner, "partner")}
        {/* Not reported yet: maybe it asks first (whether to trust the folder), so its terminal must be in reach */}
        {!partner && pending.includes(rolesOf(pair).partner ?? "") && (startingRow(rolesOf(pair).partner ?? "") ?? <li className="px-2 py-1 text-[11px] text-slate-500">{t("The reviewer is starting…")}</li>)}
      </ul>
      {dialog === "review" && coder && partner && (
        <ReviewDialog
          source={{ kind: "session", session: coder }}
          sessions={sessions}
          handovers={handovers}
          repos={repos}
          harnesses={harnesses}
          project={project}
          onError={onError}
          onClose={() => setDialog(null)}
          pairing={{ kind: "partner", pair: pair.id, partner, reviewedBefore: state.reviewedBefore, lastResult: lastReview ? (lastReview.result ?? lastReview.file) : null, stale: state.stage === "stale" }}
        />
      )}
      {dialog === "result" && partner && result && (
        <ResultDialog session={partner} sessions={sessions} handover={state.handover} project={project} text={result.text} result={result.result} onError={onError} onClose={() => setDialog(null)} pair={{ id: pair.id, coder }} />
      )}
      {dialog === "help" && <HelpCard mode={pair.mode} onClose={() => setDialog(null)} />}
      {menu.element}
    </li>
  );
}

function RenamePair({ name, placeholder, onDone }: { name: string; placeholder: string; onDone: (name: string | null) => void }) {
  const [value, setValue] = useState(name);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.select(), []);
  return (
    <input
      ref={input}
      value={value}
      placeholder={placeholder}
      aria-label={t("Name the pair")}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") onDone(value);
        if (e.key === "Escape") onDone(null);
      }}
      onBlur={() => onDone(value)}
      className="min-w-0 flex-1 rounded border border-overlay-line bg-base px-1 py-px text-[12px] text-slate-100 outline-none focus:border-slate-500"
    />
  );
}

function HelpCard({ mode, onClose }: { mode: Pair["mode"]; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  return (
    <Overlay>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("How one works in this mode")} className="surface-overlay flex w-[480px] max-w-full flex-col gap-3 rounded-xl p-4 text-[13px]">
        <h2 className="text-[14px] font-semibold text-slate-100">{t("How one works in this mode")}</h2>
        <WayOfWorking mode={mode} />
        <div className="flex justify-end">
          <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {t("Close")}
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  );
}

/** The members of open pairs, by their ids and the ids they were started under. */
export function pairedIds(pairs: Pair[]): Set<string> {
  return new Set(pairs.filter((p) => p.closed === null).flatMap((p) => [rolesOf(p).coder, rolesOf(p).partner].filter((x): x is string => !!x)));
}
