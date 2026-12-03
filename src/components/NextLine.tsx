// "Next up" below the tabs of the deck (D31): the stage being worked on with its progress and the
// task that comes next, in every view. Ids (`T13`, `E2`) stay in the tooltip and in the reference,
// where the AI needs them. As high as the toolbars of the columns beside it (user, 2026-12-03); the
// two actions in one frame, as git in the file list's toolbar.

import { Check, ChevronRight, Map as MapIcon, Quote } from "lucide-react";
import { openFile } from "../backend";
import { currentStage, usePlan } from "../plan";
import { planReference } from "../reference";
import { openView } from "../view";
import { t } from "../i18n";
import { useCopy } from "./GitLog";
import { BAR_HEIGHT } from "./StatusBar";

/** Up to this many steps show one segment each; more would be too thin to tell apart. */
const SEGMENTS_MAX = 12;

export function NextLine({ project }: { project: string | undefined }) {
  const plan = usePlan(project);
  const [copied, copy] = useCopy();
  const current = plan ? currentStage(plan) : null;
  if (!plan?.roadmap || !current?.next) return null;
  const { stage, next } = current;
  const file = next.path ?? plan.roadmap.path;
  const total = stage.steps.length;
  const done = stage.steps.filter((s) => s.state === "done").length;
  const stageName = [stage.id, stage.title].filter(Boolean).join(" ");
  const segment = "flex h-full shrink-0 items-center gap-1.5 px-2 hover:bg-raised";
  return (
    <div className={`@container/next flex ${BAR_HEIGHT} shrink-0 items-center gap-2 border-b border-line bg-panel px-2 text-[12px]`}>
      <span className="shrink-0 text-[11px] font-semibold tracking-wider text-slate-500 uppercase">{t("Next up")}</span>
      {/* The stage: its name, and how far it is as segments, one per task */}
      <button
        type="button"
        onClick={() => void openFile(plan.roadmap!.path, "view", stage.line)}
        title={`${stageName} · ${t("{done} of {total} done", { done, total })} · ${plan.roadmap.path}:${stage.line}`}
        className="action-text flex max-w-[40%] min-w-0 shrink items-center gap-2 text-slate-400"
      >
        <span className="min-w-0 truncate">{stage.title}</span>
        <span className="flex shrink-0 items-center gap-0.5 @max-[32rem]/next:hidden" aria-hidden>
          {total <= SEGMENTS_MAX ? (
            stage.steps.map((s, i) => <span key={i} className={`h-1.5 w-2 rounded-sm ${s.state === "done" ? "bg-added" : s === next ? "bg-brand" : "bg-line"}`} />)
          ) : (
            <span className="relative h-1.5 w-16 overflow-hidden rounded-sm bg-line">
              <span className="absolute inset-y-0 left-0 bg-added" style={{ width: `${(done / total) * 100}%` }} />
            </span>
          )}
        </span>
        <span className="shrink-0 tabular-nums text-slate-500">
          {done}/{total}
        </span>
      </button>
      <ChevronRight className="size-3.5 shrink-0 text-slate-600" />
      <button
        type="button"
        onClick={() => void openFile(file, "view", next.line)}
        title={[next.id, `${file}:${next.line}`].filter(Boolean).join(" · ")}
        className="action-text min-w-0 truncate text-left font-medium text-slate-100"
      >
        {next.text}
      </button>
      <span className="flex-1" />
      <span className="flex h-7 shrink-0 items-center rounded-md border border-line">
        <button
          type="button"
          title={t("Copy reference")}
          aria-label={t("Copy reference")}
          onClick={() => copy(planReference(file, next.text, stageName, next.id))}
          className={`${segment} rounded-l-md ${copied ? "text-added" : "text-slate-300 hover:text-slate-100"}`}
        >
          {copied ? <Check className="size-3.5" /> : <Quote className="size-3.5" />}
          <span className="@max-[28rem]/next:hidden">{copied ? t("Copied") : t("Reference")}</span>
        </button>
        <button type="button" title={t("The whole plan in the Workbench")} onClick={() => openView("workbench")} className={`${segment} rounded-r-md border-l border-line text-slate-300 hover:text-slate-100`}>
          <MapIcon className="size-3.5" />
          <span className="@max-[28rem]/next:hidden">{t("Plan")}</span>
        </button>
      </span>
    </div>
  );
}
