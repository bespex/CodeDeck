// "Tidy up…" for the scratch folder (src/tidy.ts): what can probably go (ticked), what to look at
// first (not ticked), what stays (counted only), grouped by their reason. Since T25 it stands in the
// footer of the drafts, with the loose files; backups are tidied up here too, though never shown.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Eye, Trash2 } from "lucide-react";
import { openFile, scratchTwins, type AssistantState, type WorkFile } from "../../backend";
import { tidyPlan, type TidyGroup, type TidyItem } from "../../tidy";
import { files as attachedFiles } from "../../files";
import { useSessionMarks } from "../../assistant";
import { scratchKey, useNews } from "../../news";
import { SCRATCH_DIR } from "../../scratch";
import { plural } from "../../git";
import { Tooltip } from "../Tooltip";
import { age, size } from "./units";
import { t } from "../../i18n";

const ACTION = "rounded p-1 text-slate-500 hover:bg-raised hover:text-slate-100";
/** A scratch file as an entry of "new". */
const scratchItem = (f: WorkFile) => ({ key: scratchKey(f.path), time: f.modified, changes: true });

/**
 * Tidying up the scratch folder (src/tidy.ts): what can probably go (ticked), what to look at first
 * (not ticked), what stays (counted only), grouped by their reason. What is ticked goes to the trash.
 */
export function TidyPanel({ files, assistant, onCancel, onTrash }: { files: WorkFile[]; assistant: AssistantState; onCancel: () => void; onTrash: (paths: string[]) => void }) {
  const marks = useSessionMarks();
  const news = useNews();
  const pins = attachedFiles.use();
  const [twins, setTwins] = useState<Map<string, string> | null>(null);
  useEffect(() => {
    let alive = true;
    scratchTwins()
      .then((list) => alive && setTwins(new Map(list.map((x) => [x.scratch, x.project]))))
      .catch(() => alive && setTwins(new Map()));
    return () => {
      alive = false;
    };
  }, []);
  const plan = useMemo(() => {
    if (!twins) return null;
    const now = Date.now();
    return tidyPlan(files, {
      now,
      twins,
      writer: (path) => marks.writer(path),
      session: (id) => assistant.sessions.find((x) => x.id === id),
      unseen: (f) => news.of(scratchItem(f)) !== null,
      attached: new Set(pins.map((p) => p.id)),
    });
  }, [files, twins, marks, assistant.sessions, news, pins]);
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  useEffect(() => {
    if (plan && chosen === null) setChosen(new Set(plan.filter((i) => i.group === "away").map((i) => i.file.path)));
  }, [plan, chosen]);
  if (!plan || !chosen) return <p className="mb-2 text-[12px] text-slate-400">{t("Looking…")}</p>;
  const of = (g: TidyGroup) => plan.filter((i) => i.group === g);
  const picked = plan.filter((i) => chosen.has(i.file.path));
  const bytes = picked.reduce((n, i) => n + i.file.size, 0);
  const toggle = (path: string) =>
    setChosen((c) => {
      const next = new Set(c);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  const now = Date.now();
  // One line per file; why it is proposed stays out of the line (user, 2026-11-23: a reason under each
  // file made the list long): its group says it once, the tooltip over the name says it for this file
  const row = (i: TidyItem) => (
    <li key={i.file.path} className="flex items-center gap-2 py-0.5 pl-5 text-[12px]">
      <input type="checkbox" checked={chosen.has(i.file.path)} onChange={() => toggle(i.file.path)} aria-label={i.file.path} />
      <Tooltip content={<span>{t(i.reason, { path: i.path ?? "" })}</span>} className="flex min-w-0 flex-1">
        <span className="truncate font-mono text-slate-200">{i.file.path.slice(SCRATCH_DIR.length + 1)}</span>
      </Tooltip>
      <span className="shrink-0 text-slate-500">{age(i.file.modified, now)}</span>
      <span className="w-16 shrink-0 text-right text-slate-500">{size(i.file.size)}</span>
      <button type="button" aria-label={t("View")} title={t("View")} onClick={() => openFile(i.file.path, "view")} className={ACTION}>
        <Eye className="size-3.5" />
      </button>
    </li>
  );
  const setAll = (items: TidyItem[], on: boolean) =>
    setChosen((c) => {
      const next = new Set(c);
      for (const i of items) {
        if (on) next.add(i.file.path);
        else next.delete(i.file.path);
      }
      return next;
    });
  // What can go is ticked already and needs no look: its reasons start folded. What to look at
  // first is there to be looked at: open
  const group = (title: string, items: TidyItem[], folded: boolean) =>
    items.length > 0 && (
      <div className="mb-2">
        <div className="mb-0.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
          {title} <span className="font-normal tracking-normal normal-case">{plural(items.length, "file")} · {size(items.reduce((n, i) => n + i.file.size, 0))}</span>
        </div>
        <ul>
          {byReason(items).map(([reason, list]) => (
            <ReasonGroup key={reason} reason={reason} items={list} folded={folded} chosen={chosen} onAll={setAll}>
              {list.map(row)}
            </ReasonGroup>
          ))}
        </ul>
      </div>
    );
  const keep = of("keep");
  return (
    <div className="deck-well mb-3 px-3 py-2">
      <p className="mb-2 text-[12px] text-slate-300">{t("A proposal from what CodeDeck knows about each file. What you tick goes to the trash, where it can still be brought back.")}</p>
      {group(t("Can go"), of("away"), true)}
      {group(t("Look first"), of("check"), false)}
      {keep.length > 0 && (
        <p className="mb-2 text-[12px] text-slate-500">
          {t("{files} stay: new, attached, changed today or in use by an AI session.", { files: plural(keep.length, "file") })}
        </p>
      )}
      {of("away").length + of("check").length === 0 && <p className="mb-2 text-[12px] text-slate-400">{t("Nothing to tidy up right now.")}</p>}
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={picked.length === 0}
          onClick={() => onTrash(picked.map((i) => i.file.path))}
          className="flex items-center gap-1 rounded-md bg-brand-fill px-2.5 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-50"
        >
          <Trash2 className="size-3.5" />
          {t("Move {files} ({size}) to the trash", { files: plural(picked.length, "file"), size: size(bytes) })}
        </button>
        <button type="button" onClick={onCancel} className="rounded-md px-2.5 py-1 text-[12px] text-slate-300 hover:bg-raised hover:text-slate-100">
          {t("Cancel")}
        </button>
      </div>
    </div>
  );
}

/** The files of a group by their reason, in the order the reasons first come. */
function byReason(items: TidyItem[]): [string, TidyItem[]][] {
  const groups = new Map<string, TidyItem[]>();
  for (const i of items) groups.set(i.reason, [...(groups.get(i.reason) ?? []), i]);
  return [...groups];
}

/** A reason, once for all files it applies to: folds open, and its box ticks or unticks them all. */
function ReasonGroup(props: { reason: string; items: TidyItem[]; folded: boolean; chosen: Set<string>; onAll: (items: TidyItem[], on: boolean) => void; children: ReactNode }) {
  const [open, setOpen] = useState(!props.folded);
  const box = useRef<HTMLInputElement>(null);
  const ticked = props.items.filter((i) => props.chosen.has(i.file.path)).length;
  const all = ticked === props.items.length;
  useEffect(() => {
    if (box.current) box.current.indeterminate = ticked > 0 && !all;
  }, [ticked, all]);
  const Chevron = open ? ChevronDown : ChevronRight;
  // A reason with a path in it (the same file in the project) names it per file, in the tooltip
  const said = props.reason.includes("{path}") ? t(props.reason.replace(/:\s*\{path\}$/, "")) : t(props.reason);
  return (
    <li>
      <div className="flex items-center gap-1 py-0.5 text-[12px]">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="rounded p-0.5 text-slate-500 hover:bg-raised hover:text-slate-200">
          <Chevron className="size-3.5" />
        </button>
        <input ref={box} type="checkbox" checked={all} onChange={() => props.onAll(props.items, !all)} aria-label={said} />
        <button type="button" onClick={() => setOpen(!open)} className="min-w-0 flex-1 truncate text-left text-slate-300 hover:text-slate-100">
          {said}
        </button>
        <span className="shrink-0 text-slate-500">
          {plural(props.items.length, "file")} · {size(props.items.reduce((n, i) => n + i.file.size, 0))}
        </span>
      </div>
      {open && <ul>{props.children}</ul>}
    </li>
  );
}

