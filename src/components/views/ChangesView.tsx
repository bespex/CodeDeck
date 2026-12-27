import { useEffect, useMemo, useState } from "react";
import { AlignedSigns } from "../RowTools";
import { dirqCommentError, onDirqCommentError } from "../../dirqComments";
import { ArrowRight, Anchor, X } from "lucide-react";
import { gitCompare, sessionSeen, type AssistantState, type RepoStatus, type Snapshot } from "../../backend";
import { projectHarness } from "../../assistant";
import { useProjectLook } from "../../projectLook";
import { turnShown, useWantedTurn } from "../../turns";
import { short, type ChangeScope } from "../../changes";
import { plural, type GitView } from "../../git";
import { parsePatch } from "../../diff";
import type { Point, HistoryCommit } from "../../history";
import { NoRepository } from "../GitInit";
import { useUncommitted } from "../../uncommitted";
import { LOCALE, snapshotLabel, t } from "../../i18n";
import { ChangeRow } from "./ChangeRow";
import { DirqButton, inRepo, inRepoShown, RepoWay, ScopeProvider, usePatch } from "./Way";

interface Props {
  git: GitView;
  /** What is open on the way: nothing, a commit, a snapshot, or a comparison of two points */
  point: Point;
  commits: HistoryCommit[];
  snapshots: Snapshot[];
  /** Only this session's snapshots among the earlier states */
  sessionFilter: string | null;
  onSessionFilter: (session: string | null) => void;
  /** The working tree was put back as in a snapshot */
  onRestored: () => void;
  /** Selected in the file list: its row comes into view */
  selected: string | null;
  onShowNow: () => void;
  onSelect: (point: Point) => void;
  /** Ctrl+click or "Compare" on a point */
  onCompare: (repo: string, hash: string) => void;
  assistant: AssistantState;
}

/**
 * Changes (E4): per repository the way from "not committed" to the remote (Way.tsx). A comparison
 * of two points stands above it until it is closed.
 */
export function ChangesView(props: Props) {
  const { git, point, snapshots } = props;
  const projectPath = useProjectLook(undefined)?.path;

  // A session's card or Activity asked for a turn: an ended one is the comparison of its two
  // snapshots, a running one (or a session) brings the session's row into view
  const { turns, sessions: changedBy } = useUncommitted();
  const wanted = useWantedTurn();
  const [lit, setLit] = useState<string | null>(null);
  const [sought, setSought] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted) return;
    const turn = wanted.startsWith("key:") ? turns.find((x) => x.key === wanted.slice(4)) : null;
    if (wanted.startsWith("key:") && !turn) return; // not read yet
    turnShown();
    if (turn?.to) return props.onSelect({ kind: "compare", repo: turn.repo, from: turn.from, to: turn.to });
    const session = turn ? turn.session : wanted;
    props.onShowNow();
    setSought(session);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, turns]);
  // In a project just opened the sessions and what they changed are read a moment later: the session is
  // looked out for so long. One that has nothing uncommitted has no row to show
  const listed = !!sought && changedBy.includes(sought);
  const s = sought ? props.assistant.sessions.find((x) => x.id === sought) : undefined;
  const unseen = !!s && s.turnDone != null && !s.seen;
  useEffect(() => {
    if (!sought) return;
    const timer = setTimeout(() => setSought(null), 6000);
    return () => clearTimeout(timer);
  }, [sought]);
  useEffect(() => {
    if (!listed) return;
    setLit(sought);
    const timer = setTimeout(() => (setLit(null), setSought(null)), 1600);
    return () => clearTimeout(timer);
  }, [sought, listed]);
  // Looking at what a session did is seeing it: it waits for you no longer
  useEffect(() => void (unseen && sought && sessionSeen(sought)), [unseen, sought]);

  if (git.repos.length === 0) return <NoRepository git={git} tool={projectHarness(props.assistant).shortName} />;

  const several = git.repos.length > 1;
  // With several repositories those with nothing open stand in one line (U10.3)
  const busy = several ? git.repos.filter((r) => r.files.length > 0 || r.ahead > 0 || (point.kind !== "now" && point.repo === r.path)) : git.repos;
  const idle = git.repos.filter((r) => !busy.includes(r));
  const compareRepo = point.kind === "compare" ? git.repos.find((r) => r.path === point.repo) : undefined;

  return (
      <div className="flex flex-col pb-10">
        <DirqFailed />
        {point.kind === "compare" && compareRepo && (
          <div className="mx-5 mt-3">
            <Compare key={`${point.from}:${point.to}`} repo={compareRepo} point={point} commits={props.commits} snapshots={snapshots} several={several} selected={props.selected} onClose={props.onShowNow} />
          </div>
        )}
        {busy.map((repo) => (
          <RepoWay
            key={repo.path}
            repo={repo}
            git={git}
            several={several}
            commits={props.commits}
            snapshots={snapshots}
            point={point}
            onSelect={props.onSelect}
            onCompare={props.onCompare}
            onShowNow={props.onShowNow}
            onRestored={props.onRestored}
            sessionFilter={props.sessionFilter}
            onSessionFilter={props.onSessionFilter}
            assistant={props.assistant}
            project={projectPath}
            selected={props.selected}
            lit={lit}
          />
        ))}
        {idle.length > 0 && (
          <p className="px-5 pt-3 text-[12px] text-slate-500">
            {t("Without changes:")} {idle.map((r) => r.name).join(", ")}
          </p>
        )}
      </div>
  );
}

/** Two points of one repository: what changed from the older to the newer one, above the way. */
function Compare(props: { repo: RepoStatus; point: { from: string; to: string }; commits: HistoryCommit[]; snapshots: Snapshot[]; several: boolean; selected: string | null; onClose: () => void }) {
  const { repo, point } = props;
  const describe = (hash: string) => {
    const c = props.commits.find((x) => x.repo === repo.path && x.commit.hash === hash)?.commit;
    if (c) return { short: c.short, title: c.subject, at: c.at, snapshot: false };
    const s = props.snapshots.find((x) => x.repo === repo.path && x.hash === hash);
    return { short: s?.short ?? hash.slice(0, 7), title: s ? snapshotLabel(s.label) : "", at: s?.at ?? 0, snapshot: true };
  };
  const [from, to] = [describe(point.from), describe(point.to)];
  const { patch, error } = usePatch(() => gitCompare(repo.path, point.from, point.to), `${repo.path}:${point.from}:${point.to}`);
  const files = useMemo(() => (patch ? parsePatch(patch.text) : []), [patch]);
  const diffs = useMemo(() => new Map(files.map((f) => [f.path, f])), [files]);
  const scope: ChangeScope = {
    repo,
    range: ["diff", short(point.from), short(point.to)],
    label: `Changes from ${from.short} "${from.title}" to ${to.short} "${to.title}"${inRepo(repo)}`,
    shown: `${t("Changes from {from} to {to}", { from: from.short, to: to.short })}${inRepoShown(repo)}`,
    worktree: false,
  };
  const end = (p: typeof from) => (
    <span className="flex min-w-0 items-center gap-1.5 rounded-md border border-line bg-panel px-2 py-0.5 text-[12px]" title={p.at ? new Date(p.at * 1000).toLocaleString(LOCALE) : undefined}>
      {p.snapshot && <Anchor className="size-3 shrink-0 text-changed" />}
      <code className="shrink-0 font-mono text-[11px] text-slate-400">{p.short}</code>
      <span className={`truncate ${p.snapshot ? "text-slate-400 italic" : "text-slate-100"}`}>{p.title}</span>
    </span>
  );
  return (
    <ScopeProvider scope={scope} patch={patch} files={files} meta={{ subject: `${from.title} → ${to.title} · ${repo.name}`, at: to.at }}>
      <section className="rounded-lg border border-slate-600 px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="shrink-0 text-[12px] text-slate-400">{t("Compare")}</span>
          {end(from)}
          <ArrowRight className="size-3.5 shrink-0 text-slate-500" />
          {end(to)}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            <DirqButton />
            <button type="button" aria-label={t("Close the comparison")} title={t("Close the comparison")} onClick={props.onClose} className="rounded p-1 text-slate-400 hover:bg-raised hover:text-slate-100">
              <X className="size-3.5" />
            </button>
          </span>
        </div>
        <p className="mt-1 text-[12px] text-slate-500">
          {props.several && <span className="font-semibold text-slate-300">{repo.name} · </span>}
          {patch && `${plural(patch.changes.length, "file")} · `}
          {t("Ctrl+click another point to compare with that one instead")}
        </p>
        {error && <p className="selectable text-problem">{error}</p>}
        <AlignedSigns className="mt-1">
          {patch?.changes.map((ch) => <ChangeRow key={ch.path} repo={repo} change={ch} diff={diffs.get(ch.path)} selected={props.selected === (repo.path ? `${repo.path}/${ch.path}` : ch.path)} />)}
        </AlignedSigns>
      </section>
    </ScopeProvider>
  );
}

/** A comment from Dirq that could not go into its file (the line is gone, a kind without comments). */
function DirqFailed() {
  const [error, setError] = useState(dirqCommentError);
  useEffect(() => onDirqCommentError(() => setError(dirqCommentError())), []);
  if (!error) return null;
  return (
    <p className="selectable mx-5 mt-3 flex items-start gap-2 rounded-md border border-problem/40 px-3 py-1.5 text-[12px] text-problem">
      <span className="min-w-0 flex-1">{t("A comment from Dirq could not go into its file: {error}", { error })}</span>
      <button type="button" aria-label={t("Close")} onClick={() => setError(null)} className="shrink-0 rounded p-0.5 text-slate-400 hover:bg-raised hover:text-slate-100">
        <X className="size-3.5" />
      </button>
    </p>
  );
}
