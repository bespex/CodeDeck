// "Finish the session…" beside "Hand on to a new session" (user, 2026-12-17): the session's work left in order before it
// ends. One panel: where it stands, then what finishing does, each a tick with a sensible default (the commit, its
// throwaway files in `.scratch/`, ending it; nothing without a tick, nothing pushed, files to the trash), then the
// two ways to finish, said as what they do (user, 2026-12-19): now, or after a closing turn in which the session
// tidies up itself and proposes the commit message; CodeDeck then finishes on its own (`finishing.ts`).

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CheckCheck, ClipboardCopy, Flag, GitCommitHorizontal, Power, Send, Trash2 } from "lucide-react";
import { fileMarks, scratchList, type Session, type WorkFile } from "../../../backend";
import { useSessionMarks } from "../../../assistant";
import { draftsOf } from "../../../drafts";
import { dropFinishing, FINISH_ASK, FINISH_ASK_BY_HAND, finishNow, isFinishAsk, mayTrash, namedTrash, proposedMessage, setFinishing } from "../../../finishing";
import { inLanguage } from "../../../userLanguage";
import { useReviewFacts } from "../../../windowFacts";
import { lang, plural, t } from "../../../i18n";
import { useHintFiles } from "../../../markers";
import { useReviewed } from "../../../reviewed";
import { say, useTalk } from "../../../talk";
import { answerOf } from "../../../talkModel";
import { useUncommitted } from "../../../uncommitted";
import { openView } from "../../../view";
import { DialogFrame } from "../../DialogFrame";
import { useFlagOpen } from "../LookCard";

export function FinishDialog({ session, root, onClose }: { session: Session; root: string; onClose: () => void }) {
  const marks = useSessionMarks();
  const work = useUncommitted();
  const reviewed = useReviewed();
  const isOpen = useFlagOpen();
  const hints = useHintFiles();
  const inDeck = session.doors[0] === "deck";
  const talk = useTalk(inDeck ? session.id : null).talk;
  const resting = session.status === "idle" || session.status === "ended";

  // A last look: its uncommitted files, viewed, "Look at this", open @ai comments
  const mine = useMemo(() => [...work.files.values()].filter((f) => f.sessions.includes(session.id)), [work, session.id]);
  const viewed = mine.filter((f) => reviewed(f.key)).length;
  const flags = mine.reduce((n, f) => n + f.flags.filter((flag) => isOpen(f.repo.path, flag)).length, 0);
  const comments = mine.reduce((n, f) => n + (hints.get(f.path) ?? 0), 0);

  // The commit: every repository its files lie in. It takes everything there (D35), so what others changed is said
  const repos = useMemo(() => [...new Map(mine.map((f) => [f.repo.path, f.repo])).values()], [mine]);
  const others = useMemo(() => [...work.files.values()].filter((f) => repos.some((r) => r.path === f.repo.path) && !f.sessions.includes(session.id)), [work, repos, session.id]);
  const [commit, setCommit] = useState(mine.length > 0 && others.length === 0);
  // After a closing turn its own edits (plan, notes) are there to commit, also when nothing is uncommitted yet
  const [commitAfter, setCommitAfter] = useState(others.length === 0);
  const [message, setMessage] = useState("");

  // Its files in `.scratch/`: drafts stay unless asked, the loose rest (scripts, data, pictures) goes
  const [files, setFiles] = useState<WorkFile[] | null>(null);
  useEffect(() => {
    void scratchList()
      .then((all) => setFiles(all.filter((f) => marks.writer(f.path, f.files !== undefined) === session.id)))
      .catch(() => setFiles([]));
  }, [session.id]);
  const { drafts, loose } = useMemo(() => draftsOf(files ?? []), [files]);
  const [trashLoose, setTrashLoose] = useState(true);
  // After a closing turn: what the session names as throwaway goes (user, 2026-12-19)
  const [trashNamed, setTrashNamed] = useState(true);
  const [trashDrafts, setTrashDrafts] = useState(false);

  const canStop = session.actions.includes("stop") && session.status !== "ended";
  const [end, setEnd] = useState(canStop);

  // A closing turn asked before (here or by hand): its answer brings the commit message along
  const closing = [...talk.turns].reverse().find((turn) => isFinishAsk(turn.prompt));
  const proposed = closing?.done ? proposedMessage(answerOf(closing)) : null;
  // What that closing turn named as throwaway: it deleted nothing itself, so "Finish now" moves it as well
  const { sessions } = useReviewFacts();
  const [kept, setKept] = useState<string[] | null>(null);
  useEffect(() => void fileMarks().then((m) => setKept(m.kept ?? []), () => setKept([])), []);
  const named = useMemo(() => (closing?.done && kept ? mayTrash(namedTrash(answerOf(closing), root), session.id, sessions, kept) : []), [closing?.done, kept, sessions]);
  useEffect(() => {
    if (proposed && !message.trim()) setMessage(proposed);
  }, [proposed]);

  // The two ways (user, 2026-12-19). After a closing turn only where CodeDeck leads the session: it sends the
  // turn and reads the message from its answer. Elsewhere the closing turn is copied and pasted by hand
  const canClose = inDeck && session.status !== "ended";
  const [way, setWay] = useState<"now" | "closing">("now");
  const afterClosing = way === "closing" && canClose;
  const [copied, setCopied] = useState(false);

  const trash = [...new Set([...(trashLoose ? loose.map((f) => f.path) : []), ...(trashDrafts ? drafts.map((d) => d.path) : []), ...(trashNamed ? named : [])])];
  const committing = afterClosing ? commitAfter : commit && repos.length > 0;
  const trashing = afterClosing ? trashNamed && t("its throwaway files to the trash") : trash.length > 0 && t("move {files} to the trash", { files: plural(trash.length, "entry", "entries") });
  const doing = [committing && t("commit"), trashing, end && canStop && t("end it")].filter(Boolean) as string[];
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const finish = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const done = await finishNow({ session: session.id, root, repos: committing ? repos : [], message, trash, end: end && canStop });
      // What could not go to the trash is said at its card, not lost with the closing panel
      if (done.missing.length) setFinishing({ session: session.id, root, from: 0, stage: "done", done, commit, trashLoose, trashDrafts, end });
      onClose();
    } catch (e) {
      setFailed(String(e instanceof Error ? e.message : e));
      setBusy(false);
    }
  };
  // The closing turn goes out, the panel closes; the rest follows when it is done (`FinishingHost`)
  const close = async () => {
    setBusy(true);
    setFailed(null);
    try {
      setFinishing({ session: session.id, root, from: talk.turns.length, stage: "closing", commit: commitAfter, trashLoose: trashNamed, trashDrafts: false, end: end && canStop });
      await say(session.id, { kind: "prompt", text: inLanguage(lang, FINISH_ASK) });
      onClose();
    } catch (e) {
      // Not sent: nothing to wait for at its card
      dropFinishing(session.id);
      setFailed(String(e instanceof Error ? e.message : e));
      setBusy(false);
    }
  };
  const ready = resting && !busy && doing.length > 0 && (afterClosing || !committing || message.trim().length > 0);
  const name = session.title ?? t("AI session");

  const repoNames = repos.map((r) => r.name).join(", ");
  return (
    // Wide rather than tall (user, 2026-12-19): what it does side by side, the two ways side by side
    <DialogFrame label={t("Finish")} onClose={onClose} className="w-[52rem] max-w-[calc(100vw-32px)] gap-4 p-5">
      <div className="flex flex-col gap-1">
        <p className="text-[15px] font-semibold text-slate-100">{t("Finish “{name}”", { name })}</p>
        <p className="text-slate-500">{t("What is still open before the session ends. Nothing happens without a tick; nothing is pushed. Its conversation is kept after it ended.")}</p>
      </div>

      {!resting && <p className="rounded-md border border-changed/50 px-3 py-2 text-changed">{session.status === "waiting" ? t("The session waits for your answer: finish once it rests.") : t("The session is still at work: finish once it rests.")}</p>}

      {/* Where it stands: one line, as facts */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md bg-base/60 px-3 py-2">
        <Heading>{t("Where it stands")}</Heading>
        <span className="text-slate-200">{mine.length === 0 ? t("Nothing uncommitted") : t("{files}, {seen} viewed", { files: plural(mine.length, "file", "files"), seen: `${viewed}/${mine.length}` })}</span>
        {flags > 0 && (
          <span className="flex items-center gap-1 text-changed">
            <Flag className="size-3" />
            {t("{n} to look at", { n: flags })}
          </span>
        )}
        {comments > 0 && <span className="font-mono text-[11px] text-ai">@ai {t("{n} open", { n: comments })}</span>}
        {closing?.done && (
          <span className="flex items-center gap-1 text-slate-300">
            <CheckCheck className="size-3.5 text-ok" />
            {t("Closing turn done")}
          </span>
        )}
        {mine.length > 0 && (
          <button type="button" onClick={() => (openView("changes"), onClose())} className="action-text ml-auto flex items-center gap-1 rounded px-1 text-[12px] text-slate-300">
            <ArrowUpRight className="size-3" />
            {t("View in Changes")}
          </button>
        )}
      </div>

      <section className="flex flex-col gap-2">
        <Heading note={t("in this order")}>{t("What finishing does")}</Heading>
        <div className="grid grid-cols-3 gap-2">
          <Task n={1} icon={GitCommitHorizontal} title={t("Commit")}>
            {afterClosing ? (
              <>
                <Tick on={commitAfter} set={setCommitAfter} label={t("Commit what is uncommitted after the closing turn")} detail={repoNames || t("in the repositories it changed")} />
                {/* Checked again when the turn is done: should another session's files be there then, it holds */}
                {others.length > 0 && <p className="text-[12px] text-changed">{t("{files} there are not this session's: CodeDeck will not commit then.", { files: plural(others.length, "file", "files") })}</p>}
              </>
            ) : repos.length === 0 ? (
              <Quiet>{t("Nothing of it to commit.")}</Quiet>
            ) : (
              <>
                <Tick on={commit} set={setCommit} label={t("Commit everything uncommitted")} detail={repoNames} />
                {others.length > 0 && <p className="text-[12px] text-changed">{t("That takes {files} along that this session did not change (another session's or yours).", { files: plural(others.length, "file", "files") })}</p>}
              </>
            )}
          </Task>
          <Task n={2} icon={Trash2} title={t("Its files in .scratch/")}>
            {afterClosing ? (
              // The session knows what was throwaway, also what its commands made; CodeDeck only moves it
              <Tick on={trashNamed} set={setTrashNamed} label={t("What the session names as throwaway to the trash")} detail={t("It lists them in the closing turn and deletes nothing itself; only paths in .scratch/.")} />
            ) : files === null ? (
              <Quiet>{t("Looking …")}</Quiet>
            ) : files.length === 0 && named.length === 0 ? (
              <Quiet>{t("It laid no files into .scratch/.")}</Quiet>
            ) : (
              <>
                {named.length > 0 && <Tick on={trashNamed} set={setTrashNamed} label={t("What it named as throwaway in its closing turn: {files}", { files: plural(named.length, "entry", "entries") })} detail={names(named)} />}
                {loose.length > 0 && <Tick on={trashLoose} set={setTrashLoose} label={t("Loose files to the trash: {files}", { files: plural(loose.length, "file", "files") })} detail={names(loose.map((f) => f.path))} />}
                {drafts.length > 0 && <Tick on={trashDrafts} set={setTrashDrafts} label={t("Its drafts too: {drafts}", { drafts: plural(drafts.length, "draft", "drafts") })} detail={names(drafts.map((d) => d.path))} />}
              </>
            )}
          </Task>
          <Task n={3} icon={Power} title={t("End")}>
            {canStop ? <Tick on={end} set={setEnd} label={t("End the session afterwards")} /> : <Quiet>{session.status === "ended" ? t("It has ended already.") : t("CodeDeck cannot end it from here.")}</Quiet>}
          </Task>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <Heading>{t("How to finish")}</Heading>
        <div role="radiogroup" aria-label={t("How to finish")} className="grid grid-cols-2 gap-2">
          <Way on={way === "now"} onPick={() => setWay("now")} title={t("Finish now")}>
            {t("CodeDeck does the steps above at once; you write the commit message.")}
          </Way>
          {canClose ? (
            <Way on={way === "closing"} onPick={() => setWay("closing")} title={t("Closing turn first, then finish")}>
              {t("The session updates plan and notes and proposes the commit message. Then CodeDeck does the steps above.")}
              <span className="mt-1.5 block text-[12px] text-slate-500">
                {t("This panel closes; its card shows the progress. Should something go wrong, CodeDeck stops and asks you.")}
              </span>
            </Way>
          ) : (
            // Not led from the deck: CodeDeck cannot send the turn nor read its answer
            <div className="flex flex-col gap-1.5 rounded-md border border-dashed border-line px-3 py-2 text-slate-400">
              <span className="font-medium text-slate-200">{t("Closing turn first, by hand")}</span>
              <span>{t("Copy it, paste it where the session runs, wait until it is done, then come back here and finish now with its commit message.")}</span>
              <span className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={session.status === "ended"}
                  onClick={() => void navigator.clipboard.writeText(inLanguage(lang, FINISH_ASK_BY_HAND)).then(() => setCopied(true), (e) => setFailed(String(e)))}
                  className="flex items-center gap-1.5 rounded-md border border-ai/50 bg-ai/[0.1] px-2.5 py-1 text-slate-100 hover:bg-ai/20 disabled:opacity-50"
                >
                  <ClipboardCopy className="size-3.5 text-ai" />
                  {t("Copy the closing turn")}
                </button>
                {copied && <span className="text-[12px] text-slate-400">{t("Copied: paste it where the session runs, then come back.")}</span>}
              </span>
            </div>
          )}
        </div>
      </section>

      {/* The message belongs to finishing now; after a closing turn the session writes it */}
      {committing && !afterClosing && (
        <section className="flex flex-col gap-2">
          <Heading note={repoNames}>{t("Commit message")}</Heading>
          <textarea
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            rows={3}
            placeholder={t("Commit message")}
            className="selectable resize-y rounded-md border border-line bg-base px-2 py-1.5 font-mono text-[12px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-ai"
          />
        </section>
      )}

      {failed && <p className="selectable text-problem">{failed}</p>}
      <div className="flex items-center justify-end gap-2 border-t border-line pt-3">
        <span className="mr-auto text-[12px] text-slate-500">{doing.length ? capital((afterClosing ? [t("closing turn"), ...doing] : doing).join(" · ")) : t("Nothing ticked")}</span>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-1.5 hover:bg-raised">
          {t("Cancel")}
        </button>
        <button
          type="button"
          disabled={!ready}
          title={!afterClosing && committing && !message.trim() ? t("The commit needs a message") : undefined}
          onClick={() => void (afterClosing ? close() : finish())}
          className="flex items-center gap-1.5 rounded-md bg-brand-fill px-3 py-1.5 font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-50"
        >
          {afterClosing ? <Send className="size-3.5" /> : <CheckCheck className="size-3.5" />}
          {afterClosing ? t("Start the closing turn") : t("Finish now")}
        </button>
      </div>
    </DialogFrame>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** How many names are shown before "n more". */
const NAMED = 5;
const names = (paths: string[]) => paths.slice(0, NAMED).map((p) => p.replace(/^\.scratch\//, "")).join(" · ") + (paths.length > NAMED ? ` · ${t("{n} more", { n: paths.length - NAMED })}` : "");

/** One heading style for every part of the panel (user, 2026-12-19: the texts looked alike and then again not). */
function Heading({ note, children }: { note?: string; children: React.ReactNode }) {
  return (
    <h3 className="flex min-w-0 items-baseline gap-2 text-[10.5px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
      <span className="shrink-0">{children}</span>
      {note && <span className="truncate font-normal tracking-normal normal-case">{note}</span>}
    </h3>
  );
}

/** One of the things finishing does, as a tile: its place in the order, what it is, its ticks. */
function Task({ n, icon: Icon, title, children }: { n: number; icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-2 rounded-md border border-line px-3 py-2.5">
      <span className="flex items-center gap-2 font-medium text-slate-100">
        <span className="grid size-4 shrink-0 place-items-center rounded-full bg-raised text-[10px] font-semibold text-slate-300">{n}</span>
        <Icon className="size-3.5 shrink-0 text-slate-400" />
        {title}
      </span>
      {children}
    </div>
  );
}

const Quiet = ({ children }: { children: React.ReactNode }) => <p className="text-[12px] text-slate-500">{children}</p>;

/** One of the two ways to finish: a choice with what it does in full. */
function Way({ on, onPick, title, children }: { on: boolean; onPick: () => void; title: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onPick}
      className={`flex gap-2.5 rounded-md border px-3 py-2.5 text-left ${on ? "border-ai/70 bg-ai/[0.08]" : "border-line hover:bg-raised"}`}
    >
      <span className={`mt-0.5 grid size-3.5 shrink-0 place-items-center rounded-full border ${on ? "border-ai" : "border-slate-500"}`}>{on && <span className="size-1.5 rounded-full bg-ai" />}</span>
      <span className="flex min-w-0 flex-col gap-1 text-[12.5px] text-slate-400">
        <span className="text-[13px] font-medium text-slate-100">{title}</span>
        <span>{children}</span>
      </span>
    </button>
  );
}

function Tick({ on, set, label, detail }: { on: boolean; set: (on: boolean) => void; label: string; detail?: string }) {
  return (
    <label className="flex cursor-pointer gap-2">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 accent-[var(--color-ai)]" />
      <span className="flex min-w-0 flex-col">
        <span className="text-slate-200">{label}</span>
        {detail && <span className="text-[12px] break-words text-slate-500">{detail}</span>}
      </span>
    </label>
  );
}
