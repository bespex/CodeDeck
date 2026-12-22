import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScanSearch } from "lucide-react";
import type { Account, Handover, HarnessInfo, RepoStatus, Session } from "../backend";
import { useAccounts } from "../accounts";
import { dialogueOf, doneAsking, gather, inDeck, keepPrefs, showWhenStarted, useNewPlace, looksLikeDocuments, onReviewAsked, opinionText, recheck, recheckText, reviewAsked, reviewerOf, reviewPrefs, scopesOf, startReview, type Gathered, type ReviewKind, type ReviewScope, type ReviewSource } from "../review";
import { t } from "../i18n";
import { offeredTo, useDeckSettings } from "../talk";
import { splitModels } from "../talkModel";
import { AccountMark } from "./ProjectMark";
import { sessionName } from "../assistant";
import { DialogFrame } from "./DialogFrame";
import { useReviewFacts } from "../windowFacts";

/**
 * The accounts a review can be done by, the best suggestion first (docs/ARBEITSMODI.md 6.2): one of
 * another tool, else another account of the same, else the same account. Not connected ones are
 * shown but cannot be chosen.
 */
export function reviewChoices(accounts: Account[], harnesses: HarnessInfo[], of: { harness: string | null; account: string | null }): Account[] {
  const startable = (a: Account) => harnesses.some((h) => h.id === a.harness && h.capabilities.launch);
  const rank = (a: Account) => (of.harness && a.harness !== of.harness ? 0 : a.dir !== of.account ? 1 : 2) + (a.connected ? 0 : 10);
  return accounts.filter(startable).sort((a, b) => rank(a) - rank(b));
}

export interface ReviewProps {
  source: ReviewSource;
  sessions: Session[];
  /** The project's handovers: who reviewed whose work before */
  handovers: Handover[];
  repos: RepoStatus[];
  harnesses: HarnessInfo[];
  project: string;
  onError: (e: unknown) => void;
}

/** "Second opinion": on the card of a finished turn, or in the head of a repository under Changes. */
export function ReviewButton(own: Pick<ReviewProps, "source" | "onError"> & { framed?: boolean }) {
  const props = { ...useReviewFacts(), ...own };
  const [open, setOpen] = useState(false);
  // Reviewed before, and it worked on since: the next step of the dialogue is a second look
  const state = props.source.kind === "session" ? dialogueOf(props.source.session, props.sessions, props.handovers) : null;
  const again = state?.kind === "reviewed" && state.since;
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("Let another AI look at this work, only reading")}
        className={
          props.framed
            ? "flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-slate-300 hover:bg-raised hover:text-slate-100"
            : "flex h-[20px] items-center gap-1 rounded px-1.5 text-[11.5px] font-medium text-slate-300 hover:bg-raised hover:text-slate-50"
        }
      >
        <ScanSearch className="size-3.5 shrink-0 text-ai" />
        <span className={props.framed ? "" : "hidden @[17rem]/card:inline"}>{again ? t("Second opinion again") : t("Second opinion")}</span>
      </button>
      {open && <ReviewDialog {...props} onClose={() => setOpen(false)} />}
    </span>
  );
}

/** One choice of a few, as a row of buttons. */
function Choice<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string, boolean?][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-1">
      {options.map(([v, text, off]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          disabled={off}
          onClick={() => onChange(v)}
          className={`rounded-md border px-2 py-0.5 text-[12px] disabled:opacity-40 ${value === v ? "border-ai/60 bg-ai/15 text-slate-50" : "border-overlay-line text-slate-300 hover:bg-overlay-hover"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const scopeLabel = (s: ReviewScope): string => ({ turn: t("its latest turn"), uncommitted: t("all uncommitted changes"), unpushed: t("all not pushed yet"), files: t("as they are now") })[s];

/** How the second opinion runs: as a report without a window, or as a conversation in the deck or in
 *  its terminal (`conversation`, the name from before the deck). */
type OpinionMode = "report" | "deck" | "conversation";

/**
 * Where a review asked for from anywhere opens (`askReview`, e.g. the file list's menu): once in the
 * project window, with what the dialog needs at hand.
 */
export function ReviewHost(props: { onError?: (e: unknown) => void }) {
  const facts = useReviewFacts();
  const source = useSyncExternalStore(onReviewAsked, reviewAsked);
  if (!source) return null;
  return <ReviewDialog {...facts} source={source} onError={props.onError ?? ((e) => window.alert(String(e)))} onClose={doneAsking} />;
}

/**
 * "Second opinion" (docs/ENTSCHLACKEN.md 7): who, what to look at (optional) and how; what is looked
 * at follows from where the button is. No template to fill: the request is written from what
 * CodeDeck knows (what the sessions were asked, what they said, the changes) and goes into a file in
 * .scratch/handovers/ (user, 2026-12-04).
 */
function ReviewDialog({ source, sessions, handovers, repos, harnesses, project, onError, onClose }: ReviewProps & { onClose: () => void }) {
  const accounts = useAccounts();
  const session = source.kind === "session" ? source.session : null;
  const choices = useMemo(
    () => reviewChoices(accounts, harnesses, { harness: session?.harness ?? null, account: session?.account ?? null }),
    [accounts, harnesses, session?.harness, session?.account],
  );
  const prefs = useMemo(() => reviewPrefs(project), [project]);
  // The reviewer that looked at this session's work before and still runs: it knows its last review
  const prior = useMemo(() => {
    const found = session ? reviewerOf(session.id, sessions, handovers) : null;
    return found && found.session.status !== "ended" ? found : null;
  }, [session, sessions, handovers]);
  const SAME = "same";
  const [account, setAccount] = useState<string | null>(() => (prior && session && (session.turnDone ?? 0) > (prior.session.turnDone ?? 0) ? SAME : null));
  const remembered = choices.find((a) => a.dir === prefs.account && a.connected)?.dir;
  const chosen = account ?? remembered ?? choices.find((a) => a.connected)?.dir ?? null;
  const same = chosen === SAME && !!prior;
  const scopes = scopesOf(source);
  const [scope, setScope] = useState<ReviewScope>(scopes[0]);
  const kind: ReviewKind = source.kind === "files" && looksLikeDocuments(source.paths) ? "document" : "code";
  const [look, setLook] = useState("");
  const reviewer = choices.find((a) => a.dir === chosen);
  const tool = harnesses.find((h) => h.id === reviewer?.harness);
  const deckSettings = useDeckSettings();
  const knownModels = useMemo(() => (tool ? (offeredTo(deckSettings, tool.id, reviewer?.dir)?.models ?? []).filter((m) => !m.standard) : []), [deckSettings, tool, reviewer?.dir]);
  const [pickedModel, setPickedModel] = useState<string | null>(null);
  useEffect(() => setPickedModel(null), [chosen]);
  const modelValue = pickedModel ?? (chosen && prefs.models && chosen in prefs.models ? prefs.models[chosen] : (reviewer?.defaultModel ?? ""));
  const modelSplit = useMemo(() => splitModels(knownModels, tool ? deckSettings.favorites?.[tool.id] : undefined, modelValue || null), [knownModels, tool, deckSettings.favorites, modelValue]);
  const canReport = !same && !!tool?.capabilities.report;
  const place = useNewPlace(tool);
  const [mode, setMode] = useState<OpinionMode>(prefs.mode ?? "report");
  // What the chosen tool cannot do falls back: no report → a conversation where new sessions start, no deck → its terminal
  // The same reviewer as before runs where it runs
  const sameIn: OpinionMode | null = same && prior ? (inDeck(prior.session) ? "deck" : "conversation") : null;
  const as: OpinionMode = sameIn ? sameIn : mode === "report" && !canReport ? (place.offered ? "deck" : "conversation") : mode === "deck" && !place.can ? "conversation" : mode;
  const [got, setGot] = useState<Gathered | null>(null);
  useEffect(() => {
    let alive = true;
    setGot(null);
    gather(project, source, scope, repos, sessions)
      .then((g) => alive && setGot(g))
      .catch((e) => alive && onError(e));
    return () => {
      alive = false;
    };
    // Gathered once per scope: the sessions' state moves on while the dialog is open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);
  const [busy, setBusy] = useState(false);
  const start = () => {
    if (!got || !chosen) return;
    setBusy(true);
    if (!same) keepPrefs(project, { account: chosen, mode, ...(knownModels.length > 0 ? { models: { ...(prefs.models ?? {}), [chosen]: modelValue } } : prefs.models ? { models: prefs.models } : {}) });
    const reviewModel = knownModels.length > 0 ? modelValue : undefined;
    const going =
      same && prior && session
        ? recheck(project, prior.session, session, recheckText(session, prior.handover.result ?? prior.handover.file, look), got)
        : startReview(project, chosen, source, opinionText(scope, source, kind, look, got.asked), got, scope, look, as === "report", as === "deck", reviewModel).then((id) => {
            if (as === "deck") showWhenStarted(sessions);
            return id;
          });
    void going
      .then(onClose)
      .catch((e) => {
        setBusy(false);
        onError(e);
      });
  };
  const subject =
    source.kind === "session"
      ? sessionName(source.session)
      : source.kind === "repo"
        ? source.repo.name
        : source.paths.length === 1
          ? source.paths[0].path || "."
          : t("{n} files and folders", { n: source.paths.length });
  const title = t("Second opinion on {what}", { what: subject });
  const unpushed = source.kind === "repo" && !source.repo.upstream;
  const files = got?.refs.length ? null : source.kind === "files" ? source.paths.map((p) => (p.dir ? `${p.path || "."}/` : p.path)).join(", ") : null;
  const row = "grid grid-cols-1 gap-1 sm:grid-cols-[5.5rem_minmax(0,1fr)] sm:items-start sm:gap-3";
  const label = "pt-1 text-[12px] text-slate-500";
  const chip = (on: boolean) => `flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[12px] disabled:opacity-40 ${on ? "border-ai/60 bg-ai/15 text-slate-50" : "border-overlay-line text-slate-300 hover:bg-overlay-hover"}`;
  return (
    <DialogFrame label={title} onClose={onClose} className="max-h-full w-[540px] gap-3 overflow-y-auto p-4">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-slate-100">
            <ScanSearch className="size-4 text-ai" />
            {title}
          </h2>
          <div className={row}>
            <span className={label}>{t("What")}</span>
            {scopes.length > 1 ? (
              <span className="flex flex-col gap-1">
                <Choice label={t("What")} value={scope} onChange={setScope} options={scopes.map((s) => [s, scopeLabel(s), s === "unpushed" && unpushed])} />
                {unpushed && <span className="text-[11px] text-slate-500">{t("Not pushed: the repository has no upstream branch.")}</span>}
              </span>
            ) : (
              <span className="pt-0.5 font-mono text-[12px] text-slate-200">{files ?? scopeLabel(scope)}</span>
            )}
          </div>
          <div className={row}>
            <span className={label}>{t("Who")}</span>
            <div role="radiogroup" aria-label={t("Who")} className="flex flex-wrap gap-1">
              {prior && (
                <button type="button" role="radio" aria-checked={same} onClick={() => setAccount(SAME)} title={t("It knows its last review; the request goes to it to paste")} className={chip(same)}>
                  {t("the same as before")}
                </button>
              )}
              {choices.map((a) => (
                <button
                  key={a.dir}
                  type="button"
                  role="radio"
                  aria-checked={chosen === a.dir}
                  disabled={!a.connected}
                  title={a.connected ? undefined : t("Not connected: connect it under Settings → Coding agents")}
                  onClick={() => setAccount(a.dir)}
                  className={chip(chosen === a.dir)}
                >
                  <AccountMark account={a} size={12} />
                  {harnesses.find((h) => h.id === a.harness)?.shortName} · {a.name}
                </button>
              ))}
            </div>
          </div>
          {!same && knownModels.length > 0 && (
            <label className={row}>
              <span className={label}>{t("Model")}</span>
              <select
                value={modelValue}
                onChange={(e) => setPickedModel(e.target.value)}
                aria-label={t("Model")}
                className="w-fit max-w-full rounded-md border border-overlay-line bg-base px-2 py-1 text-[12px] text-slate-200"
              >
                <option value="">{t("the tool's default")}</option>
                {modelValue && !knownModels.some((m) => m.id === modelValue) && <option value={modelValue}>{modelValue}</option>}
                {modelSplit.more.length > 0 ? (
                  <>
                    <optgroup label={t("Favourites")}>
                      {modelSplit.primary.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label={t("Other models")}>
                      {modelSplit.more.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </optgroup>
                  </>
                ) : (
                  knownModels.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))
                )}
              </select>
            </label>
          )}
          <label className={row}>
            <span className={label}>{t("Look at")}</span>
            <input
              value={look}
              onChange={(e) => setLook(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && !busy && got && chosen && start()}
              placeholder={t("optional: what should it look at?")}
              autoFocus
              className="w-full rounded-md border border-overlay-line bg-base px-2 py-1 text-[13px] text-slate-100 outline-none placeholder:text-slate-600 focus:border-slate-500"
            />
          </label>
          <div className={row}>
            <span className={label}>{t("As")}</span>
            <span className="flex flex-col gap-1">
              <Choice
                label={t("As")}
                value={as}
                onChange={setMode}
                options={[
                  ["report", t("Report"), !canReport],
                  ["deck", t("Conversation in the deck"), sameIn ? sameIn !== "deck" : !place.can],
                  ["conversation", t("Conversation in a terminal"), sameIn ? sameIn !== "conversation" : false],
                ]}
              />
              <span className="text-[11px] text-slate-500">
                {same
                  ? prior && inDeck(prior.session)
                    ? t("The request goes straight into its conversation in the deck.")
                    : t("The request goes to the clipboard and the session opens: paste it there and send it.")
                  : as === "report"
                    ? t("Runs without a window, only reading; “Read along” at its card shows its terminal. Its findings show at the files and on its card.")
                    : as === "deck"
                      ? t("Starts in the deck, only reading; you can ask back in its conversation.")
                      : t("Starts in its own terminal, only reading; you can ask back there.")}
              </span>
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            {got
              ? got.asked.length
                ? t("The request names the changes and quotes what {who} were asked and said at the end; it goes into a file in .scratch/handovers/.", { who: got.asked.map((a) => a.who).join(", ") })
                : t("The request names what to look at; it goes into a file in .scratch/handovers/.")
              : t("Reading what the sessions were asked…")}
          </p>
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
              {t("Cancel")}
            </button>
            <button
              type="button"
              disabled={busy || !chosen || !got}
              onClick={start}
              className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40"
            >
              {same ? t("Copy and open it") : t("Ask for it")}
            </button>
          </div>
      </DialogFrame>
  );
}
