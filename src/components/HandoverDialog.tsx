import { useMemo, useState } from "react";
import type { HarnessInfo, Session } from "../backend";
import { startHandover, type HandoverRequest } from "../backend";
import { useAccounts } from "../accounts";
import { GAP, giveTo, inDeck, reviewFile, reviewPrefs, showWhenStarted, useNewPlace, wholePrompt } from "../review";
import { useReviewFacts } from "../windowFacts";
import { t } from "../i18n";
import { reviewChoices } from "./ReviewPicker";
import { sessionName } from "../assistant";
import { DialogFrame } from "./DialogFrame";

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
  /** Running sessions it may go to, the suggested one first (only a way back: work given back after a
   *  relief); and whether a new one is offered */
  running: Session[];
  newSession: boolean;
  /** An account a new session should not be in (the one that runs out, for a relief) */
  avoid?: string | null;
}

/** The subject from the user's words: their first line, without a leading "Plan this:" and the like. */
function subjectOf(text: string): string {
  const line = text.split("\n").map((l) => l.trim()).find((l) => l && !l.includes(GAP)) ?? "";
  return line.replace(/^[^:]{0,40}:\s*/, "").slice(0, 60) || t("Feature");
}

/**
 * The one dialog for handovers other than reviews: the request in the user's words (a gap to fill,
 * nothing starts while it is there), and who takes it: a new session in an account, in the deck or in
 * its terminal (it starts with the request), or, on a way back, the session that runs already (see
 * `giveTo`: straight into its conversation in the deck, else through the clipboard).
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
  const { sessions } = useReviewFacts();
  const taker = to?.startsWith("s:") ? spec.running.find((s) => s.id === to.slice(2)) : undefined;
  const account = to?.startsWith("a:") ? choices.find((a) => a.dir === to.slice(2)) : undefined;
  const place = useNewPlace(harnesses.find((h) => h.id === account?.harness));
  const [deckChosen, setDeck] = useState<boolean | null>(null);
  const deck = place.can && (deckChosen ?? place.offered);
  const gap = text.includes(GAP);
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
        prompt: "", // the request itself, set below
        text: `# ${spec.heading}\n\n${text.trim()}\n\n${spec.extra}\n`,
        file: reviewFile(`${subject}-${spec.kind}`),
      };
      // The request itself, given to a running session or as a new one's first prompt
      request.prompt = wholePrompt(request.text);
      if (taker) {
        // In the click: the clipboard is only there while it counts
        await giveTo(project, taker, request);
      } else {
        await startHandover(project, to.slice(2), { ...request, deck });
        if (deck) showWhenStarted(sessions);
      }
      onClose();
    } catch (e) {
      setBusy(false);
      onError(e);
    }
  };
  return (
    <DialogFrame label={spec.heading} onClose={onClose} className="max-h-full w-[600px] gap-3 overflow-y-auto p-4">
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
                {t("the running session “{who}”", { who: sessionName(s) })}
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
            {taker
              ? inDeck(taker)
                ? t("The instruction goes straight into its conversation in the deck.")
                : t("The instruction goes to the clipboard and the session opens, in its desktop app where it can be reached there, else in its terminal: paste it there and send it.")
              : spec.readOnly
                ? t("It starts only reading, with the request as its first prompt.")
                : t("It starts with the request as its first prompt.")}
          </span>
        </label>
        {account && (
          <div className="flex flex-col gap-1">
            <span className="text-[12px] text-slate-500">{t("Where it runs")}</span>
            <PlaceChoice can={place.can} deck={deck} onChange={setDeck} />
          </div>
        )}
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
    </DialogFrame>
  );
}

/** Where a new session runs: in the deck (where its tool can be led from there) or in its terminal. */
export function PlaceChoice({ can, deck, onChange }: { can: boolean; deck: boolean; onChange: (deck: boolean) => void }) {
  const options: [boolean, string, boolean][] = [
    [true, t("In the deck"), !can],
    [false, t("In a terminal"), false],
  ];
  return (
    <div role="radiogroup" aria-label={t("Where it runs")} className="flex flex-wrap gap-1">
      {options.map(([v, label, off]) => (
        <button
          key={label}
          type="button"
          role="radio"
          aria-checked={deck === v}
          disabled={off}
          title={off ? t("Its tool cannot be led from the deck, or that is switched off under Settings → Coding agents") : undefined}
          onClick={() => onChange(v)}
          className={`rounded-full border px-2 py-0.5 text-[12px] disabled:opacity-40 ${deck === v ? "border-ai/60 bg-ai/15 text-slate-50" : "border-overlay-line text-slate-300 hover:bg-overlay-hover"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
