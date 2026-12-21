import { useMemo, useState } from "react";
import { Forward } from "lucide-react";
import { startHandover, type HarnessInfo } from "../backend";
import { useAccounts } from "../accounts";
import { reviewFile, showWhenStarted, useNewPlace, wholePrompt } from "../review";
import { PlaceChoice } from "./HandoverDialog";
import { reviewChoices } from "./ReviewPicker";
import { AccountMark } from "./ProjectMark";
import { lang, t } from "../i18n";
import { inLanguage } from "../userLanguage";
import { baseName } from "../paths";
import { DialogFrame } from "./DialogFrame";
import { store } from "../store";
import { useReviewFacts } from "../windowFacts";

// "Pass on to …" (E7, T33; docs/ENTSCHLACKEN.md 7): a file (a plan, a concept, a list of findings)
// goes to a new session as its task: the session starts with the file named in its first prompt.
// Checking the work afterwards is a second opinion against the same file.

const asked = store<string | null>(null);

/** Opens the dialog for a project-relative file (the file list's menu). */
export function askPassOn(path: string) {
  asked.set(path);
}


/** Where the dialog opens, once in the project window. */
export function PassOnHost() {
  const { project, harnesses } = useReviewFacts();
  const path = asked.use();
  if (!path) return null;
  return (
    <PassOnDialog
      project={project}
      path={path}
      harnesses={harnesses}
      onClose={() => {
        asked.set(null);
      }}
    />
  );
}

function PassOnDialog({ project, path, harnesses, onClose }: { project: string; path: string; harnesses: HarnessInfo[]; onClose: () => void }) {
  const { sessions } = useReviewFacts();
  const accounts = useAccounts();
  const choices = useMemo(() => reviewChoices(accounts, harnesses, { harness: null, account: null }), [accounts, harnesses]);
  const [account, setAccount] = useState<string | null>(null);
  const chosen = account ?? choices.find((a) => a.connected)?.dir ?? null;
  const place = useNewPlace(harnesses.find((h) => h.id === choices.find((a) => a.dir === chosen)?.harness));
  const [deckChosen, setDeck] = useState<boolean | null>(null);
  const deck = place.can && (deckChosen ?? place.offered);
  const [what, setWhat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = baseName(path);
  const start = () => {
    if (!chosen) return;
    setBusy(true);
    // In English, as all a session gets from CodeDeck
    const text = `${inLanguage(lang, `# Passed on\n\nRead the file \`${path}\` and ${what.trim() || "do what it describes"}.`)}\n`;
    void startHandover(project, chosen, {
      kind: "pass",
      role: null,
      readOnly: false,
      subject: name,
      title: name,
      purpose: what.trim() || null,
      from: null,
      prompt: wholePrompt(text),
      text,
      file: reviewFile(`${name}-pass`),
      deck,
    })
      .then(() => {
        if (deck) showWhenStarted(sessions);
        onClose();
      })
      .catch((e) => {
        setBusy(false);
        setError(String(e));
      });
  };
  const chip = (on: boolean) => `flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] disabled:opacity-40 ${on ? "border-ai/60 bg-ai/15 text-slate-50" : "border-overlay-line text-slate-300 hover:bg-overlay-hover"}`;
  const title = t("Pass on “{file}”", { file: name });
  return (
    <DialogFrame label={title} onClose={onClose} className="max-h-full w-[500px] gap-3 overflow-y-auto p-4">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-slate-100">
            <Forward className="size-4 text-ai" />
            {title}
          </h2>
          <p className="text-[12px] text-slate-400">{t("A new session starts with this file as its task. To check its work afterwards, ask for a second opinion against the same file.")}</p>
          <div role="radiogroup" aria-label={t("Who")} className="flex flex-wrap gap-1">
            {choices.map((a) => (
              <button key={a.dir} type="button" role="radio" aria-checked={chosen === a.dir} disabled={!a.connected} onClick={() => setAccount(a.dir)} className={chip(chosen === a.dir)}>
                <AccountMark account={a} size={12} />
                {harnesses.find((h) => h.id === a.harness)?.shortName} · {a.name}
              </button>
            ))}
          </div>
          <PlaceChoice can={place.can} deck={deck} onChange={setDeck} />
          <input
            value={what}
            onChange={(e) => setWhat(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && !busy && chosen && start()}
            autoFocus
            placeholder={t("optional: what to do with it (else: what it describes)")}
            className="w-full rounded-md border border-overlay-line bg-base px-2 py-1 text-[13px] text-slate-100 outline-none placeholder:text-slate-600 focus:border-slate-500"
          />
          {error && <p className="text-[12px] text-problem">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
              {t("Cancel")}
            </button>
            <button type="button" disabled={busy || !chosen} onClick={start} className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40">
              {t("Start")}
            </button>
          </div>
      </DialogFrame>
  );
}
