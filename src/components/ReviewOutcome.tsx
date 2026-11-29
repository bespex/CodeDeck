import { useEffect, useState } from "react";
import { ChevronDown, ChevronRight, ListChecks } from "lucide-react";
import { attachFor, lineTexts, openSession, saveReview, sessionReport, type Session } from "../backend";
import { addNote } from "../notes";
import { dialogueOf, reviewedBy, reviewFile } from "../review";
import { parseReview, weighOf, type Finding, type ReviewResult, type Weight } from "../reviewResult";
import { plural, t } from "../i18n";

type Group = Weight | "other";
const GROUPS: Group[] = ["must", "should", "could", "other"];
const groupOf = (f: Finding): Group => f.weight ?? "other";
const groupName = (g: Group) => ({ must: t("Must"), should: t("Should"), could: t("Could"), other: t("Other") })[g];
const GROUP_TONE: Record<Group, string> = { must: "text-problem", should: "text-changed", could: "text-slate-400", other: "text-slate-400" };
/** How a finding's place reads: a line, a section, a file, or nothing (about the whole). */
const placeOf = (f: Finding) => (f.path ? `${f.path}${f.line ? `:${f.line}` : f.section ? `#${f.section}` : ""}` : null);

/** A reviewer's answer as it said it, and read, again when its turn ends. */
function useResult(project: string, session: Session): { text: string; result: ReviewResult } | null {
  const [got, setGot] = useState<{ text: string; result: ReviewResult } | null>(null);
  useEffect(() => {
    let alive = true;
    void sessionReport(project, session.id)
      .then((text) => alive && setGot(text ? { text, result: parseReview(text) } : null))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [project, session.id, session.turnDone]);
  return got;
}

/**
 * On the card of a reviewer whose turn ended: its verdict in the tooltip, how many findings and how
 * heavy, and the way to its result (docs/ARBEITSMODI.md 10.9–10.10).
 */
export function ReviewOutcome({ session, sessions, project, onError }: { session: Session; sessions: Session[]; project: string; onError: (e: unknown) => void }) {
  const got = useResult(project, session);
  const [open, setOpen] = useState(false);
  if (!got) return null;
  const n = weighOf(got.result.findings);
  const count = got.result.findings.length;
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={got.result.verdict ?? t("Open the review's result")}
        className="flex h-[20px] items-center gap-1 rounded px-1 text-slate-300 hover:bg-overlay-hover hover:text-slate-50"
      >
        <ListChecks className="size-3.5 shrink-0" />
        <span>{count ? plural(count, "finding") : t("Result")}</span>
        {n.must > 0 && <span className="text-problem">({t("{n} must", { n: n.must })})</span>}
      </button>
      {open && <ResultDialog session={session} sessions={sessions} project={project} text={got.text} result={got.result} onError={onError} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** The instruction for the session whose work it was, as offered: the result's file and the chosen findings. */
export function instructionFor(path: string, chosen: Finding[], verdict: string | null): string {
  const lines = [t("Work through the review in {file}.", { file: path })];
  if (verdict) lines.push("", `${t("Its verdict:")} ${verdict}`);
  if (chosen.length) {
    lines.push("", t("Take on these findings:"));
    for (const f of chosen) lines.push(`- [${groupName(groupOf(f))}]${placeOf(f) ? ` ${placeOf(f)}` : ""} – ${f.text}`);
  }
  return lines.join("\n");
}

/**
 * The result of a review, to read and change before it goes on: the reviewer's report (kept as a file
 * next to the request), its findings by weight to choose from, and the instruction for the session
 * whose work it was, offered from the chosen findings and the user's to change. "Hand over" keeps
 * the report, puts the instruction on the clipboard and opens that session's terminal (CodeDeck never
 * types into a session); findings with a line can go into the diff as line comments too.
 */
function ResultDialog({ session, sessions, project, text, result, onError, onClose }: { session: Session; sessions: Session[]; project: string; text: string; result: ReviewResult; onError: (e: unknown) => void; onClose: () => void }) {
  const reviewed = reviewedBy(session);
  const file = `${reviewed?.file ?? reviewFile(session.title ?? session.short)}-result`;
  const path = `.scratch/reviews/${file}.md`;
  const coder = reviewed?.of ? sessions.find((s) => s.id === reviewed.of) : undefined;
  const coderName = coder ? (coder.title ?? coder.short) : null;
  const [report, setReport] = useState(text);
  // Must and should chosen, could and the rest left to the user
  const [chosen, setChosen] = useState<Set<number>>(() => new Set(result.findings.flatMap((f, i) => (f.weight === "must" || f.weight === "should" ? [i] : []))));
  const [folded, setFolded] = useState<Set<Group>>(() => new Set(["could", "other"]));
  const picked = result.findings.filter((_, i) => chosen.has(i));
  const offered = instructionFor(path, picked, result.verdict);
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
  const keep = () => saveReview(project, file, report);
  const hand = async () => {
    setBusy(true);
    try {
      await keep();
      if (comments) {
        const placed = picked.filter((f) => f.path && f.line);
        const codes = await lineTexts(project, placed.map((f) => [f.path!, f.line!]));
        placed.forEach((f, i) => addNote(f.path!, f.line!, codes[i] ?? "", `[${f.weight ?? "note"}] ${f.text}`, null, `review:${session.id}:${f.path}:${f.line}`));
        if (coder && placed.length) await attachFor(coder.id);
      }
      await navigator.clipboard.writeText(said);
      if (coder && coder.status !== "ended") {
        await openSession(project, coder.id, "terminal").catch(() => {});
        onClose();
      } else {
        setBusy(false);
        setDone(t("The report is kept in {file} and the instruction is on the clipboard: paste it where the work goes on.", { file: path }));
      }
    } catch (e) {
      setBusy(false);
      onError(e);
    }
  };
  const label = "text-[12px] font-medium text-slate-400";
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("Result of the review")} className="surface-overlay flex max-h-full w-[720px] max-w-full flex-col gap-3 overflow-y-auto rounded-xl p-4 text-[13px] text-slate-300">
        <h2 className="text-[14px] font-semibold text-slate-100">{t("Result of the review by “{who}”", { who: session.title ?? session.short })}</h2>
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
          <span className="text-[11px] text-slate-500">{t("Kept as {file} when you hand over or keep it.", { file: path })}</span>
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
                    <span className={`text-[12px] font-semibold ${GROUP_TONE[g]}`}>{groupName(g)}</span>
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
        <label className="flex items-center gap-2 text-[12px] text-slate-400">
          <input type="checkbox" checked={comments} onChange={(e) => setComments(e.target.checked)} />
          {t("Also put the findings with a line into the diff as line comments (they go with the next prompt)")}
        </label>

        {done && <p className="rounded-md border border-added/40 px-2.5 py-1.5 text-[12px] text-added">{done}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {done ? t("Close") : t("Cancel")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void keep()
                .then((p) => setDone(t("Kept as {file}.", { file: p })))
                .catch(onError)
            }
            className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover disabled:opacity-40"
          >
            {t("Keep the report")}
          </button>
          <button
            type="button"
            disabled={busy || !said.trim()}
            onClick={() => void hand()}
            className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40"
          >
            {coder && coder.status !== "ended" ? t("Hand over to “{who}”", { who: coderName ?? "" }) : t("Keep and copy the instruction")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Where the review dialogue of a session stands, on its card (docs/ARBEITSMODI.md 10.11): being
 * reviewed; reviewed, with what is left that must be done; or changed since, so that a second look
 * is due. Nothing for a session nobody reviewed.
 */
export function DialogueBadge({ session, sessions, project }: { session: Session; sessions: Session[]; project: string }) {
  const state = dialogueOf(session, sessions);
  const reviewer = state.kind === "none" ? null : state.reviewer;
  if (!reviewer) return null;
  if (state.kind === "reviewing") return <Badge tone="text-ai" title={t("“{who}” reviews its work", { who: reviewer.title ?? reviewer.short })} text={t("being reviewed")} />;
  return <Reviewed session={session} reviewer={reviewer} project={project} since={state.kind === "reviewed" && state.since} />;
}

function Reviewed({ reviewer, project, since }: { session: Session; reviewer: Session; project: string; since: boolean }) {
  const got = useResult(project, reviewer);
  const who = reviewer.title ?? reviewer.short;
  if (since) return <Badge tone="text-changed" title={t("It worked on after the review by “{who}”: let it look again", { who })} text={t("changed since the review")} />;
  if (!got) return null;
  const must = weighOf(got.result.findings).must;
  return must ? (
    <Badge tone="text-problem" title={got.result.verdict ?? undefined} text={t("reviewed · {n} must", { n: must })} />
  ) : (
    <Badge tone="text-added" title={got.result.verdict ?? undefined} text={t("reviewed · nothing must")} />
  );
}

function Badge({ tone, title, text }: { tone: string; title?: string; text: string }) {
  return (
    <span title={title} className={`flex h-[20px] shrink-0 items-center gap-1 px-1 text-[11px] ${tone}`}>
      <ListChecks className="size-3.5 shrink-0" />
      <span className="hidden @[19rem]/card:inline">{text}</span>
    </span>
  );
}
