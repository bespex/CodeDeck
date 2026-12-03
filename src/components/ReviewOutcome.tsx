import { Overlay } from "./Overlay";
import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ListChecks } from "lucide-react";
import { attachFor, giveHandover, handoverStage, handoverText, keepHandoverResult, lineTexts, openFile, openSession, sessionReport, type Handover, type Session } from "../backend";
import { addNote } from "../notes";
import { dialogueOf, handoversTo, pasteText, wholePrompt } from "../review";
import { parseReview, weighOf, type Finding, type ReviewResult, type Weight } from "../reviewResult";
import { plural, t, T } from "../i18n";
import { useSessionMarks } from "../assistant";
import { SessionBadge } from "./SessionBadge";

type Group = Weight | "other";
const GROUPS: Group[] = ["must", "should", "could", "other"];
const groupOf = (f: Finding): Group => f.weight ?? "other";
const groupName = (g: Group) => ({ must: t("Must"), should: t("Should"), could: t("Could"), other: t("Other") })[g];
/** A weight as a chip in its state's colour, at each finding (user, 2026-11-30: easier to see). */
const GROUP_CHIP: Record<Group, string> = { must: "bg-problem/20 text-problem", should: "bg-changed/20 text-changed", could: "bg-slate-500/20 text-slate-300", other: "bg-slate-500/15 text-slate-400" };
function WeightChip({ group }: { group: Group }) {
  return <span className={`inline-flex shrink-0 items-center rounded-full px-1.5 text-[10px] leading-4 font-semibold tracking-wide uppercase ${GROUP_CHIP[group]}`}>{groupName(group)}</span>;
}
/** How a finding's place reads: a line, a section, a file, or nothing (about the whole). */
const placeOf = (f: Finding) => (f.path ? `${f.path}${f.line ? `:${f.line}` : f.section ? `#${f.section}` : ""}` : null);

/** A reviewer's answer as it said it, and read, again when its turn ends. */
export function useResult(project: string, session: Session | null): { text: string; result: ReviewResult } | null {
  const [got, setGot] = useState<{ text: string; result: ReviewResult } | null>(null);
  const id = session?.id ?? null;
  const done = session?.turnDone ?? null;
  useEffect(() => {
    if (!id) return setGot(null);
    let alive = true;
    void sessionReport(project, id)
      .then((text) => alive && setGot(text ? { text, result: parseReview(text) } : null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [project, id, done]);
  return got;
}

/**
 * On the card of a reviewer whose turn ended: its verdict in the tooltip, how many findings and how
 * heavy, and the way to its result (docs/ARBEITSMODI.md 10.9–10.10).
 */
export function ReviewOutcome({ session, sessions, handovers, project, onError }: { session: Session; sessions: Session[]; handovers: Handover[]; project: string; onError: (e: unknown) => void }) {
  const got = useResult(project, session);
  // The handover it answered: where its result is kept, and whose work it was
  const handover = handoversTo(session, handovers).find((h) => h.stage !== "given" && h.stage !== "pasting") ?? null;
  const [open, setOpen] = useState(false);
  if (!got) return null;
  const n = weighOf(got.result.findings);
  const count = got.result.findings.length;
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        // The weights in the tooltip: the foot of a card has no room for them (user, 2026-11-30)
        title={[[n.must && t("{n} must", { n: n.must }), n.should && t("{n} should", { n: n.should }), n.could && t("{n} could", { n: n.could })].filter(Boolean).join(", "), got.result.verdict ?? t("Open the review's result")].filter(Boolean).join("\n")}
        // In the accent colour while the result waits for you (your move); quiet once it went on
        className={`flex h-[20px] items-center gap-1 rounded px-1 font-medium hover:bg-overlay-hover ${!handover || handover.stage === "answered" ? "text-brand-soft hover:text-brand" : "text-slate-300 hover:text-slate-50"}`}
      >
        <ListChecks className="size-3.5 shrink-0" />
        <span>{count ? plural(count, "finding") : t("Result")}</span>
      </button>
      {open && <ResultDialog session={session} sessions={sessions} handover={handover} project={project} text={got.text} result={got.result} onError={onError} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** The instruction for the session whose work it was, as offered: the result's file and the chosen findings. */
export function instructionFor(chosen: Finding[], kind = "review", background: string | null = null): string {
  // Only the findings the user chose: a pointer to the whole report had the session take on all of
  // them (practice test 2026-11-29). What the session that goes on does with them: a planner revises
  // its specification by the builder's objections; a builder meets open criteria or findings
  const first =
    kind === "checkPlan"
      ? t("Revise your specification by these objections, and give it whole again:")
      : kind === "accept"
        ? t("Meet these acceptance criteria that are still open, only these:")
        : t("Work through these findings of the review, only these:");
  const lines = [first, ""];
  for (const f of chosen) lines.push(`- [${groupName(groupOf(f))}]${placeOf(f) ? ` ${placeOf(f)}` : ""} – ${f.text}`);
  if (background) lines.push("", t("The whole report, as background only (do not take on other points from it): {file}", { file: background }));
  return lines.join("\n");
}

/**
 * The result of a review, to read and change before it goes on: the reviewer's report (kept as a file
 * next to the request), its findings by weight to choose from, and the instruction for the session
 * whose work it was, offered from the chosen findings and the user's to change. "Hand over" keeps
 * the report, puts the instruction on the clipboard and opens that session's terminal (CodeDeck never
 * types into a session); findings with a line can go into the diff as line comments too.
 */
export function ResultDialog({ session, sessions, handover, project, text, result, onError, onClose, pair }: { session: Session; sessions: Session[]; handover: Handover | null; project: string; text: string; result: ReviewResult; onError: (e: unknown) => void; onClose: () => void; pair?: { id: string; coder: Session | null } }) {
  const path = handover ? `.scratch/handovers/${handover.id}-result.md` : null;
  // In a pair it goes back to the pair's coder, nobody is asked (docs/ARBEITSMODI.md 4)
  const known = pair?.coder ?? (handover?.from ? sessions.find((s) => s.id === handover.from) : undefined);
  // Without a session whose work it was (a repository's or files' review): the user picks one that
  // runs, the most recently busy first, or only copies the instruction
  const candidates = sessions
    .filter((s) => s.id !== session.id && s.status !== "ended" && s.capabilities.liveStatus && s.role !== "reviewer" && s.role !== "planner")
    .sort((a, b) => b.last - a.last);
  const [target, setTarget] = useState<string>(() => known?.id ?? candidates[0]?.id ?? "");
  const coder = known ?? candidates.find((s) => s.id === target);
  const coderName = coder ? (coder.title ?? coder.short) : null;
  const marks = useSessionMarks();
  const coderMark = coder ? marks.of(coder.id) : undefined;
  const [report, setReport] = useState(text);
  // Must and should chosen, could and the rest left to the user
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(result.findings.flatMap((f, i) => (f.weight === "must" || f.weight === "should" ? [i] : []))));
  const [folded, setFolded] = useState<Set<Group>>(() => new Set(["could", "other"]));
  const picked = result.findings.filter((_, i) => chosen.has(i));
  // The whole report only when the user wants it, and then as background
  const [background, setBackground] = useState(false);
  const offered = instructionFor(picked, handover?.kind, background ? path : null);
  const alive = !!coder && coder.status !== "ended";
  const [instruction, setInstruction] = useState<string | null>(null);
  const said = instruction ?? offered;
  const [comments, setComments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const toggle = (i: number) => setChosen((s) => (s.has(i) ? new Set([...s].filter((x) => x !== i)) : new Set([...s, i])));
  const toggleGroup = (g: Group, on: boolean) =>
    setChosen((s) => {
      const of = result.findings.flatMap((f, i) => (groupOf(f) === g ? [i] : []));
      return on ? new Set([...s, ...of]) : new Set([...s].filter((i) => !of.includes(i)));
    });
  // Without a handover (a reviewer from before handovers were kept) the report stays in its log
  const keep = () => (handover ? keepHandoverResult(project, handover.id, report) : Promise.resolve(null));
  /**
   * The instruction goes to the session whose work it was as a handover of its own: a file with the
   * instruction, a line naming it on the clipboard, its terminal opens. Without such a session the
   * instruction itself is copied, to go wherever the user wants.
   */
  const hand = async () => {
    setBusy(true);
    const giving = alive && !!coder && !!handover;
    const file = handover ? `${handover.id}-return` : "";
    // The instruction itself goes into the terminal, so one sees what was handed over; its first line
    // names the handover's file, by which CodeDeck knows it was pasted
    const prompt = wholePrompt(said);
    // At once, while the click still counts: after the first wait the window may not write to the
    // clipboard any more (practice test 2026-11-29: NotAllowedError)
    const copied = navigator.clipboard.writeText(giving ? pasteText(prompt, file) : said);
    try {
      await keep();
      if (comments) {
        const placed = picked.filter((f) => f.path && f.line);
        const codes = await lineTexts(project, placed.map((f) => [f.path!, f.line!]));
        placed.forEach((f, i) => addNote(f.path!, f.line!, codes[i] ?? "", `[${f.weight ?? "note"}] ${f.text}`, null, `review:${session.id}:${f.path}:${f.line}`));
        if (coder && placed.length) await attachFor(coder.id);
      }
      if (giving && coder && handover) {
        await giveHandover(project, coder.id, {
          kind: "return",
          role: null,
          readOnly: false,
          // What the session that goes on works through: this reviewer's findings
          subject: session.title ?? session.short,
          title: null,
          purpose: handover.purpose,
          from: session.id,
          prompt,
          text: said,
          file,
          pair: pair?.id ?? handover.pair ?? null,
        });
        await handoverStage(project, handover.id, "returned", coder.id);
        await copied;
        // Where it can be reached: its desktop app first, else its terminal (user, 2026-11-30: most
        // work happens in the desktop app; tmux would turn people away)
        await openSession(project, coder.id, "auto").catch(() => {});
        onClose();
      } else {
        await copied;
        setBusy(false);
        setDone(path ? t("The report is kept in {file} and the instruction is on the clipboard: paste it where the work goes on.", { file: path }) : t("The instruction is on the clipboard: paste it where the work goes on."));
      }
    } catch (e) {
      setBusy(false);
      onError(e);
    }
  };
  const drop = () =>
    handover &&
    void handoverStage(project, handover.id, "dropped")
      .then(onClose)
      .catch(onError);
  const label = "text-[12px] font-medium text-slate-400";
  return (
    <Overlay>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("Result of the review")} className="surface-overlay flex max-h-full w-[720px] max-w-full flex-col gap-3 overflow-y-auto rounded-xl p-4 text-[13px] text-slate-300">
        <h2 className="text-[14px] font-semibold text-slate-100">
          {(handover?.kind === "accept" ? t("Result of the acceptance by “{who}”", { who: session.title ?? session.short }) : handover?.kind === "checkPlan" ? t("Objections to the plan by “{who}”", { who: session.title ?? session.short }) : t("Result of the review by “{who}”", { who: session.title ?? session.short }))}
        </h2>
        {result.verdict && (
          <p className="rounded-md border border-overlay-line px-2.5 py-1.5">
            <span className="text-[11px] text-slate-500">{t("Verdict")} </span>
            {result.verdict}
          </p>
        )}

        <details className="flex flex-col gap-1">
          <summary className="action-text w-fit cursor-pointer text-[12px] text-slate-300">{t("The report as it said it, to read and change")}</summary>
          <textarea
            value={report}
            onChange={(e) => setReport(e.target.value)}
            rows={14}
            aria-label={t("Report")}
            className="mt-1 w-full resize-y rounded-md border border-overlay-line bg-base px-2 py-1.5 font-mono text-[12px] text-slate-100 outline-none focus:border-slate-500"
          />
          {path && <span className="text-[11px] text-slate-500">{t("Kept as {file} when you hand over or keep it.", { file: path })}</span>}
        </details>

        <section className="flex flex-col gap-1">
          <span className={label}>{t("Findings")}</span>
          {!result.findings.length && <p className="text-slate-400">{t("The reviewer named no findings.")}</p>}
          {GROUPS.map((g) => {
            const list = result.findings.map((f, i) => [f, i] as const).filter(([f]) => groupOf(f) === g);
            if (!list.length) return null;
            const all = list.every(([, i]) => chosen.has(i));
            const Fold = folded.has(g) ? ChevronRight : ChevronDown;
            return (
              <div key={g} className="rounded-md border border-overlay-line">
                <div className="flex items-center gap-2 px-2 py-1">
                  <button type="button" onClick={() => setFolded((s) => (s.has(g) ? new Set([...s].filter((x) => x !== g)) : new Set([...s, g])))} className="flex items-center gap-1">
                    <Fold className="size-3.5 text-slate-500" />
                    <WeightChip group={g} />
                    <span className="text-[11px] text-slate-500">{list.length}</span>
                  </button>
                  <label className="ml-auto flex items-center gap-1 text-[11px] text-slate-400">
                    <input type="checkbox" checked={all} onChange={(e) => toggleGroup(g, e.target.checked)} />
                    {t("take all")}
                  </label>
                </div>
                {!folded.has(g) && (
                  <ul className="flex flex-col border-t border-overlay-line/60">
                    {list.map(([f, i]) => (
                      <li key={i} className="flex items-start gap-2 px-2 py-1.5">
                        <input type="checkbox" checked={chosen.has(i)} onChange={() => toggle(i)} aria-label={t("Take this finding on")} className="mt-1 shrink-0" />
                        <span className="min-w-0 flex-1">
                          <span className="mr-1.5 inline-flex align-[1px]">
                            <WeightChip group={g} />
                          </span>
                          <code className="mr-1.5 font-mono text-[11px] text-slate-500">{placeOf(f) ?? t("about the whole")}</code>
                          <span className="text-slate-200">{f.text}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </section>

        <label className="flex flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <span className={label}>{coderName ? t("Instruction for “{who}”", { who: coderName }) : t("Instruction for the session that goes on")}</span>
            <span className="text-[11px] text-slate-500">{t("Offered from the findings you take on; yours to change.")}</span>
            {instruction !== null && (
              <button type="button" onClick={() => setInstruction(null)} className="action-text ml-auto text-[11px] text-slate-400">
                {t("Offer it again")}
              </button>
            )}
          </span>
          <textarea
            value={said}
            onChange={(e) => setInstruction(e.target.value)}
            rows={8}
            className="w-full resize-y rounded-md border border-overlay-line bg-base px-2 py-1.5 text-[13px] text-slate-100 outline-none focus:border-slate-500"
          />
        </label>
        {!known && (
          <label className="flex flex-wrap items-center gap-2 text-[12px] text-slate-400">
            {t("Hand it over to")}
            {coderMark && <SessionBadge mark={coderMark} />}
            <select value={target} onChange={(e) => setTarget(e.target.value)} className="max-w-full rounded-md border border-overlay-line bg-base px-1.5 py-0.5 text-slate-200">
              {candidates.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title ?? s.short}
                </option>
              ))}
              <option value="">{t("nobody: only copy the instruction")}</option>
            </select>
          </label>
        )}
        {path && (
          <label className="flex items-center gap-2 text-[12px] text-slate-400">
            <input type="checkbox" checked={background} onChange={(e) => setBackground(e.target.checked)} />
            {t("Also name the whole report, as background only")}
          </label>
        )}
        <label className="flex items-center gap-2 text-[12px] text-slate-400">
          <input type="checkbox" checked={comments} onChange={(e) => setComments(e.target.checked)} />
          {t("Also put the findings with a line into the diff as line comments (they show under To do in the Workbench)")}
        </label>

        {alive && handover && !done && coder && (
          // The step one forgets (user, 2026-11-30): said plainly, every time
          <p className="rounded-md border border-changed/50 bg-changed/10 px-2.5 py-1.5 text-[12px] text-changed">
            {t("Then paste it yourself: the instruction goes to the clipboard and “{who}” opens {where}. Paste it there and send it; CodeDeck never types into a session.", { who: coderName ?? "", where: coder.doors.includes("desktop") ? t("in its desktop app") : t("in its terminal") })}
          </p>
        )}
        {done && <p className="rounded-md border border-added/40 px-2.5 py-1.5 text-[12px] text-added">{done}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {done ? t("Close") : t("Cancel")}
          </button>
          {handover && (
            <button type="button" disabled={busy} onClick={drop} title={t("Nothing goes on from this review; it stays readable in its file")} className="mr-auto rounded-md px-3 py-1 text-[12px] text-slate-400 hover:bg-overlay-hover disabled:opacity-40">
              {t("Let it go")}
            </button>
          )}
          {handover && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void keep()
                  .then((p) => p && setDone(t("Kept as {file}.", { file: p })))
                  .catch(onError)
              }
              className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover disabled:opacity-40"
            >
              {t("Keep the report")}
            </button>
          )}
          <button
            type="button"
            disabled={busy || !said.trim()}
            onClick={() => void hand()}
            className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40"
          >
            {alive && handover ? (
              // The session by its mark too: a title like the project's name alone says little
              <T text="Hand over to {who}" who={<span className="inline-flex items-center gap-1">{coderMark && <SessionBadge mark={coderMark} className="rounded ring-1 ring-white/80" />}{coderName}</span>} />
            ) : (
              t("Keep and copy the instruction")
            )}
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  );
}

/**
 * Where the review dialogue of a session stands, on its card (docs/ARBEITSMODI.md 10.11): being
 * reviewed; reviewed, with what is left that must be done; or changed since, so that a second look
 * is due. Nothing for a session nobody reviewed.
 */
export function DialogueBadge({ session, sessions, handovers, project, words = false }: { session: Session; sessions: Session[]; handovers: Handover[]; project: string; words?: boolean }) {
  const state = dialogueOf(session, sessions, handovers);
  const reviewer = state.kind === "none" ? null : state.reviewer;
  if (!reviewer) return null;
  if (state.kind === "reviewing") return <Badge words={words} tone="text-ai" title={t("“{who}” reviews its work", { who: reviewer.title ?? reviewer.short })} text={t("being reviewed")} />;
  return <Reviewed session={session} reviewer={reviewer} project={project} since={state.kind === "reviewed" && state.since} words={words} />;
}

function Reviewed({ reviewer, project, since, words }: { session: Session; reviewer: Session; project: string; since: boolean; words: boolean }) {
  const got = useResult(project, reviewer);
  const who = reviewer.title ?? reviewer.short;
  if (since) return <Badge words={words} tone="text-changed" title={t("It worked on after the review by “{who}”: let it look again", { who })} text={t("changed since the review")} />;
  if (!got) return null;
  // The reviewer's own weights, all of them: "nothing important" hid two "should" (practice test)
  const n = weighOf(got.result.findings);
  const parts = [n.must && t("{n} must", { n: n.must }), n.should && t("{n} should", { n: n.should }), n.could && t("{n} could", { n: n.could })].filter(Boolean) as string[];
  const text = parts.length ? t("reviewed · {findings}", { findings: parts.join(", ") }) : got.result.findings.length ? t("reviewed · {n} notes", { n: got.result.findings.length }) : t("reviewed · no findings");
  const tone = n.must ? "text-problem" : n.should ? "text-changed" : "text-added";
  return <Badge words={words} tone={tone} title={got.result.verdict ?? undefined} text={text} />;
}

function Badge({ tone, title, text, words }: { tone: string; title?: string; text: string; words: boolean }) {
  return (
    <span title={title} className={`flex h-[20px] shrink-0 items-center gap-1 px-1 text-[11px] ${tone}`}>
      <ListChecks className="size-3.5 shrink-0" />
      {/* On a card only where there is room; elsewhere (the head of a repository) always */}
      <span className={words ? "" : "hidden @[19rem]/card:inline"}>{text}</span>
    </span>
  );
}

/** What a session is asked to do with a handover, as a verb for its card. */
const doing = (kind: string) =>
  ({ review: t("reviews"), recheck: t("reviews again"), return: t("works through the findings of"), plan: t("plans"), checkPlan: t("checks the plan of"), build: t("builds"), accept: t("accepts"), relieve: t("takes over") })[kind] ?? t("works on");

/**
 * On the card of a session that took a handover (docs/ARBEITSMODI.md 5): what it does and for what,
 * the request one click away; while its request waits on the clipboard, that it does, with a way to
 * copy it again; once its result went on or was let go, that.
 */
export function HandoverLine({ session, sessions, handovers, project }: { session: Session; sessions: Session[]; handovers: Handover[]; project?: string }) {
  const h = handoversTo(session, handovers)[0];
  const [copied, setCopied] = useState(false);
  // Read beforehand: the clipboard takes text only at the click, not after a wait
  const [request, setRequest] = useState<string | null>(null);
  const pasting = h?.stage === "pasting";
  useEffect(() => {
    if (!pasting || !project || !h) return;
    let alive = true;
    void handoverText(project, h.id)
      .then((text) => alive && setRequest(text))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [pasting, project, h?.id]);
  if (!h) return null;
  const to = h.returnedTo ? sessions.find((s) => s.id === h.returnedTo) : undefined;
  return (
    <span className="flex min-w-0 flex-col gap-0.5 text-[12px]" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {/* The subject only where the title does not say it already (a coder working through findings) */}
      <button type="button" onClick={() => void openFile(h.file, "view")} title={t("Open its request: {file}", { file: h.file })} className="action-text min-w-0 truncate text-left text-slate-300">
        {/* Only a session started for this handover is named by its subject; a coder working through
            findings may have the same title as the reviewer (both after the project) */}
        {session.role && (session.title ?? "") === h.subject ? (
          h.purpose ? (
            <span className="text-slate-400">
              {t("for")}: {h.purpose}
            </span>
          ) : (
            <span className="text-slate-400">{t("Request")}</span>
          )
        ) : (
          <>
            {doing(h.kind)} <span className="text-slate-100">{h.subject}</span>
            {h.purpose && <span className="text-slate-400"> · {t("for")}: {h.purpose}</span>}
          </>
        )}
      </button>
      {h.stage === "pasting" && (
        <span className="flex items-center gap-2 text-changed">
          {/* Short, a narrow card cut the sentence; the rest in the tooltip. Did the session finish a turn
              since, it got something else instead (practice test 2026-11-30: an own prompt) */}
          <span
            className="min-w-0 truncate"
            title={`${session.doors.includes("desktop") ? t("On the clipboard: paste it in the desktop app and send it") : t("On the clipboard: paste it in its terminal and send it")}. ${t("CodeDeck never types into a session: paste it there and send it")}`}
          >
            {(session.turnDone ?? 0) > h.at ? t("Not pasted: it worked on something else") : session.doors.includes("desktop") ? t("Paste it in the desktop app") : t("Paste it in its terminal")}
          </span>
          <button
            type="button"
            disabled={request === null}
            onClick={() =>
              void navigator.clipboard.writeText(wholePrompt(request ?? "").replace("{file}", h.file)).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              })
            }
            className="action-text shrink-0"
          >
            {copied ? t("Copied") : t("Copy")}
          </button>
          {project && (
            <button type="button" onClick={() => void handoverStage(project, h.id, "dropped")} title={t("Nothing goes on from it; its files stay")} className="action-text shrink-0 text-slate-400">
              {t("Let it go")}
            </button>
          )}
        </span>
      )}
      {h.stage === "returned" && <span className="text-slate-400">{t("Result handed over to “{who}”", { who: to ? (to.title ?? to.short) : "?" })}</span>}
      {h.stage === "dropped" && <span className="text-slate-500">{t("Result let go")}</span>}
    </span>
  );
}
