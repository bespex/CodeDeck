// "Next up" below the tabs of the deck (D31): the stage being worked on with its progress and the
// task that comes next, in every view. Ids (`T13`, `E2`) stay in the tooltip and in the reference,
// where the AI needs them.

import { Check, Quote } from "lucide-react";
import { openFile } from "../backend";
import { currentStage, usePlan } from "../plan";
import { planReference } from "../reference";
import { openView } from "../view";
import { t } from "../i18n";
import { useCopy } from "./GitLog";

export function NextLine({ project }: { project: string | undefined }) {
  const plan = usePlan(project);
  const [copied, copy] = useCopy();
  const current = plan ? currentStage(plan) : null;
  if (!plan?.roadmap || !current?.next) return null;
  const { stage, next } = current;
  const file = next.path ?? plan.roadmap.path;
  const done = stage.steps.filter((s) => s.state === "done").length;
  const stageName = [stage.id, stage.title].filter(Boolean).join(" ");
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-line bg-panel px-3 py-1 text-[12px]">
      <span className="shrink-0 text-slate-500">{t("Next up")}</span>
      <button type="button" onClick={() => void openFile(plan.roadmap!.path, "view", stage.line)} title={`${stageName} · ${plan.roadmap.path}:${stage.line}`} className="action-text max-w-[35%] shrink-0 truncate text-slate-400">
        {stage.title} ({done}/{stage.steps.length})
      </button>
      <span className="shrink-0 text-slate-600">›</span>
      <button type="button" onClick={() => void openFile(file, "view", next.line)} title={[next.id, `${file}:${next.line}`].filter(Boolean).join(" · ")} className="action-text min-w-0 truncate text-left text-slate-200">
        {next.text}
      </button>
      <span className="flex-1" />
      <button type="button" title={t("Copy reference")} aria-label={t("Copy reference")} onClick={() => copy(planReference(file, next.text, stageName, next.id))} className={`action-text flex shrink-0 items-center gap-1 ${copied ? "text-added" : "text-slate-300"}`}>
        {copied ? <Check className="size-3.5" /> : <Quote className="size-3.5" />}
        {copied ? t("Copied") : t("Reference")}
      </button>
      <button type="button" onClick={() => openView("workbench")} className="action-text shrink-0 text-slate-400">
        {t("Plan")}
      </button>
    </div>
  );
}
