// The findings of a second opinion at a file (E7, T31): a quiet count beside ⚑ and @ai in Changes, in
// the problem colour when one must be dealt with; the findings in its tooltip, a click opens the file
// at the first one. In the file card a line per finding.

import { ListChecks } from "lucide-react";
import { openFile } from "../backend";
import { plural, t } from "../i18n";
import { useOpinions, type Placed } from "../opinions";
import { sessionName } from "../assistant";

const weightName = (f: Placed) => (f.weight === "must" ? t("Must") : f.weight === "should" ? t("Should") : f.weight === "could" ? t("Could") : t("Other"));
const where = (f: Placed) => (f.line ? `:${f.line}` : f.section ? `#${f.section}` : "");
const who = (f: Placed) => sessionName(f.reviewer);

/** Opens the file in its editor at the finding's line. */
const show = (f: Placed) => void openFile(f.path!, "edit", f.line ?? undefined).catch((e) => console.error(e));

export function OpinionMark({ path }: { path: string }) {
  const found = useOpinions().of(path);
  if (!found.length) return null;
  const must = found.some((f) => f.weight === "must");
  const lines = found.map((f) => `[${weightName(f)}]${where(f)} ${f.text}`);
  return (
    <button
      type="button"
      onClick={(e) => (e.stopPropagation(), show(found[0]))}
      onDoubleClick={(e) => e.stopPropagation()}
      title={[t("Second opinion by “{who}”", { who: who(found[0]) }), ...lines, t("Click: open the file at the first one")].join("\n")}
      className={`flex shrink-0 items-center gap-0.5 rounded px-0.5 text-[11px] hover:bg-overlay-hover ${must ? "text-problem" : "text-slate-400"}`}
    >
      <ListChecks className="size-3" />
      {found.length}
    </button>
  );
}

/** The findings at a file, for its card: one line each, a click opens the file there. */
export function OpinionLines({ path }: { path: string }) {
  const found = useOpinions().of(path);
  if (!found.length) return null;
  const must = found.filter((f) => f.weight === "must").length;
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-slate-400">
        {plural(found.length, "finding")}
        {must > 0 && <span className="text-problem"> · {t("{n} must", { n: must })}</span>}
        <span className="text-slate-500"> · {who(found[0])}</span>
      </span>
      {found.map((f, i) => (
        <button key={i} type="button" onClick={() => show(f)} title={t("Open the file there")} className="action-text flex min-w-0 items-baseline gap-1.5 rounded text-left text-[12px]">
          <span className={`shrink-0 text-[10px] font-semibold uppercase ${f.weight === "must" ? "text-problem" : f.weight === "should" ? "text-changed" : "text-slate-500"}`}>{weightName(f)}</span>
          {where(f) && <span className="shrink-0 font-mono text-[11px] text-slate-500">{where(f)}</span>}
          <span className="min-w-0 truncate text-slate-300">{f.text}</span>
        </button>
      ))}
    </div>
  );
}
