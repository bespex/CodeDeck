// The plan of a project (roadmap U8.3): what its planning files say, read by the backend
// (`guides.rs`); which stage is current, and "show it in the plan".

import { guidePlan, onFsChanged, onSettingsChanged, type Plan, type PlanEntry, type PlanStage } from "./backend";
import { t } from "./i18n";
import { openView } from "./view";
import { sharedReader, store } from "./store";

/**
 * The stage to show: the first being worked on, else the first open one. Its next step: where the
 * steps are tasks by id the first not done; otherwise the first open one, else the first being
 * worked on.
 */
export function currentStage(plan: Plan): { stage: PlanStage; next: PlanEntry | null } | null {
  const stages = plan.roadmap?.stages ?? [];
  const stage = stages.find((s) => s.state === "active") ?? stages.find((s) => s.state === "open");
  if (!stage) return null;
  const next = stage.ordered
    ? (stage.steps.find((s) => s.state !== "done") ?? null)
    : (stage.steps.find((s) => s.state === "open") ?? stage.steps.find((s) => s.state === "active") ?? null);
  return { stage, next };
}

const EMPTY: Plan = { roadmap: null, tasks: null };

/** The plan of the project in this window; read again when one of its files or a setting changes. One
 *  reader for every part that shows it (the plan, "Next"). */
export const usePlan: (project: string | undefined) => Plan | null = sharedReader<Plan>({
  read: guidePlan,
  failed: EMPTY,
  wait: 500,
  watch: (again) => {
    // Markdown only: another planning file may have come, or the known ones were edited
    const stopFs = onFsChanged((change) => change.paths.some((p) => p.toLowerCase().endsWith(".md")) && again());
    const stopSettings = onSettingsChanged(again);
    return () => {
      stopFs();
      stopSettings();
    };
  },
});

/** Words for a stage's state, the same in every view. */
export const stageWord = (state: PlanStage["state"]) => (state === "done" ? t("done") : state === "active" ? t("in progress") : t("open"));

// "Show it in the plan" (NextLine): the Workbench opens, and the plan scrolls to the step and lights
// it up once. A counter, so the same step asked twice lights up twice.
const wanted = store<{ key: string; n: number } | null>(null);

/** The key a step is wanted by: its file and line. */
export const stepKey = (path: string, line: number) => `${path}:${line}`;

/** Opens the plan in the Workbench at a step (or at the stage, with no step). */
export function showInPlan(key: string | null) {
  wanted.set((was) => ({ key: key ?? "", n: (was?.n ?? 0) + 1 }));
  openView("workbench");
}

/** The step wanted last, for the plan to bring it into sight. */
export const useWantedStep = (): { key: string; n: number } | null => wanted.use();
