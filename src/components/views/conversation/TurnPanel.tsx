// Beside the conversation, what only CodeDeck knows of the turn being read: the files it wrote, whether
// they are viewed and committed, and what to do with them; at its foot the session as a whole.

import { useState } from "react";
import { ChevronLeft, ChevronRight, GitCompareArrows, Quote, ScanSearch } from "lucide-react";
import { openAs } from "../../../apps";
import { openUrl, type PublishedPage, type Session } from "../../../backend";
import { revealInTree } from "../../../fileView";
import { t } from "../../../i18n";
import { baseName, relativeTo } from "../../../paths";
import { filesReference } from "../../../reference";
import { askReview } from "../../../review";
import { useDraftSeen } from "../../../talk";
import { pagesIn, resultsOf, spanOf, type Talk, type TurnDraft } from "../../../talkModel";
import { showTurn, showTurnOf } from "../../../turns";
import { useUncommitted } from "../../../uncommitted";
import { WholeSession } from "./WholeSession";
import { FlagMark, ViewedCircle } from "../../FileLine";
import { BAR_HEIGHT } from "../../StatusBar";
import { LineCounts } from "../DiffParts";
import { turnTime } from "./Turns";
import { draftWord, useDraftTitle } from "./DraftCard";

/** How many files read stand in the list before "n more": the panel stays a glance (user, 2026-12-17). */
const LIST_SHOWN = 3;

const sideCard = (seen: boolean) => `rounded-lg border px-2.5 py-2 ${seen ? "border-line" : "border-ai/40 bg-ai/[0.05]"}`;
const sideButton = (seen: boolean) =>
  `mt-1.5 w-full rounded-md border px-2 py-1 text-left text-[12px] ${seen ? "border-line bg-raised/40 text-slate-300 hover:bg-raised" : "border-ai/50 bg-ai/[0.13] text-slate-100 hover:bg-ai/20"}`;

/** A draft of the turn in the side panel: its title, what it is, and "View" (seen once opened). */
function SideDraft({ draft, seen, onSeen }: { draft: TurnDraft; seen: boolean; onSeen: () => void }) {
  const title = useDraftTitle(draft);
  return (
    <div className={sideCard(seen)}>
      <p className="truncate font-semibold text-slate-100">{title}</p>
      <p className="truncate text-slate-500">
        {draftWord(draft)} · {draft.revised ? t("revised in this turn") : t("new in this turn")}
        {draft.within && ` · ${t("in {repo}", { repo: draft.within })}`}
      </p>
      <button type="button" onClick={() => (void openAs(draft.entries[0], "view"), onSeen())} className={sideButton(seen)}>
        {seen ? `✓ ${t("viewed")} · ${t("View again")}` : t("View")}
      </button>
    </div>
  );
}

function SidePage({ page, seen, onSeen }: { page: PublishedPage; seen: boolean; onSeen: () => void }) {
  return (
    <div className={sideCard(seen)}>
      <p className="truncate font-semibold text-slate-100">{page.title || page.url}</p>
      <p className="truncate text-slate-500" title={page.url}>
        {page.url}
      </p>
      <button type="button" onClick={() => (void openUrl(page.url), onSeen())} className={sideButton(seen)}>
        {seen ? `✓ ${t("viewed")} · ↗ ${t("Open")}` : `↗ ${t("Open")}`}
      </button>
    </div>
  );
}

/** Whether the side panel stands beside the conversation: shown until hidden, for this computer. */
export function usePanelShown(): [boolean, (on: boolean) => void] {
  const key = "codedeck.talk.panel";
  const [on, setOn] = useState(() => localStorage.getItem(key) !== "off");
  return [on, (next) => (localStorage.setItem(key, next ? "on" : "off"), setOn(next))];
}

/**
 * Beside the conversation, what only CodeDeck knows of the turn being read (docs/GESPRAECH.md,
 * user 2026-12-17: in the answer it stood out too much): the files it wrote with viewed, ⚑ and
 * their changes, whether they are committed, and what to do with them. At its foot the session as a whole.
 */
export function TurnPanel({ session, talk, at, root, pages, onGo }: { session: Session; talk: Talk; at: number; root: string; pages: PublishedPage[]; onGo: (at: number) => void }) {
  const work = useUncommitted();
  const { seen: seenDraft, see } = useDraftSeen(session.id);
  const [allRead, setAllRead] = useState(false);
  const turn = talk.turns[at];
  if (!turn) return null;
  const results = resultsOf(talk, at, (file) => relativeTo(root, file));
  const published = pagesIn(talk, at, session.id, pages);
  // The draft's files stand in its own section, not again under "Written"
  const files = results.written;
  const hasMore = results.read.length > 0 || results.asked.length > 0;
  const took = turn.at !== null && turn.done?.at ? spanOf(turn.done.at - turn.at, { s: t("s"), min: t("min"), h: t("h") }) : null;
  const open = files.filter((f) => work.files.has(f));
  const last = at === talk.turns.length - 1;
  // Its turn in Changes: the snapshots of this session's turn with the same prompt; the latest one is found by the session
  const asked = (p: string | null) => (p ?? "").replace(/\s+/g, " ").trim().slice(0, 40);
  const snap = work.turns.find((s) => s.session === session.id && s.to && asked(s.prompt) === asked(turn.prompt));
  const compare = snap ? () => showTurn(snap.key) : last && turn.done ? () => showTurnOf(session.id) : null;
  // Quiet: the lists and buttons are what one reads
  const head = "mb-1 text-[10.5px] tracking-wider text-slate-500 uppercase";
  const pager = "grid size-6 place-items-center rounded-md text-slate-300 hover:bg-raised hover:text-slate-50 disabled:opacity-30 disabled:hover:bg-transparent";
  const when = [turnTime(turn.at), !turn.done ? t("running") : turn.done.stopped ? t("stopped") : took].filter(Boolean).join(" · ");
  return (
    <aside aria-label={t("This turn")} className="flex w-64 shrink-0 flex-col border-l border-line bg-panel/40 text-[12px]">
      {/* Which turn: a bar of its own, the turn in the middle, as the session as a whole has its bar at the foot */}
      <div className={`zone-bar flex ${BAR_HEIGHT} shrink-0 items-center gap-1 border-b border-line bg-panel px-1.5`}>
        <button type="button" disabled={at === 0} onClick={() => onGo(at - 1)} aria-label={t("Turn before")} title={t("Turn before")} className={pager}>
          <ChevronLeft className="size-4" />
        </button>
        <span className="min-w-0 flex-1 truncate text-center">
          <span className="font-semibold text-slate-100">{t("Turn {n} of {all}", { n: at + 1, all: talk.turns.length })}</span>
          {when && <span className="text-slate-500"> · {when}</span>}
        </span>
        <button type="button" disabled={last} onClick={() => onGo(at + 1)} aria-label={t("Turn after")} title={t("Turn after")} className={pager}>
          <ChevronRight className="size-4" />
        </button>
      </div>
      {/* Turn actions on top, separated by a line, in the same calm icon + label hover style as session actions */}
      {files.length > 0 && (
        <div className="flex shrink-0 flex-col gap-0.5 border-b border-line px-2 py-2">
          {compare && (
            <button type="button" onClick={compare} className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[12px] font-medium text-slate-300 hover:bg-raised hover:text-slate-50">
              <GitCompareArrows className="size-3.5 shrink-0 text-brand-soft" />
              <span className="truncate">{t("Compare in Changes")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => askReview({ kind: "files", paths: files.map((path) => ({ path, dir: false })) })}
            className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[12px] font-medium text-slate-300 hover:bg-raised hover:text-slate-50"
          >
            <ScanSearch className="size-3.5 shrink-0 text-ai" />
            <span className="truncate">{t("Second opinion on these files")}</span>
          </button>
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(filesReference(files.map((path) => ({ path }))))}
            className="flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-[12px] font-medium text-slate-300 hover:bg-raised hover:text-slate-50"
          >
            <Quote className="size-3.5 shrink-0 text-brand-soft" />
            <span className="truncate">{t("Copy reference for the AI")}</span>
          </button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 flex-col divide-y divide-line overflow-y-auto">
        {(results.drafts.length > 0 || published.length > 0) && (
          <div className="flex flex-col gap-1.5 px-3 py-3">
            <p className={head}>{results.drafts.length ? t("Draft") : t("Published")}</p>
            {results.drafts.map((d) => (
              <SideDraft key={d.folder} draft={d} seen={seenDraft(at, d.folder)} onSeen={() => see(at, d.folder)} />
            ))}
            {published.map((p) => (
              <SidePage key={p.url} page={p} seen={seenDraft(at, p.url)} onSeen={() => see(at, p.url)} />
            ))}
          </div>
        )}
        {files.length > 0 && (
          <div className="px-3 py-3">
            <p className={head}>{t("State")}</p>
            <p className={open.length > 0 ? "text-brand-soft" : "text-slate-300"}>{open.length === 0 ? t("All committed") : open.length === files.length ? t("Not committed") : t("{n} of {all} not committed", { n: open.length, all: files.length })}</p>
            <p className="text-slate-500">{snap || (last && turn.done) ? t("A snapshot before and after it") : t("Snapshots: see Changes")}</p>
          </div>
        )}
        {files.length > 0 ? (
          <div className="px-3 py-3">
            <p className={head}>{t("Written")}</p>
            <ul>
              {files.map((path) => {
                const f = work.files.get(path);
                const flags = f?.flags ?? [];
                return (
                  <li key={path} className="flex h-6 items-center gap-1.5">
                    {f ? <ViewedCircle work={f} /> : <span className="size-4 shrink-0" />}
                    <button type="button" onClick={() => revealInTree(path)} title={`${path}\n${t("Show in the file list")}`} className="action-text !m-0 min-w-0 flex-1 truncate !px-1 text-left">
                      {baseName(path)}
                    </button>
                    {flags.length > 0 && <FlagMark flags={flags} />}
                    {f?.change ? (
                      <span title={t("Since the last commit")} className="shrink-0">
                        <LineCounts added={f.change.added} removed={f.change.removed} />
                      </span>
                    ) : (
                      !f && <span className="shrink-0 text-[11px] text-slate-500">{t("committed")}</span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : (
          // Nothing written in the project: said once, not as an empty list (user, 2026-12-17: the panel was often only that)
          (results.drafts.length > 0 || !hasMore) && (
            <div className="px-3 py-3">
              <p className="text-slate-500">
                {results.drafts.length ? t("Written: only the draft, in .scratch/") : !turn.done ? t("Nothing written yet.") : took ? t("Only answered · {time}", { time: took }) : t("Only answered")}
              </p>
            </div>
          )
        )}
        {results.read.length > 0 && (
          <div className="px-3 py-3">
            <p className={head}>{t("Read")}</p>
            <ul>
              {(allRead ? results.read : results.read.slice(0, LIST_SHOWN)).map((path) => (
                <li key={path} className="flex h-6 items-center">
                  <button type="button" onClick={() => revealInTree(path)} title={`${path}\n${t("Show in the file list")}`} className="action-text !m-0 min-w-0 truncate !px-1 text-left text-slate-300">
                    {baseName(path) || path}
                  </button>
                </li>
              ))}
            </ul>
            {results.read.length > LIST_SHOWN && (
              <button type="button" onClick={() => setAllRead(!allRead)} className="action-text !m-0 !px-1 text-slate-500">
                {allRead ? t("fewer") : t("{n} more", { n: results.read.length - LIST_SHOWN })}
              </button>
            )}
          </div>
        )}
        {results.asked.length > 0 && (
          <div className="px-3 py-3">
            <p className={head}>{t("Asked you")}</p>
            <ul className="flex flex-col gap-1 text-slate-300">
              {results.asked.map((a, i) => (
                <li key={i} className="selectable truncate" title={a}>
                  {a === "plan" ? t("A plan to approve") : a}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {/* The session as a whole: a bar at the foot, as the turn has its bar on top */}
      <WholeSession session={session} root={root} />
    </aside>
  );
}
