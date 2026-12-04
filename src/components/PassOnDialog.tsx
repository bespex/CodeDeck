import { Overlay } from "./Overlay";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Forward } from "lucide-react";
import { startHandover, type HarnessInfo } from "../backend";
import { useAccounts } from "../accounts";
import { reviewFile, wholePrompt } from "../review";
import { reviewChoices } from "./ReviewPicker";
import { AccountMark } from "./ProjectMark";
import { t } from "../i18n";

// "Pass on to …" (E7, T33; docs/ENTSCHLACKEN.md 7): a file (a plan, a concept, a list of findings)
// goes to a new session as its task: the session starts with the file named in its first prompt.
// Checking the work afterwards is a second opinion against the same file.

let asked: string | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** Opens the dialog for a project-relative file (the file list's menu). */
export function askPassOn(path: string) {
  asked = path;
  tell();
}

const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

/** Where the dialog opens, once in the project window. */
export function PassOnHost({ project, harnesses }: { project: string; harnesses: HarnessInfo[] }) {
  const path = useSyncExternalStore(subscribe, () => asked);
  if (!path) return null;
  return (
    <PassOnDialog
      project={project}
      path={path}
      harnesses={harnesses}
      onClose={() => {
        asked = null;
        tell();
      }}
    />
  );
}

function PassOnDialog({ project, path, harnesses, onClose }: { project: string; path: string; harnesses: HarnessInfo[]; onClose: () => void }) {
  const accounts = useAccounts();
  const choices = useMemo(() => reviewChoices(accounts, harnesses, { harness: null, account: null }), [accounts, harnesses]);
  const [account, setAccount] = useState<string | null>(null);
  const chosen = account ?? choices.find((a) => a.connected)?.dir ?? null;
  const [what, setWhat] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const name = path.slice(path.lastIndexOf("/") + 1);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const start = () => {
    if (!chosen) return;
    setBusy(true);
    // In English, as all a session gets from CodeDeck
    const text = `# Passed on\n\nRead the file \`${path}\` and ${what.trim() || "do what it describes"}.\n`;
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
    })
      .then(onClose)
      .catch((e) => {
        setBusy(false);
        setError(String(e));
      });
  };
  const chip = (on: boolean) => `flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] disabled:opacity-40 ${on ? "border-ai/60 bg-ai/15 text-slate-50" : "border-overlay-line text-slate-300 hover:bg-overlay-hover"}`;
  const title = t("Pass on “{file}”", { file: name });
  return (
    <Overlay>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div role="dialog" aria-modal="true" aria-label={title} className="surface-overlay flex max-h-full w-[500px] max-w-full flex-col gap-3 overflow-y-auto rounded-xl p-4 text-[13px] text-slate-300">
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
        </div>
      </div>
    </Overlay>
  );
}
