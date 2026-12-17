// "Finish…" beside "Hand on to a new session" (user, 2026-12-17): the session's work left in order before it ends. One panel
// with what is still open, each line a state and, where something would happen, a tick with a sensible default:
// a last look at its changes, the commit, its throwaway files in `.scratch/`, ending it. Nothing happens
// without a tick, nothing is pushed (user), files go to the trash. The closing turn, in which the session
// tidies up itself (plan, notes, its own throwaway files, a commit message), is a deliberate action of its
// own: a button, never sent by default (user).

import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, CheckCheck, ClipboardCopy, Flag, Send } from "lucide-react";
import { gitAction, scratchList, scratchTrash, stopSession, type Session, type WorkFile } from "../../../backend";
import { useSessionMarks } from "../../../assistant";
import { draftsOf } from "../../../drafts";
import { commitSteps } from "../../../git";
import { plural, t } from "../../../i18n";
import { useHintFiles } from "../../../markers";
import { useReviewed } from "../../../reviewed";
import { say, useTalk } from "../../../talk";
import { answerOf } from "../../../talkModel";
import { useUncommitted } from "../../../uncommitted";
import { openView } from "../../../view";
import { DialogFrame } from "../../DialogFrame";
import { useFlagOpen } from "../LookCard";

/** What the session is asked in its closing turn; it goes to the AI, so it is not translated. */
export const FINISH_ASK = `We are finishing this session. Before it ends, please leave the work in order:
- Bring the project's plan up to date (TODO, roadmap, if the project has them): tick off what is done, add what we found that is still open.
- Note in the project's documentation what a later session has to know from this one, where the project keeps such notes.
- Delete the throwaway scripts and test data you put into .scratch/; keep drafts and anything I should look at.
- Do not commit. Propose a commit message for everything uncommitted instead, in a fenced block marked commit:

\`\`\`commit
<subject line>

<body, if needed>
\`\`\`

Answer briefly with what you did, then the commit message.`;

/** The commit message the session proposed in its closing turn, from a block marked `commit`. */
export function proposedMessage(answer: string | null): string | null {
  const found = answer?.match(/```commit[^\n]*\n([\s\S]*?)```/);
  return found ? found[1].trim() || null : null;
}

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
  const [trashDrafts, setTrashDrafts] = useState(false);

  const canStop = session.actions.includes("stop") && session.status !== "ended";
  const [end, setEnd] = useState(canStop);

  // The closing turn: asked on purpose. In the deck it is found by its prompt, also when the panel is
  // opened again later, and its answer brings the commit message along
  const [copied, setCopied] = useState(false);
  const closing = [...talk.turns].reverse().find((turn) => turn.prompt.trim() === FINISH_ASK.trim());
  const proposed = closing?.done ? proposedMessage(answerOf(closing)) : null;
  useEffect(() => {
    if (proposed && !message.trim()) setMessage(proposed);
  }, [proposed]);
  const askClosing = async () => {
    if (inDeck) return say(session.id, { kind: "prompt", text: FINISH_ASK });
    await navigator.clipboard.writeText(FINISH_ASK);
    setCopied(true);
  };

  const trash = [...(trashLoose ? loose.map((f) => f.path) : []), ...(trashDrafts ? drafts.map((d) => d.path) : [])];
  const committing = commit && repos.length > 0;
  const doing = [committing && t("commit"), trash.length > 0 && t("move {files} to the trash", { files: plural(trash.length, "entry", "entries") }), end && canStop && t("end it")].filter(Boolean) as string[];
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const finish = async () => {
    setBusy(true);
    setFailed(null);
    try {
      if (trash.length) await scratchTrash(trash);
      if (committing) {
        for (const repo of repos) {
          for (const args of commitSteps(repo, message)) {
            const result = await gitAction(repo.path, args);
            if (!result.ok) throw new Error(`${repo.name}: ${result.output}`);
          }
        }
      }
      if (end && canStop) await stopSession(root, session.id, false);
      onClose();
    } catch (e) {
      setFailed(String(e instanceof Error ? e.message : e));
      setBusy(false);
    }
  };
  const ready = resting && !busy && doing.length > 0 && (!committing || message.trim().length > 0);
  const name = session.title ?? t("AI session");

  return (
    <DialogFrame label={t("Finish")} onClose={onClose} className="w-[34rem] max-w-[calc(100vw-32px)] gap-3 p-5">
      <div className="flex flex-col gap-1">
        <p className="text-[15px] font-semibold text-slate-100">{t("Finish “{name}”", { name })}</p>
        <p className="text-slate-500">{t("What is still open before the session ends. Nothing happens without a tick; nothing is pushed.")}</p>
      </div>

      {!resting && <p className="rounded-md border border-changed/50 px-3 py-2 text-changed">{session.status === "waiting" ? t("The session waits for your answer: finish once it rests.") : t("The session is still at work: finish once it rests.")}</p>}

      <Part title={t("Closing turn")} note={t("optional, on purpose")}>
        <p className="text-slate-400">{t("The session tidies up itself: brings the plan up to date, notes what a later session must know, deletes its throwaway files and proposes a commit message. It does not commit.")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={session.status === "ended" || (!!closing && !closing.done)}
            onClick={() => void askClosing().catch((e) => setFailed(String(e)))}
            className="flex items-center gap-1.5 rounded-md border border-ai/50 bg-ai/[0.1] px-2.5 py-1 text-slate-100 hover:bg-ai/20 disabled:opacity-50"
          >
            {inDeck ? <Send className="size-3.5 text-ai" /> : <ClipboardCopy className="size-3.5 text-ai" />}
            {inDeck ? t("Ask for the closing turn") : t("Copy the closing turn")}
          </button>
          {copied && <span className="text-[12px] text-slate-400">{t("Copied: paste it where the session runs, then come back.")}</span>}
          {closing && !closing.done && <span className="text-[12px] text-slate-400">{t("Asked: the session is at it …")}</span>}
          {closing?.done && <span className="flex items-center gap-1 text-[12px] text-slate-300"><CheckCheck className="size-3.5 text-ok" />{proposed ? t("Done; its commit message is below.") : t("Done.")}</span>}
        </div>
      </Part>

      <Part title={t("Last look")}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="text-slate-200">{mine.length === 0 ? t("Nothing uncommitted") : t("{files}, {seen} viewed", { files: plural(mine.length, "file", "files"), seen: `${viewed}/${mine.length}` })}</span>
          {flags > 0 && (
            <span className="flex items-center gap-1 text-changed">
              <Flag className="size-3" />
              {t("{n} to look at", { n: flags })}
            </span>
          )}
          {comments > 0 && <span className="font-mono text-[11px] text-ai">@ai {t("{n} open", { n: comments })}</span>}
          {mine.length > 0 && (
            <button type="button" onClick={() => (openView("changes"), onClose())} className="action-text ml-auto flex items-center gap-1 rounded px-1 text-[12px] text-slate-300">
              <ArrowUpRight className="size-3" />
              {t("View in Changes")}
            </button>
          )}
        </div>
      </Part>

      <Part title={t("Commit")}>
        {repos.length === 0 ? (
          <p className="text-slate-500">{t("Nothing of it to commit.")}</p>
        ) : (
          <>
            <Tick on={commit} set={setCommit} label={repos.length === 1 ? t("Commit everything uncommitted in {repo}", { repo: repos[0].name }) : t("Commit everything uncommitted in {repos}", { repos: repos.map((r) => r.name).join(", ") })} />
            {others.length > 0 && <p className="text-[12px] text-changed">{t("That takes {files} along that this session did not change (another session's or yours).", { files: plural(others.length, "file", "files") })}</p>}
            {commit && (
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={3}
                placeholder={t("Commit message")}
                className="selectable resize-y rounded-md border border-line bg-base px-2 py-1.5 text-[12px] text-slate-100 outline-none placeholder:text-slate-500 focus:border-ai"
              />
            )}
          </>
        )}
      </Part>

      <Part title={t("Its files in .scratch/")}>
        {files === null ? (
          <p className="text-slate-500">{t("Looking …")}</p>
        ) : files.length === 0 ? (
          <p className="text-slate-500">{t("It laid no files into .scratch/.")}</p>
        ) : (
          <>
            {loose.length > 0 && <Tick on={trashLoose} set={setTrashLoose} label={t("Loose files to the trash: {files}", { files: plural(loose.length, "file", "files") })} detail={names(loose.map((f) => f.path))} />}
            {drafts.length > 0 && <Tick on={trashDrafts} set={setTrashDrafts} label={t("Its drafts too: {drafts}", { drafts: plural(drafts.length, "draft", "drafts") })} detail={names(drafts.map((d) => d.path))} />}
          </>
        )}
      </Part>

      <Part title={t("End")}>
        {canStop ? <Tick on={end} set={setEnd} label={t("End the session")} detail={t("Its conversation is kept; Clean up… removes it later.")} /> : <p className="text-slate-500">{session.status === "ended" ? t("It has ended already.") : t("CodeDeck cannot end it from here.")}</p>}
      </Part>

      {failed && <p className="selectable text-problem">{failed}</p>}
      <div className="mt-1 flex items-center justify-end gap-2">
        <span className="mr-auto text-[12px] text-slate-500">{doing.length ? capital(doing.join(" · ")) : t("Nothing ticked")}</span>
        <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-1.5 hover:bg-raised">
          {t("Cancel")}
        </button>
        <button
          type="button"
          disabled={!ready}
          title={committing && !message.trim() ? t("The commit needs a message") : undefined}
          onClick={() => void finish()}
          className="flex items-center gap-1.5 rounded-md bg-brand-fill px-3 py-1.5 font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-50"
        >
          <CheckCheck className="size-3.5" />
          {t("Finish")}
        </button>
      </div>
    </DialogFrame>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** How many names are shown before "n more". */
const NAMED = 5;
const names = (paths: string[]) => paths.slice(0, NAMED).map((p) => p.replace(/^\.scratch\//, "")).join(" · ") + (paths.length > NAMED ? ` · ${t("{n} more", { n: paths.length - NAMED })}` : "");

function Part({ title, note, children }: { title: string; note?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-t border-line pt-2.5">
      <h3 className="flex items-baseline gap-2 text-[10.5px] font-semibold tracking-[0.08em] text-slate-500 uppercase">
        {title}
        {note && <span className="font-normal tracking-normal normal-case">{note}</span>}
      </h3>
      {children}
    </section>
  );
}

function Tick({ on, set, label, detail }: { on: boolean; set: (on: boolean) => void; label: string; detail?: string }) {
  return (
    <label className="flex cursor-pointer gap-2">
      <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} className="mt-0.5 accent-[var(--color-ai)]" />
      <span className="flex min-w-0 flex-col">
        <span className="text-slate-200">{label}</span>
        {detail && <span className="text-[12px] text-slate-500">{detail}</span>}
      </span>
    </label>
  );
}

