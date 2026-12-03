// "Move into the project…" for a draft (T23, docs/ENTSCHLACKEN.md 5): the draft goes in as its folder.
// The project's folders as a tree to pick from, the suggestion chosen already (docs/ for writing,
// design/ for pages and components), and the path in a field, so a folder not there yet can be named
// too. Dragging the draft onto a folder of the file list does the same without asking.

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Folder, FolderInput, FolderOpen, FolderPlus } from "lucide-react";
import { projectFiles } from "../../backend";
import { foldersOf, suggestedDir, type Draft } from "../../drafts";
import { moveIntoProject } from "../../scratch";
import { revealInTree } from "../../fileView";
import { T, t } from "../../i18n";

export function MoveDialog({ draft, title, onClose }: { draft: Draft; title: string; onClose: () => void }) {
  const [files, setFiles] = useState<string[] | null>(null);
  const suggested = suggestedDir(draft);
  const [target, setTarget] = useState(suggested ? `${suggested}/${draft.name}` : draft.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    void projectFiles().then(setFiles, (e) => setError(String(e)));
  }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const folders = useMemo(() => foldersOf(files ?? []), [files]);
  const clean = target.trim().replace(/^\.?\/+/, "").replace(/\/+$/, "");
  const parent = clean.includes("/") ? clean.slice(0, clean.lastIndexOf("/")) : "";
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  // Said before the click, not only after: taken, the scratch folder itself, or nothing named
  const taken = !!files && (folders.includes(clean) || files.includes(clean));
  const problem = !name ? t("Name the folder it goes into.") : clean === ".scratch" || clean.startsWith(".scratch/") ? t("That is the scratch folder itself.") : taken ? t("{path} is there already: choose another name.", { path: clean }) : null;
  const fresh = parent !== "" && files !== null && !folders.includes(parent);

  const move = async () => {
    setBusy(true);
    const moved = await moveIntoProject(draft.path, parent, name);
    setBusy(false);
    if (moved.error) return setError(moved.error);
    if (moved.to) revealInTree(moved.to);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={t("Move into the project")} className="surface-overlay flex max-h-[85vh] w-[480px] max-w-full flex-col gap-3 rounded-xl p-4 text-[13px] text-slate-300">
        <h2 className="text-[14px] font-semibold text-slate-100">{t("Move into the project")}</h2>
        <p className="text-[12px] text-slate-400">
          <T text="{draft} goes in as its folder, with everything in it. Git sees it from then on; the Workbench no longer shows it." draft={<b className="font-medium text-slate-200">{title}</b>} />
        </p>
        <label className="flex flex-col gap-1 text-[12px] text-slate-400">
          {t("Into")}
          <input
            autoFocus
            value={target}
            onChange={(e) => (setTarget(e.target.value), setError(null))}
            onKeyDown={(e) => e.key === "Enter" && !problem && !busy && void move()}
            spellCheck={false}
            className="rounded-md border border-overlay-line bg-base px-2 py-1 font-mono text-[12.5px] text-slate-100 outline-none focus:border-slate-500"
          />
        </label>
        <div className="min-h-32 overflow-y-auto rounded-md border border-overlay-line bg-base/50 py-1">
          {files === null ? (
            <p className="px-2 py-1 text-[12px] text-slate-500">{t("Looking…")}</p>
          ) : (
            <FolderTree folders={folders} chosen={parent} suggested={suggested} onChoose={(dir) => (setTarget(dir ? `${dir}/${name || draft.name}` : name || draft.name), setError(null))} />
          )}
        </div>
        {fresh && !problem && (
          <p className="flex items-center gap-1.5 text-[12px] text-slate-400">
            <FolderPlus className="size-3.5" /> {t("{path} is made on the way.", { path: `${parent}/` })}
          </p>
        )}
        {(problem || error) && <p className="selectable text-[12px] text-problem">{error ?? problem}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {t("Cancel")}
          </button>
          <button
            type="button"
            disabled={!!problem || busy}
            onClick={() => void move()}
            className="flex items-center gap-1.5 rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-50"
          >
            <FolderInput className="size-3.5" />
            {t("Move")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The project's folders to pick from: the top level open, and the way to the chosen and the
 * suggested folder; a suggestion not there yet stands where it would be, marked as new.
 */
function FolderTree({ folders, chosen, suggested, onChoose }: { folders: string[]; chosen: string; suggested: string; onChoose: (dir: string) => void }) {
  const all = useMemo(() => (suggested && !folders.includes(suggested) ? [...folders, suggested].sort() : folders), [folders, suggested]);
  const [open, setOpen] = useState<Set<string>>(() => new Set(ancestors(chosen)));
  const children = (dir: string) => all.filter((f) => (dir ? f.startsWith(`${dir}/`) && !f.slice(dir.length + 1).includes("/") : !f.includes("/")));
  const row = (dir: string, depth: number) => {
    const kids = children(dir);
    const isOpen = open.has(dir);
    const Chevron = isOpen ? ChevronDown : ChevronRight;
    const Icon = isOpen ? FolderOpen : Folder;
    const name = dir.slice(dir.lastIndexOf("/") + 1);
    const on = chosen === dir;
    return (
      <li key={dir}>
        <div
          role="button"
          tabIndex={0}
          aria-pressed={on}
          onClick={() => onChoose(dir)}
          onDoubleClick={() => toggle(dir)}
          onKeyDown={(e) => e.key === "Enter" && onChoose(dir)}
          className={`flex h-7 cursor-pointer items-center gap-1.5 rounded px-1.5 outline-none hover:bg-overlay-hover focus-visible:bg-overlay-hover ${on ? "bg-overlay-hover text-slate-100" : "text-slate-300"}`}
          style={{ paddingLeft: 6 + depth * 16 }}
        >
          <button type="button" aria-label={isOpen ? t("Fold") : t("Unfold")} onClick={(e) => (e.stopPropagation(), toggle(dir))} className={`grid size-4 place-items-center text-slate-500 ${kids.length ? "" : "invisible"}`}>
            <Chevron className="size-3.5" />
          </button>
          <Icon className="size-3.5 shrink-0 text-slate-400" />
          <span className="truncate font-mono text-[12px]">{name}/</span>
          {dir === suggested && <span className="shrink-0 text-[11px] text-slate-500">{folders.includes(dir) ? t("suggested") : t("suggested, new")}</span>}
        </div>
        {isOpen && kids.length > 0 && <ul>{kids.map((k) => row(k, depth + 1))}</ul>}
      </li>
    );
  };
  function toggle(dir: string) {
    setOpen((o) => {
      const next = new Set(o);
      if (next.has(dir)) next.delete(dir);
      else next.add(dir);
      return next;
    });
  }
  return (
    <ul>
      <li>
        <div
          role="button"
          tabIndex={0}
          aria-pressed={chosen === ""}
          onClick={() => onChoose("")}
          onKeyDown={(e) => e.key === "Enter" && onChoose("")}
          className={`flex h-7 cursor-pointer items-center gap-1.5 rounded px-1.5 outline-none hover:bg-overlay-hover ${chosen === "" ? "bg-overlay-hover text-slate-100" : "text-slate-400"}`}
        >
          <FolderOpen className="ml-5 size-3.5 shrink-0 text-slate-400" />
          <span className="text-[12px]">{t("Top of the project")}</span>
        </div>
      </li>
      {children("").map((d) => row(d, 0))}
    </ul>
  );
}

/** A folder and the folders above it: what must be open to see it. */
function ancestors(dir: string): string[] {
  const parts = dir.split("/").filter(Boolean);
  return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/"));
}
