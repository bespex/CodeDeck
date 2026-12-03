// Pieces of showing a change: the commands an action runs, Dirq, a file's diff with line comments.

import { createContext, Fragment, useContext, useEffect, useState } from "react";
import { MessageSquarePlus, X } from "lucide-react";
import { hasDiffViewer, type FileStatus, type RepoStatus } from "../../backend";
import { commandLine, type Steps } from "../../git";
import type { FileDiff } from "../../diff";
import { addNote, NoteSessionContext, notes as noteList, removeNote, type Note } from "../../notes";
import { useAttachEnabled } from "../../attachments";
import { useSessionMarks } from "../../assistant";
import { t } from "../../i18n";

export function Commands({ steps }: { steps: Steps }) {
  return (
    <span className="mt-1 flex flex-col font-mono text-[11px] text-slate-400">
      {steps.map((args, i) => (
        <span key={i}>$ {commandLine(args)}</span>
      ))}
    </span>
  );
}

/** Files inside an untracked folder have no status line of their own; they are new as well. */
export function inUntrackedDir(repo: RepoStatus, path: string): FileStatus | undefined {
  const dir = repo.files.find((f) => f.dir && (f.path === "" || path.startsWith(`${f.path}/`)));
  return dir && { path, state: "?", staged: false, dir: false };
}

let dirqInstalled: Promise<boolean> | null = null;

/** Whether Dirq, the side-by-side diff viewer of be spex (Qiew), is installed; asked once. */
export function useDirq(): boolean {
  const [installed, setInstalled] = useState(false);
  useEffect(() => {
    dirqInstalled ??= hasDiffViewer().catch(() => false);
    void dirqInstalled.then(setInstalled);
  }, []);
  return installed;
}

/**
 * Where the change shown can be opened in Dirq, if it is installed: the whole patch, at one file
 * (`path`, repository-relative) or at its start. With Dirq the diffs are read there, not here: a
 * file's row only opens it, on a double click (user, 2026-11-22).
 */
export interface DirqTarget {
  open: (path?: string) => Promise<void>;
}
export const DirqContext = createContext<DirqTarget | null>(null);

/**
 * @param missing what to say when the patch has nothing for this file (it was cut off)
 * @param notePath the file's project-relative path: with it, lines can be commented for the next prompt
 */
export function DiffBody({ file, missing, notePath }: { file: FileDiff | undefined; missing?: string; notePath?: string }) {
  const notes = noteList.use();
  const offered = useAttachEnabled();
  if (!file) {
    return (
      <p className="border-t border-line px-3 py-2 text-[12px] text-slate-500">
        {missing ?? t("The diff is too long to show here.")}
      </p>
    );
  }
  if (file.binary) return <p className="border-t border-line px-3 py-2 text-[12px] text-slate-500">{t("Binary file")}</p>;
  if (file.hunks.length === 0) {
    return (
      <p className="border-t border-line px-3 py-2 text-[12px] text-slate-500">
        {file.status === "R" ? t("Same content, only its place changed") : t("No lines changed")}
      </p>
    );
  }
  return (
    <div className="selectable overflow-x-auto border-t border-line bg-base font-mono text-[12px] leading-[19px]">
      <table className="w-full border-collapse">
        <tbody>
          {file.hunks.map((hunk, h) => (
            <HunkRows key={h} hunk={hunk} notePath={offered ? notePath : undefined} notes={notePath ? notes.filter((n) => n.path === notePath) : []} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function HunkRows({ hunk, notePath, notes }: { hunk: FileDiff["hunks"][number]; notePath?: string; notes: Note[] }) {
  /** The line (new side) a comment is being written for */
  const [draft, setDraft] = useState<number | null>(null);
  // Who the comment is preferably for: the session of the turn shown, else the one that wrote the file last
  const turnSession = useContext(NoteSessionContext);
  const { writer } = useSessionMarks();
  return (
    <>
      <tr className="bg-panel/60 text-slate-500">
        <td colSpan={3} className="px-3 py-0.5 text-[11px]">
          {hunk.context || "…"}
        </td>
      </tr>
      {hunk.lines.map((line, i) => {
        if (line.kind === "note") {
          return (
            <tr key={i}>
              <td colSpan={3} className="px-3 text-[11px] text-slate-500 italic">
                {line.text}
              </td>
            </tr>
          );
        }
        // Only lines that are in the file now can be pointed at
        const at = line.kind === "del" ? undefined : line.new;
        const said = at === undefined ? [] : notes.filter((n) => n.line === at);
        const canNote = notePath !== undefined && at !== undefined && draft !== at;
        return (
          <Fragment key={i}>
            <tr className={`group/line ${line.kind === "add" ? "bg-added/10" : line.kind === "del" ? "bg-problem/10" : ""}`}>
              <td className="w-10 pr-2 text-right text-slate-600 select-none">{line.old ?? ""}</td>
              <td className="relative w-10 pr-2 text-right text-slate-600 select-none">
                {line.new ?? ""}
                {canNote && (
                  <button
                    type="button"
                    aria-label={t("Comment line {n} for the next prompt", { n: at })}
                    title={t("Comment this line for the next prompt")}
                    onClick={() => setDraft(at!)}
                    className="absolute inset-y-0 right-0 hidden w-7 items-center justify-center rounded-sm bg-brand-fill text-on-accent group-hover/line:flex hover:bg-brand-fill-hover focus-visible:flex"
                  >
                    <MessageSquarePlus className="size-3.5" />
                  </button>
                )}
              </td>
              <td className="pr-4 whitespace-pre text-slate-300">
                <span
                  className={`inline-block w-4 select-none ${line.kind === "add" ? "text-added" : line.kind === "del" ? "text-problem" : "text-slate-700"}`}
                >
                  {line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}
                </span>
                {line.text}
              </td>
            </tr>
            {said.map((note) => (
              <tr key={`n${note.id}`}>
                <td colSpan={3} className="area-you px-3 py-1.5 font-sans text-[12px] leading-[18px]">
                  <div className="flex max-w-3xl items-start gap-2 border-l-2 border-brand pl-2">
                    <p className="min-w-0 flex-1 whitespace-pre-wrap text-slate-100">{note.text}</p>
                    <span className="shrink-0 text-[11px] text-brand-soft">{t("attached")}</span>
                    <button
                      type="button"
                      aria-label={t("Remove this comment")}
                      title={t("Remove this comment")}
                      onClick={() => removeNote(note.id)}
                      className="shrink-0 rounded p-0.5 text-slate-500 hover:bg-raised hover:text-slate-100"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {notePath !== undefined && at !== undefined && draft === at && (
              <tr>
                <td colSpan={3} className="area-you px-3 py-2 font-sans text-[12px]">
                  <NoteForm
                    onCancel={() => setDraft(null)}
                    onAdd={(text) => {
                      addNote(notePath, at, line.text, text, turnSession ?? writer(notePath));
                      setDraft(null);
                    }}
                  />
                </td>
              </tr>
            )}
          </Fragment>
        );
      })}
    </>
  );
}

/** Writing a comment on one line; it goes out with the next prompt. */
function NoteForm({ onAdd, onCancel }: { onAdd: (text: string) => void; onCancel: () => void }) {
  const [text, setText] = useState("");
  const ready = text.trim().length > 0;
  return (
    <div className="flex max-w-3xl flex-col gap-1.5">
      <textarea
        autoFocus
        value={text}
        rows={2}
        placeholder={t("What should change here?")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") onCancel();
          if (e.key === "Enter" && e.ctrlKey && ready) {
            e.preventDefault();
            onAdd(text);
          }
        }}
        className="selectable block w-full resize-y rounded-md border border-line bg-base px-2 py-1 leading-[18px] text-slate-100 outline-none placeholder:text-slate-600 focus:border-brand"
      />
      <div className="flex items-center gap-2">
        <span className="text-[11px] text-slate-500">{t("Attached to your next prompt, with the file, the line and its text.")}</span>
        <button type="button" onClick={onCancel} className="ml-auto rounded-md border border-line px-2 py-0.5 text-slate-300 hover:bg-raised">
          {t("Cancel")}
        </button>
        <button
          type="button"
          aria-disabled={!ready}
          title={t("Ctrl+Enter")}
          onClick={() => ready && onAdd(text)}
          className="rounded-md bg-brand-fill px-2.5 py-0.5 font-medium text-on-accent not-aria-disabled:hover:bg-brand-fill-hover aria-disabled:cursor-default aria-disabled:opacity-40"
        >
          {t("Attach to next prompt")}
        </button>
      </div>
    </div>
  );
}

/** `+12 −3`, nothing for zero; binary files have no lines. */
export function LineCounts({ added, removed }: { added: number | null; removed: number | null }) {
  return (
    <span className="shrink-0 font-mono text-[11px]">
      {added ? <span className="text-added">+{added} </span> : null}
      {removed ? <span className="text-problem">−{removed}</span> : null}
    </span>
  );
}
