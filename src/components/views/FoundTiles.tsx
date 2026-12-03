// Files a session of this project left outside of it (in /tmp, the home folder, the tool's plans;
// only while they are there): since T25 a quiet line in the footer of the drafts. "Into scratch"
// copies one into the scratch folder, the original stays. Pages online are entries of the drafts.

import { useState, type ReactNode } from "react";
import { NewsTag, newsClass } from "../News";
import { markSeen, outsideKey, useNews } from "../../news";
import { ArrowDownToLine, Check, Eye, FileText, FolderOpen, X } from "lucide-react";
import { fetchOutside, forgetFound, openOutside, type OutsideFile } from "../../backend";
import { shortId, useSessionMarks } from "../../assistant";
import { Rows, useShowAll } from "../blocks";
import { SessionBadge } from "../SessionBadge";
import { Tooltip } from "../Tooltip";
import { age, size } from "./units";
import { T, t } from "../../i18n";

/** Which session it was, with its badge, as in the scratch folder. */
function Who({ session }: { session: string }) {
  const marks = useSessionMarks();
  const mark = marks.of(session);
  return (
    <>
      {mark && <SessionBadge mark={mark} />}
      <span className="truncate text-slate-400">{mark?.title ?? t("session {id}", { id: shortId(session) })}</span>
    </>
  );
}

function IconButton(props: { tip: string; label: string; onClick: () => void; children: ReactNode; danger?: boolean }) {
  return (
    <Tooltip content={<span>{props.tip}</span>}>
      <button
        type="button"
        aria-label={props.label}
        onClick={props.onClick}
        className={`rounded p-1 text-slate-500 hover:bg-raised ${props.danger ? "hover:text-problem" : "hover:text-slate-100"}`}
      >
        {props.children}
      </button>
    </Tooltip>
  );
}

export function OutsideFiles({ files }: { files: OutsideFile[] }) {
  const [error, setError] = useState<string | null>(null);
  const { items, more } = useShowAll(files);
  const now = Date.now();
  const news = useNews();
  const fetch = async (path: string) => {
    try {
      await fetchOutside(path);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  };
  return (
    <>
      {error && <p className="selectable mb-2 text-problem">{error}</p>}
      <Rows>
        {items.map((f) => {
          const slash = f.path.lastIndexOf("/");
          const [dir, name] = [f.path.slice(0, slash + 1), f.path.slice(slash + 1)];
          const item = { key: outsideKey(f.path), time: f.at };
          const fresh = f.fetched ? null : news.of(item);
          return (
            <li
              key={f.path}
              onClickCapture={() => fresh && markSeen(item)}
              // As in the file list: double click views, middle click edits
              onDoubleClick={() => void openOutside(f.path, "view")}
              onAuxClick={(e) => e.button === 1 && void openOutside(f.path, "edit")}
              className={`group flex min-h-9 items-center gap-2 px-1 py-1 ${newsClass(fresh)}`}
            >
              <FileText className="size-3.5 shrink-0 text-slate-400" />
              <div className="min-w-0 flex-1">
                <div className="flex min-w-0 items-baseline font-mono text-[12px]" title={f.path}>
                  {/* A long folder is cut at its start; the name stays */}
                  <span className="min-w-0 truncate text-slate-500 [direction:rtl]">{dir}</span>
                  <span className="shrink-0 text-slate-200">{name}</span>
                  <span className="ml-2 inline-flex">
                    <NewsTag news={fresh} />
                  </span>
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                  {f.fetched ? (
                    <span className="flex min-w-0 items-center gap-1 text-added">
                      <Check className="size-3 shrink-0" />
                      <T text="Copied to {path}" path={<code className="truncate font-mono">{f.fetched}</code>} />
                    </span>
                  ) : (
                    <span>{age(f.at, now)}</span>
                  )}
                  <span>·</span>
                  <Who session={f.session} />
                </div>
              </div>
              <span className="shrink-0 font-mono text-[11px] text-slate-500 tabular-nums">{size(f.size)}</span>
              <div className="flex shrink-0 items-center gap-0.5">
                {!f.fetched && (
                  <Tooltip content={<span>{t("Copy it into the scratch folder; the original stays")}</span>}>
                    <button
                      type="button"
                      onClick={() => fetch(f.path)}
                      className="mr-1 flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[12px] text-slate-300 hover:bg-raised hover:text-slate-100"
                    >
                      <ArrowDownToLine className="size-3.5" />
                      {t("Into scratch")}
                    </button>
                  </Tooltip>
                )}
                <IconButton tip={t("Open it in its viewer")} label={t("Open {name}", { name })} onClick={() => void openOutside(f.path, "view")}>
                  <Eye className="size-3.5" />
                </IconButton>
                <IconButton tip={t("Show it in the file manager")} label={t("Show {name} in the file manager", { name })} onClick={() => void openOutside(f.path, null)}>
                  <FolderOpen className="size-3.5" />
                </IconButton>
                <IconButton tip={t("Take it off this list; the file stays")} label={t("Forget {name}", { name })} onClick={() => void forgetFound(f.path)} danger>
                  <X className="size-3.5" />
                </IconButton>
              </div>
            </li>
          );
        })}
      </Rows>
      {more}
    </>
  );
}
