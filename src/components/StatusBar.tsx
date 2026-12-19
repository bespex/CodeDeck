import { ArrowDown, ArrowUp, ChevronDown, FilePen, GitBranch, GitFork, Plug, ScrollText } from "lucide-react";
import type { ReactNode } from "react";
import { useGitRuns, type GitView } from "../git";
import { Tooltip, TooltipHint } from "./Tooltip";
import { RepoTooltip } from "./RepoTooltip";
import { GitInitButton, lacksGit } from "./GitInit";
import { openSettings, type AssistantState, type ProjectInfo, type RepoStatus } from "../backend";
import { useProjectAccount, useProjectLook, type ProjectAccount } from "../projectLook";
import { UsageSummary } from "./UsagePanel";
import { NewSession } from "./NewSession";
import { plural, t } from "../i18n";

interface FootProps {
  /** At the left: the file list's quick settings */
  left: ReactNode;
  /** In the middle: the search */
  children: ReactNode;
  /** At the right: the top folder in the file manager and the terminal */
  right: ReactNode;
}

/**
 * The bar at the foot of the file column (user, 2026-12-03): at the left the file list's quick settings,
 * in the middle the search, at the right the top folder in the file manager and the terminal. Git is in
 * the toolbar under the header.
 */

/**
 * The branch of the project's repository, as text in the header of the file list, between its title
 * and the fold button (user, 2026-11-21: at the foot it went under). Tinted while there are
 * uncommitted changes; a click opens the git actions below it.
 */

function BranchButton({ git, onRepoActions }: { git: GitView; onRepoActions: (repo: string, at: HTMLElement, above: boolean) => void }) {
  const root = git.rootRepo;
  if (!root) return null;
  return (
    <Tooltip className="flex min-w-0" content={<RepoTooltip repo={root} />}>
      <button
        type="button"
        data-git-actions
        aria-haspopup="menu"
        aria-label={t("Git actions, branch {branch}", { branch: root.branch ?? t("detached") })}
        onClick={(e) => onRepoActions(root.path, e.currentTarget, false)}
        className={`flex h-full min-w-0 items-center gap-1.5 rounded-l-md pr-1.5 pl-2 text-[12px] font-medium hover:bg-raised ${root.error ? "text-problem" : root.files.length > 0 ? "text-changed" : "text-slate-200"}`}
      >
        {root.worktreeOf ? <GitFork className="size-3.5 shrink-0" /> : <GitBranch className="size-3.5 shrink-0" />}
        {/* In a narrow file list only the icon and the numbers: a name cut to "f…" says nothing; the
            tooltip has it */}
        <span className="min-w-0 truncate @max-[16rem]/files-bar:hidden">{root.branch ?? t("detached")}</span>
        <RepoCounts repo={root} />
        {/* It opens a menu: fetch, pull, commit, push */}
        <ChevronDown className="size-3 shrink-0 text-slate-500" />
      </button>
    </Tooltip>
  );
}

/**
 * Git in the middle of the file list's toolbar (user, 2026-12-03): one framed group, so that it reads
 * as one thing. At the left the branch with its numbers, a click opens the git actions; at the right
 * the log of every git command CodeDeck ran, which unfolds over the window from above. Without a
 * repository, the offer to make one.
 */
export function GitGroup({ git, onRepoActions, logOpen, onToggleLog }: { git: GitView; onRepoActions: (repo: string, at: HTMLElement, above: boolean) => void; logOpen: boolean; onToggleLog: () => void }) {
  if (lacksGit(git)) return <GitInitButton git={git} className={`${CLICKABLE} mx-0 text-slate-200`} />;
  return (
    <span className="flex h-7 min-w-0 items-center rounded-md border border-line">
      <BranchButton git={git} onRepoActions={onRepoActions} />
      <GitCommands open={logOpen} onToggle={onToggleLog} grouped={!!git.rootRepo} />
    </span>
  );
}

/**
 * Two numbers with a sign each, short enough for the header (user, 2026-11-21): a document for the
 * files with uncommitted changes, the least safe work, so in the colour of changes; the arrows for
 * commits not pushed (↑) or not pulled (↓), quiet. The repository's tooltip says it in words.
 */
function RepoCounts({ repo, stacked = false }: { repo: RepoStatus; stacked?: boolean }) {
  const changed = repo.files.length;
  // Stacked in the folded rail only the numbers stand, one below the other, without signs; there
  // only the commits to push count, the ones to pull would be a third number nobody could tell apart
  // (user, 2026-11-21). In the header the arrows are icons: the text ↑ read like a 1
  const counts: [number, typeof ArrowUp][] = [
    [repo.ahead, ArrowUp],
    [stacked ? 0 : repo.behind, ArrowDown],
  ];
  if (!changed && !counts.some(([n]) => n > 0)) return null;
  return (
    <span className={`flex shrink-0 items-center ${stacked ? "flex-col gap-1 text-[11px] leading-none font-medium" : "gap-2 font-normal"}`}>
      {changed > 0 && (
        <span className="flex items-center gap-0.5 text-changed">
          {!stacked && <FilePen className="size-3.5" />}
          {changed}
        </span>
      )}
      {counts
        .filter(([n]) => n > 0)
        .map(([n, Icon], i) => (
          <span key={i} className="flex items-center text-slate-400">
            {!stacked && <Icon className="size-3.5" strokeWidth={2.5} />}
            {n}
          </span>
        ))}
    </span>
  );
}

export function FilesFoot({ left, children, right }: FootProps) {
  return (
    <footer className={`zone-bar relative flex ${BAR_HEIGHT} shrink-0 items-center gap-1.5 border-t border-line bg-panel px-1.5 text-[12px] whitespace-nowrap`}>
      {left}
      {children}
      <span className="flex shrink-0 items-center gap-0.5">{right}</span>
    </footer>
  );
}

/**
 * The foot of the session column, as the file list has one (user, 2026-12-03): in the middle how the
 * accounts stand as one status, only those running short named (user, 2026-12-19); a click opens Activity.
 */
export function SessionsFoot({ assistant }: { assistant: AssistantState }) {
  return (
    <footer className={`zone-bar @container/sfoot flex ${BAR_HEIGHT} shrink-0 items-center justify-center border-t border-line bg-panel px-1.5`}>
      <UsageSummary assistant={assistant} />
    </footer>
  );
}

/**
 * The line under the session column's header, as high as the bars under the other headers (h-9): at the
 * left the start of a new session (`NewSession`: at once, or with account, first prompt and only reading),
 * the usage is in the column's foot (`SessionsFoot`, user, 2026-12-03).
 * Which account and model a session works with stands on its card (U13.0).
 */
export function AssistantLine({ project, assistant }: { project: ProjectInfo | null; assistant: AssistantState }) {
  const look = useProjectLook(undefined);
  const mine = useProjectAccount(assistant, look);
  // `relative`: the account's menu and the note of the start button hang under this line
  return (
    <section aria-label={t("AI usage")} className={`@container/aline relative flex ${BAR_HEIGHT} shrink-0 items-center justify-center gap-1 border-b border-line px-1.5 text-[12px] whitespace-nowrap text-slate-500`}>
      <NewSession project={project} assistant={assistant} />
      <NotConnected mine={mine} />
    </section>
  );
}

/** The height of every toolbar and foot of the columns (user, 2026-12-03: all alike); the headers are h-11. */
export const BAR_HEIGHT = "h-9";

/** How everything clickable in the status bar looks, apart from its colour. */
const CLICKABLE = "-mx-1 flex shrink-0 items-center gap-1.5 rounded px-1 font-medium hover:bg-raised";

/**
 * The git commands CodeDeck ran: one short word in the bar, red when the last one failed; the
 * command itself is in the tooltip, as one would type it. The same command in several repos within
 * a moment (one status round) counts once, with the number of repos.
 */
function GitCommands({ open, onToggle, grouped = false }: { open: boolean; onToggle: () => void; grouped?: boolean }) {
  // Its own reader: only this button draws anew with each command git runs
  const runs = useGitRuns();
  const last = runs.at(-1);
  const round = last ? runs.filter((r) => r.command === last.command && last.at - r.at < 1000) : [];
  const where = round.length > 1 ? plural(round.length, "repository") : last?.repo;
  const failed = runs.filter((r) => !r.ok).length;
  return (
    <Tooltip
      className="flex shrink-0"
      content={
        <>
          <span>{open ? t("Hide the git commands") : t("Every git command CodeDeck ran, with what git printed")}</span>
          {last && (
            <span className={`font-mono text-[11px] ${last.ok ? "text-slate-300" : "text-problem"}`}>
              {t("Last:")} {last.command}
              {where && <span className="font-sans text-slate-500"> · {where}</span>}
            </span>
          )}
          {failed > 0 && <span className="text-problem">{plural(failed, "failed command")}</span>}
          <TooltipHint>{t("Click or Ctrl+Shift+G")}</TooltipHint>
        </>
      }
    >
      <button
        type="button"
        aria-expanded={open}
        aria-label={t("Git commands")}
        onClick={onToggle}
        // Beside the branch in one frame, apart by a line; the word goes first when the bar is narrow
        className={`flex h-full items-center gap-1 px-2 text-[12px] hover:bg-raised ${grouped ? "rounded-r-md border-l border-line" : "rounded-md"} ${open ? "bg-raised text-slate-50" : last && !last.ok ? "text-problem" : "text-slate-400 hover:text-slate-100"}`}
      >
        <ScrollText className="size-3.5" />
        <span className="@max-[26rem]/files-bar:hidden">{t("Log")}</span>
        {failed > 0 && <span className="size-1.5 rounded-full bg-problem" />}
      </button>
    </Tooltip>
  );
}

/**
 * Only when it matters: the AI account of this project does not report to CodeDeck, so nothing of
 * its sessions arrives. Connected, the bar says nothing; the sessions are in the column beside.
 */
function NotConnected({ mine: { account, harness } }: { mine: ProjectAccount }) {
  if (!account || account.connected) return null;
  return (
    <button
      type="button"
      title={t("{tool} does not report to CodeDeck in {account}: connect it in the settings", { tool: harness.name, account: account.name })}
      onClick={() => void openSettings("tools")}
      className={`${CLICKABLE} text-changed`}
    >
      <Plug className="size-3.5" />
      {t("not connected")}
    </button>
  );
}
