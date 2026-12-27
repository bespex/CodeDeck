// At the foot of an answer (I29, user 2026-12-17): copy it as Markdown, and show it in Marq, live. Marq gets
// the text over its standard input (`marq --stdin --title …`, apps.rs): while the turn still writes, each new
// version replaces the shown one. Closed by the user, the window is simply gone, no error; the eye is offered
// again. Only where Marq can do that (`marq_live_can`, asked once per start).

import { useEffect, useState } from "react";
import { Check, Copy, Eye } from "lucide-react";
import { marqCommentsCan, marqLive, marqLiveCan, marqLiveOpen } from "../../../backend";
import { t } from "../../../i18n";
import { store } from "../../../store";
import { useGlance } from "./glance";

// Asked once per window: the backend asks Marq once per start anyway
const marqCan = store<boolean>(false);
let asked = false;
// Whether its blocks can be commented there, the comments coming back to the field (`answerNotes.ts`)
const comments = store<boolean>(false);
const useMarqCan = () => {
  if (!asked) {
    asked = true;
    void marqLiveCan().then((yes) => marqCan.set(yes), () => marqCan.set(false));
    void marqCommentsCan().then((yes) => comments.set(yes), () => comments.set(false));
  }
  return { can: marqCan.use(), comments: comments.use() };
};

export function AnswerTools({ text, done, viewKey, title }: { text: string; done: string | null; viewKey: string; title: string }) {
  const { can, comments: commentable } = useMarqCan();
  // Reading it at length and commenting on it belongs into its project
  const glance = useGlance();
  const marq = can && !glance;
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  // Opened before (another view of the same turn, or before the panel was drawn again): still open?
  // Also when the window comes back to the front: the Marq window may have been closed meanwhile
  useEffect(() => {
    if (!marq) return;
    const ask = () => void marqLiveOpen(viewKey).then(setOpen, () => setOpen(false));
    ask();
    window.addEventListener("focus", ask);
    return () => window.removeEventListener("focus", ask);
  }, [marq, viewKey]);
  // Live: each new version of the answer goes to the open window; a window the user closed ends it here
  useEffect(() => {
    if (!open) return;
    void marqLive(viewKey, title, text, false).then(setOpen, () => setOpen(false));
  }, [text]);
  const show = () => {
    setFailed(null);
    marqLive(viewKey, title, text, true).then(setOpen, (e) => setFailed(String(e)));
  };
  const copy = () => {
    void navigator.clipboard.writeText(done ?? text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div className="mt-1 flex items-center justify-end gap-3">
      {failed && <span className="selectable mr-auto text-[11px] text-problem">{failed}</span>}
      {marq && (
        <button
          type="button"
          onClick={show}
          title={open ? (commentable ? t("Open in Marq: comment on its blocks there, the comments go with your next prompt") : t("Open in Marq: it follows the answer as it grows")) : t("Show the answer in Marq")}
          aria-pressed={open}
          className={`flex h-6 items-center gap-1.5 rounded px-1.5 text-[11px] hover:bg-raised hover:text-slate-100 ${open ? "text-ai" : "text-slate-400"}`}
        >
          <Eye className="size-3.5" />
          {open ? t("Open in Marq") : t("View in Marq")}
        </button>
      )}
      <button type="button" onClick={copy} title={t("Copy the answer as Markdown")} aria-label={t("Copy the answer as Markdown")} className="grid size-6 place-items-center rounded text-slate-500 hover:bg-raised hover:text-slate-100">
        {copied ? <Check className="size-3.5 text-ok" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}
