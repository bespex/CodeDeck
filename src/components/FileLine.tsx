// The file row as one building block (docs/ENTSCHLACKEN.md 3, "Dateizeile"): what a file is at rest,
// right of its name (⚑ from "Look at this", open @ai comments, the sessions that changed it since the
// commit, the circle for viewed) and its tools while the mouse is on it, left of all that. Rows of the
// file tree and of the pinned group use it now; Changes and the Workbench take it over when they are
// rebuilt (E4, E5).

import type { ReactNode } from "react";
import { Circle, CircleCheck, Ellipsis, Eye, Flag as FlagIcon, Globe, LocateFixed, Pin, SquarePen } from "lucide-react";
import { openInBrowser } from "../backend";
import { openAs, AppName } from "../apps";
import { revealInTree } from "../fileView";
import { hintCountOf, useHintTally, type HintCount } from "../markers";
import { useSessionMarks, sessionName } from "../assistant";
import { sessionsInside, useUncommitted, type FileWork } from "../uncommitted";
import { changedSinceViewed, toggleReviewed, useReviewed } from "../reviewed";
import { textOf, type Flag } from "../flags";
import { useFlagOpen } from "./views/LookCard";
import { SessionBadge } from "./SessionBadge";
import { HoverTools, SignPlace, Tool, ToolGap } from "./RowTools";
import { plural, T, t } from "../i18n";

/** Pages a browser shows: they get the tool "Browser". */
const forBrowser = (path: string) => /\.(html?|svg)$/i.test(path);

/** What CodeDeck knows of a file or folder beyond git's letter, for its row and its card. */
export interface FileFacts {
  /** Uncommitted: its diff, viewed, flags, sessions */
  work: FileWork | undefined;
  /** The sessions that changed it (a folder: something inside) since the commit */
  sessions: string[];
  /** What "Look at this" found and nobody answered yet */
  flags: Flag[];
  /** Open @ai comments in it */
  hints: number;
  /** Its @ai comments since the commit, open and done (a folder: everything inside) */
  hintCount: HintCount;
}

export function useFileFacts(path: string, isDir: boolean): FileFacts {
  const work = useUncommitted();
  const tally = useHintTally();
  const open = useFlagOpen();
  const file = isDir ? undefined : work.files.get(path);
  const hintCount = hintCountOf(tally.files, path, isDir);
  return {
    work: file,
    sessions: isDir ? sessionsInside(work, path) : (file?.sessions ?? []),
    flags: file ? file.flags.filter((f) => open(file.repo.path, f)) : [],
    hints: hintCount.open,
    hintCount,
  };
}

/** ⚑ for what "Look at this" found, with the reasons in its tooltip. */
export function FlagMark({ flags }: { flags: Flag[] }) {
  if (flags.length === 0) return null;
  const said = flags.map((f) => `${t(textOf(f).reason)}${f.line ? `, ${t("line {n}", { n: f.line })}` : ""}`).join("\n");
  return (
    <span className="flex shrink-0 items-center text-changed" title={`${t("Look at this")}:\n${said}`}>
      <FlagIcon className="size-3" />
    </span>
  );
}

/** `@ai n`: open comments for the AI in the file. */
export function HintMark({ count }: { count: HintCount }) {
  const { open, total } = count;
  if (total === 0) return null;
  const done = total - open;
  // `@ai 2/3` once some are done, `@ai 3` while none is; all done quietly
  const said = [open > 0 && plural(open, "open @ai comment"), done > 0 && t("{n} done since the commit", { n: done })].filter(Boolean).join(" · ");
  return (
    <span className={`shrink-0 font-mono text-[11px] ${open > 0 ? "text-ai" : "text-slate-500"}`} title={said}>
      @ai {done > 0 ? `${open}/${total}` : open}
    </span>
  );
}

/** The sessions that changed it since the commit; more than two as one sign and a number. */
export function SessionSigns({ sessions }: { sessions: string[] }) {
  const marks = useSessionMarks();
  const known = sessions.map((id) => marks.of(id)).filter((m) => m !== null);
  if (known.length === 0) return null;
  const shown = known.length > 2 ? known.slice(-1) : known;
  return (
    <span className="flex shrink-0 items-center gap-0.5" title={`${t("Changed since the commit by")} ${known.map((m) => sessionName(m)).join(", ")}`}>
      {shown.map((m, i) => (
        <SessionBadge key={i} mark={m} titled={false} />
      ))}
      {known.length > 2 && <span className="text-[10px] text-slate-500">+{known.length - 1}</span>}
    </span>
  );
}

/**
 * Viewed: the circle is the button and stays where it is when the tools come (user, 2026-12-03). It
 * belongs to the change as it was viewed: when the file changes again, the circle is empty again.
 */
export function ViewedCircle({ work }: { work: FileWork }) {
  const reviewed = useReviewed();
  const on = reviewed(work.key);
  const since = !on && changedSinceViewed(work.key, work.slot);
  const Icon = on ? CircleCheck : Circle;
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={on ? t("Viewed") : t("Mark as viewed")}
      title={on ? t("Viewed · click: not viewed") : since ? t("Changed since you viewed it · click: viewed") : t("Not viewed yet · click: viewed")}
      onClick={(e) => {
        e.stopPropagation();
        toggleReviewed(work.key, work.slot);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className={`grid size-4 shrink-0 place-items-center rounded-full hover:text-slate-100 ${on ? "text-added" : since ? "text-changed" : "text-slate-500"}`}
    >
      <Icon className="size-3.5" />
    </button>
  );
}

/** The pin of a pinned row: always there, a click takes it off. */
export function PinMark({ onUnpin }: { onUnpin: () => void }) {
  return (
    <button
      type="button"
      aria-label={t("Unpin")}
      title={t("Pinned · click: unpin")}
      onClick={(e) => {
        e.stopPropagation();
        onUnpin();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      className="grid size-4 shrink-0 place-items-center rounded text-brand-soft hover:text-slate-100"
    >
      <Pin className="size-3" />
    </button>
  );
}

/** Everything a row shows at rest, in its fixed order. */
export function FileSigns({ facts }: { facts: FileFacts }) {
  return (
    <>
      <SignPlace kind="flag">
        <FlagMark flags={facts.flags} />
      </SignPlace>
      <SignPlace kind="hint">
        <HintMark count={facts.hintCount} />
      </SignPlace>
      <SignPlace kind="sessions">
        <SessionSigns sessions={facts.sessions} />
      </SignPlace>
    </>
  );
}

/**
 * The tools of a file or folder while the mouse is on its row, the same wherever it shows: view (also
 * the double click), edit (also the middle click), the browser for a page, file manager, terminal. `onMore`
 * adds ⋯ where there is no row to right-click (the file card). `first` goes in front, e.g. "Diff" in Changes.
 */
/**
 * `locate`: "Show in tree" as a tool, for rows outside the file list (Workbench, Changes); the same
 * sign everywhere, and then not in their context menu (user, 2026-12-08). `last` goes at the end, after a
 * gap: what destroys (the trash) always stands there.
 */
export function FileTools({ path, isDir, onMore, first, last, show, open, lean, locate }: { lean?: boolean; locate?: boolean; path: string; isDir: boolean; onMore?: (e: React.MouseEvent) => void; first?: ReactNode; last?: ReactNode; show?: string; open?: boolean }) {
  const report = (e: unknown) => console.error(e);
  return (
    <HoverTools show={show} open={open}>
      {first}
      {!isDir && (
        <>
          <Tool icon={Eye} label={t("View")} says={<T text="Opens it in {app}" app={<AppName path={path} role="view" />} />} hint={t("Also: double-click the file")} onClick={() => openAs(path, "view")} />
          <Tool icon={SquarePen} label={t("Edit")} says={<T text="Opens it in {app}" app={<AppName path={path} role="edit" />} />} hint={t("Also: middle-click the file")} onClick={() => openAs(path, "edit")} />
          {!lean && forBrowser(path) && <Tool icon={Globe} label={t("Show in the browser")} onClick={() => void openInBrowser(path).catch(report)} />}
          {!lean && <ToolGap />}
        </>
      )}
      {locate && <Tool find icon={LocateFixed} label={t("Show in tree")} says={t("Opens the folders on the way in the file list and lights it up")} onClick={() => revealInTree(path)} />}
      {/* File manager and terminal are not hover tools (user, 2026-12-06): they sit in the context menu under Path */}
      {onMore && <Tool icon={Ellipsis} label={t("More (also right click)")} onClick={onMore} />}
      {last && (
        <>
          <ToolGap />
          {last}
        </>
      )}
    </HoverTools>
  );
}
