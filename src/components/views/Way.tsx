// Changes as a way (E4, docs/ENTSCHLACKEN.md 4): per repository three stations joined by a line on
// the left, which takes the place of the trail column. Not committed (by session, with Commit), committed
// but not pushed (with Push), and the remote with the earlier states below it (commits and snapshots).
// The action of a station stands in its head, where it acts; everything else comes on hover. A commit,
// a snapshot or a comparison opens in place: the view does not switch.

import { useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Anchor, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Circle, CircleCheck, CircleDashed, Columns2, ScrollText, Flag, Folder, FolderGit2, GitBranch, GitCompareArrows, Layers, Pencil, RefreshCw, ScanSearch, Sparkles, Undo2 } from "lucide-react";
import {
  gitCommitDiff,
  gitRestoreSnapshot,
  gitSnapshotDiff,
  hasMarkdownViewer,
  onFsChanged,
  showMarkdown,
  type AssistantState,
  type Commit,
  type Patch,
  type RepoStatus,
  type Snapshot,
} from "../../backend";
import { shortId, useSessionMarks } from "../../assistant";
import { setReviewed, useReviewed } from "../../reviewed";
import { ChangeScopeContext, EMPTY_TREE, short, type ChangeScope } from "../../changes";
import { commandLine, commitSteps, fetchSteps, plural, pullSteps, pushSteps, remoteOf, rewordSteps, type GitView, type Steps } from "../../git";
import { parsePatch, type FileDiff } from "../../diff";
import { useGitRun, type Done, type Point, type HistoryCommit } from "../../history";
import { useUncommitted, type FileWork } from "../../uncommitted";
import { hintCountOf, useHintTally } from "../../markers";
import type { Flag as FlagT } from "../../flags";
import { askReview } from "../../review";
import { sessionReference } from "../../reference";
import { openInDirq, worktreeMeta, type DirqMeta } from "../../dirq";
import { known, LOCALE, snapshotLabel, t } from "../../i18n";
import { SessionBadge, otherLine } from "../SessionBadge";
import { DialogueBadge } from "../ReviewOutcome";
import { Tooltip } from "../Tooltip";
import { AlignedSigns, HoverTools, ReferenceTool, SignPlace, SignsWithTools, Tool, ToolGap, useAlignedSigns } from "../RowTools";
import { useFold } from "../blocks";
import { Commands, DirqContext, LineCounts, useDirq, type DirqTarget } from "./DiffParts";
import { LookList, useFlagOpen, type Found } from "./LookCard";
import { revealChange } from "./ChangeRow";
import { ChangeRow } from "./ChangeRow";

const clock = (at: number) => new Date(at * 1000).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function dayLabel(at: number): string {
  const date = new Date(at * 1000);
  const today = new Date();
  const days = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  if (days === 0) return t("Today");
  if (days === 1) return t("Yesterday");
  if (days < 7) return date.toLocaleDateString(LOCALE, { weekday: "long" });
  return date.toLocaleDateString(LOCALE, { day: "numeric", month: "short", year: date.getFullYear() === today.getFullYear() ? undefined : "numeric" });
}

/** For a change's name: which repository, when it is not the project's own. */
export const inRepo = (repo: RepoStatus) => (repo.path ? ` in ${repo.name}` : "");
export const inRepoShown = (repo: RepoStatus) => (repo.path ? ` ${t("in {repo}", { repo: repo.name })}` : "");

/** Loads a patch and reloads it when `key` changes. */
export function usePatch(load: () => Promise<Patch>, key: string) {
  const [patch, setPatch] = useState<Patch | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    load()
      .then((p) => alive && (setPatch(p), setError(null)))
      .catch((e) => alive && setError(String(e)));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { patch, error };
}

/** Only these files of a patch, as a patch of their own (for Dirq: one session's files). */
function partOf(patch: Patch, files: FileDiff[], paths: Set<string>): { patch: Patch; files: FileDiff[] } {
  const own = files.filter((f) => paths.has(f.path));
  return { patch: { ...patch, text: own.map((f) => f.patch ?? "").join(""), changes: patch.changes.filter((c) => paths.has(c.path)) }, files: parsePatch(own.map((f) => f.patch ?? "").join("")) };
}

/** The scope of a change for everything inside it, and where the change opens in Dirq when it is installed. */
export function ScopeProvider(props: { scope: ChangeScope; patch: Patch | null; files: FileDiff[]; meta: DirqMeta; children: ReactNode }) {
  const installed = useDirq();
  const { scope, patch, files, meta } = props;
  const dirq: DirqTarget | null = installed && patch?.text ? { open: (path) => openInDirq(patch, files, meta, scope, path) } : null;
  return (
    <ChangeScopeContext.Provider value={scope}>
      <DirqContext.Provider value={dirq}>{props.children}</DirqContext.Provider>
    </ChangeScopeContext.Provider>
  );
}

/** What will run, or what ran and what git said. */
function CommandLine({ preview, done, running }: { preview: Steps | null; done: Done[]; running: boolean }) {
  return (
    <div className="selectable max-h-40 overflow-y-auto border-t border-line bg-base px-3 py-1.5 font-mono text-[11px]">
      {preview ? (
        preview.map((args, i) => (
          <div key={i} className="text-slate-400">
            <span className="text-slate-600">$ </span>
            {commandLine(args)}
          </div>
        ))
      ) : done.length > 0 ? (
        done.map((d, i) => (
          <div key={i}>
            <div className="text-slate-300">
              <span className={d.ok ? "text-added" : "text-problem"}>{d.ok ? "✓ " : "✗ "}</span>
              {d.command}
            </div>
            {d.output && <pre className={`pl-4 whitespace-pre-wrap ${d.ok ? "text-slate-500" : "text-problem"}`}>{d.output}</pre>}
          </div>
        ))
      ) : (
        <div className="text-slate-500">{running ? t("Running…") : t("Type a message; the command appears here")}</div>
      )}
    </div>
  );
}

/** A framed text button, for the few actions that stand in a head or an opened point. */
function LineButton({ onClick, children, title, danger }: { onClick: () => void; children: ReactNode; title?: string; danger?: boolean }) {
  const tone = danger ? "border-problem/40 text-problem/90 hover:bg-problem/15 hover:text-problem" : "border-line text-slate-300 hover:bg-raised hover:text-slate-100";
  return (
    <button type="button" title={title} onClick={onClick} className={`flex shrink-0 items-center gap-1 rounded-md border px-2 py-0.5 text-[12px] ${tone}`}>
      {children}
    </button>
  );
}

const MAIN = "flex shrink-0 items-center gap-1 rounded-md bg-brand-fill px-2.5 py-0.5 font-medium text-on-accent not-aria-disabled:hover:bg-brand-fill-hover aria-disabled:cursor-default aria-disabled:opacity-40";

/** A station's head: what it is, its numbers, its tools on hover and its one action. */
function StationHead({ title, facts, tools, action }: { title: ReactNode; facts?: ReactNode; tools?: ReactNode; action?: ReactNode }) {
  return (
    <div className="group relative -mx-1.5 flex min-h-[30px] items-center gap-2 rounded-md px-1.5 hover:bg-raised/40">
      <span className="font-semibold whitespace-nowrap text-slate-100">{title}</span>
      {facts && <span className="flex min-w-0 items-center gap-1.5 truncate text-[12px] whitespace-nowrap text-slate-400">{facts}</span>}
      <span className="ml-auto flex shrink-0 items-center gap-2">
        {tools && <HoverTools>{tools}</HoverTools>}
        {action}
      </span>
    </div>
  );
}

export interface WayProps {
  repo: RepoStatus;
  git: GitView;
  several: boolean;
  commits: HistoryCommit[];
  snapshots: Snapshot[];
  point: Point;
  onSelect: (point: Point) => void;
  /** Ctrl+click or "Compare": this point and the one shown */
  onCompare: (repo: string, hash: string) => void;
  onShowNow: () => void;
  onRestored: () => void;
  sessionFilter: string | null;
  onSessionFilter: (session: string | null) => void;
  assistant: AssistantState;
  project: string | undefined;
  /** Selected in the file list */
  selected: string | null;
  /** A session asked for from outside (its card, Activity): its row comes into view */
  lit: string | null;
}

/** One repository's way. */
export function RepoWay(props: WayProps) {
  const { repo, several } = props;
  const named = several || repo.path !== "";
  const fold = useFold(`changes.repo.${repo.path}`, true);
  const open = !named || fold.open;
  const summary = [
    repo.files.length > 0 ? t("{n} open", { n: repo.files.length }) : null,
    repo.ahead > 0 ? t("{commits} not pushed", { commits: plural(repo.ahead, "commit") }) : null,
  ].filter(Boolean);
  return (
    <section className="min-w-0">
      {named && (
        <button type="button" aria-expanded={open} onClick={fold.toggle} className="flex h-[34px] w-full items-center gap-2 border-b border-line/60 px-5 text-left hover:bg-raised/40">
          {open ? <ChevronDown className="size-3.5 text-slate-500" /> : <ChevronRight className="size-3.5 text-slate-500" />}
          <FolderGit2 className="size-4 text-brand-soft" />
          <span className="text-[14px] font-semibold text-slate-100">{repo.name}</span>
          <code className="flex items-center gap-1 rounded bg-panel px-1.5 font-mono text-[11px] text-slate-400">
            <GitBranch className="size-3" />
            {repo.branch ?? t("detached")}
          </code>
          <span className="ml-auto pr-1 text-[12px] text-slate-500">{summary.join(" · ")}</span>
        </button>
      )}
      {open && (
        // Commits and snapshots line up their signs across the stations; the uncommitted files and an opened
        // point measure their own (docs/ZEILENWERKZEUGE.md)
        <AlignedSigns className="flex flex-col">
          <NowStation {...props} />
          <AheadStation {...props} />
          <RemoteStation {...props} />
        </AlignedSigns>
      )}
    </section>
  );
}

type GroupBy = "session" | "folder" | "relevance";
type FocusFilter = "all" | "unviewed" | "hints";

const GROUP_KEY = "codedeck.changes.groupBy";

function readGroupBy(): GroupBy {
  const saved = localStorage.getItem(GROUP_KEY);
  return saved === "folder" || saved === "relevance" ? saved : "session";
}

/** Groups a repo-relative path into a readable folder bucket (up to 2 segments, e.g. `src/web`). */
function folderBucket(inRepoPath: string): string {
  const slash = inRepoPath.lastIndexOf("/");
  if (slash < 0) return ".";
  const parts = inRepoPath.slice(0, slash).split("/");
  return parts.slice(0, 2).join("/");
}

/** Fewer files than this are seen at a glance: grouping and filters would only stand in the way (user, 2026-12-24). */
const SORT_FROM = 8;

/** Not committed: the files grouped by session, folder or relevance, with focus filters and Commit in the head. */
function NowStation(props: WayProps) {
  const { repo } = props;
  const all = useUncommitted();
  const work = all.repos.get(repo.path);
  const patch = work?.patch ?? null;
  const files = useMemo(() => work?.files ?? [], [work]);
  const ours = useMemo(() => [...all.files.values()].filter((f) => f.repo.path === repo.path), [all.files, repo.path]);
  const [committing, setCommitting] = useState(false);
  const [groupChosen, setGroupByState] = useState<GroupBy>(readGroupBy);
  const [filterChosen, setFilter] = useState<FocusFilter>("all");
  // What was chosen counts only while the controls are there to change it
  const sortable = ours.length >= SORT_FROM;
  const groupBy = sortable ? groupChosen : "session";
  const filter = sortable ? filterChosen : "all";
  const setGroupBy = (next: GroupBy) => {
    setGroupByState(next);
    localStorage.setItem(GROUP_KEY, next);
  };
  // All its files' tools at one place, across the groups (docs/ZEILENWERKZEUGE.md)
  const signsList = useAlignedSigns<HTMLElement>();
  const reviewed = useReviewed();
  const tally = useHintTally();
  const flagOpen = useFlagOpen();
  const hasHints = (f: FileWork) =>
    f.flags.some((fl) => flagOpen(f.repo.path, fl)) || hintCountOf(tally.files, f.path, false).open > 0;

  const viewed = ours.filter((f) => reviewed(f.key)).length;
  const unviewedCount = ours.length - viewed;
  const hintsCount = ours.filter(hasHints).length;
  const shown = useMemo(() => {
    if (filter === "unviewed") return ours.filter((f) => !reviewed(f.key));
    if (filter === "hints") return ours.filter(hasHints);
    return ours;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ours, filter, reviewed, tally.files, flagOpen]);

  const added = patch?.changes.reduce((n, c) => n + (c.added ?? 0), 0) ?? 0;
  const removed = patch?.changes.reduce((n, c) => n + (c.removed ?? 0), 0) ?? 0;
  const scope: ChangeScope = { repo, range: ["diff", repo.head ? "HEAD" : EMPTY_TREE], label: `Uncommitted changes${inRepo(repo)}`, shown: `${t("Uncommitted changes")}${inRepoShown(repo)}`, worktree: true };

  if (repo.files.length === 0) {
    return (
      <section className="deck-band flex min-h-[30px] items-center gap-2 text-[12px] text-slate-500">
        <span className="font-medium text-slate-400">{t("Not committed")}</span>
        {t("nothing: every file is as in its last commit")}
      </section>
    );
  }

  // Primary session per file (latest writer): each file appears once instead of duplicating across groups
  const primaryOf = (f: FileWork) => (f.sessions.length ? f.sessions[f.sessions.length - 1] : null);
  const sessions = all.sessions.filter((s) => shown.some((f) => primaryOf(f) === s));
  const without = shown.filter((f) => primaryOf(f) === null);

  const folders = useMemo(() => {
    if (groupBy !== "folder") return [];
    const map = new Map<string, FileWork[]>();
    for (const f of shown) {
      const bucket = folderBucket(f.inRepo);
      const list = map.get(bucket) ?? [];
      list.push(f);
      map.set(bucket, list);
    }
    return [...map.entries()].sort(([a], [b]) => (a === "." ? 1 : b === "." ? -1 : a.localeCompare(b)));
  }, [groupBy, shown]);

  const byRelevance = useMemo(() => {
    if (groupBy !== "relevance") return [];
    const rank = (f: FileWork) => {
      if (hasHints(f)) return 0;
      const isBinary = f.change?.added === null;
      if (!reviewed(f.key)) return isBinary ? 2 : 1;
      return isBinary ? 4 : 3;
    };
    return [...shown].sort((a, b) => rank(a) - rank(b) || a.inRepo.localeCompare(b.inRepo));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupBy, shown, reviewed, tally.files, flagOpen]);

  const segBtn = (on: boolean) =>
    `h-6 rounded-md px-2 text-[11.5px] transition-colors ${on ? "bg-raised font-medium text-slate-100" : "text-slate-400 hover:text-slate-100"}`;
  const chipBtn = (on: boolean, tone?: "warn") =>
    `h-6 rounded-full border px-2.5 text-[11.5px] transition-colors ${
      on
        ? "border-slate-500 bg-raised font-medium text-slate-100"
        : tone === "warn"
          ? "border-changed/40 text-changed hover:bg-raised/60"
          : "border-line text-slate-400 hover:bg-raised/60 hover:text-slate-100"
    }`;

  return (
    <ScopeProvider scope={scope} patch={patch} files={files} meta={worktreeMeta(repo)}>
      <section ref={signsList} className="deck-band">
        <StationHead
          title={t("Not committed")}
          facts={
            <>
              {plural(ours.length || repo.files.length, "file")}
              <LineCounts added={added} removed={removed} />
              {ours.length > 0 && <span>· {t("{done} of {all} viewed", { done: viewed, all: ours.length })}</span>}
            </>
          }
          tools={
            <>
              <DirqAll label={t("All {n} in Dirq", { n: files.length })} />
              <Tool ai icon={ScanSearch} label={t("Second opinion")} says={t("Let another AI look at this work, only reading")} onClick={() => askReview({ kind: "repo", repo })} />
            </>
          }
          action={
            <button type="button" onClick={() => setCommitting(!committing)} className={committing ? "rounded-md border border-line px-2.5 py-0.5 text-slate-300 hover:bg-raised" : MAIN}>
              {committing ? t("Cancel") : t("Commit…")}
            </button>
          }
        />
        {sortable && (
          <div className="sticky top-0 z-10 mt-1 mb-1.5 flex flex-wrap items-center gap-2 bg-base/95 py-1.5 backdrop-blur-sm">
            {/* Grouping first (user, 2026-12-22): Session | Folder | Relevance */}
            <div className="flex items-center gap-0.5 rounded-lg border border-line bg-panel p-0.5" role="group" aria-label={t("Group by")}>
              <button type="button" className={segBtn(groupBy === "session")} onClick={() => setGroupBy("session")}>
                {t("Session")}
              </button>
              <button type="button" className={segBtn(groupBy === "folder")} onClick={() => setGroupBy("folder")}>
                {t("Folder")}
              </button>
              <button type="button" className={segBtn(groupBy === "relevance")} onClick={() => setGroupBy("relevance")}>
                {t("Relevance")}
              </button>
            </div>
            <span className="h-4 w-px bg-line" aria-hidden />
            {/* Focus filters right behind grouping */}
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("Filter")}>
              <button type="button" className={chipBtn(filter === "all")} onClick={() => setFilter("all")}>
                {t("All")} ({ours.length})
              </button>
              <button type="button" className={chipBtn(filter === "unviewed")} onClick={() => setFilter("unviewed")}>
                {t("Unviewed")} ({unviewedCount})
              </button>
              <button type="button" className={chipBtn(filter === "hints", hintsCount > 0 ? "warn" : undefined)} onClick={() => setFilter("hints")}>
                ⚑ &amp; @ai ({hintsCount})
              </button>
            </div>
          </div>
        )}
        {committing && <CommitBox repo={repo} files={ours} onDone={props.git.refresh} onCommitted={() => setCommitting(false)} />}
        {work?.error && <p className="selectable text-problem">{work.error}</p>}
        {ours.length > 0 && shown.length === 0 && (
          <div className="flex items-center justify-center gap-3 py-5 text-[12.5px] text-slate-400">
            <span className="text-added">✓</span>
            <span>{filter === "unviewed" ? t("All files viewed.") : t("No open hints in uncommitted changes.")}</span>
            <button type="button" className="action-text text-[12px]" onClick={() => setFilter("all")}>
              {t("Show all")}
            </button>
          </div>
        )}
        {groupBy === "session" && (
          <>
            {sessions.map((s) => {
              const groupFiles = shown.filter((f) => primaryOf(f) === s);
              return (
                <SessionGroup key={s} session={s} files={groupFiles} patch={patch} all={files} {...props} />
              );
            })}
            {without.length > 0 && (
              <Group
                foldKey={`changes.grp.${repo.path}.none`}
                files={without}
                repo={repo}
                several={props.several}
                sign={<span className="grid size-[18px] place-items-center rounded-[5px] bg-raised text-[11px] text-slate-500">·</span>}
                name={<span className="text-slate-400">{sessions.length ? t("without a session") : t("Changed files")}</span>}
                count={without.length}
              >
                {without.map((f) => (
                  <WorkRow key={f.path} file={f} {...props} />
                ))}
              </Group>
            )}
          </>
        )}
        {groupBy === "folder" &&
          folders.map(([bucket, list]) => (
            <Group
              key={bucket}
              foldKey={`changes.grp.${repo.path}.dir.${bucket}`}
              defaultOpen={false}
              files={list}
              repo={repo}
              several={props.several}
              sign={<Folder className="size-4 text-slate-400" />}
              name={<span className="font-mono text-[12.5px] text-slate-100">{bucket === "." ? t("Project root") : bucket}</span>}
              count={list.length}
            >
              {list.map((f) => (
                <WorkRow key={f.path} file={f} showSessions={f.sessions} {...props} />
              ))}
            </Group>
          ))}
        {groupBy === "relevance" && byRelevance.length > 0 && (
          <Group
            foldKey={`changes.grp.${repo.path}.relevance`}
            files={byRelevance}
            repo={repo}
            several={props.several}
            sign={<Sparkles className="size-3.5 text-changed" />}
            name={<span className="text-slate-100">{t("Sorted by attention")}</span>}
            count={byRelevance.length}
          >
            {byRelevance.map((f) => (
              <WorkRow key={f.path} file={f} showSessions={f.sessions} {...props} />
            ))}
          </Group>
        )}
        {ours.length === 0 && !work?.error && <p className="py-1 text-[12px] text-slate-500">{t("Reading the changes…")}</p>}
        {patch?.truncated && <p className="py-1 text-[12px] text-changed">{t("The diff is very long: the files are all listed, the code only of the first ones.")}</p>}
      </section>
    </ScopeProvider>
  );
}

/** A collapsible row heading a group of files: a session, a folder, or the files without a session. */
function Group(props: { foldKey?: string; defaultOpen?: boolean; sign: ReactNode; name: ReactNode; chips?: ReactNode; count: number; tools?: ReactNode; lit?: boolean; anchor?: React.Ref<HTMLDivElement>; files: FileWork[]; repo: RepoStatus; several: boolean; children: ReactNode }) {
  const [looking, setLooking] = useState(false);
  const fold = useFold(props.foldKey ?? "changes.grp.default", props.defaultOpen ?? true);
  const reviewed = useReviewed();
  const activeFiles = props.files.filter((f) => f.change && f.change.status !== "D");
  const allViewed = activeFiles.length > 0 && activeFiles.every((f) => reviewed(f.key));
  return (
    <div className="mt-1 mb-1.5" ref={props.anchor}>
      <div
        onClick={fold.toggle}
        className={`group relative -mx-1.5 flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 transition-colors select-none hover:bg-raised/40 ${props.lit ? "bg-raised" : ""} ${allViewed ? "opacity-65 hover:opacity-100" : ""}`}
      >
        <span className="grid size-4 shrink-0 place-items-center text-slate-500">
          {fold.open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </span>
        {props.sign}
        <span className="min-w-0 truncate font-medium">{props.name}</span>
        {/* Its tools at the left edge of its signs, not over the chips (docs/ZEILENWERKZEUGE.md) */}
        <SignsWithTools aligned={false} tools={props.tools}>
          {props.chips}
          {/* Only sometimes there: left of the count, so the count and the circle keep their place (user, 2026-12-05) */}
          <LookChip files={props.files} repo={props.repo} open={looking} onToggle={() => setLooking(!looking)} />
          <span className="min-w-[64px] text-right text-[12px] text-slate-500">{plural(props.count, "file")}</span>
          {/* Above the files' circles, as the files' line puts its own (`ChangeRow`: padded by 1.5) */}
          <span className="mr-1.5 grid w-4 shrink-0 place-items-center">
            <GroupViewed files={props.files} />
          </span>
        </SignsWithTools>
      </div>
      {fold.open && (
        <div className="pl-[26px]">
          {looking && <Looks files={props.files} repo={props.repo} several={props.several} />}
          {props.children}
        </div>
      )}
    </div>
  );
}

/**
 * "All viewed" for a group (user, 2026-12-05): who looked at all its files at once ticks them in one
 * click. Unlike a file's circle it has a second ring, so it reads as "for all of these"; between none
 * and all it is dashed. A click ticks all, or, when all are ticked, unticks all.
 */
function GroupViewed({ files }: { files: FileWork[] }) {
  const reviewed = useReviewed();
  const shown = files.filter((f) => f.change && f.change.status !== "D");
  if (!shown.length) return null;
  const viewed = shown.filter((f) => reviewed(f.key)).length;
  const all = viewed === shown.length;
  const Icon = all ? CircleCheck : viewed ? CircleDashed : Circle;
  return (
    <button
      type="button"
      aria-pressed={all}
      aria-label={all ? t("All viewed") : t("Mark all as viewed")}
      title={`${t("{viewed} of {files} viewed", { viewed, files: plural(shown.length, "file") })} · ${all ? t("click: none viewed") : t("click: all viewed")}`}
      onClick={(e) => {
        e.stopPropagation();
        setReviewed(shown, !all);
      }}
      className={`grid size-4 place-items-center rounded-full ring-1 ring-current hover:text-slate-100 ${all ? "text-added" : viewed ? "text-changed" : "text-slate-500"}`}
    >
      {/* Close to the ring: a quiet second line, not a target of its own (user, 2026-12-05) */}
      <Icon className="size-3.5" />
    </button>
  );
}

/** The hints of a group: those of its files, and those of a folder (deleted, say) one of its files lies in. */
function useGroupFlags(files: FileWork[], repo: RepoStatus): FlagT[] {
  const result = useUncommitted().looks.get(repo.path);
  const folders = (result?.flags ?? []).filter((f) => f.path.endsWith("/") && files.some((x) => x.inRepo.startsWith(f.path)));
  return [...folders, ...files.flatMap((f) => f.flags)];
}

/** "Look at this" as a chip (E4): how many hints in these files are still open; a click unfolds them. */
function LookChip({ files, repo, open, onToggle }: { files: FileWork[]; repo: RepoStatus; open: boolean; onToggle: () => void }) {
  const isOpen = useFlagOpen();
  const all = useGroupFlags(files, repo).map((flag) => ({ repo: repo.path, flag }));
  if (all.length === 0) return null;
  const left = all.filter((x) => isOpen(x.repo, x.flag)).length;
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      title={left ? t("Look at this: {n} open", { n: left }) : t("Look at this: nothing open")}
      className={`flex h-[18px] items-center gap-1 rounded-full border px-1.5 text-[11px] ${open ? "border-slate-500 bg-raised text-slate-100" : left ? "border-changed/50 text-changed hover:bg-raised" : "border-line text-slate-500 hover:bg-raised"}`}
    >
      <Flag className="size-3" />
      {left || <Check className="size-3" />}
    </button>
  );
}

/** The hints of these files, as the list of "Look at this". */
function Looks({ files, repo, several }: { files: FileWork[]; repo: RepoStatus; several: boolean }) {
  const dirq = useContext(DirqContext);
  const result = useUncommitted().looks.get(repo.path);
  const flags = useGroupFlags(files, repo);
  const found: Found = {
    repo,
    result: { flags, clean: files.filter((f) => f.flags.length === 0).length, noRules: result?.noRules ?? [] },
    truncated: false,
    session: (path) => files.find((f) => f.inRepo === path)?.sessions.at(-1) ?? null,
    look: (flag) => {
      const path = flag.path.replace(/\/$/, "");
      if (dirq && !flag.path.endsWith("/")) void dirq.open(path).catch((e) => console.error(e));
      else revealChange(repo.path ? `${repo.path}/${path}` : path);
    },
  };
  return <LookList found={[found]} several={several} />;
}

let marqInstalled: Promise<boolean> | null = null;
function useMarq(): boolean {
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    marqInstalled ??= hasMarkdownViewer().catch(() => false);
    void marqInstalled.then(setInstalled);
  }, []);
  return installed;
}

/** One session's files since the commit; on hover its report in Marq, Dirq, reference, review. */
function SessionGroup(props: WayProps & { session: string; files: FileWork[]; patch: Patch | null; all: FileDiff[] }) {
  const { session, files, repo, assistant } = props;
  const marks = useSessionMarks();
  const mark = marks.of(session);
  const live = assistant.sessions.find((s) => s.id === session);
  const marq = useMarq();
  const dirq = useDirq();
  const [failed, setFailed] = useState<string | null>(null);
  const turns = useUncommitted().turns.filter((x) => x.session === session && x.repo === repo.path);
  const reports = turns.filter((x) => x.report);
  const title = mark?.title ?? t("Session {id}", { id: shortId(session) });
  const lit = props.lit === session;
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (lit) anchor.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [lit]);

  // The questions and closing words of its turns since the commit, newest first, as one page in Marq
  const report = () => {
    const page = [
      `# ${t("{who}: what it said since the commit", { who: title })}`,
      ...[...reports].reverse().map((x) => [`## ${t("Turn {n}", { n: x.n })} · ${clock(x.at)}`, x.prompt ? `> ${t("You asked:")} ${x.prompt}` : "", x.report ?? ""].filter(Boolean).join("\n\n")),
    ].join("\n\n");
    void showMarkdown(page).then(() => setFailed(null), (e) => setFailed(String(e)));
  };
  const toDirq = () => {
    if (!props.patch) return;
    const part = partOf(props.patch, props.all, new Set(files.map((f) => f.inRepo)));
    const scope: ChangeScope = { repo, range: ["diff", repo.head ? "HEAD" : EMPTY_TREE], label: "", shown: "", worktree: true };
    void openInDirq(part.patch, part.files, { ...worktreeMeta(repo), subject: `${title} · ${repo.name}`, session }, scope).catch((e) => setFailed(String(e)));
  };
  const reference = sessionReference({ id: session, title: mark?.title ?? null, touched: files.map((f) => ({ path: f.path, at: 0 })) }, mark?.short);
  return (
    <Group
      foldKey={`changes.grp.${repo.path}.s.${session}`}
      files={files}
      repo={repo}
      several={props.several}
      anchor={anchor}
      lit={lit}
      sign={mark ? <SessionBadge mark={mark} /> : <span className="size-[18px] rounded-[5px] bg-raised" />}
      name={<span className="text-slate-100">{title}</span>}
      chips={
        <>
          {/* A session's title is often its project's name: say that it is a session, and from where */}
          {mark?.elsewhere && <span className="shrink-0 text-[11px] text-slate-400">{otherLine(mark.elsewhere.name)}</span>}
          {failed && <span className="max-w-48 truncate text-[11px] text-problem" title={failed}>{failed}</span>}
          {live && props.project && <DialogueBadge session={live} words />}
          <HintsDone session={session} />
        </>
      }
      count={files.length}
      tools={
        <HoverTools>
          {marq && reports.length > 0 && <Tool icon={ScrollText} label={t("Report in Marq")} says={t("What you asked and what it said at the end of each turn since the commit")} onClick={report} />}
          {dirq && props.patch && <Tool icon={Columns2} label={t("Its files in Dirq")} onClick={toDirq} />}
          {(marq && reports.length > 0) || (dirq && props.patch) ? <ToolGap /> : null}
          <ReferenceTool text={() => reference} says={t("Names the session and its files, to paste into a chat")} />
          {live && <Tool ai icon={ScanSearch} label={t("Second opinion")} says={t("Let another AI look at this work, only reading")} onClick={() => askReview({ kind: "session", session: live })} />}
        </HoverTools>
      }
    >
      {files.map((f) => (
        <WorkRow key={f.path} file={f} showSessions={f.sessions.filter((id) => id !== session)} {...props} />
      ))}
    </Group>
  );
}

/** `@ai 3 done`: comments this session deleted since the commit, as it was asked to (E6). */
export function HintsDone({ session }: { session: string }) {
  const n = useHintTally().bySession.get(session) ?? 0;
  if (n === 0) return null;
  return (
    <span className="shrink-0 font-mono text-[11px] text-slate-400" title={t("{n} @ai comments it deleted since the commit: done as asked", { n })}>
      {t("@ai {n} done", { n })}
    </span>
  );
}

/** An uncommitted file's row. */
function WorkRow(props: WayProps & { file: FileWork; showSessions?: string[] }) {
  const { file } = props;
  const tally = useHintTally();
  const open = useFlagOpen();
  if (!file.change) return null;
  return (
    <ChangeRow
      repo={file.repo}
      change={file.change}
      diff={file.diff}
      reviewKey={file.key}
      worktree
      flags={file.flags.filter((f) => open(file.repo.path, f))}
      hints={hintCountOf(tally.files, file.path, false)}
      sessions={props.showSessions}
      selected={props.selected === file.path}
      onDone={props.git.refresh}
    />
  );
}

/** "All in Dirq" for the scope around it; nothing without Dirq. */
function DirqAll({ label }: { label: string }) {
  const dirq = useContext(DirqContext);
  if (!dirq) return null;
  return <Tool icon={Columns2} label={label} onClick={() => void dirq.open().catch((e) => console.error(e))} />;
}

/**
 * The commit line (D35): it takes everything, always. Whatever is staged already is said in plain
 * words, as is how much of it nobody viewed.
 */
function CommitBox({ repo, files, onDone, onCommitted }: { repo: RepoStatus; files: FileWork[]; onDone: () => void; onCommitted: () => void }) {
  const reviewed = useReviewed();
  const [message, setMessage] = useState("");
  const { run, running, done } = useGitRun(repo.path, onDone);
  const steps = commitSteps(repo, message);
  const staged = repo.files.filter((f) => f.staged);
  const ready = message.trim().length > 0 && !running;
  const unviewed = files.filter((f) => !reviewed(f.key)).length;
  // The files of the diff: an untracked folder is one entry in the status but many files here
  const count = files.length || repo.files.length;
  return (
    <div className="my-1.5 rounded-lg border border-line bg-panel">
      <form
        className="flex gap-2 p-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (ready && (await run(steps))) {
            setMessage("");
            onCommitted();
          }
        }}
      >
        <input
          autoFocus
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && onCommitted()}
          placeholder={t("Commit message for {repo}", { repo: repo.name })}
          disabled={running}
          className="selectable min-w-0 flex-1 rounded-md border border-line bg-base px-2 py-1 text-slate-200 outline-none placeholder:text-slate-600 focus:border-brand"
        />
        <Tooltip content={<><span>{t("Commits all {files} changed", { files: plural(count, "file") })}</span><Commands steps={steps} /></>}>
          <button type="submit" aria-disabled={!ready} className={MAIN}>
            <Check className="size-3.5" />
            {t("Commit")}
          </button>
        </Tooltip>
      </form>
      {(staged.length > 0 || unviewed > 0) && (
        <p className="px-2.5 pb-1.5 text-[12px] text-slate-400">
          {staged.length > 0 && (
            <span className="text-changed">
              {staged.length === 1
                ? t("{path} is staged already (by you or an AI).", { path: staged[0].path })
                : t("{files} are staged already (by you or an AI).", { files: plural(staged.length, "file") })}{" "}
            </span>
          )}
          {staged.length > 0 && t("The commit takes all {files} all the same.", { files: plural(count, "file") })}
          {staged.length > 0 && unviewed > 0 && " · "}
          {unviewed > 0 && t("{n} not viewed", { n: unviewed })}
        </p>
      )}
      <CommandLine preview={message.trim() && !running ? steps : null} done={done} running={running} />
    </div>
  );
}

/** Committed, not pushed: the commits since the last push, Push in the head with what it takes along. */
function AheadStation(props: WayProps) {
  const { repo, commits } = props;
  const remote = repo.remotes.length > 0;
  const own = commits.filter((c) => c.repo === repo.path);
  // Without an upstream every commit of the branch is new to the remote; at most the latest few here
  const ahead = own.filter((c) => c.commit.unpushed).slice(0, repo.upstream ? undefined : 20);
  const { run, running, done, clear } = useGitRun(repo.path, props.git.refresh);
  if (!remote || !repo.branch || ahead.length === 0 || (repo.upstream && repo.ahead === 0)) return null;
  const steps = pushSteps(repo);
  const added = ahead.reduce((n, c) => n + c.commit.insertions, 0);
  const removed = ahead.reduce((n, c) => n + c.commit.deletions, 0);
  const target = repo.upstream ?? `${remoteOf(repo)}/${repo.branch}`;
  return (
    <section className="deck-band">
      <StationHead
        title={repo.upstream ? t("Committed, not pushed") : t("Not published yet")}
        facts={
          <>
            {plural(repo.upstream ? repo.ahead : ahead.length, "commit")}
            <LineCounts added={added} removed={removed} />
          </>
        }
        action={
          <Tooltip content={<><span>{repo.upstream ? t("Sends your commits to {upstream}, so they are safe on the remote too.", { upstream: target }) : t("Publishes the branch on {remote}, so your commits are safe there too.", { remote: remoteOf(repo) })}</span><Commands steps={steps} /></>}>
            <button type="button" aria-disabled={running} onClick={async () => (clear(), await run(steps))} className={MAIN}>
              <ArrowUp className="size-3.5" />
              {repo.upstream ? t("Push") : t("Publish")}
            </button>
          </Tooltip>
        }
      />
      {(running || done.length > 0) && (
        <div className="my-1 overflow-hidden rounded-md border border-line">
          <CommandLine preview={null} done={done} running={running} />
        </div>
      )}
      {ahead.map((c) => (
        <CommitRow key={c.commit.hash} entry={c} repoCommits={own.map((x) => x.commit)} {...props} />
      ))}
    </section>
  );
}

/** One commit; a click opens it in place, Ctrl+click compares. */
function CommitRow(props: WayProps & { entry: HistoryCommit; repoCommits: Commit[] }) {
  const c = props.entry.commit;
  const { point, repo } = props;
  const open = point.kind === "commit" && point.repo === repo.path && point.hash === c.hash;
  const marked = point.kind === "compare" && point.repo === repo.path && (point.from === c.hash || point.to === c.hash);
  const [editing, setEditing] = useState(false);
  const dirq = useDirq();
  const [dirqFailed, setDirqFailed] = useState<string | null>(null);
  // The row has no patch of its own: read it on the click, so a closed commit can go to Dirq too
  const toDirq = async () => {
    try {
      const patch = await gitCommitDiff(repo.path, c.hash);
      const { scope, meta } = commitScope(repo, c);
      await openInDirq(patch, parsePatch(patch.text), meta, scope);
      setDirqFailed(null);
    } catch (e) {
      setDirqFailed(String(e));
    }
  };
  const select = (e: React.MouseEvent) => (e.ctrlKey ? props.onCompare(repo.path, c.hash) : props.onSelect(open ? { kind: "now" } : { kind: "commit", repo: repo.path, hash: c.hash }));
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={select}
        onKeyDown={(e) => e.key === "Enter" && props.onSelect(open ? { kind: "now" } : { kind: "commit", repo: repo.path, hash: c.hash })}
        title={t("Click: open · Ctrl+click: compare with the point shown")}
        className={`group relative -mx-1.5 flex h-7 cursor-pointer items-center gap-2 rounded-md px-1.5 outline-none hover:bg-raised/40 focus-visible:bg-raised/60 ${open || marked ? "bg-raised/60 shadow-[inset_2px_0_var(--color-brand)]" : ""}`}
      >
        <code
          className={`w-14 shrink-0 font-mono text-[11px] text-slate-500 ${dirq ? "cursor-default" : ""}`}
          title={dirq ? t("Double-click: its changes in Dirq") : undefined}
          // With Dirq the hash is Dirq's alone: its clicks do not open the commit, so a double click does not either
          onClick={dirq ? (e) => e.stopPropagation() : undefined}
          onDoubleClick={dirq ? () => void toDirq() : undefined}
        >
          {c.short}
        </code>
        <span className="min-w-0 truncate text-slate-100">{c.subject}</span>
        <SignsWithTools className="gap-2 text-[11.5px] text-slate-500 tabular-nums" tools={
          <>
          <HoverTools>
            {c.local && (
              <Tool
                icon={Pencil}
                label={t("Change the message")}
                says={t("Not pushed yet, so it can still be changed without rewriting what others have")}
                onClick={() => {
                  setEditing(true);
                  if (!open) props.onSelect({ kind: "commit", repo: repo.path, hash: c.hash });
                }}
              />
            )}
            {dirq && <Tool icon={Columns2} label={t("Its changes in Dirq")} says={dirqFailed ?? t("Old and new side by side")} onClick={() => void toDirq()} />}
            <Tool icon={GitCompareArrows} label={t("Compare")} says={t("With the point shown; without one, this one is shown and the next “Compare” compares with it")} hint={t("Also: Ctrl+click")} onClick={() => props.onCompare(repo.path, c.hash)} />
          </HoverTools>
          </>
        }>
          <SignPlace kind="ai">{c.assistant && <span className="text-ai">{c.assistant}</span>}</SignPlace>
          <SignPlace kind="by">
            <span>{c.byYou ? t("you") : c.author}</span>
          </SignPlace>
          <span className="min-w-[64px] text-right">{clock(c.at)}</span>
        </SignsWithTools>
      </div>
      {open && <CommitDetail {...props} editing={editing} onEditing={setEditing} />}
    </>
  );
}

/** What a commit is as a scope and for Dirq; the same for its row and its opened detail. */
function commitScope(repo: RepoStatus, c: Commit): { scope: ChangeScope; meta: DirqMeta } {
  return {
    scope: { repo, range: ["show", short(c.hash)], label: `Commit ${c.short} "${c.subject}"${inRepo(repo)}`, shown: `${t("Commit")} ${c.short} "${c.subject}"${inRepoShown(repo)}`, worktree: false },
    meta: { subject: c.subject, author: c.author, at: c.at, body: c.body, hash: c.hash, id: `commit ${c.hash}` },
  };
}

/** An opened commit: its message, then its files. */
function CommitDetail(props: WayProps & { entry: HistoryCommit; repoCommits: Commit[]; editing: boolean; onEditing: (on: boolean) => void }) {
  const { repo } = props;
  const c = props.entry.commit;
  const { patch, error } = usePatch(() => gitCommitDiff(repo.path, c.hash), `${repo.path}:${c.hash}`);
  const files = useMemo(() => (patch ? parsePatch(patch.text) : []), [patch]);
  const diffs = useMemo(() => new Map(files.map((f) => [f.path, f])), [files]);
  const { scope, meta } = commitScope(repo, c);
  return (
    <ScopeProvider scope={scope} patch={patch} files={files} meta={meta}>
      <Opened>
        {props.editing ? (
          <MessageEditor commit={c} repo={repo} commits={props.repoCommits} onCancel={() => props.onEditing(false)} onDone={props.git.refresh} onSaved={() => props.onEditing(false)} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-400">
              <span>{c.byYou ? t("you") : c.author}</span>
              {c.assistant && <span className="text-ai">{t("with {tool}", { tool: c.assistant })}</span>}
              <span>{new Date(c.at * 1000).toLocaleString(LOCALE)}</span>
              {c.unpushed && <span className="text-changed">{t("not pushed yet")}</span>}
              <span className="ml-auto flex items-center gap-1.5">
                <DirqButton />
                {c.local && (
                  <LineButton onClick={() => props.onEditing(true)}>
                    <Pencil className="size-3" />
                    {t("Change the message")}
                  </LineButton>
                )}
              </span>
            </div>
            {c.body && <p className="selectable mt-1 whitespace-pre-line text-slate-300">{c.body}</p>}
          </>
        )}
        <AlignedSigns className="mt-1.5">
          {error && <p className="selectable text-problem">{error}</p>}
          {patch?.changes.map((ch) => <ChangeRow key={ch.path} repo={repo} change={ch} diff={diffs.get(ch.path)} selected={props.selected === (repo.path ? `${repo.path}/${ch.path}` : ch.path)} />)}
        </AlignedSigns>
      </Opened>
    </ScopeProvider>
  );
}

/** An opened point below its row: indented, a quiet line on its left. */
function Opened({ children }: { children: ReactNode }) {
  return <div className="mt-0.5 mb-2.5 ml-1 border-l-2 border-line py-1 pl-3">{children}</div>;
}

/** Opens the scope around it in Dirq, side by side; only offered when Dirq is installed. */
export function DirqButton() {
  const dirq = useContext(DirqContext);
  const [failed, setFailed] = useState<string | null>(null);
  if (!dirq) return null;
  return (
    <LineButton title={failed ?? t("Open in Dirq, old and new side by side")} onClick={() => void dirq.open().then(() => setFailed(null), (e) => setFailed(String(e)))}>
      <Columns2 className="size-3" />
      Dirq
    </LineButton>
  );
}

/** The remote, with fetch and pull on hover, and below it the earlier states. */
function RemoteStation(props: WayProps) {
  const { repo, snapshots, commits } = props;
  const remote = repo.remotes.length > 0;
  const { run, running, done, clear } = useGitRun(repo.path, props.git.refresh);
  const fold = useFold(`changes.older.${repo.path}`, false);
  const shots = snapshots.filter((s) => s.repo === repo.path);
  const own = commits.filter((c) => c.repo === repo.path);
  // Pull only when it can do something (user, 2026-11-21): new commits there and none of your own unpushed
  const canPull = !!repo.upstream && repo.behind > 0 && repo.ahead === 0;
  const name = repo.upstream ?? (remote ? remoteOf(repo) : null);
  return (
    <section className="deck-band">
      <StationHead
        title={
          name ? (
            <code className="rounded border border-slate-600 px-1.5 font-mono text-[11px] font-normal text-slate-300">{name}</code>
          ) : (
            <span className="font-medium text-slate-400">{t("No remote")}</span>
          )
        }
        facts={
          !remote ? (
            t("everything stays on this machine")
          ) : !repo.upstream ? (
            t("the branch is not there yet")
          ) : repo.behind > 0 ? (
            <span className="flex items-center gap-1 text-changed">
              <ArrowDown className="size-3" />
              {t("{commits} new there", { commits: plural(repo.behind, "commit") })}
            </span>
          ) : (
            t("up to date as of the last fetch")
          )
        }
        tools={
          remote ? (
            <>
              <Tool icon={RefreshCw} label={t("Fetch")} says={t("Asks the remote what is new there; changes nothing here")} disabled={running} onClick={async () => (clear(), await run(fetchSteps()))} />
              <Tool icon={ArrowDown} label={t("Pull")} says={canPull ? t("Takes the new commits from {upstream}", { upstream: repo.upstream ?? "" }) : t("Only when there is something new there and nothing of yours unpushed")} disabled={!canPull || running} onClick={async () => (clear(), await run(pullSteps()))} />
            </>
          ) : undefined
        }
      />
      {(running || done.length > 0) && (
        <div className="my-1 overflow-hidden rounded-md border border-line">
          <CommandLine preview={null} done={done} running={running} />
        </div>
      )}
      <button type="button" aria-expanded={fold.open} onClick={fold.toggle} className="-mx-1.5 flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-[12.5px] text-slate-400 hover:bg-raised/40 hover:text-slate-200">
        {fold.open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        {shots.length ? t("Earlier states: commits and {snapshots}", { snapshots: plural(shots.length, "snapshot") }) : t("Earlier commits")}
      </button>
      {fold.open && <Earlier {...props} own={own} shots={shots} />}
    </section>
  );
}

type Item = { kind: "commit"; entry: HistoryCommit; at: number } | { kind: "snapshot"; snapshot: Snapshot; at: number };
type Row = { kind: "item"; item: Item } | { kind: "fold"; run: Snapshot[] } | { kind: "day"; day: string };
type EarlierKind = "commits" | "all" | "snapshots";

const EARLIER_KEY = "codedeck.changes.earlierKind";
function readEarlierKind(): EarlierKind {
  const saved = localStorage.getItem(EARLIER_KEY);
  return saved === "all" || saved === "snapshots" ? saved : "commits";
}

/** Runs of snapshots from this many on fold into one row until it is opened. */
const FOLD_FROM = 2;
/** Rows shown before "Show more". */
const EARLIER_SHOWN = 40;

/** The earlier states: commits already on the remote and the snapshots, newest first, by day. */
function Earlier(props: WayProps & { own: HistoryCommit[]; shots: Snapshot[] }) {
  const { repo, sessionFilter, point } = props;
  const marks = useSessionMarks();
  const [kind, setKindState] = useState<EarlierKind>(readEarlierKind);
  const [unfolded, setUnfolded] = useState<Set<string>>(new Set());
  const [limit, setLimit] = useState(EARLIER_SHOWN);
  const setKind = (next: EarlierKind) => {
    setKindState(next);
    localStorage.setItem(EARLIER_KEY, next);
  };
  const remote = repo.remotes.length > 0;
  const sessions = [...new Set(props.shots.map((s) => s.session).filter((s): s is string => !!s))];
  const shots = sessionFilter ? props.shots.filter((s) => s.session === sessionFilter || s.back) : props.shots;
  // With a remote, the commits not pushed stand at their station above
  const commits = props.own.filter((c) => !remote || !c.commit.unpushed || !repo.branch);
  // If a snapshot is currently opened/compared or filtered by session, ensure snapshots are shown
  const effectiveKind: EarlierKind =
    props.shots.length === 0
      ? "commits"
      : sessionFilter || (point.kind === "snapshot" && point.repo === repo.path)
        ? kind === "commits"
          ? "all"
          : kind
        : kind;
  const items: Item[] = [
    ...(effectiveKind !== "snapshots" ? commits.map((entry) => ({ kind: "commit" as const, entry, at: entry.commit.at })) : []),
    ...(effectiveKind !== "commits" ? shots.map((snapshot) => ({ kind: "snapshot" as const, snapshot, at: snapshot.at })) : []),
  ].sort((a, b) => b.at - a.at);
  const picked = (s: Snapshot) => (point.kind === "snapshot" && point.hash === s.hash) || (point.kind === "compare" && (point.from === s.hash || point.to === s.hash));

  const rows: Row[] = [];
  let lastDay = "";
  for (let i = 0; i < items.length; ) {
    const day = dayLabel(items[i].at);
    if (day !== lastDay) {
      rows.push({ kind: "day", day });
      lastDay = day;
    }
    let end = i;
    while (end < items.length && items[end].kind === "snapshot" && dayLabel(items[end].at) === day) end++;
    const run = items.slice(i, end).map((x) => (x as { snapshot: Snapshot }).snapshot);
    if (run.length >= FOLD_FROM && !unfolded.has(run[0].hash) && !run.some(picked)) {
      rows.push({ kind: "fold", run });
      i = end;
    } else {
      rows.push({ kind: "item", item: items[i] });
      i++;
    }
  }
  const shown = rows.slice(0, limit);
  const segBtn = (on: boolean) =>
    `h-6 rounded-md px-2 text-[11.5px] transition-colors ${on ? "bg-raised font-medium text-slate-100" : "text-slate-400 hover:text-slate-100"}`;
  const shortTitle = (id: string) => {
    const raw = marks.of(id)?.title ?? shortId(id);
    return raw.length > 42 ? `${raw.slice(0, 41)}…` : raw;
  };
  return (
    <div className="pb-1">
      {props.shots.length > 0 && (
        <div className="mt-1 mb-2 flex flex-wrap items-center gap-2 py-1">
          <div className="flex items-center gap-0.5 rounded-lg border border-line bg-panel p-0.5" role="group" aria-label={t("Filter")}>
            <button type="button" className={segBtn(effectiveKind === "commits")} onClick={() => { props.onSessionFilter(null); setKind("commits"); }}>
              {t("Commits")} ({commits.length})
            </button>
            <button type="button" className={segBtn(effectiveKind === "all")} onClick={() => setKind("all")}>
              {t("All")}
            </button>
            <button type="button" className={segBtn(effectiveKind === "snapshots")} onClick={() => setKind("snapshots")}>
              {t("Snapshots")} ({props.shots.length})
            </button>
          </div>
          {effectiveKind !== "commits" && sessions.length > 1 && (
            <select
              value={sessionFilter ?? ""}
              onChange={(e) => props.onSessionFilter(e.target.value || null)}
              aria-label={t("Snapshots of")}
              className="h-7 max-w-[300px] rounded-md border border-line bg-base px-2 text-[12px] text-slate-200 outline-none focus:border-ai"
            >
              <option value="">{t("all sessions")}</option>
              {sessions.map((s) => {
                const count = props.shots.filter((x) => x.session === s).length;
                return (
                  <option key={s} value={s}>
                    {shortTitle(s)} ({count})
                  </option>
                );
              })}
            </select>
          )}
        </div>
      )}
      {rows.length === 0 && (
        <p className="py-2 text-[12px] text-slate-500">
          {effectiveKind === "snapshots" ? t("No snapshots yet.") : t("No commits yet.")}
        </p>
      )}
      {shown.map((row, i) =>
        row.kind === "day" ? (
          <div key={`d${i}`} className="mt-2.5 mb-1 flex items-center gap-2 text-[10.5px] font-semibold tracking-wider text-slate-500 uppercase">
            <span>{row.day}</span>
            <span className="h-px flex-1 bg-line/70" />
          </div>
        ) : row.kind === "fold" ? (
          <button
            key={`f${row.run[0].hash}`}
            type="button"
            onClick={() => setUnfolded(new Set(unfolded).add(row.run[0].hash))}
            className="-mx-1.5 flex h-7 w-full items-center gap-2 rounded-md px-1.5 text-left hover:bg-raised/40"
            title={t("{n} snapshots in a row, folded so the list stays short. A click shows them one by one.", { n: row.run.length })}
          >
            <span className="flex w-14 shrink-0 items-center gap-1 text-[11px] text-slate-500">
              <Layers className="size-3.5" />
              {row.run.length}
            </span>
            <span className="flex min-w-0 items-center gap-1.5 truncate text-[12px] text-slate-400">
              <span className="italic">{plural(row.run.length, "snapshot")}</span>
              {[...new Set(row.run.map((s) => s.session).filter((s): s is string => !!s))].slice(0, 3).map((id) => {
                const m = marks.of(id);
                return m ? <SessionBadge key={id} mark={m} /> : null;
              })}
            </span>
            <span className="ml-auto min-w-[64px] shrink-0 text-right text-[11.5px] whitespace-nowrap text-slate-500 tabular-nums">
              {clock(row.run[row.run.length - 1].at)}–{clock(row.run[0].at)}
            </span>
          </button>
        ) : row.item.kind === "commit" ? (
          <CommitRow key={row.item.entry.commit.hash} entry={row.item.entry} repoCommits={props.own.map((x) => x.commit)} {...props} />
        ) : (
          <SnapshotRow key={row.item.snapshot.hash} snapshot={row.item.snapshot} {...props} />
        ),
      )}
      {rows.length > limit && (
        <button type="button" className="action-text mt-1 text-[12px] text-slate-400" onClick={() => setLimit(limit + EARLIER_SHOWN)}>
          {t("Show more")}
        </button>
      )}
    </div>
  );
}

/** One snapshot; a click opens it in place (what changed since, going back), Ctrl+click compares. */
function SnapshotRow(props: WayProps & { snapshot: Snapshot }) {
  const { snapshot: s, repo, point } = props;
  const mark = useSessionMarks().of(s.session);
  const open = point.kind === "snapshot" && point.repo === repo.path && point.hash === s.hash;
  const marked = point.kind === "compare" && point.repo === repo.path && (point.from === s.hash || point.to === s.hash);
  const [asking, setAsking] = useState(false);
  const Icon = s.back ? Undo2 : s.turnFrom ? Flag : Anchor;
  const select = (e: React.MouseEvent) => (e.ctrlKey ? props.onCompare(repo.path, s.hash) : props.onSelect(open ? { kind: "now" } : { kind: "snapshot", repo: repo.path, hash: s.hash }));
  return (
    <>
      <div
        role="button"
        tabIndex={0}
        aria-expanded={open}
        onClick={select}
        title={t("Click: open · Ctrl+click: compare with the point shown")}
        className={`group relative -mx-1.5 flex h-7 cursor-pointer items-center gap-2 rounded-md px-1.5 outline-none hover:bg-raised/40 ${open || marked ? "bg-raised/60 shadow-[inset_2px_0_var(--color-brand)]" : ""}`}
      >
        <span className="flex w-14 shrink-0 items-center">
          <Icon className={`size-3.5 ${s.back ? "text-slate-500" : "text-changed"}`} style={!s.back && mark ? { color: mark.color } : undefined} />
        </span>
        <span className="min-w-0 truncate text-slate-400 italic">{snapshotLabel(s.label)}</span>
        <SignsWithTools className="gap-2 text-[11.5px] text-slate-500 tabular-nums" tools={
          <>
          <HoverTools>
            <Tool icon={GitCompareArrows} label={t("Compare")} says={t("With the point shown; without one, this one is shown and the next “Compare” compares with it")} hint={t("Also: Ctrl+click")} onClick={() => props.onCompare(repo.path, s.hash)} />
            {/* Overwrites the files: marked like the trash, last behind a gap (user, 2026-12-09) */}
            <ToolGap />
            <Tool
              icon={Undo2}
              danger
              label={t("Go back to here…")}
              says={t("Puts the files back as they were at this point; asks first")}
              onClick={() => {
                setAsking(true);
                if (!open) props.onSelect({ kind: "snapshot", repo: repo.path, hash: s.hash });
              }}
            />
          </HoverTools>
          </>
        }>
          {mark && <SessionBadge mark={mark} />}
          <span className="min-w-[64px] text-right">{clock(s.at)}</span>
        </SignsWithTools>
      </div>
      {open && <SnapshotDetail {...props} asking={asking} onAsking={setAsking} />}
    </>
  );
}

/**
 * An opened snapshot: what changed since, and going back to it. Going back keeps the present as a
 * snapshot first, so it can be undone the same way.
 */
function SnapshotDetail(props: WayProps & { snapshot: Snapshot; asking: boolean; onAsking: (on: boolean) => void }) {
  const { snapshot: s, repo } = props;
  const mark = useSessionMarks().of(s.session);
  // What changed since depends on the disk: read again when it changes
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const stop = onFsChanged(() => {
      clearTimeout(timer);
      timer = setTimeout(() => setTick((x) => x + 1), 400);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);
  const { patch, error } = usePatch(() => gitSnapshotDiff(repo.path, s.hash), `${repo.path}:${s.hash}:${tick}`);
  const files = useMemo(() => (patch ? parsePatch(patch.text) : []), [patch]);
  const diffs = useMemo(() => new Map(files.map((f) => [f.path, f])), [files]);
  const [running, setRunning] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const changed = patch?.changes.length ?? 0;
  const scope: ChangeScope = { repo, range: ["diff", short(s.hash)], label: `Changes since the snapshot "${s.label}"${inRepo(repo)}`, shown: `${t("Changes since the snapshot \"{name}\"", { name: snapshotLabel(s.label) })}${inRepoShown(repo)}`, worktree: true };
  const meta: DirqMeta = { subject: `${t("Changes since the snapshot \"{name}\"", { name: snapshotLabel(s.label) })} · ${repo.name}`, author: mark?.title ?? undefined, at: s.at, hash: s.hash, session: s.session };
  const goBack = async () => {
    setRunning(true);
    setFailed(null);
    try {
      await gitRestoreSnapshot(repo.path, s.hash);
      props.onAsking(false);
      props.onRestored();
      props.onShowNow();
    } catch (e) {
      setFailed(String(e));
    } finally {
      setRunning(false);
    }
  };
  return (
    <ScopeProvider scope={scope} patch={patch} files={files} meta={meta}>
      <Opened>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-400">
          <span>{new Date(s.at * 1000).toLocaleString(LOCALE)}</span>
          {mark && <span className="text-slate-300">{mark.title ?? t("Session {id}", { id: shortId(s.session ?? "") })}</span>}
          {s.tool && <code className="font-mono text-[11px] text-slate-500">{s.tool}</code>}
          <span className="ml-auto flex items-center gap-1.5">
            <DirqButton />
            {!props.asking && changed > 0 && (
              <LineButton danger onClick={() => props.onAsking(true)}>
                <Undo2 className="size-3" />
                {t("Go back to here…")}
              </LineButton>
            )}
          </span>
        </div>
        <p className="mt-1 text-[12px] text-slate-400">
          {changed === 0
            ? t("Nothing changed since this snapshot.")
            : s.back
              ? t("{files} changed since this snapshot.", { files: plural(changed, "file") })
              : s.turnFrom
                ? t("{files} changed since this snapshot was taken, when the turn was over.", { files: plural(changed, "file") })
                : t("{files} changed since this snapshot was taken, before the assistant wrote.", { files: plural(changed, "file") })}
        </p>
        {props.asking && (
          <div className="my-1.5 flex items-center gap-3 rounded-md border border-line bg-panel px-3 py-2 text-[12px]">
            <p className="flex-1 text-slate-300">
              {t("Puts {files} back as they were in {repo}; files that are new since then are deleted. What is there now is kept as a snapshot first, so you can come back to it.", { files: plural(changed, "file"), repo: repo.name })}
            </p>
            <button type="button" onClick={() => props.onAsking(false)} className="rounded-md border border-line px-2.5 py-1 text-slate-300 hover:bg-raised">
              {t("Cancel")}
            </button>
            <button type="button" aria-disabled={running} onClick={goBack} className={MAIN}>
              <Undo2 className="size-3.5" />
              {running ? t("Going back…") : t("Go back")}
            </button>
          </div>
        )}
        {failed && <p className="selectable text-problem">{failed}</p>}
        {error && <p className="selectable text-problem">{error}</p>}
        <AlignedSigns className="mt-1">{patch?.changes.map((ch) => <ChangeRow key={ch.path} repo={repo} change={ch} diff={diffs.get(ch.path)} />)}</AlignedSigns>
      </Opened>
    </ScopeProvider>
  );
}

/**
 * The whole message (trailers included, so a co-author stays) in a text field, with the git
 * commands that will change it shown below as one types.
 */
function MessageEditor(props: { commit: Commit; repo: RepoStatus; commits: Commit[]; onCancel: () => void; onDone: () => void; onSaved: () => void }) {
  const [text, setText] = useState(props.commit.message);
  const { run, running, done } = useGitRun(props.repo.path, props.onDone);
  const steps = rewordSteps(props.commits, props.repo.head, props.commit.hash, text);
  const refused = typeof steps === "string" ? steps : null;
  const unchanged = text.trim() === props.commit.message.trim();
  const ready = !refused && !unchanged && !running;
  const newer = props.commits.findIndex((c) => c.hash === props.commit.hash);
  const save = async () => {
    if (ready && (await run(steps as Steps))) props.onSaved();
  };
  return (
    <div className="rounded-lg border border-line bg-panel">
      <textarea
        autoFocus
        spellCheck={false}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") props.onCancel();
          if (e.key === "Enter" && e.ctrlKey) {
            e.preventDefault();
            void save();
          }
        }}
        rows={Math.min(14, Math.max(3, text.split("\n").length + 1))}
        disabled={running}
        className="selectable block w-full resize-y rounded-t-lg bg-base px-3 py-2 font-mono text-[12px] leading-[18px] text-slate-100 outline-none"
      />
      <div className="flex items-center gap-2 border-t border-line px-2 py-1.5 text-[12px]">
        <span className={refused ? "text-problem" : "text-slate-500"}>
          {(refused && known(refused)) ??
            (props.repo.head === props.commit.hash
              ? t("The newest commit is amended; staged changes stay out of it")
              : t("{commits} after it get new hashes too; your uncommitted changes are put aside and back", { commits: plural(newer, "commit") }))}
        </span>
        <button type="button" onClick={props.onCancel} className="ml-auto rounded-md border border-line px-2 py-0.5 text-slate-300 hover:bg-raised">
          {t("Cancel")}
        </button>
        <button type="button" aria-disabled={!ready} onClick={save} title={t("Ctrl+Enter")} className={MAIN}>
          <Check className="size-3.5" />
          {t("Change message")}
        </button>
      </div>
      <CommandLine preview={!refused && !running && done.length === 0 ? (steps as Steps) : null} done={done} running={running} />
    </div>
  );
}

