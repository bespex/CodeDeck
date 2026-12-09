import { useEffect, useState } from "react";
import { TriangleAlert, X } from "lucide-react";
import { onStoreProblem, storeProblems, type StoreProblem } from "../backend";
import { t } from "../i18n";
import { baseName } from "../paths";

const nameOf = (path: string) => baseName(path);

/**
 * Says when one of CodeDeck's own files (project list, accounts, marks, …) could not be read: it was
 * kept aside and CodeDeck went on with an empty one (`store.rs`). Without this the user would only see
 * an empty list and not know that nothing is lost. Above everything, until closed.
 */
export function StoreProblems() {
  const [problems, setProblems] = useState<StoreProblem[]>([]);
  useEffect(() => {
    const add = (more: StoreProblem[]) => setProblems((old) => [...old, ...more.filter((m) => !old.some((o) => o.file === m.file && o.keptAs === m.keptAs))]);
    void storeProblems().then(add).catch(() => {});
    return onStoreProblem((p) => add([p]));
  }, []);
  if (problems.length === 0) return null;
  return (
    <div role="alert" className="selectable fixed top-2 left-1/2 z-[100] flex w-[min(560px,calc(100vw-24px))] -translate-x-1/2 items-start gap-2.5 rounded-md border border-problem/50 bg-panel px-3 py-2 text-[12px] text-slate-200 shadow-lg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-problem" />
      <div className="min-w-0 flex-1 space-y-1.5">
        {problems.map((p) => (
          <p key={`${p.file}:${p.keptAs}`} title={p.error}>
            {p.keptAs
              ? t("CodeDeck could not read {file}. Nothing is lost: its content is kept as {kept}, and CodeDeck goes on with an empty one.", { file: nameOf(p.file), kept: nameOf(p.keptAs) })
              : t("CodeDeck could not read {file} and could not move it aside. Changes to it are not saved.", { file: nameOf(p.file) })}
            <span className="block truncate text-slate-400">{p.keptAs ?? p.file}</span>
          </p>
        ))}
      </div>
      <button type="button" aria-label={t("Close")} onClick={() => setProblems([])} className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-raised hover:text-slate-100">
        <X className="size-3.5" />
      </button>
    </div>
  );
}
