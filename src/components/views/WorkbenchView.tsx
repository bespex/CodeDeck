import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Map as MapIcon, Play } from "lucide-react";
import { onFsChanged, openFile, scratchList, type AssistantState, type WorkFile } from "../../backend";
import { reportNews, scratchKey } from "../../news";
import { usePlan } from "../../plan";
import { showReadyPrompts, usePreparedPrompts } from "../../prompts";
import { useJournal } from "../../timeline";
import { asksOf, RANGE_MS } from "../../activity";
import { shownProject } from "../../projectMemory";
import { inScratch, KeptContext, useLastMove } from "../../scratch";
import { useFileMarks } from "../../fileView";
import { DraftsZone } from "./DraftsZone";
import { PlanTile, planSource } from "./PlanTile";
import { Zone, ZoneHead } from "./zones";
import { plural, t } from "../../i18n";

/**
 * What is planned, what was drafted? (E5, docs/ENTSCHLACKEN.md 5) Two zones: on top the plan from the
 * project's ROADMAP and TODO, below the drafts of the AI sessions in `.scratch/`, one entry per folder,
 * with a quiet footer for what is no draft (handovers and reviews, loose files, files outside the
 * project). What the Workbench showed before went elsewhere (T25): `@ai` comments and line comments to
 * the files (E3, E6), open points into the plan, handovers to the session cards, pages to the drafts.
 */
export function WorkbenchView({ assistant }: { assistant: AssistantState }) {
  const { outside, pages } = assistant.found;
  // A panel is made anew for each project: the one shown now is its project
  const project = useRef(shownProject() ?? "preview").current;
  const plan = usePlan(project);
  const scratch = useScratchFiles();
  // The requests of the week the journal keeps: what made each draft (U11.2)
  const [since] = useState(() => Date.now() - RANGE_MS["7d"]);
  const lines = useJournal(assistant, { from: since, to: Infinity, offset: 0 });
  const live = assistant.sessions.filter((s) => s.status === "working" || s.status === "waiting").map((s) => s.id).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const asks = useMemo(() => asksOf(lines, since, new Set(live.split(","))), [lines, since, live]);
  const [fileMarks, setFileMark, rereadMarks] = useFileMarks(project === "preview" ? "preview" : project);
  // A move into the project takes its pin along in the backend: read the marks again
  const moved = useLastMove();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => rereadMarks(), [moved]);
  const kept = useMemo(() => ({ kept: fileMarks.kept ?? [], keep: (path: string, on: boolean) => setFileMark("kept", path, on) }), [fileMarks.kept, setFileMark]);
  return (
    <KeptContext.Provider value={kept}>
      <div className="@container flex min-h-full flex-col gap-5 px-4 py-4">
        {plan && (plan.roadmap || plan.tasks) && (
          <Zone section="plan">
            <ZoneHead
              icon={MapIcon}
              title={t("Plan")}
              note={planSource(plan)}
              says={t("What is next by the project's ROADMAP and TODO")}
              aside={
                <>
                  {[plan.roadmap?.path, plan.tasks?.path].filter((p): p is string => !!p).map((p) => (
                    <button key={p} type="button" onClick={() => void openFile(p, "view")} title={t("Open it in its viewer")} className="action-text rounded px-1.5 font-mono text-[11.5px] text-slate-400">
                      {p}
                    </button>
                  ))}
                </>
              }
            />
            <PlanTile plan={plan} />
          </Zone>
        )}
        <ReadyNotice />
        <DraftsZone files={scratch.files ?? []} pages={pages} outside={outside} asks={asks} assistant={assistant} error={scratch.error} onChanged={scratch.load} />
      </div>
    </KeptContext.Provider>
  );
}

/**
 * Prepared prompts are left out of the drafts, and what a session wrote is looked for here (user,
 * 2026-12-05): a few lines say that some wait and where. Nothing is started or read from here.
 */
function ReadyNotice() {
  const ready = (usePreparedPrompts().prompts ?? []).filter((p) => !p.started);
  if (!ready.length) return null;
  return (
    <button type="button" onClick={showReadyPrompts} title={t("Show them under the sessions")} className="deck-card group/notice flex min-w-0 shrink-0 items-start gap-2 px-3 py-2.5 text-left hover:bg-raised/40">
      <Play className="mt-0.5 size-4 shrink-0 text-ai" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[13px] font-semibold text-slate-100">{plural(ready.length, "prompt ready to start", "prompts ready to start")}</span>
        <span className="truncate text-[12px] text-slate-300">{ready.map((p) => p.name).join(" · ")}</span>
        <span className="text-[12px] text-slate-500">{t("Bottom left, under the sessions: view, start or drag onto a session there.")}</span>
      </span>
      <span className="action-text shrink-0 rounded px-1.5 text-[12px] text-slate-300">{t("Show")}</span>
    </button>
  );
}

/** The scratch folder's files, read again when something in or around it changes; once for the view. */
function useScratchFiles(): { files: WorkFile[] | null; error: string | null; load: () => void } {
  const [files, setFiles] = useState<WorkFile[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const moved = useLastMove();
  const load = useCallback(() => {
    scratchList()
      .then((f) => {
        setFiles(f);
        setError(null);
        // What is new in it marks the tab (news.ts)
        reportNews("scratch", f.map((x) => ({ key: scratchKey(x.path), time: x.modified, changes: true })));
      })
      .catch((e) => setError(String(e)));
  }, []);
  useEffect(() => {
    load();
    let timer: ReturnType<typeof setTimeout>;
    // Anything in or around the scratch folder: read it again (a move out of it lands elsewhere)
    const stop = onFsChanged((change) => {
      if (![...change.dirs, ...change.paths].some((p) => inScratch(p) || p === "")) return;
      clearTimeout(timer);
      timer = setTimeout(load, 300);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [load]);
  // A move is told by whoever did it; the list follows
  useEffect(load, [moved, load]);
  return { files, error, load };
}
