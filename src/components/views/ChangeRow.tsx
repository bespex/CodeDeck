// One changed file in Changes (E4): the file row of the tree (FileLine.tsx) with what a change adds.
// At rest, from the right: the circle for viewed (a control, it never moves), the line counts (always
// there, "binary" for a file without lines), and left of them what is only sometimes there (⚑, @ai).
// The tools of the row lie over the signs and counts, always at the same place, as in the tree (user,
// 2026-12-03). With Dirq a double click opens the file's diff there; without it a click unfolds the
// diff here, with line comments.

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Columns2, Trash2, Undo2, Quote } from "lucide-react";
import { openFile, type Change, type RepoStatus } from "../../backend";
import { openAs } from "../../apps";
import { fileActions, toProject, useGitRun } from "../../history";
import { reviewKey, reviewSlot, toggleReviewed, useReviewed, changedSinceViewed } from "../../reviewed";
import { useChangeScope } from "../../changes";
import { commentsReference, fileReference } from "../../reference";
import type { FileDiff } from "../../diff";
import type { Flag } from "../../flags";
import { FileTools, FlagMark, HintMark } from "../FileLine";
import { useSessionMarks } from "../../assistant";
import { SessionBadge } from "../SessionBadge";
import { openHintsOf, type HintCount } from "../../markers";
import { ReferenceTool, SignPlace, SignsWithTools, Tool, ToolGap } from "../RowTools";
import { pathItems, useContextMenu, type MenuItem } from "../ContextMenu";
import { OpinionMark } from "../OpinionMark";
import { DiffBody, DirqContext, LineCounts, dirqKnown, inUntrackedDir } from "./DiffParts";
import { plural, t } from "../../i18n";
import { Circle, CircleCheck } from "lucide-react";

const KIND_COLOR: Record<Change["status"], string> = {
  A: "text-added",
  D: "text-problem",
  M: "text-changed",
  R: "text-moved",
  C: "text-moved",
  T: "text-changed",
};
const KIND_SAYS: Record<Change["status"], string> = {
  A: "New",
  D: "Deleted",
  M: "Changed",
  R: "Moved or renamed",
  C: "Copied",
  T: "Type changed",
};

/** Rows that asked to come into view (the file list's selection, "Look at this" without Dirq). */
const revealers = new Map<string, () => void>();
/** Brings a changed file (project-relative) into view and, without Dirq, opens its diff. */
export function revealChange(path: string): boolean {
  const reveal = revealers.get(path);
  reveal?.();
  return !!reveal;
}

export function ChangeRow(props: {
  repo: RepoStatus;
  change: Change;
  diff: FileDiff | undefined;
  /** The uncommitted state of the repository: discarding is offered, a binary file opens on disk */
  worktree?: boolean;
  /** What "Look at this" found and nobody answered yet */
  flags?: Flag[];
  /** Open @ai comments */
  hints?: HintCount;
  /** Selected in the file list: comes into view */
  selected?: boolean;
  onDone?: () => void;
  /** What "viewed" hangs on, when it is known already (`FileWork.key`): saves hashing the diff again */
  reviewKey?: string;
  /** Session badges to show on this row (when grouped by folder/relevance, or co-editors) */
  sessions?: string[];
}) {
  const { repo, change: c, diff } = props;
  const marks = useSessionMarks();
  const dirq = useContext(DirqContext);
  const scope = useChangeScope();
  const reviewed = useReviewed();
  // Hashing a diff costs with its size: once per diff, not per drawing
  const key = useMemo(() => props.reviewKey ?? reviewKey(repo.path, c.path, diff, `${c.status}:${c.added}:${c.removed}`), [props.reviewKey, repo.path, c, diff]);
  const slot = reviewSlot(scope, key);
  const looked = reviewed(key);
  const since = !looked && changedSinceViewed(key, slot);
  const path = toProject(repo, c.path);
  const gone = c.status === "D";
  const binary = c.added === null;
  // A binary file has no lines to compare: uncommitted, the file on disk is what the row means
  const viewer = binary && props.worktree && !gone;
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const menu = useContextMenu();
  const status = props.worktree ? (repo.files.find((f) => f.path === path) ?? inUntrackedDir(repo, path)) : undefined;
  const actions = props.worktree ? fileActions(repo, status, c.path, c.from ?? undefined) : null;
  const { run, running, done } = useGitRun(repo.path, props.onDone ?? (() => {}));
  const [confirm, setConfirm] = useState(false);
  const failed = done.find((d) => !d.ok);

  const show = () => {
    row.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    setLit(true);
    setTimeout(() => setLit(false), 1400);
    // Only without Dirq, and asked, not taken from the context: right after the start the context has no
    // Dirq yet (the patch still loads), and the file chosen in the list opened its diff (test run 3)
    if (!binary) void dirqKnown().then((has) => !has && setOpen(true));
  };
  const showRef = useRef(show);
  showRef.current = show;
  useEffect(() => {
    const reveal = () => showRef.current();
    revealers.set(path, reveal);
    return () => {
      if (revealers.get(path) === reveal) revealers.delete(path);
    };
  }, [path]);
  useEffect(() => {
    if (props.selected) showRef.current();
  }, [props.selected]);

  // Opening one file in Dirq is a deliberate look at exactly that file: it counts as viewed (user, 2026-11-29)
  const inDirq = () =>
    void dirq
      ?.open(c.path)
      .then(() => {
        if (!reviewed(key)) toggleReviewed(key, slot);
      })
      .catch((e) => console.error(e));

  const items: MenuItem[] = [
    // View and Edit are the hover tools, the double and the middle click; the choice of a program stays (user, 2026-12-06)
    ...pathItems(path, false, gone).slice(2),
    ...(dirq ? [{ icon: Columns2, label: t("Its diff in Dirq"), hint: t("double click"), divider: true, run: inDirq }] : []),
    { icon: Quote, ai: true, label: t("Copy reference"), run: () => void navigator.clipboard.writeText(fileReference(path)) },
    ...(!gone && openHintsOf(path, false).length > 0 ? [{ icon: Quote, ai: true, label: t("Copy reference with comments"), hint: plural(openHintsOf(path, false).length, "open @ai comment"), run: () => void navigator.clipboard.writeText(commentsReference(path, false, openHintsOf(path, false))) }] : []),
    ...(actions?.discard
      ? [{ icon: c.status === "A" && !c.from ? Trash2 : Undo2, label: t("Discard changes"), hint: t("asks first"), divider: true, disabled: running, run: () => setConfirm(true) }]
      : []),
  ];

  const moved = c.from && c.from !== c.path ? t("was {name}", { name: c.from }) : null;
  const slash = c.path.lastIndexOf("/");
  const fileName = slash >= 0 ? c.path.slice(slash + 1) : c.path;
  const dirPath = slash >= 0 ? c.path.slice(0, slash) : "";
  const sessionMarks = (props.sessions ?? []).map((id) => ({ id, mark: marks.of(id) })).filter((x) => !!x.mark);
  return (
    <div ref={row}>
      <div
        className={`group relative flex h-6 cursor-default items-center gap-2 rounded-md px-1.5 select-none hover:bg-raised/70 ${lit ? "bg-raised" : ""} ${open ? "bg-raised/50" : ""} ${looked && props.worktree ? "opacity-60 hover:opacity-100" : ""}`}
        title={`${viewer ? t("Click: view in its program") : dirq ? t("Double click: open in Dirq and mark as viewed") : t("Click: show the diff here")}\n${t("Right click: more (open with, reference, discard)")}`}
        onClick={(e) => {
          if (viewer) {
            if (e.detail <= 1) void openFile(path, "view").catch((err) => console.error(err));
          } else if (!dirq) setOpen(!open);
        }}
        onDoubleClick={() => !viewer && inDirq()}
        onAuxClick={(e) => e.button === 1 && !gone && openAs(path, "edit")}
        onContextMenu={(e) => menu.open(e, "", items)}
      >
        <span className={`w-3 shrink-0 text-center font-mono text-[11px] font-bold ${KIND_COLOR[c.status]}`} title={t(KIND_SAYS[c.status])}>
          {c.status}
        </span>
        <span className={`shrink-0 text-[12.5px] font-medium ${gone ? "text-slate-400 line-through decoration-problem/50" : "text-slate-100"}`}>
          {fileName}
        </span>
        {dirPath && (
          <span className="min-w-0 truncate text-[11.5px] text-slate-500" title={c.path}>
            {dirPath}
          </span>
        )}
        {moved && <span className="min-w-0 truncate text-[11px] text-slate-500">{moved}</span>}
        {/* The tools at the left edge of the signs, over the end of the name: at the same place in every row of
            the list, never over a sign (docs/ZEILENWERKZEUGE.md) */}
        <SignsWithTools
          tools={
            <FileTools
              lean
              locate={!gone}
              path={path}
              isDir={false}
              last={<ReferenceTool text={() => fileReference(path)} says={t("Names the file, to paste into a chat")} />}
              first={
                dirq && !viewer ? (
                  <>
                    <Tool icon={Columns2} label={t("Diff in Dirq")} hint={t("Also: double-click the file")} onClick={inDirq} />
                    <ToolGap />
                  </>
                ) : undefined
              }
            />
          }
        >
          <>
            {sessionMarks.length > 0 && (
              <span className="flex shrink-0 items-center gap-1">
                {sessionMarks.map(({ id, mark }) => (
                  <SessionBadge key={id} mark={mark!} />
                ))}
              </span>
            )}
            {failed && (
              <span className="text-[11px] text-problem" title={`${failed.command}\n${failed.output}`}>
                {t("failed")}
              </span>
            )}
            {/* Only sometimes there: left of the counts, so the right edge stays calm */}
            <SignPlace kind="flag">
              <FlagMark flags={props.flags ?? []} />
            </SignPlace>
            <SignPlace kind="opinion">
              <OpinionMark path={path} />
            </SignPlace>
            <SignPlace kind="hint">
              <HintMark count={props.hints ?? { open: 0, total: 0 }} />
            </SignPlace>
            <span className="min-w-[64px] text-right">
              {binary ? (
                <span className="rounded border border-line px-1 text-[10.5px] text-slate-500">{t("binary")}</span>
              ) : (
                <LineCounts added={c.added} removed={c.removed} />
              )}
            </span>
          </>
          <span className="grid w-4 shrink-0 place-items-center">
            {!gone || !props.worktree ? (
              <button
                type="button"
                aria-pressed={looked}
                aria-label={looked ? t("Viewed") : t("Mark as viewed")}
                title={looked ? t("Viewed · click: not viewed") : since ? t("Changed since you viewed it · click: viewed") : t("Not viewed yet · click: viewed")}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleReviewed(key, slot);
                  if (!looked) setOpen(false);
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                className={`grid size-4 place-items-center rounded-full hover:text-slate-100 ${looked ? "text-added" : since ? "text-changed" : "text-slate-500"}`}
              >
                {looked ? <CircleCheck className="size-3.5" /> : <Circle className="size-3.5" />}
              </button>
            ) : null}
          </span>
        </SignsWithTools>
      </div>
      {confirm && actions?.discard && (
        // A line of its own under the file: in the row it covered the name and its buttons were cut off;
        // its own tooltips, the row's ("Click: show the diff") said nothing about it (user, 2026-12-04)
        <div title="" className="mb-1 ml-5 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-problem/40 bg-problem/5 px-2 py-1 text-[12px]">
          <span className="text-problem">
            {actions.discardMeans && t(actions.discardMeans)}. {t("Cannot be undone.")}
          </span>
          <span className="ml-auto flex gap-1.5">
            <button
              type="button"
              onClick={async () => {
                setConfirm(false);
                await run(actions.discard!);
              }}
              title={t("Throws away what changed in this file since the last commit")}
              className="rounded-md border border-problem/60 px-2 py-0.5 text-problem hover:bg-problem/15"
            >
              {t("Discard changes")}
            </button>
            <button type="button" onClick={() => setConfirm(false)} title={t("Leaves the file as it is")} className="rounded-md border border-line px-2 py-0.5 text-slate-300 hover:bg-raised">
              {t("Cancel")}
            </button>
          </span>
        </div>
      )}
      {open && (
        <div className="mt-0.5 mb-2 ml-5 overflow-hidden rounded-md border border-line">
          <DiffBody file={diff} missing={c.similarity === 100 ? t("Same content, only its place changed") : undefined} notePath={gone ? undefined : path} />
        </div>
      )}
      {menu.element}
    </div>
  );
}
