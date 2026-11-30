import { Overlay } from "./Overlay";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScanSearch } from "lucide-react";
import type { Account, Handover, HarnessInfo, RepoStatus, Session } from "../backend";
import { useAccounts } from "../accounts";
import { askedFor, dialogueOf, doneAsking, focusLabel, focusOf, focusStart, GAP, gather, keepPrefs, looksLikeDocuments, onReviewAsked, recheck, recheckTemplate, reviewAsked, reviewerOf, reviewPrefs, reviewTemplate, scopesOf, startPairReview, startReview, withFocus, type Focus, type Gathered, type ReviewKind, type ReviewScope, type ReviewSource, type ReviewTask } from "../review";
import { t } from "../i18n";
import { AccountMark } from "./ProjectMark";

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

/**
 * A review within a pair (docs/ARBEITSMODI.md 4): its reviewer is fixed, nobody is asked "who reviews".
 * `start`: a new pair, its reviewer starts with this request; `partner`: the pair's running reviewer
 * gets it pasted.
 */
export type Pairing = { kind: "start"; account: string } | { kind: "partner"; pair: string; partner: Session; reviewedBefore: boolean; lastResult: string | null; stale?: boolean };

/** Where pasting happens for a session: its desktop app where it can be reached there, else its terminal. */
export const pasteWhere = (s: Session) => (s.doors.includes("desktop") ? t("in its desktop app") : t("in its terminal"));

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

/** "Review it": on the card of a finished turn, or in the head of a repository under Changes. */
export function ReviewButton(props: ReviewProps & { framed?: boolean }) {
  const [open, setOpen] = useState(false);
  // Reviewed before, and it worked on since: the next step of the dialogue is a second look
  const state = props.source.kind === "session" ? dialogueOf(props.source.session, props.sessions, props.handovers) : null;
  const again = state?.kind === "reviewed" && state.since;
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t("Let another AI session review this work, only reading")}
        className={
          props.framed
            ? "flex items-center gap-1 rounded-md border border-line px-2 py-0.5 text-slate-300 hover:bg-raised hover:text-slate-100"
            : "flex h-[20px] items-center gap-1 rounded px-1 text-slate-300 hover:bg-overlay-hover hover:text-slate-50"
        }
      >
        <ScanSearch className="size-3.5 shrink-0" />
        <span className={props.framed ? "" : "hidden @[17rem]/card:inline"}>{again ? t("Review again") : t("Review it")}</span>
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

/**
 * Where a review asked for from anywhere opens (`askReview`, e.g. the file list's menu): once in the
 * project window, with what the dialog needs at hand.
 */
export function ReviewHost(props: Omit<ReviewProps, "source" | "onError"> & { onError?: (e: unknown) => void }) {
  const source = useSyncExternalStore(onReviewAsked, reviewAsked);
  if (!source) return null;
  return <ReviewDialog {...props} source={source} onError={props.onError ?? ((e) => window.alert(String(e)))} onClose={doneAsking} />;
}

/**
 * What to review, which prompts the template quotes, what to look at closely, the request (offered
 * from these, with a gap `[…]` the user fills: what the work is for) and who reviews. Nothing starts
 * before "Review", and not while the gap is there.
 */
export function ReviewDialog({ source, sessions, handovers, repos, harnesses, project, onError, onClose, pairing }: ReviewProps & { onClose: () => void; pairing?: Pairing }) {
  const accounts = useAccounts();
  const session = source.kind === "session" ? source.session : null;
  const choices = useMemo(
    () => reviewChoices(accounts, harnesses, { harness: session?.harness ?? null, account: session?.account ?? null }),
    [accounts, harnesses, session?.harness, session?.account],
  );
  const prefs = useMemo(() => reviewPrefs(project), [project]);
  // The reviewer that reviewed this session's work before and still runs: it knows its last review
  const prior = useMemo(() => {
    const found = session ? reviewerOf(session.id, sessions, handovers) : null;
    return found && found.session.status !== "ended" ? found : null;
  }, [session, sessions, handovers]);
  const SAME = "same";
  const [account, setAccount] = useState<string | null>(() => (prior && session && (session.turnDone ?? 0) > (prior.session.turnDone ?? 0) ? SAME : null));
  const remembered = choices.find((a) => a.dir === prefs.account && a.connected)?.dir;
  const chosen = account ?? remembered ?? choices.find((a) => a.connected)?.dir ?? null;
  const same = chosen === SAME && !!prior;
  const partner = pairing?.kind === "partner" ? pairing : null;
  // Said "as before": the same reviewer looks again
  const again = same || !!partner?.reviewedBefore;
  const scopes = scopesOf(source);
  const [scope, setScope] = useState<ReviewScope>(scopes[0]);
  const [task, setTask] = useState<ReviewTask>("all");
  // A document or concept is looked at for other things than code
  const [kind, setKind] = useState<ReviewKind>(() => (source.kind === "files" && looksLikeDocuments(source.paths) ? "document" : "code"));
  const [focus, setFocus] = useState<Focus[]>(() => prefs.focus?.[kind] ?? focusStart(kind));
  const chooseKind = (k: ReviewKind) => {
    const next = prefs.focus?.[k] ?? focusStart(k);
    setKind(k);
    setFocus(next);
    if (prompt !== null) setPrompt(withFocus(prompt, next, t("Review with regard to:")));
  };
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
  const offered =
    partner?.reviewedBefore && session
      ? recheckTemplate(session, partner.lastResult ?? "", focus, partner.stale)
      : same && session && prior && !pairing
        ? recheckTemplate(session, prior.handover.result ?? prior.handover.file, focus)
        : reviewTemplate(scope, source, focus, askedFor(got?.asked ?? [], task));
  // Offered until the user writes in it; their words are never replaced
  const [prompt, setPrompt] = useState<string | null>(null);
  const text = prompt ?? offered;
  const gap = text.includes(GAP);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const reviewer = choices.find((a) => a.dir === chosen);
  const tool = harnesses.find((h) => h.id === reviewer?.harness);
  const start = () => {
    if (!got || (!chosen && !pairing)) return;
    setBusy(true);
    if (!same && !pairing && chosen) keepPrefs(project, chosen, kind, focus);
    const going =
      pairing?.kind === "start" && session
        ? startPairReview(project, pairing.account, session, text, got, scope)
        : partner && session
          ? recheck(project, partner.partner, session, text, got, { pair: partner.pair, first: !partner.reviewedBefore })
          : same && prior && session
            ? recheck(project, prior.session, session, text, got)
            : startReview(project, chosen!, source, text, got, scope);
    void going
      .then(onClose)
      .catch((e) => {
        setBusy(false);
        onError(e);
      });
  };
  // The chips also change the user's own text: only its focus section (`withFocus`)
  const heading = again ? t("As before, with regard to:") : t("Review with regard to:");
  const toggle = (f: Focus) => {
    const next = focus.includes(f) ? focus.filter((x) => x !== f) : [...focus, f];
    setFocus(next);
    if (prompt !== null) setPrompt(withFocus(prompt, next, heading));
  };
  const row = "grid grid-cols-1 gap-1 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:items-start sm:gap-3";
  const label = "pt-0.5 text-[12px] text-slate-500";
  const title =
    source.kind === "session"
    ? t("Review the work of “{who}”", { who: source.session.title ?? source.session.short })
    : source.kind === "repo"
      ? t("Review the changes in {repo}", { repo: source.repo.name })
      : t("Review {what}", { what: source.paths.length === 1 ? source.paths[0].path || "." : t("{n} files and folders", { n: source.paths.length }) });
  const unpushed = source.kind === "repo" && !source.repo.upstream;
  return (
    <Overlay>
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-3" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="surface-overlay flex max-h-full w-[600px] max-w-full flex-col gap-3 overflow-y-auto rounded-xl p-4 text-[13px] text-slate-300">
        <h2 className="text-[14px] font-semibold text-slate-100">{title}</h2>
        {source.kind === "files" ? (
          <>
            <div className={row}>
              <span className={label}>{t("What")}</span>
              <span className="flex flex-wrap gap-x-3 gap-y-0.5 font-mono text-[12px] text-slate-200">
                {source.paths.map((p) => (
                  <span key={p.path}>{p.dir ? `${p.path || "."}/` : p.path}</span>
                ))}
              </span>
            </div>
            <div className={row}>
              <span className={label}>{t("Kind")}</span>
              <Choice
                label={t("Kind")}
                value={kind}
                onChange={chooseKind}
                options={[
                  ["code", t("code")],
                  ["document", t("document or concept")],
                ]}
              />
            </div>
          </>
        ) : (
          <div className={row}>
            <span className={label}>{t("What")}</span>
            <span className="flex flex-col gap-1">
              <Choice label={t("What")} value={scope} onChange={setScope} options={scopes.map((s) => [s, scopeLabel(s), s === "unpushed" && unpushed])} />
              {unpushed && <span className="text-[11px] text-slate-500">{t("Not pushed: the repository has no upstream branch.")}</span>}
            </span>
          </div>
        )}
        {source.kind !== "files" && (
        <div className={row}>
          <span className={label}>{t("Prompts")}</span>
          <span className="flex flex-col gap-1">
            <Choice
              label={t("Prompts")}
              value={task}
              onChange={setTask}
              options={[
                ["all", t("all since the last commit")],
                ["last", t("only the last")],
                ["none", t("none")],
              ]}
            />
            <span className="text-[11px] text-slate-500">
              {!got
                ? t("Reading what the sessions were asked…")
                : got.asked.length
                  ? t("Quoted in the request from the logs of: {who}. A hint at what was asked; what the work is for, you say.", { who: got.asked.map((a) => a.who).join(", ") })
                  : t("No session's prompts known for this work: say in the request what it is for.")}
            </span>
          </span>
        </div>
        )}
        <div className={row}>
          <span className={label}>{t("Look at")}</span>
          <div className="flex flex-wrap gap-1">
            {focusOf(kind).map((f) => (
              <button
                key={f}
                type="button"
                aria-pressed={focus.includes(f)}
                onClick={() => toggle(f)}
                className={`rounded-full border px-2 py-0.5 text-[12px] ${focus.includes(f) ? "border-ai/60 bg-ai/15 text-slate-50" : "border-overlay-line text-slate-300 hover:bg-overlay-hover"}`}
              >
                {focusLabel(f)}
              </button>
            ))}
          </div>
        </div>
        <label className="flex flex-col gap-1">
          <span className="flex items-baseline gap-2">
            <span className={label}>{t("Review request")}</span>
            <span className="text-[11px] text-slate-500">{t("In your words; replace {gap} with what the work is for.", { gap: GAP })}</span>
            {prompt !== null && (
              <button type="button" onClick={() => setPrompt(null)} className="action-text ml-auto text-[11px] text-slate-400">
                {t("Offer it again")}
              </button>
            )}
          </span>
          <textarea
            value={text}
            onChange={(e) => setPrompt(e.target.value)}
            rows={10}
            className="w-full resize-y rounded-md border border-overlay-line bg-base px-2 py-1.5 text-[13px] text-slate-100 outline-none focus:border-slate-500"
          />
        </label>
        {pairing ? (
          <div className={row}>
            <span className={label}>{t("Reviewer")}</span>
            <span className="flex flex-col gap-1">
              {partner ? (
                <span className="text-slate-200">{t("the partner “{who}”", { who: partner.partner.title ?? partner.partner.short })}</span>
              ) : (
                <span className="flex items-center gap-1.5 text-slate-200">
                  {(() => {
                    const a = accounts.find((x) => x.dir === (pairing as { account: string }).account);
                    return a ? (
                      <>
                        <AccountMark account={a} size={12} />
                        {t("a new reviewer in “{account}”, as the partner of this session", { account: a.name })}
                      </>
                    ) : null;
                  })()}
                </span>
              )}
            </span>
          </div>
        ) : (
        <div className={row}>
          <span className={label}>{t("Reviewer")}</span>
          <span className="flex flex-col gap-1">
            <select value={chosen ?? ""} onChange={(e) => setAccount(e.target.value)} aria-label={t("Reviewer")} className="max-w-full rounded-md border border-overlay-line bg-base px-1.5 py-0.5 text-slate-200">
              {prior && (
                <option value={SAME}>
                  {t("the same session \u201c{who}\u201d (knows the last review)", { who: prior.session.title ?? prior.session.short })}
                </option>
              )}
              {choices.map((a) => (
                <option key={a.dir} value={a.dir} disabled={!a.connected}>
                  {a.name} · {harnesses.find((h) => h.id === a.harness)?.shortName}
                  {a.connected ? "" : ` (${t("not connected")})`}
                </option>
              ))}
            </select>
            {same && <span className="text-[11px] text-slate-500">{t("The instruction goes to the clipboard and the session opens, in its desktop app where it can be reached there, else in its terminal: paste it there and send it.")}</span>}
            {!same && reviewer && (
              <span className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <AccountMark account={reviewer} size={12} />
                {tool?.capabilities.readOnly ? t("Starts only reading.") : t("Its tool cannot start only reading: it is asked not to change anything.")}
              </span>
            )}
          </span>
        </div>
        )}
        {/* The step one forgets (user, 2026-11-30): said plainly, every time */}
        {partner && (
          <p className="rounded-md border border-changed/50 bg-changed/10 px-2.5 py-1.5 text-[12px] text-changed">
            {t("Then paste it yourself: the request goes to the clipboard and “{who}” opens {where}. Paste it there and send it; CodeDeck never types into a session.", { who: partner.partner.title ?? partner.partner.short, where: pasteWhere(partner.partner) })}
          </p>
        )}
        <p className="text-[11px] text-slate-500">
          {partner
            ? t("The request, the changes and the sessions' closing words go into a file in .scratch/handovers/; the text you paste names it.")
            : source.kind === "files"
            ? t("The request and what to review go into a file in .scratch/handovers/ that its first prompt names; it reads the files as they are now.")
            : t("The request, the changes and the sessions' closing words go into a file in .scratch/handovers/ that its first prompt names; your attachments stay for the session they are meant for.")}
        </p>
        <div className="flex items-center justify-end gap-2">
          {gap && <span className="mr-auto text-[11px] text-changed">{t("Replace {gap} with your words first.", { gap: GAP })}</span>}
          <button type="button" onClick={onClose} className="rounded-md border border-overlay-line px-3 py-1 text-[12px] hover:bg-overlay-hover">
            {t("Cancel")}
          </button>
          <button
            type="button"
            disabled={busy || (!chosen && !pairing) || !got || gap || !text.trim()}
            onClick={start}
            className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover disabled:opacity-40"
          >
            {partner ? t("Copy and open the partner") : pairing ? t("Start the reviewer") : t("Review")}
          </button>
        </div>
      </div>
    </div>
    </Overlay>
  );
}
