// "Delete conversation history…" (was "Clean up…") under "Whole session" (user, 2026-12-17): says what goes and how much, before anything goes.
// The conversation CodeDeck kept of the session goes, and the session leaves the list; on request also the
// files it laid into `.scratch/`, to the trash.

import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { forgetSession, scratchList, scratchTrash, talkForget, talkLogSize, type Session, type WorkFile } from "../../../backend";
import { useSessionMarks } from "../../../assistant";
import { plural, t } from "../../../i18n";
import { DialogFrame } from "../../DialogFrame";
import { size } from "../units";
import { useTalk } from "../../../talk";

/** How many of its files are named before "and n more". */
const NAMED = 6;

export function CleanUpDialog({ session, onClose }: { session: Session; onClose: () => void }) {
  const turns = useTalk(session.id).talk.turns.length;
  const marks = useSessionMarks();
  const [bytes, setBytes] = useState<number | null | undefined>(undefined);
  const [files, setFiles] = useState<WorkFile[] | null>(null);
  const [withFiles, setWithFiles] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Still held: its conversation is being written; it goes once the session has ended
  const runs = session.status !== "ended" && session.doors[0] === "deck";
  useEffect(() => {
    void talkLogSize(session.id).then(setBytes, () => setBytes(null));
    void scratchList()
      .then((all) => setFiles(all.filter((f) => marks.writer(f.path, f.files !== undefined) === session.id)))
      .catch(() => setFiles([]));
  }, [session.id]);
  const filesBytes = (files ?? []).reduce((sum, f) => sum + f.size, 0);
  const clean = async () => {
    setBusy(true);
    setFailed(null);
    try {
      if (withFiles && files?.length) await scratchTrash(files.map((f) => f.path));
      await talkForget(session.id);
      await forgetSession(session.id);
      onClose();
    } catch (e) {
      setFailed(String(e));
      setBusy(false);
    }
  };
  const name = session.title ?? t("AI session");
  return (
    <DialogFrame label={t("Delete conversation history")} onClose={onClose} className="w-[30rem] gap-3 p-5">
      <p className="text-[15px] font-semibold text-slate-100">{t("Delete the conversation history of “{name}”", { name })}</p>
      <div className="flex flex-col gap-1.5">
        <p>
          {bytes === undefined
            ? t("CodeDeck kept its conversation …")
            : bytes === null
              ? t("CodeDeck kept no conversation of it.")
              : t("CodeDeck kept its conversation: {turns}, {size}. It goes, and the session leaves the list.", { turns: plural(turns, "turn"), size: size(bytes) })}
        </p>
        <p className="text-slate-500">{t("What the coding agent keeps of it stays; continued, it goes on in its terminal.")}</p>
      </div>
      <label className={`flex gap-2.5 rounded-lg border border-line px-3 py-2.5 ${files?.length ? "cursor-pointer hover:bg-raised/40" : "opacity-60"}`}>
        <input type="checkbox" className="mt-0.5" checked={withFiles} disabled={!files?.length} onChange={(e) => setWithFiles(e.target.checked)} />
        <span className="flex min-w-0 flex-col gap-1">
          <span className="text-slate-100">
            {files === null
              ? t("Also its files in .scratch/ …")
              : files.length
                ? t("Also its files in .scratch/: {files}, {size}", { files: plural(files.length, "file"), size: size(filesBytes) })
                : t("It laid no files into .scratch/.")}
          </span>
          <span className="text-[12px] text-slate-500">
            {t("Drafts, scripts and pictures this session put into the scratch folder, as far as CodeDeck saw it write them; they go to the trash. Files in the project itself stay: you find them in Changes.")}
          </span>
          {!!files?.length && (
            <span className="text-[12px] text-slate-400">
              {files
                .slice(0, NAMED)
                .map((f) => f.path.replace(/^\.scratch\//, ""))
                .join(" · ")}
              {files.length > NAMED && ` · ${t("{n} more", { n: files.length - NAMED })}`}
            </span>
          )}
        </span>
      </label>
      {runs && <p className="text-changed">{t("The session still runs: end it first, then clean it up.")}</p>}
      {failed && <p className="selectable text-problem">{failed}</p>}
      <div className="mt-1 flex justify-end gap-2">
        <button type="button" onClick={onClose} className="rounded-md border border-line px-3 py-1.5 hover:bg-raised">
          {t("Cancel")}
        </button>
        <button
          type="button"
          disabled={busy || runs || bytes === undefined}
          onClick={() => void clean()}
          className="flex items-center gap-1.5 rounded-md border border-problem/60 bg-problem/15 px-3 py-1.5 text-slate-100 hover:bg-problem/25 disabled:opacity-50"
        >
          <Trash2 className="size-3.5" />
          {t("Delete history")}
        </button>
      </div>
    </DialogFrame>
  );
}
