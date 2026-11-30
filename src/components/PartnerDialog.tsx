import { Overlay } from "./Overlay";
import { useEffect, useMemo, useState } from "react";
import { pairAdd, type HarnessInfo, type Handover, type Pair, type PairMode, type RepoStatus, type Session } from "../backend";
import { useAccounts } from "../accounts";
import { startPartner } from "../review";
import { t } from "../i18n";
import { AccountMark } from "./ProjectMark";
import { ReviewDialog, reviewChoices } from "./ReviewPicker";

/* ── The way of working per mode, read and confirmed once per mode on this computer ── */

const CONFIRMED = "codedeck.pairs.confirmed";

function confirmedModes(): PairMode[] {
  try {
    return JSON.parse(localStorage.getItem(CONFIRMED) ?? "[]") as PairMode[];
  } catch {
    return [];
  }
}

function confirmMode(mode: PairMode) {
  try {
    localStorage.setItem(CONFIRMED, JSON.stringify([...new Set([...confirmedModes(), mode])]));
  } catch {
    // Without storage it is asked again next time
  }
}

/** How one works in every pair, then in its mode (docs/UMSETZUNG.md U13, "Arbeitsweise je Modus"). */
export function wayOfWorking(mode: PairMode): { all: string[]; mode: string[] } {
  const all = [
    t("A pair is one task. Every change of hands goes over the button in the pair's head, not over prompts by hand."),
    t("Start no further sessions by hand for this task."),
    t("Small rounds: one thing per request."),
    t("What goes to a session that runs already, you paste yourself: CodeDeck puts it on the clipboard and opens the session, it never types into it."),
  ];
  const review = [
    t("The coder builds, the reviewer only reads."),
    t("Every turn with changes goes to the review before you commit."),
    t("Findings go back only over the pair, chosen by you and in your words."),
    t("Commit when no “must” is open."),
    t("Give the reviewer no tasks of its own."),
  ];
  return { all, mode: mode === "review" ? review : [] };
}

export const modeName = (mode: PairMode) => ({ review: t("Review"), planBuild: t("Plan and build"), relay: t("Relay") })[mode];

/** The way of working as a list, for the dialog and for "?" in the pair's head. */
export function WayOfWorking({ mode }: { mode: PairMode }) {
  const way = wayOfWorking(mode);
  return (
    <div className="flex flex-col gap-1.5 text-[12px] text-slate-300">
      <span className="font-medium text-slate-200">{t("In every pair")}</span>
      <ul className="ml-4 list-disc space-y-0.5">
        {way.all.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      {way.mode.length > 0 && (
        <>
          <span className="font-medium text-slate-200">{t("Reviewing (“four eyes”)")}</span>
          <ul className="ml-4 list-disc space-y-0.5">
            {way.mode.map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

const lastAccountKey = (project: string) => `codedeck.partner.account:${project}`;

/**
 * "Partner …" at a session's card (docs/ARBEITSMODI.md 4, U13.2): the mode, its way of working (to
 * confirm the first time), and the partner: a new one in an account, or a session that runs already.
 * A new reviewer of a finished turn starts with its first request at once (the review dialog, with
 * the reviewer fixed); otherwise it starts and waits.
 */
export function PartnerDialog({ session, sessions, pairs, handovers, repos, harnesses, project, onError, onClose }: { session: Session; sessions: Session[]; pairs: Pair[]; handovers: Handover[]; repos: RepoStatus[]; harnesses: HarnessInfo[]; project: string; onError: (e: unknown) => void; onClose: () => void }) {
  const accounts = useAccounts();
  const mode: PairMode = "review";
  const [confirmed, setConfirmed] = useState(() => confirmedModes().includes(mode));
  const [agreed, setAgreed] = useState(false);
  const choices = useMemo(() => reviewChoices(accounts, harnesses, { harness: session.harness, account: session.account ?? null }), [accounts, harnesses, session.harness, session.account]);
  const [account, setAccount] = useState<string | null>(null);
  const remembered = choices.find((a) => a.dir === localStorage.getItem(lastAccountKey(project)) && a.connected)?.dir;
  const chosen = account ?? remembered ?? choices.find((a) => a.connected)?.dir ?? null;
  // Sessions that run and work in no pair: one of them may be the partner
  const paired = new Set(pairs.filter((p) => p.closed === null).flatMap((p) => p.members.map((m) => m.id)));
  const running = sessions.filter((s) => s.id !== session.id && s.status !== "ended" && s.capabilities.liveStatus && !paired.has(s.id) && !(s.place?.launched && paired.has(s.place.launched)));
  const [who, setWho] = useState<"new" | "running">("new");
  const [other, setOther] = useState<string>(() => running.find((s) => s.role === "reviewer")?.id ?? running[0]?.id ?? "");
  const finished = session.status === "idle" && session.turnDone !== null;
  const [reviewNow, setReviewNow] = useState(finished);
  const [step, setStep] = useState<"choose" | "request">("choose");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && step === "choose" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose, step]);
  const ok = confirmed || agreed;
  const go = () => {
    if (!ok) return;
    if (!confirmed) confirmMode(mode);
    if (who === "running") {
      if (!other) return;
      setBusy(true);
      void pairAdd(project, mode, [{ id: session.id, role: "coder" }, { id: other, role: "reviewer" }])
        .then(onClose)
        .catch((e) => {
          setBusy(false);
          onError(e);
        });
      return;
    }
    if (!chosen) return;
    try {
      localStorage.setItem(lastAccountKey(project), chosen);
    } catch {
      // Then the dialog offers its suggestion again
    }
    if (finished && reviewNow) {
      setConfirmed(true);
      setStep("request");
      return;
    }
    setBusy(true);
    void startPartner(project, chosen, session)
      .then(onClose)
      .catch((e) => {
        setBusy(false);
        onError(e);
      });
  };
  if (step === "request" && chosen) {
    return <ReviewDialog source={{ kind: "session", session }} sessions={sessions} handovers={handovers} repos={repos} harnesses={harnesses} project={project} onError={onError} onClose={onClose} pairing={{ kind: "start", account: chosen }} />;
  }
  const row = "grid grid-cols-1 gap-1 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:items-start sm:gap-3";
  const label = "pt-0.5 text-[12px] text-slate-500";
  const reviewer = choices.find((a) => a.dir === chosen);
  const title = t("Partner for “{who}”", { who: session.title ?? session.short });
  return (
    <Overlay>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
        <div role="dialog" aria-modal="true" aria-label={title} className="surface-overlay flex max-h-full w-[560px] max-w-full flex-col gap-3 overflow-y-auto rounded-xl p-4 text-[13px] text-slate-300">
          <h2 className="text-[14px] font-semibold text-slate-100">{title}</h2>
          <p className="text-[12px] text-slate-400">{t("Two sessions that work on one task together: they stand as a pair in the column, and the pair's head offers the one next step.")}</p>
          <div className={row}>
            <span className={label}>{t("Mode")}</span>
            <span className="flex flex-col gap-1">
              <span className="flex flex-wrap gap-1">
                {(["review", "planBuild", "relay"] as PairMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={m === mode}
                    disabled={m !== mode}
                    className={`rounded-md border px-2 py-0.5 text-[12px] disabled:opacity-40 ${m === mode ? "border-ai/60 bg-ai/15 text-slate-50" : "border-overlay-line text-slate-300"}`}
                  >
                    {modeName(m)}
                  </button>
                ))}
              </span>
              <span className="text-[11px] text-slate-500">{t("Plan and build and the relay come as pairs later; until then they work as before.")}</span>
            </span>
          </div>
          {confirmed ? (
            <details className="rounded-md border border-overlay-line px-2.5 py-1.5">
              <summary className="action-text w-fit cursor-pointer text-[12px] text-slate-300">{t("How one works in this mode")}</summary>
              <div className="mt-1.5">
                <WayOfWorking mode={mode} />
              </div>
            </details>
          ) : (
            <div className="flex flex-col gap-2 rounded-md border border-ai/40 px-2.5 py-2">
              <span className="text-[12px] text-slate-400">{t("A mode is an offer to work well with AI. Read how it goes once; CodeDeck keeps to it and says when something differs, it locks nothing.")}</span>
              <WayOfWorking mode={mode} />
              <label className="flex items-center gap-2 text-[12px] text-slate-200">
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                {t("I have read it and work this way")}
              </label>
            </div>
          )}
          <div className={row}>
            <span className={label}>{t("Reviewer")}</span>
            <span className="flex flex-col gap-1.5">
              <label className="flex flex-wrap items-center gap-2">
                <input type="radio" name="partner" checked={who === "new"} onChange={() => setWho("new")} />
                {t("a new one in")}
                <select value={chosen ?? ""} disabled={who !== "new"} onChange={(e) => setAccount(e.target.value)} aria-label={t("Account")} className="max-w-full rounded-md border border-overlay-line bg-base px-1.5 py-0.5 text-slate-200">
                  {choices.map((a) => (
                    <option key={a.dir} value={a.dir} disabled={!a.connected}>
                      {a.name} · {harnesses.find((h) => h.id === a.harness)?.shortName}
                      {a.connected ? "" : ` (${t("not connected")})`}
                    </option>
                  ))}
                </select>
                {reviewer && who === "new" && <AccountMark account={reviewer} size={12} />}
              </label>
              <label className={`flex flex-wrap items-center gap-2 ${running.length ? "" : "opacity-40"}`}>
                <input type="radio" name="partner" disabled={!running.length} checked={who === "running"} onChange={() => setWho("running")} />
                {t("a session that runs already")}
                {running.length > 0 && (
                  <select value={other} disabled={who !== "running"} onChange={(e) => setOther(e.target.value)} aria-label={t("Session")} className="max-w-full rounded-md border border-overlay-line bg-base px-1.5 py-0.5 text-slate-200">
                    {running.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title ?? s.short}
                      </option>
                    ))}
                  </select>
                )}
              </label>
              {who === "new" && finished && (
                <label className="flex items-center gap-2 text-[12px] text-slate-300">
                  <input type="checkbox" checked={reviewNow} onChange={(e) => setReviewNow(e.target.checked)} />
                  {t("Start it with the review of the latest turn (no pasting)")}
                </label>
              )}
              <span className="text-[11px] text-slate-500">
                {who === "running"
                  ? t("It takes on the reviewer's part as it is: every request goes to it over the clipboard, to paste.")
                  : finished && reviewNow
                    ? t("Next you write the review request; the reviewer starts with it, only reading.")
                    : t("It starts only reading and waits; each review goes to it over the clipboard, to paste.")}
              </span>
            </span>
          </div>
          <div className="flex items-center justify-end gap-2">
            {!ok && <span className="mr-auto text-[11px] text-changed">{t("Confirm the way of working first.")}</span>}
            <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
              {t("Cancel")}
            </button>
            <button
              type="button"
              disabled={busy || !ok || (who === "new" ? !chosen : !other)}
              onClick={go}
              className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40"
            >
              {who === "running" ? t("Bind as pair") : finished && reviewNow ? t("Next: the request") : t("Start the reviewer")}
            </button>
          </div>
        </div>
      </div>
    </Overlay>
  );
}
