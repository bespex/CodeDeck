import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Map as MapIcon } from "lucide-react";
import { onFsChanged, openFile, scratchList, type AssistantState, type WorkFile } from "../../backend";
import { reportNews, scratchKey } from "../../news";
import { usePlan } from "../../plan";
import { useJournal } from "../../timeline";
import { asksOf, RANGE_MS } from "../../activity";
import { shownProject } from "../../projectMemory";
import { inScratch, KeptContext, useLastMove } from "../../scratch";
import { useFileMarks } from "../../fileView";
import { DraftsZone } from "./DraftsZone";
import { PlanTile, planSource } from "./PlanTile";
import { Zone, ZoneHead } from "./zones";
import { t } from "../../i18n";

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
        <DraftsZone files={scratch.files ?? []} pages={pages} outside={outside} asks={asks} assistant={assistant} error={scratch.error} onChanged={scratch.load} />
      </div>
    </KeptContext.Provider>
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
