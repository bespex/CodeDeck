import { useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleDot, Layers, Lightbulb, ListChecks, Check, Quote } from "lucide-react";
import { useCopy } from "../GitLog";
import { planReference } from "../../reference";
import { openFile, type Plan, type PlanEntry, type PlanStage, type PlanState } from "../../backend";
import { currentStage, planItems, planKey, stageWord, stepItem, type PlanItem } from "../../plan";
import { useAttachEnabled } from "../../attachments";
import { useConnections } from "../../assistant";
import { plural, t } from "../../i18n";
import { Tooltip } from "../Tooltip";

const DOT: Record<PlanState, string> = { done: "bg-added", active: "bg-changed", open: "bg-slate-700" };
const STATE_ICON: Record<PlanState, ReactNode> = {
  done: <CircleCheck className="size-3.5 text-added" />,
  active: <CircleDot className="size-3.5 text-changed" />,
  open: <CircleDashed className="size-3.5 text-slate-500" />,
};

type Open = "steps" | "stages" | "tasks" | "ideas" | null;

/**
 * The plan at the top of the Workbench (roadmap U8.3): what the project's planning files say. The
 * stage being worked on with its steps as dots and the next step, copied as a reference with one
 * click; below, in one line, the other stages in progress, the open points and tasks and the
 * ideas, each opening its list. The one surface of the view (docs/UMSETZUNG.md "U8 und U9"); there
 * only when the project has a planning file.
 */
export function PlanTile({ plan }: { plan: Plan | null }) {
  const [open, setOpen] = useState<Open>(null);
  const attached = planItems.use();
  const enabled = useAttachEnabled();
  const { connected } = useConnections();
  const canAttach = enabled && connected;
  if (!plan || (!plan.roadmap && !plan.tasks)) return null;

  const { roadmap, tasks } = plan;
  const ideas = tasks && tasks.ideas.length > 0 ? tasks : null;
  const current = currentStage(plan);
  const others = (roadmap?.stages ?? []).filter((s) => s.state === "active" && s !== current?.stage);
  const toggle = (which: Open) => setOpen(open === which ? null : which);
  const isAttached = (item: PlanItem) => attached.some((a) => planKey(a) === planKey(item));
  const counts = current ? (["done", "active", "open"] as PlanState[]).map((s) => [s, current.stage.steps.filter((x) => x.state === s).length] as const) : [];
  const openTasks = (tasks?.questions.length ?? 0) + (tasks?.tasks.length ?? 0);

  return (
    // Inside the card "Plan" of the Workbench, whose head says where it comes from
    <section data-tour="plan">

      {current ? (
        <>
          <div className="mt-2 flex min-w-0 items-baseline gap-2">
            <button type="button" onClick={() => void openFile(roadmap!.path, "view", current.stage.line)} className="action-text truncate text-left text-[15px] font-semibold text-slate-100">
              {[current.stage.id, current.stage.title].filter(Boolean).join(" · ")}
            </button>
            <span className="shrink-0 text-[12px] text-slate-500">{stageWord(current.stage.state)}</span>
          </div>
          {current.stage.steps.length > 0 && (
            <button type="button" onClick={() => toggle("steps")} className="action-text group mt-1.5 flex flex-wrap items-center gap-1 text-left" aria-expanded={open === "steps"}>
              {/* One dot per step, in the order of the file; each says which step it is */}
              {current.stage.steps.map((s) => (
                <Tooltip key={s.id ?? s.line} content={<StepTip step={s} />} className="flex">
                  <span className={`size-2 rounded-full ${DOT[s.state]}`} />
                </Tooltip>
              ))}
              {/* The counts are the legend: each with a dot in its colour */}
              <span className="ml-2 flex items-center gap-2.5 text-[12px] text-slate-500 group-hover:text-slate-100 group-aria-expanded:text-slate-100">
                {counts
                  .filter(([, n]) => n > 0)
                  .map(([s, n]) => (
                    <span key={s} className="flex items-center gap-1">
                      <span className={`size-1.5 rounded-full ${DOT[s]}`} />
                      {n} {stateWord(s)}
                    </span>
                  ))}
              </span>
              {open === "steps" ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
            </button>
          )}
          {open === "steps" && (
            <ul className="mt-1.5">
              {current.stage.steps.map((s) => (
                <EntryRow key={s.id ?? s.line} entry={s} path={s.path ?? roadmap!.path} icon={STATE_ICON[s.state]} item={s.state === "done" ? null : stepItem(roadmap!.path, current.stage, s)} attached={isAttached} canAttach={canAttach} />
              ))}
            </ul>
          )}
          {current.next && open !== "steps" && (
            <NextStep text={current.next.text} item={stepItem(roadmap!.path, current.stage, current.next)} attached={isAttached} canAttach={canAttach} />
          )}
        </>
      ) : roadmap ? (
        <p className="mt-2 text-[13px] text-slate-400">{roadmap.stages.length ? t("Every stage of the roadmap is done.") : t("The roadmap has no stages yet.")}</p>
      ) : (
        <LooseCards plan={plan} attached={isAttached} canAttach={canAttach} />
      )}

      <div className={`${roadmap ? "mt-3" : "mt-2"} flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-slate-500`}>
        {others.length > 0 && (
          <button type="button" onClick={() => toggle("stages")} aria-expanded={open === "stages"} className="action-text flex items-center gap-1">
            <Layers className="size-3.5" />
            {t("Also in progress: {stages}", { stages: plural(others.length, "stage") })}
          </button>
        )}
        {tasks && (
          <button type="button" onClick={() => toggle("tasks")} aria-expanded={open === "tasks"} className="action-text flex items-center gap-1">
            <ListChecks className="size-3.5" />
            {openTasks === 0
              ? t("TODO: nothing open")
              : `TODO: ${[tasks.questions.length > 0 && plural(tasks.questions.length, "open question"), tasks.tasks.length > 0 && plural(tasks.tasks.length, "task")].filter(Boolean).join(" · ")}`}
          </button>
        )}
        {ideas && (
          <button type="button" onClick={() => toggle("ideas")} aria-expanded={open === "ideas"} className="action-text flex items-center gap-1">
            <Lightbulb className="size-3.5" /> {plural(ideas.ideas.length, "idea")}
          </button>
        )}
      </div>

      {open === "tasks" && tasks && (
        <div className="mt-2">
          {tasks.questions.length > 0 && <Heading>{t("Open points")}</Heading>}
          <ul>
            {tasks.questions.map((e) => (
              <EntryRow key={e.line} entry={e} path={tasks.path} icon={<CircleDashed className="size-3.5 text-slate-500" />} item={{ kind: "question", path: tasks.path, line: e.line, text: e.text, id: e.id }} attached={isAttached} canAttach={canAttach} />
            ))}
          </ul>
          {tasks.tasks.length > 0 && <Heading>{t("Planned tasks")}</Heading>}
          <ul>
            {tasks.tasks.map((e) => (
              <EntryRow key={e.line} entry={e} path={tasks.path} icon={STATE_ICON[e.state]} item={{ kind: "task", path: tasks.path, line: e.line, text: e.text, id: e.id }} attached={isAttached} canAttach={canAttach} />
            ))}
          </ul>
        </div>
      )}
      {open === "stages" && roadmap && (
        <div className="mt-2">
          <Heading>{t("Other stages in progress")}</Heading>
          <ul>
            {/* Real work first, then what only waits for a practical test */}
            {[...others]
              .sort((a, b) => Number(onlyTestLeft(a)) - Number(onlyTestLeft(b)))
              .map((stage) => {
                const next = stage.steps.find((x) => x.state !== "done");
                const waits = onlyTestLeft(stage);
                return (
                  <li key={stage.line} className="flex min-h-8 items-start gap-2 py-0.5">
                    <span className="w-12 shrink-0 pt-px font-mono text-[11px] text-slate-500">{stage.id}</span>
                    <Tooltip content={next ? <StepTip step={next} path={roadmap.path} /> : <span>{stage.title}</span>} className="flex min-w-0 flex-1">
                      <button type="button" onClick={() => void openFile(roadmap.path, "view", stage.line)} className="action-text min-w-0 flex-1 text-left">
                        <span className="block truncate text-[13px] text-slate-200">{stage.title}</span>
                        <span className="block truncate text-[11px] text-slate-500">{waits ? t("only the practical test is left") : next ? t("next: {step}", { step: next.text }) : t("no open steps")}</span>
                      </button>
                    </Tooltip>
                  </li>
                );
              })}
          </ul>
        </div>
      )}
      {open === "ideas" && ideas && (
        <div className="mt-2">
          <Heading>{t("Ideas: drafts, nothing is built without your approval")}</Heading>
          <ul>
            {ideas.ideas.map((e) => (
              <EntryRow key={e.line} entry={e} path={ideas.path} icon={<Lightbulb className="size-3.5 text-slate-500" />} item={{ kind: "task", path: ideas.path, line: e.line, text: e.text, id: e.id }} attached={isAttached} canAttach={false} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** How many entries of a TODO file show as cards when there is no roadmap. */
const CARDS = 3;

/**
 * Without a roadmap the plan shows the next entries of the TODO file (planned tasks first, then open
 * points), or, with no TODO either, the first ideas: as small cards side by side, as wide as there
 * is room. Cards, not a line of dots and a "next": these entries do not build on each other as the
 * steps of a stage do (user, 2026-11-27).
 */
function LooseCards({ plan, attached, canAttach }: { plan: Plan; attached: (i: PlanItem) => boolean; canAttach: boolean }) {
  const { tasks } = plan;
  type Card = { entry: PlanEntry; path: string; kind: "task" | "question" | "idea" };
  const open: Card[] = tasks ? [...tasks.tasks.map((entry) => ({ entry, path: tasks.path, kind: "task" as const })), ...tasks.questions.map((entry) => ({ entry, path: tasks.path, kind: "question" as const }))] : [];
  // Nothing planned: the first ideas, if there are any
  const ideasOnly = open.length === 0 && !!tasks && tasks.ideas.length > 0;
  const cards: Card[] = ideasOnly ? tasks.ideas.map((entry) => ({ entry, path: tasks.path, kind: "idea" as const })) : open;
  if (cards.length === 0) return <p className="mt-2 text-[13px] text-slate-400">{t("Nothing open in the TODO file.")}</p>;
  const word = { task: t("Task"), question: t("Open point"), idea: t("Idea") };
  const Icon = { task: ListChecks, question: CircleDashed, idea: Lightbulb };
  return (
    <>
      <div className="mt-2 mb-1.5 text-[10px] font-semibold tracking-wider text-brand-soft uppercase">{ideasOnly ? t("Ideas: drafts, nothing is built without your approval") : t("Next from the TODO file")}</div>
      {/* Rows, not tiles: no boxes inside a card (KONZEPT 4.7) */}
      <ul className="divide-y divide-line/50">
        {cards.slice(0, CARDS).map(({ entry, path, kind }) => {
          const K = Icon[kind];
          const item: PlanItem | null = kind === "idea" ? null : { kind, path, line: entry.line, text: entry.text, id: entry.id };
          return (
            <li key={`${kind}${entry.line}`} className="group flex min-h-8 min-w-0 items-start gap-2 py-1.5">
              <Tooltip content={<span>{word[kind]}</span>} className="flex shrink-0 pt-0.5">
                <K className="size-3.5 text-brand-soft" />
              </Tooltip>
              <button type="button" onClick={() => void openFile(path, "view", entry.line)} title={`${path}:${entry.line}`} className="action-text min-w-0 flex-1 text-left">
                <span className="line-clamp-2 text-[13px] leading-snug text-slate-200">{entry.text}</span>
              </button>
              {item && <Clip item={item} attached={attached} canAttach={canAttach} />}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Where the plan comes from, for the head of a card: "from ROADMAP.md · as of …". */
export function planSource(plan: Plan | null): string | undefined {
  if (!plan) return undefined;
  if (plan.roadmap) return plan.roadmap.asOf ? t("from {file} · as of {date}", { file: plan.roadmap.path, date: plan.roadmap.asOf }) : t("from {file}", { file: plan.roadmap.path });
  const file = plan.tasks?.path;
  return file ? t("from {file}", { file }) : undefined;
}

function Heading({ children }: { children: ReactNode }) {
  return <h4 className="mt-1.5 mb-0.5 text-[11px] font-medium text-slate-500">{children}</h4>;
}

/** Copies the entry as a reference for the chat (D29): on hover in a row, as text at the next step. */
function Clip({ item, label }: { item: PlanItem; attached: (i: PlanItem) => boolean; canAttach: boolean; label?: string }) {
  const [copied, copy] = useCopy();
  return (
    <button
      type="button"
      title={t("Copy reference")}
      onClick={() => copy(planReference(item.path, item.text, item.stage, item.id))}
      // With a label it is text to click like the others (`action-text`); bare, the tool of a row
      className={
        label
          ? `action-text flex shrink-0 items-center gap-1 text-[12px] whitespace-nowrap ${copied ? "text-added" : "text-slate-300"}`
          : `flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[12px] hover:bg-raised ${copied ? "text-added" : "text-slate-500 opacity-0 group-hover:opacity-100 hover:text-slate-100 focus:opacity-100"}`
      }
    >
      {copied ? <Check className="size-3.5" /> : <Quote className="size-3.5" />}
      {label && (copied ? t("Copied") : label)}
    </button>
  );
}

/**
 * The next step: what the plan is for, so it has room. Up to three lines, marked by a stroke in the
 * accent colour at its left and a larger type: it stands out without a box inside the card (KONZEPT 4.7).
 */
function NextStep({ text, item, attached, canAttach }: { text: string; item: PlanItem; attached: (i: PlanItem) => boolean; canAttach: boolean }) {
  return (
    <div className="mt-3 flex items-start gap-3 border-l-2 border-brand-soft py-0.5 pl-3">
      <div className="min-w-0 flex-1">
        <div className="mb-0.5 text-[10px] font-semibold tracking-wider text-brand-soft uppercase">{t("Next")}</div>
        <button type="button" onClick={() => void openFile(item.path, "view", item.line)} title={[item.id, `${item.path}:${item.line}`].filter(Boolean).join(" · ")} className="action-text block text-left">
          <span className="line-clamp-3 text-[14px] leading-snug text-slate-100">{text}</span>
        </button>
      </div>
      <span className="shrink-0 pt-4">
        <Clip item={item} attached={attached} canAttach={canAttach} label={t("Copy reference")} />
      </span>
    </div>
  );
}

/**
 * A stage whose open steps are all practical tests: built, waiting for the user to try it. Told in
 * words, not by a status or colour of its own (user, 2026-11-27: simple is better); the convention
 * stays as it is, and testing several steps at once changes nothing.
 */
function onlyTestLeft(stage: PlanStage): boolean {
  const left = stage.steps.filter((x) => x.state !== "done");
  return left.length > 0 && left.every((x) => /praxistest|practical test|manual test/i.test(x.text));
}

const stateWord = (s: PlanState) => (s === "done" ? t("done") : s === "active" ? t("in progress") : t("open"));

/** What a step is, for the tooltip of its dot or line: its whole text, its state, where it stands. */
function StepTip({ step, path }: { step: PlanEntry; path?: string }) {
  const file = step.path ?? path;
  return (
    <span className="flex max-w-96 flex-col gap-1">
      <span className="flex items-center gap-1.5 text-[11px] text-slate-400">
        <span className={`size-2 rounded-full ${DOT[step.state]}`} />
        {stateWord(step.state)}
        {step.id && <span className="font-mono">· {step.id}</span>}
        {file && <span className="font-mono">· {file}:{step.line}</span>}
      </span>
      <span>{step.text}</span>
      {step.detail && <span className="line-clamp-8 text-[12px] whitespace-pre-line text-slate-400">{step.detail}</span>}
    </span>
  );
}

function EntryRow({ entry, path, icon, item, attached, canAttach }: { entry: PlanEntry; path: string; icon: ReactNode; item: PlanItem | null; attached: (i: PlanItem) => boolean; canAttach: boolean }) {
  return (
    <li className="group flex min-h-7 items-start gap-2 py-0.5">
      <Tooltip content={<span>{stateWord(entry.state)}</span>} className="flex shrink-0 pt-0.5">
        {icon}
      </Tooltip>
      <Tooltip content={<StepTip step={entry} path={path} />} className="flex min-w-0 flex-1">
        <button
          type="button"
          onClick={() => void openFile(entry.path ?? path, "view", entry.line)}
          className={`action-text min-w-0 flex-1 text-left text-[13px] leading-snug ${entry.state === "done" ? "text-slate-500" : "text-slate-300"}`}
        >
          <span className="line-clamp-2">{entry.text}</span>
        </button>
      </Tooltip>
      {item && <Clip item={item} attached={attached} canAttach={canAttach} />}
    </li>
  );
}
