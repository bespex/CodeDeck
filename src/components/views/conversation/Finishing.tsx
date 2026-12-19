// Finishing after the closing turn (user, 2026-12-19): the panel has closed, the session tidies up; once its turn
// is done CodeDeck does what was ticked (`finishing.ts`). `FinishingHost` watches it in the deck, `FinishingLine`
// says at the card and in the side panel how far it is, and what to do should it have stopped.

import { useEffect, useRef, useState } from "react";
import { CheckCheck, Loader, X } from "lucide-react";
import { plural, t } from "../../../i18n";
import { fileMarks, type Session } from "../../../backend";
import { dropFinishing, dropFinishingIf, finishNow, FINISH_ASK, mayTrash, namedTrash, proposedMessage, setFinishing, useFinishing, useFinishings, type Finishing } from "../../../finishing";
import { useTalk } from "../../../talk";
import { answerOf } from "../../../talkModel";
import { useUncommitted } from "../../../uncommitted";
import { useReviewFacts } from "../../../windowFacts";
import { FinishDialog } from "./FinishDialog";

/** Watches every session being finished in this window's project. */
export function FinishingHost() {
  const all = useFinishings();
  const { project } = useReviewFacts();
  return (
    <>
      {Object.values(all)
        // "doing" too: its work runs after a moment, and must not go with the component
        .filter((f) => f.root === project && (f.stage === "closing" || f.stage === "doing"))
        .map((f) => (
          <FinishRun key={f.session} finishing={f} />
        ))}
    </>
  );
}

/** How long the files may settle after the turn, before CodeDeck reads what is uncommitted. */
const SETTLE = 1500;

function FinishRun({ finishing: f }: { finishing: Finishing }) {
  const { talk } = useTalk(f.session);
  const { sessions } = useReviewFacts();
  const work = useUncommitted();
  // Read when it is time, not when the turn ended: the files of its last step are in by then
  const now = useRef({ work, sessions });
  now.current = { work, sessions };
  // Once: its session ending (by this very run) must not start it again
  const started = useRef(false);
  const session = sessions.find((s) => s.id === f.session);
  const turn = talk.turns.slice(f.from).find((x) => x.prompt.trim() === FINISH_ASK.trim());
  const done = turn?.done ?? null;
  const gone = !session || session.status === "ended";
  useEffect(() => {
    const stop = (why: string) => setFinishing({ ...f, stage: "stopped", why });
    if (started.current) return;
    if (!done) {
      if (gone) stop(t("The session ended before its closing turn was done."));
      return;
    }
    if (done.stopped) return stop(t("The closing turn was stopped."));
    if (!done.ok) return stop(t("The closing turn failed: {why}", { why: done.error ?? "?" }));
    const message = proposedMessage(answerOf(turn!));
    if (f.commit && !message) return stop(t("The session proposed no commit message."));
    started.current = true;
    setFinishing({ ...f, stage: "doing" });
    let begun = false;
    const timer = setTimeout(() => {
      begun = true;
      // Said in the store before anything happens: the host no longer watches it, nothing can start it again
      const running: Finishing = { ...f, stage: "running" };
      setFinishing(running);
      void (async () => {
        try {
          const { work, sessions } = now.current;
          const mine = [...work.files.values()].filter((x) => x.sessions.includes(f.session));
          const repos = f.commit ? [...new Map(mine.map((x) => [x.repo.path, x.repo])).values()] : [];
          // A commit takes the whole repository (D35): what another session changed meanwhile would go under
          // this one's message. Then it holds and leaves the commit to the user
          const others = [...work.files.values()].filter((x) => repos.some((r) => r.path === x.repo.path) && !x.sessions.includes(f.session));
          if (others.length > 0) {
            setFinishing({ ...running, stage: "stopped", why: t("{files} in its repositories are not this session's; commit by hand.", { files: plural(others.length, "file", "files") }) });
            return;
          }
          // What goes from `.scratch/` is what the session named (user, 2026-12-19): it knows what was throwaway,
          // also what its commands made, which CodeDeck cannot tell by who wrote it
          // Never what is pinned, nor what another session wrote: the answer is the AI's, the panel did not show it
          const kept = f.trashLoose ? ((await fileMarks().catch(() => null))?.kept ?? []) : [];
          const trash = f.trashLoose ? mayTrash(namedTrash(answerOf(turn!), f.root), f.session, sessions, kept) : [];
          const done = await finishNow({ session: f.session, root: f.root, repos, message: message ?? "", trash, end: f.end });
          setFinishing({ ...running, stage: "done", done });
        } catch (e) {
          setFinishing({ ...running, stage: "stopped", why: String(e instanceof Error ? e.message : e) });
        }
      })();
    }, SETTLE);
    return () => {
      clearTimeout(timer);
      // Gone before it began (the window switched projects): it is told, not left spinning
      if (!begun) setFinishing({ ...f, stage: "stopped", why: t("It was interrupted before it began.") });
    };
  }, [done, gone]);
  return null;
}

/** At the card and in the side panel: finishing runs, or it stopped and what is left. */
export function FinishingLine({ session, root }: { session: Session; root: string }) {
  const f = useFinishing(session.id);
  // The stopped entry the panel was opened from: only that one goes when it closes
  const [open, setOpen] = useState<Finishing | null>(null);
  if (!f) return null;
  return (
    <span className="flex min-w-0 flex-col gap-1 text-[12px]" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {f.stage === "done" && f.done ? (
        <span className="flex items-start gap-1.5 text-slate-300">
          <CheckCheck className="mt-0.5 size-3.5 shrink-0 text-ok" />
          <span className="min-w-0">
            {[
              f.done.committed.length > 0 && t("committed in {repos}", { repos: f.done.committed.join(", ") }),
              f.done.trashed.length > 0 && t("{files} to the trash", { files: plural(f.done.trashed.length, "entry", "entries") }),
              f.done.ended && t("ended"),
            ]
              .filter(Boolean)
              .join(" · ") || t("Finished")}
            {f.done.trashed.length > 0 && <span className="block truncate text-[11px] text-slate-500" title={f.done.trashed.join("\n")}>{f.done.trashed.map((p) => p.replace(/^\.scratch\//, "")).join(" · ")}</span>}
            {f.done.missing.length > 0 && <span className="block truncate text-[11px] text-changed" title={f.done.missing.join("\n")}>{t("Not moved to the trash: {paths}", { paths: f.done.missing.map((p) => p.replace(/^\.scratch\//, "")).join(" · ") })}</span>}
          </span>
          <button type="button" onClick={() => dropFinishing(session.id)} title={t("Got it")} aria-label={t("Got it")} className="ml-auto grid size-5 shrink-0 place-items-center rounded text-slate-500 hover:bg-raised hover:text-slate-100">
            <X className="size-3" />
          </button>
        </span>
      ) : f.stage === "stopped" ? (
        <>
          <span className="text-changed">{t("Finishing stopped: {why}", { why: f.why ?? "" })}</span>
          <span className="flex items-center gap-1.5">
            <button type="button" onClick={() => setOpen(f)} className="flex h-6 items-center gap-1.5 rounded-md border border-line px-2 text-slate-100 hover:bg-raised">
              <CheckCheck className="size-3.5 text-ok" />
              {t("Finish the session…")}
            </button>
            <button type="button" onClick={() => dropFinishing(session.id)} title={t("Leave it as it is")} aria-label={t("Leave it as it is")} className="grid size-6 place-items-center rounded-md text-slate-500 hover:bg-raised hover:text-slate-100">
              <X className="size-3.5" />
            </button>
          </span>
        </>
      ) : (
        <span className="flex items-center gap-1.5 text-slate-300">
          <Loader className="size-3.5 shrink-0 animate-spin text-ai" />
          <span className="min-w-0 truncate">{f.stage === "closing" ? t("Finishing: closing turn runs …") : t("Finishing: commit, tidy up, end …")}</span>
          {f.stage === "closing" && (
            <button type="button" onClick={() => dropFinishing(session.id)} title={t("Do not finish after the closing turn; the turn itself goes on")} className="action-text ml-auto shrink-0 rounded px-1 text-slate-400">
              {t("Do not finish")}
            </button>
          )}
        </span>
      )}
      {open && (
        <FinishDialog
          session={session}
          root={root}
          onClose={() => {
            // Opened from here: what it stopped at is now the panel's to say; what the panel started stays
            dropFinishingIf(session.id, open);
            setOpen(null);
          }}
        />
      )}
    </span>
  );
}
