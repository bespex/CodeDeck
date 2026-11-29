import { useState } from "react";
import { ArrowRight, FileText, Handshake } from "lucide-react";
import { handoverStage, openFile, type Handover, type HandoverStage, type HarnessInfo, type Session } from "../../backend";
import { PlanButton } from "../PlanOutcome";
import { useProjectLook } from "../../projectLook";
import { takerOf } from "../../review";
import { t } from "../../i18n";
import { MoreButton, Zone, ZoneHead, ZoneRow } from "./zones";

/** A handover's kind in a few words. */
const kindName = (kind: string) =>
  ({ review: t("Review"), recheck: t("Review again"), return: t("Findings back"), plan: t("Plan"), checkPlan: t("Plan check"), build: t("Build"), accept: t("Acceptance"), relieve: t("Relief") })[kind] ?? kind;

const stageName = (s: HandoverStage) =>
  ({ given: t("starting"), pasting: t("waits to be pasted"), working: t("in work"), answered: t("result there"), returned: t("handed on"), dropped: t("let go") })[s];

const STAGE_TONE: Record<HandoverStage, string> = { given: "text-ai", pasting: "text-changed", working: "text-ai", answered: "text-added", returned: "text-slate-400", dropped: "text-slate-500" };

/** Still to see to: not handed on, not let go. */
const open = (h: Handover) => h.stage !== "returned" && h.stage !== "dropped";

/**
 * Handovers (docs/ARBEITSMODI.md 5): the chain of what went to whom and where it stands, newest
 * first, the request and the result one click away. Done ones fold away. Only when there are any.
 */
export function HandoversZone({ handovers, sessions, harnesses }: { handovers: Handover[]; sessions: Session[]; harnesses: HarnessInfo[] }) {
  const project = useProjectLook(undefined)?.path;
  const [all, setAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const plan = project ? <PlanButton sessions={sessions} handovers={handovers} harnesses={harnesses} project={project} onError={(e) => setError(String(e))} /> : null;
  if (!handovers.length)
    return (
      <Zone section="ai">
        <ZoneHead icon={Handshake} title={t("Handovers")} aside={plan} says={t("Let a feature be planned, or a turn reviewed from its card: what goes between sessions shows here")} />
        {error && <p className="selectable text-[12px] text-problem">{error}</p>}
      </Zone>
    );
  const newest = [...handovers].sort((a, b) => b.at - a.at);
  const waiting = newest.filter(open);
  const shown = all ? newest : waiting.length ? waiting : newest.slice(0, 3);
  const name = (id: string | null) => {
    const s = id ? sessions.find((x) => x.id === id || x.place?.launched === id) : undefined;
    return s ? (s.title ?? s.short) : null;
  };
  return (
    <Zone section="ai">
      <ZoneHead icon={Handshake} title={t("Handovers")} count={waiting.length} aside={plan} says={t("What went from one session to another, and where it stands; each is a file you can read")} />
      {error && <p className="selectable text-[12px] text-problem">{error}</p>}
      <ul className="flex flex-col">
        {shown.map((h) => {
          const taker = takerOf(h, sessions);
          const from = name(h.from);
          return (
            <ZoneRow
              key={h.id}
              icon={<FileText className="size-4 text-slate-500" />}
              title={h.purpose ?? undefined}
              sub={
                <span className="flex items-center gap-1">
                  {from ?? t("you")}
                  <ArrowRight className="size-3" />
                  {taker ? (taker.title ?? taker.short) : t("a new session")}
                  {h.returnedTo && (
                    <>
                      <ArrowRight className="size-3" />
                      {name(h.returnedTo) ?? "?"}
                    </>
                  )}
                </span>
              }
              meta={<span className={STAGE_TONE[h.stage]}>{stageName(h.stage)}</span>}
              aside={
                <span className="flex items-center gap-2">
                  <button type="button" onClick={() => void openFile(h.file, "view")} className="action-text px-1 text-[11px] text-slate-400">
                    {t("Request")}
                  </button>
                  {h.result && (
                    <button type="button" onClick={() => void openFile(h.result!, "view")} className="action-text px-1 text-[11px] text-slate-400">
                      {t("Result")}
                    </button>
                  )}
                  {open(h) && project && (
                    <button type="button" onClick={() => void handoverStage(project, h.id, "dropped")} title={t("Nothing goes on from it; its files stay")} className="action-text px-1 text-[11px] text-slate-500">
                      {t("Let it go")}
                    </button>
                  )}
                </span>
              }
            >
              <span className="text-slate-400">{kindName(h.kind)}:</span> {h.subject}
            </ZoneRow>
          );
        })}
      </ul>
      {newest.length > shown.length || all ? <MoreButton all={all} count={newest.length} onClick={() => setAll(!all)} /> : null}
    </Zone>
  );
}
