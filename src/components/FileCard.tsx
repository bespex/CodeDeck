// The file card ("Steckbrief", docs/ENTSCHLACKEN.md 3) under the tree, always there: what is with the
// chosen file (state since the commit, viewed, what "Look at this" found, @ai comments, its history
// with a way back before a turn) and what one does with it. Without a choice (or after Esc) an
// overview of the tree. Actions hang at the information they act on; the row of tools is the same as
// on a file row; at most two labelled buttons, everything else in ⋯.

import { useOpinions } from "../opinions";
import { OpinionLines } from "./OpinionMark";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, Columns2, FileDiff as FileDiffIcon, Pin, Quote, Undo2, X } from "lucide-react";
import { fileImage, gitFileLog, gitRestoreFile, type Change, type Commit, type RepoStatus } from "../backend";
import type { GitView } from "../git";
import { useUncommitted, worktreeScope, type FileWork } from "../uncommitted";
import { useFileFacts, FileTools, FlagMark, SessionSigns, ViewedCircle } from "./FileLine";
import { useSessionMarks } from "../assistant";
import { SessionBadge } from "./SessionBadge";
import { openHintsOf, useHintFiles, useHintTally } from "../markers";
import { useFlagOpen } from "./views/LookCard";
import { textOf } from "../flags";
import { LineCounts, useDirq } from "./views/DiffParts";
import { openInDirq, worktreeMeta } from "../dirq";
import { toggleReviewed, useReviewed } from "../reviewed";
import { commentsReference } from "../reference";
import { showTurn, turnChanges, type Turn } from "../turns";
import { openView } from "../view";
import { LOCALE } from "../i18n";
import type { GitState } from "../backend";
import { useCopy } from "./GitLog";
import { plural, t } from "../i18n";

/** The card's height as dragged, in pixels, for this machine; `null`: the default share of the column. */
const HEIGHT_KEY = "codedeck.fileCardHeight";
const CARD_MIN = 120;
const storedHeight = () => Number(localStorage.getItem(HEIGHT_KEY)) || null;

/**
 * The height of the card's section, the same whatever it shows: grown with its content it covered the
 * row just clicked, and the second click of a double click missed (user, 2026-12-06).
 */
function useCardHeight() {
  const [height, setHeight] = useState(storedHeight);
  const drag = useRef<{ y: number; height: number } | null>(null);
  const set = (next: number | null) => {
    // Kept within the column as it is now, so the line never has to be dragged back from far outside
    const column = section.current?.parentElement?.clientHeight ?? Infinity;
    const value = next === null ? null : Math.round(Math.max(CARD_MIN, Math.min(column * 0.7, next)));
    setHeight(value);
    if (value === null) localStorage.removeItem(HEIGHT_KEY);
    else localStorage.setItem(HEIGHT_KEY, String(value));
  };
  const section = useRef<HTMLElement>(null);
  const drawn = () => section.current?.offsetHeight ?? 0;
  const grip = (
    <button
      type="button"
      aria-label={t("Resize the file card")}
      title={t("Drag to resize · double click: default height")}
      className="absolute inset-x-0 -top-[4px] z-20 h-[7px] cursor-row-resize touch-none bg-clip-content py-[2px] outline-none hover:bg-ai/60 focus-visible:bg-ai/60"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = { y: e.clientY, height: drawn() };
      }}
      onPointerMove={(e) => drag.current && set(drag.current.height + drag.current.y - e.clientY)}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onDoubleClick={() => set(null)}
      onKeyDown={(e) => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        set(drawn() + (e.shiftKey ? 64 : 16) * (e.key === "ArrowUp" ? 1 : -1));
      }}
    />
  );
  // A stored height gives way in a lower window
  return { section, grip, style: { height: height === null ? "35%" : `min(${height}px, 70%)` } };
}

/** What the card shows of a file: its facts, or its picture. Kept while CodeDeck runs (user, 2026-12-03). */
let preferred: "card" | "preview" = "card";

/** The state in one word, as the card's head says it. */
const STATE_WORD: Record<GitState, string> = { M: "changed", A: "new", "?": "new", D: "deleted", R: "renamed", U: "conflict" };

const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i;

const LANGUAGES: Record<string, string> = {
  rs: "Rust", ts: "TypeScript", tsx: "TypeScript (TSX)", js: "JavaScript", jsx: "JavaScript (JSX)", mjs: "JavaScript",
  py: "Python", go: "Go", java: "Java", kt: "Kotlin", rb: "Ruby", sh: "Shell", md: "Markdown", json: "JSON",
  toml: "TOML", yml: "YAML", yaml: "YAML", html: "HTML", css: "CSS", svg: "SVG", png: "PNG", jpg: "JPEG", jpeg: "JPEG",
};

/** The repository a project-relative path lies in, and the path within it (as git names it). */
export function repoOf(repos: RepoStatus[], path: string): { repo: RepoStatus; inRepo: string } | null {
  const inner = repos.filter((r) => r.path && (path === r.path || path.startsWith(`${r.path}/`))).sort((a, b) => b.path.length - a.path.length)[0];
  if (inner) return { repo: inner, inRepo: path.slice(inner.path.length + 1) };
  const root = repos.find((r) => !r.path);
  if (!root) return null;
  return { repo: root, inRepo: root.outer && root.prefix ? `${root.prefix}/${path}` : path };
}

interface Props {
  /** The chosen file, project-relative */
  path: string | null;
  git: GitView;
  projectName: string;
  pinned: string[];
  onPin: (path: string, on: boolean) => void;
  /** The menu of the right mouse button for this file */
  onMore: (e: React.MouseEvent, path: string) => void;
  onClear: () => void;
}

export function FileCard(props: Props) {
  const [tab, setTab] = useState(preferred);
  const choose = (next: "card" | "preview") => {
    preferred = next;
    setTab(next);
  };
  const size = useCardHeight();
  const path = props.path;
  const image = !!path && IMAGE.test(path);
  const showing = image && tab === "preview" ? "preview" : "card";
  return (
    <section ref={size.section} data-tour="file-card" style={size.style} className="relative flex min-h-0 shrink-0 flex-col border-t border-line bg-panel">
      {size.grip}
      <div className="flex h-8 shrink-0 items-center gap-1 px-2 text-[12px]">
        <TabButton on={showing === "card"} onClick={() => choose("card")}>
          {path ? t("File card") : t("Overview")}
        </TabButton>
        {path && (
          <TabButton on={showing === "preview"} disabled={!image} title={image ? undefined : t("No preview for this kind of file")} onClick={() => choose("preview")}>
            {t("Preview")}
          </TabButton>
        )}
        {path && (
          <button type="button" aria-label={t("Clear the choice (Esc)")} title={t("Clear the choice (Esc)")} onClick={props.onClear} className="ml-auto rounded p-1 text-slate-500 hover:bg-raised hover:text-slate-200">
            <X className="size-3.5" />
          </button>
        )}
      </div>
      <div className="min-h-0 overflow-y-auto px-3 pb-3">
        {!path ? <Overview git={props.git} name={props.projectName} pinned={props.pinned.length} /> : showing === "preview" ? <Preview path={path} /> : <Card {...props} path={path} />}
      </div>
    </section>
  );
}

function TabButton({ on, disabled, title, onClick, children }: { on: boolean; disabled?: boolean; title?: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={disabled}
      title={title}
      onClick={onClick}
      className={`rounded px-1.5 py-0.5 ${on ? "font-semibold text-slate-100" : "text-slate-500 hover:text-slate-200"} disabled:opacity-40 disabled:hover:text-slate-500`}
    >
      {children}
    </button>
  );
}

/** A line of facts: the label in a column on the left, so each line reads as a sentence. */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="pt-px text-slate-500">{label}</dt>
      <dd className="min-w-0 text-slate-300">{children}</dd>
    </>
  );
}

function Card({ path, git, pinned, onPin, onMore }: Props & { path: string }) {
  const opinions = useOpinions();
  const facts = useFileFacts(path, false);
  const work = facts.work;
  const where = repoOf(git.repos, path);
  const state = git.stateOf(path);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1).toLowerCase() : "";
  const isPinned = pinned.includes(path);
  const [copied, copy] = useCopy();
  const dirq = useDirq();
  const uncommitted = useUncommitted();
  const reviewed = useReviewed();
  const changed = !!work && state !== "D";
  const showDiff = () => {
    if (!work) return;
    const repoWork = uncommitted.repos.get(work.repo.path);
    if (dirq && repoWork?.patch) {
      void openInDirq(repoWork.patch, repoWork.files, worktreeMeta(work.repo), worktreeScope(work.repo), work.inRepo)
        // Opening one file in Dirq is a deliberate look at it: it counts as viewed (user, 2026-11-29)
        .then(() => !reviewed(work.key) && toggleReviewed(work.key, work.slot))
        .catch((e) => console.error(e));
    } else openView("changes");
  };
  const added = work?.change?.added ?? null;
  const removed = work?.change?.removed ?? null;
  return (
    <div className="flex flex-col gap-2 pt-1">
      <div className="flex items-center gap-2">
        <span className="truncate text-[14px] font-semibold text-slate-100">{name}</span>
        {state && <span className={`shrink-0 text-[12px] ${state === "D" || state === "U" ? "text-problem" : state === "M" || state === "R" ? "text-changed" : "text-added"}`}>{t(STATE_WORD[state])}</span>}
        <button
          type="button"
          aria-pressed={isPinned}
          title={isPinned ? t("Pinned · click: unpin") : t("Pin it on top of the tree")}
          onClick={() => onPin(path, !isPinned)}
          className={`ml-auto rounded p-1 hover:bg-raised ${isPinned ? "text-brand-soft" : "text-slate-500 hover:text-slate-200"}`}
        >
          <Pin className="size-3.5" fill={isPinned ? "currentColor" : "none"} />
        </button>
      </div>
      <div className="-mt-1.5 truncate font-mono text-[11px] text-slate-500" title={path}>
        {path}
        {LANGUAGES[ext] ? ` · ${LANGUAGES[ext]}` : ""}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {state !== "D" && <FileTools lean path={path} isDir={false} open onMore={(e) => onMore(e, path)} />}
        <span className="ml-auto flex items-center gap-1.5">
          {changed && (
            <CardButton icon={dirq ? Columns2 : FileDiffIcon} onClick={showDiff}>
              {dirq ? t("Diff in Dirq") : t("Show the change")}
            </CardButton>
          )}
          <CardButton icon={copied ? Check : Quote} onClick={() => copy(commentsReference(path, false, openHintsOf(path, false)))}>
            {copied ? t("Copied") : facts.hints > 0 ? t("Reference with comments") : t("Reference")}
          </CardButton>
        </span>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        {work ? (
          <Fact label={t("Since the commit")}>
            <span className="flex flex-wrap items-center gap-1.5">
              <LineCounts added={added} removed={removed} />
              {facts.sessions.length > 0 ? <SessionNames sessions={facts.sessions} /> : <span className="text-slate-500">{t("no session known")}</span>}
            </span>
          </Fact>
        ) : (
          <Fact label={t("State")}>{t("unchanged since the last commit")}</Fact>
        )}
        {work && state !== "D" && (
          <Fact label={t("Viewed")}>
            <span className="flex items-center gap-1.5">
              <ViewedCircle work={work} />
              {reviewed(work.key) ? t("yes, this version") : t("not yet")}
            </span>
          </Fact>
        )}
        {facts.flags.length > 0 && (
          <Fact label={t("Look at this")}>
            <span className="flex flex-col">
              {facts.flags.map((f, i) => (
                <button key={i} type="button" onClick={showDiff} className="action-text flex items-center gap-1 text-left text-changed" title={t(textOf(f).why)}>
                  <FlagMark flags={[f]} />
                  {t(textOf(f).reason)}
                  {f.line ? `, ${t("line {n}", { n: f.line })}` : ""}
                </button>
              ))}
            </span>
          </Fact>
        )}
        {opinions.of(path).length > 0 && (
          <Fact label={t("Second opinion")}>
            <OpinionLines path={path} />
          </Fact>
        )}
        {facts.hintCount.total > 0 && (
          <Fact label="@ai">
            {[facts.hints > 0 && plural(facts.hints, "open @ai comment"), facts.hintCount.total > facts.hints && t("{n} done since the commit", { n: facts.hintCount.total - facts.hints })].filter(Boolean).join(" · ")}
          </Fact>
        )}
        {where && <History path={path} work={work} repo={where.repo} inRepo={where.inRepo} onRestored={git.refresh} />}
      </dl>
    </div>
  );
}

function CardButton({ icon: Icon, onClick, children }: { icon: typeof Quote; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-[12px] text-slate-200 hover:bg-raised">
      <Icon className="size-3.5 text-slate-400" />
      {children}
    </button>
  );
}

function SessionNames({ sessions }: { sessions: string[] }) {
  const marks = useSessionMarks();
  return (
    <>
      {sessions.map((id) => {
        const m = marks.of(id);
        return m ? (
          <span key={id} className="flex min-w-0 items-center gap-1">
            <SessionBadge mark={m} />
            <span className="truncate">{m.title ?? ""}</span>
          </span>
        ) : null;
      })}
    </>
  );
}

/** Turns shown in a file's history before "+ n earlier turns". */
const TURNS_SHOWN = 5;

const clock = (unix: number) => {
  const d = new Date(unix * 1000);
  const time = d.toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString(LOCALE, { day: "numeric", month: "short" })} ${time}`;
};

/**
 * The file's history, newest first: the turns since the commit that changed it (hover: its diff, or
 * the file as it was before that turn), then the last commits that changed it.
 */
function History({ path, work, repo, inRepo, onRestored }: { path: string; work: FileWork | undefined; repo: RepoStatus; inRepo: string; onRestored: () => void }) {
  const { turns } = useUncommitted();
  const [rows, setRows] = useState<{ turn: Turn; change: Change | null }[]>([]);
  const [commits, setCommits] = useState<Commit[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const mine = turns.filter((x) => x.repo === repo.path);
  const turnsKey = mine.map((x) => `${x.key}:${x.to}`).join();
  useEffect(() => {
    let alive = true;
    void Promise.all(
      mine.map(async (turn) => {
        // A running turn: the files its session wrote say whether it changed this one
        if (!turn.to) return { turn, change: null, in: !!work?.sessions.includes(turn.session ?? "") };
        const changes = await turnChanges(turn.repo, turn.from, turn.to);
        const change = changes.find((c) => c.path === inRepo) ?? null;
        return { turn, change, in: change !== null };
      }),
    ).then((all) => alive && setRows(all.filter((r) => r.in).reverse()));
    return () => {
      alive = false;
    };
    // `turnsKey` stands for `mine`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnsKey, inRepo, work?.sessions.join()]);
  useEffect(() => {
    let alive = true;
    gitFileLog(repo.path, inRepo)
      .then((list) => alive && setCommits(list.slice(0, 3)))
      .catch(() => alive && setCommits([]));
    return () => {
      alive = false;
    };
  }, [repo.path, repo.head, inRepo]);
  if (rows.length === 0 && commits.length === 0) return null;
  // The latest turns; many small ones would push the commits out of sight
  const shown = all ? rows : rows.slice(0, TURNS_SHOWN);
  const restore = (turn: Turn) =>
    gitRestoreFile(repo.path, turn.from, inRepo)
      .then(() => {
        setAsking(null);
        onRestored();
      })
      .catch((e) => setProblem(String(e)));
  return (
    <Fact label={t("History")}>
      <span className="flex flex-col gap-0.5">
        {shown.map(({ turn, change }) => (
          <span key={turn.key} className="group/turn relative flex min-w-0 items-center gap-1.5">
            <span className="shrink-0 text-slate-500 tabular-nums">{turn.to ? clock(turn.at) : t("now")}</span>
            <TurnSign session={turn.session} />
            <span className="min-w-0 flex-1 truncate" title={turn.prompt ?? undefined}>
              {turn.prompt ? `„${turn.prompt}“` : t("Turn {n}", { n: turn.n })}
            </span>
            {change && <span className="shrink-0 group-hover/turn:hidden"><LineCounts added={change.added} removed={change.removed} /></span>}
            {asking === turn.key ? (
              <span className="flex shrink-0 items-center gap-1">
                <button type="button" className="action-text text-problem" onClick={() => void restore(turn)}>
                  {t("Put it back")}
                </button>
                <button type="button" className="action-text" onClick={() => setAsking(null)}>
                  {t("Cancel")}
                </button>
              </span>
            ) : (
              <span className="hidden shrink-0 items-center gap-1 group-hover/turn:flex">
                <button type="button" className="action-text" title={t("Shows what this turn changed")} onClick={() => showTurn(turn.key)}>
                  {t("Diff")}
                </button>
                <button
                  type="button"
                  className="action-text flex items-center gap-0.5"
                  title={t("Puts {file} back as it was before this turn; the present is kept as a snapshot", { file: path.slice(path.lastIndexOf("/") + 1) })}
                  onClick={() => setAsking(turn.key)}
                >
                  <Undo2 className="size-3" />
                  {t("As before")}
                </button>
              </span>
            )}
          </span>
        ))}
        {rows.length > TURNS_SHOWN && (
          <button type="button" onClick={() => setAll(!all)} className="action-text self-start text-slate-500">
            {all ? t("fewer") : t("+ {n} earlier turns", { n: rows.length - TURNS_SHOWN })}
          </button>
        )}
        {commits.map((c) => (
          <span key={c.hash} className="flex min-w-0 items-center gap-1.5" title={c.subject}>
            <span className="shrink-0 text-slate-500 tabular-nums">{clock(c.at)}</span>
            <code className="shrink-0 font-mono text-[11px] text-slate-500">{c.short}</code>
            <span className="min-w-0 truncate">{c.subject}</span>
          </span>
        ))}
        {problem && <span className="selectable text-problem">{problem}</span>}
      </span>
    </Fact>
  );
}

function TurnSign({ session }: { session: string | null }) {
  const marks = useSessionMarks();
  const m = marks.of(session);
  return m ? <SessionBadge mark={m} /> : null;
}

/** The picture itself, as big as the card lets it be. */
function Preview({ path }: { path: string }) {
  const [src, setSrc] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setSrc(undefined);
    fileImage(path)
      .then((s) => alive && setSrc(s))
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [path]);
  if (src === undefined) return <p className="pt-2 text-[12px] text-slate-500">{t("Looking…")}</p>;
  if (src === null) return <p className="pt-2 text-[12px] text-slate-500">{t("Too big for a preview here; open it with a double click.")}</p>;
  return <img src={src} alt={path} className="mx-auto max-h-64 max-w-full rounded border border-line object-contain" />;
}

/** Without a chosen file: the tree at a glance. */
function Overview({ git, name, pinned }: { git: GitView; name: string; pinned: number }) {
  const work = useUncommitted();
  const hints = useHintFiles();
  const tally = useHintTally();
  const reviewed = useReviewed();
  const open = useFlagOpen();
  const files = [...work.files.values()];
  const added = files.reduce((n, f) => n + (f.change?.added ?? 0), 0);
  const removed = files.reduce((n, f) => n + (f.change?.removed ?? 0), 0);
  const viewed = files.filter((f) => reviewed(f.key)).length;
  const flagged = files.filter((f) => f.flags.some((x) => open(f.repo.path, x)));
  const hinted = [...hints.values()].reduce((n, c) => n + c, 0);
  const done = [...tally.files.values()].reduce((n, c) => n + c.total - c.open, 0);
  const without = files.filter((f) => f.sessions.length === 0).length;
  const branch = git.rootRepo?.branch;
  return (
    <div className="flex flex-col gap-2 pt-1">
      <div className="flex items-center gap-2">
        <span className="truncate text-[14px] font-semibold text-slate-100">{name}</span>
        {branch && <code className="rounded bg-base px-1.5 font-mono text-[11px] text-slate-400">{branch}</code>}
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[12px]">
        <Fact label={t("Changed")}>
          {files.length > 0 ? (
            <span className="flex items-center gap-1.5">
              {plural(files.length, "file")} <LineCounts added={added} removed={removed} />
            </span>
          ) : (
            <span className="text-slate-500">{t("nothing since the last commit")}</span>
          )}
        </Fact>
        {files.length > 0 && (
          <Fact label={t("By")}>
            <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              {work.sessions.map((s) => (
                <span key={s} className="flex items-center gap-1">
                  <SessionSigns sessions={[s]} />
                  {files.filter((f) => f.sessions.includes(s)).length}
                </span>
              ))}
              {without > 0 && <span className="text-slate-500">{t("without a session: {n}", { n: without })}</span>}
            </span>
          </Fact>
        )}
        {files.length > 0 && <Fact label={t("Viewed")}>{t("{n} of {m}", { n: viewed, m: files.length })}</Fact>}
        {hinted > 0 && <Fact label={t("@ai open")}>{t("{comments} in {files}", { comments: hinted, files: plural(hints.size, "file") })}</Fact>}
        {done > 0 && <Fact label={t("@ai done")}>{t("{n} since the commit", { n: done })}</Fact>}
        {flagged.length > 0 && <Fact label={t("Look at this")}>{plural(flagged.length, "file")}</Fact>}
        {pinned > 0 && <Fact label={t("Pinned")}>{pinned}</Fact>}
      </dl>
      <p className="text-[11px] text-slate-500">{t("Pick a file for its card · Esc comes back here")}</p>
    </div>
  );
}
