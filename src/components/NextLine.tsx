// "Next up" below the tabs of the deck (D31): the stage being worked on with its progress and the
// task that comes next, in every view. Ids (`T13`, `E2`) stay in the tooltip and in the reference,
// where the AI needs them. As high as the toolbars of the columns beside it (user, 2026-12-03).
// A click leads into the plan in the Workbench, the more useful place (user, 2026-12-04); the
// planning files and the reference are tools on hover and in the context menu.

import { Check, ChevronRight, CircleCheck, CircleDashed, CircleDot, Layers, ListChecks, Map as MapIcon, Quote, type LucideIcon } from "lucide-react";
import { openFile, type Plan, type PlanEntry, type PlanStage } from "../backend";
import { currentStage, showInPlan, stepKey, usePlan } from "../plan";
import { planReference } from "../reference";
import { t } from "../i18n";
import { useCopy } from "./GitLog";
import { BAR_HEIGHT } from "./StatusBar";
import { HoverTools } from "./RowTools";
import { Tooltip } from "./Tooltip";
import { useContextMenu } from "./ContextMenu";
import { baseName } from "../paths";

/** Up to this many steps show one segment each; more would be too thin to tell apart. */
const SEGMENTS_MAX = 12;

export function NextLine({ project }: { project: string | undefined }) {
  const plan = usePlan(project);
  const [copied, copy] = useCopy();
  const menu = useContextMenu();
  const found = plan ? nextOf(plan) : null;
  if (!found) return null;
  const { stage, next, file, open } = found;
  const roadmap = plan?.roadmap?.path ?? null;
  const total = stage?.steps.length ?? 0;
  const done = stage?.steps.filter((s) => s.state === "done").length ?? 0;
  const stageName = stage ? [stage.id, stage.title].filter(Boolean).join(" ") : "";
  const fileName = (p: string) => baseName(p);
  const reference = () => copy(planReference(file, next.text, stageName, next.id));
  // The task's own entry: in the TODO file when it has one there, else its line in the roadmap
  // Each file with its own sign, as the roadmap and the task list are told apart in the plan
  const inFiles = [
    ...(roadmap && stage ? [{ icon: MapIcon, name: fileName(roadmap), label: t("Open in {file}", { file: fileName(roadmap) }), run: () => void openFile(roadmap, "view", next.path ? stage.line : next.line) }] : []),
    ...(file !== roadmap ? [{ icon: ListChecks, name: fileName(file), label: t("Open in {file}", { file: fileName(file) }), run: () => void openFile(file, "view", next.line) }] : []),
  ];
  const openMenu = (e: React.MouseEvent) =>
    menu.open(e, next.text, [
      { icon: Layers, label: t("Show in the plan"), run: () => showInPlan(stepKey(file, next.line)) },
      ...inFiles.map((f) => ({ icon: f.icon, label: f.label, run: f.run })),
      { icon: Quote, ai: true, label: t("Copy reference"), run: reference },
    ]);
  return (
    // Stands out from the bars beside it (user, 2026-12-04: too inconspicuous) in the plan's colour, as a
    // wash that fades out to the right: no line of its own, the window has enough of those. From the task
    // list alone it is no order but one of the noted tasks (user, 2026-12-05): quiet, and it says so
    <div
      data-tour="next"
      onContextMenu={openMenu}
      className={`group @container/next flex ${BAR_HEIGHT} shrink-0 items-center gap-2 ${stage ? "next-wash" : ""} border-b border-line px-2 text-[12px]`}
    >
      {stage ? (
        <span className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold tracking-wider text-brand-soft uppercase">
          <CircleDot className="size-3.5" />
          {t("Next up")}
        </span>
      ) : (
        <span
          title={t("There is no roadmap, so no order: this is only the first open task in {file}. A ROADMAP.md says what comes next.", { file: fileName(file) })}
          className="flex shrink-0 items-center gap-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase"
        >
          <ListChecks className="size-3.5" />
          {t("Noted")}
        </span>
      )}
      {/* Without a roadmap there is no stage: the task alone */}
      {stage && (
        <>
      <Tooltip content={<StageTip steps={stage.steps} next={next} name={stageName} done={done} />} className="flex max-w-[40%] min-w-0 shrink" delay={300}>
        <button type="button" onClick={() => showInPlan(null)} className="action-text flex min-w-0 items-center gap-2 text-slate-400">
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
      </Tooltip>
      <ChevronRight className="size-3.5 shrink-0 text-slate-600" />
        </>
      )}
      <button
        type="button"
        onClick={() => showInPlan(stepKey(file, next.line))}
        title={[next.id, t("Click: show it in the plan · right click: more")].filter(Boolean).join(" · ")}
        className={`action-text min-w-0 truncate text-left text-[13px] ${stage ? "font-medium text-slate-50" : "text-slate-200"}`}
      >
        {next.text}
      </button>
      {!stage && open > 1 && (
        <span className="shrink-0 text-[11px] whitespace-nowrap text-slate-500 @max-[32rem]/next:hidden">
          {t("one of {n} open tasks, no order", { n: open })}
        </span>
      )}
      {/* Right behind the task, not at the far end of a wide window (user, 2026-12-04) */}
      <span className="flex shrink-0">
        {/* With labels while there is room (icons alone did not say which file, user 2026-12-04) */}
        <HoverTools open={copied}>
          {inFiles.map((f) => (
            <LabelTool key={f.label} icon={f.icon} label={f.name} says={`${f.label} · ${t("At the task's line")}`} onClick={f.run} />
          ))}
          <LabelTool icon={copied ? Check : Quote} label={copied ? t("Copied") : t("Reference")} says={t("Names the task and its stage, to paste into a chat")} onClick={reference} />
        </HoverTools>
      </span>
      {menu.element}
    </div>
  );
}

/**
 * The task that comes next: from the roadmap's current stage; without a roadmap the first task begun,
 * else the first open one of the task list (user, 2026-12-05: projects with only a TODO file).
 * A roadmap whose stages are all done shows nothing.
 */
function nextOf(plan: Plan): { stage: PlanStage | null; next: PlanEntry; file: string; open: number } | null {
  if (plan.roadmap) {
    const current = currentStage(plan);
    return current?.next ? { stage: current.stage, next: current.next, file: current.next.path ?? plan.roadmap.path, open: 0 } : null;
  }
  const tasks = plan.tasks?.tasks ?? [];
  const next = tasks.find((s) => s.state === "active") ?? tasks.find((s) => s.state === "open");
  const open = tasks.filter((s) => s.state !== "done").length;
  return next && plan.tasks ? { stage: null, next, file: next.path ?? plan.tasks.path, open } : null;
}

/** A tool of the hover box with its name beside the icon; the name goes when the line gets narrow. */
function LabelTool({ icon: Icon, label, says, onClick }: { icon: LucideIcon; label: string; says: string; onClick: () => void }) {
  return (
    <button type="button" title={says} aria-label={label} onClick={onClick} className="flex h-5 items-center gap-1 rounded px-1 text-[11px] text-slate-400 hover:bg-overlay-hover hover:text-slate-100">
      <Icon className="size-3.5 shrink-0" />
      <span className="@max-[44rem]/next:hidden">{label}</span>
    </button>
  );
}

/** The stage's tasks with their state, the next one marked: what comes after it, at a glance. */
function StageTip({ steps, next, name, done }: { steps: PlanEntry[]; next: PlanEntry; name: string; done: number }) {
  return (
    <div className="flex max-w-[360px] flex-col gap-1 text-[12px]">
      <span className="font-semibold text-slate-100">
        {name} · {t("{done} of {total} done", { done, total: steps.length })}
      </span>
      {steps.map((s, i) => (
        <span key={i} className={`flex min-w-0 items-center gap-1.5 ${s === next ? "font-medium text-slate-100" : s.state === "done" ? "text-slate-500" : "text-slate-300"}`}>
          {s.state === "done" ? <CircleCheck className="size-3 shrink-0 text-added" /> : s === next ? <CircleDot className="size-3 shrink-0 text-brand" /> : s.state === "active" ? <ListChecks className="size-3 shrink-0 text-changed" /> : <CircleDashed className="size-3 shrink-0 text-slate-500" />}
          <span className="min-w-0 truncate">{s.text}</span>
        </span>
      ))}
      <span className="text-[11px] text-slate-500">{t("Click: the stage in the plan")}</span>
    </div>
  );
}
