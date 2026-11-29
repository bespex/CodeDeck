import { Overlay } from "./Overlay";
import { useEffect, useMemo, useState } from "react";
import type { HarnessInfo, Session } from "../backend";
import { giveHandover, openSession, startHandover, type HandoverRequest } from "../backend";
import { useAccounts } from "../accounts";
import { GAP, pasteText, reviewFile, reviewPrefs, wholePrompt } from "../review";
import { t } from "../i18n";
import { reviewChoices } from "./ReviewPicker";

/** What a handover dialog is for (docs/ARBEITSMODI.md 3): plan, check a plan, build, accept. */
export interface HandoverSpec {
  kind: string;
  /** The role of the session that takes it */
  role: string;
  /** A new session for it starts only reading */
  readOnly: boolean;
  /** The dialog's title, e.g. "Plan a feature" */
  heading: string;
  /** What it is about; `null`: taken from the first line of the user's words */
  subject: string | null;
  /** The new session's title, `{subject}` standing for the subject */
  sessionTitle: string;
  /** The session whose work it is */
  from: string | null;
  /** The request as offered, in the user's language, with the gap `[…]` the user fills */
  template: string;
  /** What CodeDeck adds below the user's words, for the taker (English) */
  extra: string;
  /** Running sessions it may go to, the suggested one first; and whether a new one is offered */
  running: Session[];
  newSession: boolean;
  /** An account a new session should not be in (the one that runs out, for a relief) */
  avoid?: string | null;
}

/** The subject from the user's words: their first line, without a leading "Plan this:" and the like. */
export function subjectOf(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l && !l.includes(GAP)) ?? "";
  return line.replace(/^[^:]{0,40}:\s*/, "").slice(0, 60) || t("Feature");
}

/**
 * The one dialog for handovers other than reviews: the request in the user's words (a gap to fill,
 * nothing starts while it is there), and who takes it: a running session (the request goes on the
 * clipboard, its terminal opens) or a new one in an account (it starts with the request).
 */
export function HandoverDialog({ spec, harnesses, project, onClose, onError }: { spec: HandoverSpec; harnesses: HarnessInfo[]; project: string; onClose: () => void; onError: (e: unknown) => void }) {
  const accounts = useAccounts();
  const choices = useMemo(() => reviewChoices(accounts, harnesses, { harness: null, account: null }), [accounts, harnesses]);
  const prefs = useMemo(() => reviewPrefs(project), [project]);
  const usable = choices.filter((a) => a.connected && a.dir !== spec.avoid);
  const fresh = usable.find((a) => a.dir === prefs.account)?.dir ?? usable[0]?.dir ?? null;
  // `s:<id>` a running session, `a:<dir>` a new one in that account
  const [to, setTo] = useState<string | null>(() => (spec.running[0] ? `s:${spec.running[0].id}` : fresh ? `a:${fresh}` : null));
  const [text, setText] = useState(spec.template);
  const [busy, setBusy] = useState(false);
  const gap = text.includes(GAP);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const go = async () => {
    if (!to) return;
    setBusy(true);
    try {
      const subject = spec.subject ?? subjectOf(text);
      const request: HandoverRequest = {
        kind: spec.kind,
        role: spec.role || null,
        readOnly: spec.readOnly,
        subject,
        title: spec.sessionTitle.replace("{subject}", subject),
        purpose: null,
        from: spec.from,
        prompt: t("Do what the file {file} asks."),
        text: `# ${spec.heading}\n\n${text.trim()}\n\n${spec.extra}\n`,
        file: reviewFile(`${subject}-${spec.kind}`),
      };
      // At once, while the click still counts: after the first wait the window may not write to the
      // clipboard any more (practice test 2026-11-29: NotAllowedError)
      const running = to.startsWith("s:");
      // A running session gets the request itself pasted; a new one starts with a line naming the file
      if (running) request.prompt = wholePrompt(request.text);
      const copied = running ? navigator.clipboard.writeText(pasteText(request.prompt, request.file)) : Promise.resolve();
      if (to.startsWith("s:")) {
        const id = to.slice(2);
        await giveHandover(project, id, request);
        await copied;
        await openSession(project, id, "auto").catch(() => {});
      } else {
        await startHandover(project, to.slice(2), request);
      }
      onClose();
    } catch (e) {
      setBusy(false);
      onError(e);
    }
  };
  const running = to?.startsWith("s:") ?? false;
  return (
    <Overlay>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <div role="dialog" aria-modal="true" aria-label={spec.heading} className="surface-overlay flex max-h-full w-[600px] max-w-full flex-col gap-3 overflow-y-auto rounded-xl p-4 text-[13px] text-slate-300">
        <h2 className="text-[14px] font-semibold text-slate-100">{spec.heading}</h2>
        <label className="flex flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <span className="text-[12px] text-slate-500">{t("Request")}</span>
            <span className="text-[11px] text-slate-500">{t("In your words; replace {gap} with what only you know.", { gap: GAP })}</span>
          </span>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={9}
            className="w-full resize-y rounded-md border border-overlay-line bg-base px-2 py-1.5 text-[13px] text-slate-100 outline-none focus:border-slate-500"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-slate-500">{t("Who takes it")}</span>
          <select value={to ?? ""} onChange={(e) => setTo(e.target.value)} className="max-w-full rounded-md border border-overlay-line bg-base px-1.5 py-0.5 text-slate-200">
            {spec.running.map((s) => (
              <option key={s.id} value={`s:${s.id}`}>
                {t("the running session “{who}”", { who: s.title ?? s.short })}
              </option>
            ))}
            {spec.newSession &&
              choices.map((a) => (
                <option key={a.dir} value={`a:${a.dir}`} disabled={!a.connected || a.dir === spec.avoid}>
                  {t("a new session in {account}", { account: `${a.name} · ${harnesses.find((h) => h.id === a.harness)?.shortName ?? ""}` })}
                  {a.connected ? "" : ` (${t("not connected")})`}
                </option>
              ))}
          </select>
          <span className="text-[11px] text-slate-500">
            {running
              ? t("The instruction goes to the clipboard and the session opens, in its desktop app where it can be reached there, else in its terminal: paste it there and send it.")
              : spec.readOnly
                ? t("It starts only reading, with the request as its first prompt.")
                : t("It starts with the request as its first prompt.")}
          </span>
        </label>
        <p className="text-[11px] text-slate-500">{t("The request goes into a file in .scratch/handovers/ that the prompt names; you find it under Handovers in the Workbench.")}</p>
        <div className="flex items-center justify-end gap-2">
          {gap && <span className="mr-auto text-[11px] text-changed">{t("Replace {gap} with your words first.", { gap: GAP })}</span>}
          <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {t("Cancel")}
          </button>
          <button type="button" disabled={busy || gap || !to || !text.trim()} onClick={() => void go()} className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40">
            {t("Hand over")}
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  );
}
