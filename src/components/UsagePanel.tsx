import { useEffect, useRef, useState } from "react";
import { openView } from "../view";
import { setUsageConnection, type AccountUsage as AccountUsageFigures, type AssistantState, type Connection } from "../backend";
import { Gauge } from "lucide-react";
import { projectHarness, useConnections } from "../assistant";
import { accountLook, useAccounts as useNamedAccounts } from "../accounts";
import { useNow } from "../attention";
import { LOCALE, plural, t } from "../i18n";
import { useEscape } from "./DialogFrame";
import { Panel } from "./HeaderBar";
import { groupOf, groupsOf, limitName, limitsOf, resetAt, span, STANDING_FILL, STANDING_TEXT, worst, type Limit } from "../usage";

/** The accounts whose tool states a usage: the connections of the tools that can. */
function useAccounts(assistant: AssistantState): Connection[] {
  const { setups } = useConnections();
  const able = new Set(assistant.harnesses.filter((h) => h.capabilities.usage).map((h) => h.id));
  return (setups ?? []).filter((c) => able.has(c.harness));
}

/**
 * One limit: the figure and how it stands, a bar for what is used with a marker for how much of the
 * time is over (a bar beyond the marker means it is used faster than the time passes), and when it
 * starts over. The figure is the tool's; only the standing is worked out (see `usage.ts`).
 */
/** A limit as a bar, with the marker for the time that is over: a groove with a domed fill
 *  (user, 2026-11-20: the thin bars looked too frail). */
function UsageBar({ limit: l, calm = false, className = "" }: { limit: Limit; /** Grey while there is enough left */ calm?: boolean; className?: string }) {
  return (
    <span className={`relative block h-2.5 rounded-full bg-line shadow-[inset_0_1px_2px_rgb(0_0_0/0.45)] ${className}`}>
      <span
        className={`absolute inset-y-0 left-0 rounded-full bg-gradient-to-b from-white/20 via-transparent to-black/20 ${calm && l.standing === "fine" ? "bg-slate-500" : STANDING_FILL[l.standing]}`}
        style={{ width: `${Math.min(100, l.window.used)}%` }}
      />
      {!l.unstarted && <span className="absolute -inset-y-px w-[3px] -translate-x-1/2 rounded-full border border-black/50 bg-slate-100/90" style={{ left: `${Math.round(l.elapsed * 100)}%` }} />}
    </span>
  );
}

function LimitRow({ limit: l, now }: { limit: Limit; now: number }) {
  const note = l.standing === "limit" ? t("limit reached") : l.standing === "pace" ? t("won't last until the reset") : l.standing === "near" ? t("almost used up") : "";
  return (
    <div className="flex flex-col gap-1">
      <div className="flex justify-between gap-3">
        <span className="shrink-0 whitespace-nowrap text-slate-300">{l.label}</span>
        <span className={`text-right ${l.standing === "fine" ? "text-slate-100" : STANDING_TEXT[l.standing]}`}>
          {Math.round(l.window.used)} %{note && ` · ${note}`}
        </span>
      </div>
      <UsageBar limit={l} />
      {l.unstarted ? (
        // Nothing of it is used: its time only begins with the first use, so there is no reset to tell
        <div className="text-[11px] text-slate-500">{t("not started yet: begins with the first use")}</div>
      ) : (
        <div className="flex justify-between gap-3 text-[11px] text-slate-500">
          <span>{t("resets in {time} · {at}", { time: span(l.left), at: resetAt(l.window.resetsAt, now, LOCALE) })}</span>
          <span>{t("{n} % of the time is over", { n: Math.round(l.elapsed * 100) })}</span>
        </div>
      )}
    </div>
  );
}

/** What connecting changes, said before it is done; nothing is touched without the click. */
function Connect({ account, onDone }: { account: Connection; onDone: (c: Connection[]) => void }) {
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      onDone(await setUsageConnection(account.harness, account.dir, true));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const button = "rounded-md px-2.5 py-1 font-medium disabled:opacity-40";
  // A tool that tells the usage in its log: setting it up is connecting its hooks
  if (account.usageFrom === "hooks") {
    return (
      <div className="flex flex-col gap-2 rounded-md border border-line bg-panel px-3 py-2">
        <span className="text-slate-300">{t("Not connected yet. The figures come with the coding agent's hooks.")}</span>
        {confirming ? (
          <>
            <span className="text-[12px] text-slate-400">{t("CodeDeck adds its hooks to {file}. Nothing else in the file changes. Before the first change, a backup copy is saved as {backup}.", { file: account.settings, backup: `${account.settings}.before-codedeck` })}</span>
            <div className="flex gap-2">
              <button type="button" disabled={busy} onClick={go} className={`${button} bg-brand-fill text-on-accent hover:bg-brand-fill-hover`}>
                {t("Connect")}
              </button>
              <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={`${button} border border-line hover:bg-raised`}>
                {t("Cancel")}
              </button>
            </div>
          </>
        ) : (
          <button type="button" onClick={() => setConfirming(true)} className={`${button} self-start border border-line hover:bg-raised`}>
            {t("Connect…")}
          </button>
        )}
        {error && <span className="selectable text-problem">{error}</span>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-md border border-line bg-panel px-3 py-2">
      <span className="text-slate-300">{t("Not set up yet. The figures come with the coding agent's status line.")}</span>
      {confirming ? (
        <>
          <span className="text-[12px] text-slate-400">
            {t("CodeDeck sets itself as the status line in {file}. Nothing else in the file changes. Before the first change, a backup copy is saved as {backup}.", { file: account.settings, backup: `${account.settings}.before-codedeck` })}
          </span>
          {/* Only when there is none of the user's own: then something new shows up in the tool */}
          {!account.usageKeeps && (
            <span className="text-[12px] text-slate-400">{t("The coding agent has no status line yet; it will show the figures, like \"5h 38% · wk 31%\".")}</span>
          )}
          <span className="text-[12px] text-slate-400">{t("Remove puts it back as it was.")}</span>
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={go} className={`${button} bg-brand-fill text-on-accent hover:bg-brand-fill-hover`}>
              {t("Set up")}
            </button>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)} className={`${button} border border-line hover:bg-raised`}>
              {t("Cancel")}
            </button>
          </div>
        </>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={`${button} self-start border border-line hover:bg-raised`}>
          {t("Set up…")}
        </button>
      )}
      {error && <span className="selectable text-problem">{error}</span>}
    </div>
  );
}

/**
 * The usage of every account, in detail, in Activity.
 * Says what is missing instead of guessing: not connected, or no figures yet (the tool states them
 * with a running session, after its first answer). `onlySetUp` (Activity) lists just the accounts
 * that report, side by side when there is room; while there is none it falls back to the full list,
 * so that the first one can still be set up from there.
 */
export function UsageCards({ assistant, onlySetUp = false, accounts: used }: { assistant: AssistantState; onlySetUp?: boolean; accounts?: string[] }) {
  const every = useAccounts(assistant);
  // `accounts`: the ones the caller is about (the pop-up: those at work in the project); none of them known: all
  const mine = every.filter((c) => used?.includes(c.dir));
  const accounts = mine.length ? mine : every;
  const named = useNamedAccounts();
  const hooks = useConnections();
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  if (accounts.length === 0) return <p className="text-slate-500">{t("No account found.")}</p>;
  const disconnect = async (c: Connection) => {
    setError(null);
    try {
      hooks.update(await setUsageConnection(c.harness, c.dir, false));
    } catch (e) {
      setError(String(e));
    }
  };
  const card = (c: Connection) => {
    const usage = assistant.usage.find((u) => u.account === c.dir);
    const limits = limitsOf(usage, now);
    // Groups of models with limits of their own (one tool's models and another maker's): each under its
    // name, the ones a running session of the account uses first
    const groups = groupsOf(usage, now);
    const inUse = new Set(assistant.sessions.filter((s) => s.account === c.dir && s.status !== "ended").map((s) => groupOf(usage, s.model)));
    const grouped = groups.length > 1 ? [...groups].sort((a, b) => Number(inUse.has(b.id)) - Number(inUse.has(a.id))) : null;
    return (
      // In Activity the accounts stand in a card of their own: side by side, apart by room, no box in it
      <div key={`${c.harness} ${c.dir}`} className={`flex flex-col gap-2.5 ${onlySetUp ? "px-1 py-1" : "rounded-lg border border-slate-600/70 bg-raised/30 px-3 py-2.5"}`}>
        <div className="flex items-center gap-2">
          <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: accountLook(named, c.dir).color }} />
          <span className="min-w-0 truncate font-semibold text-slate-100" title={c.dir}>
            {/* The name given under Settings → Coding agents, as everywhere else; the folder if none */}
            {accountLook(named, c.dir).name}
          </span>
          {/* Taken off in the status bar's pop-up; Activity only shows the figures */}
          {/* Usage that comes with the hooks goes only with them, under Settings → Coding agents */}
          {c.usage && !onlySetUp && c.usageFrom === "statusLine" && (
            <button type="button" onClick={() => void disconnect(c)} className="ml-auto text-[11px] text-slate-500 hover:text-slate-200">
              {t("Remove")}
            </button>
          )}
        </div>
        {!c.usage ? (
          <Connect account={c} onDone={hooks.update} />
        ) : grouped ? (
          grouped.map((g) => (
            <div key={g.id ?? ""} className="flex flex-col gap-2.5">
              <div className="mt-1 flex items-center gap-2 text-[11px] font-semibold tracking-wide text-slate-400 uppercase">
                <span className="min-w-0 truncate">{g.name ?? t("Whole account")}</span>
                {inUse.has(g.id) && <span className="shrink-0 rounded-full border border-ai/45 px-1.5 font-medium tracking-normal text-ai normal-case">{t("in use")}</span>}
              </div>
              {g.limits.map((l) => (
                <LimitRow key={l.key} limit={l} now={now} />
              ))}
            </div>
          ))
        ) : limits.length > 0 ? (
          limits.map((l) => <LimitRow key={l.key} limit={l} now={now} />)
        ) : (
          <span className="text-slate-500">
            {usage
              ? t("Nothing current: the limits started over since {time}.", { time: new Date(usage.seen).toLocaleTimeString(LOCALE, { hour: "2-digit", minute: "2-digit" }) })
              : t("No figures yet. The coding agent states them with a running AI session, after its first answer.")}
          </span>
        )}
      </div>
    );
  };
  const pending = accounts.filter((c) => !c.usage);
  const active = accounts.filter((c) => c.usage);
  // A band like the section headings, so the groups are told apart at a glance
  const heading = "-mx-1 rounded bg-raised px-2 py-1 text-[13px] font-semibold text-slate-100";
  if (onlySetUp && active.length > 0) {
    return (
      <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] items-start gap-x-10 gap-y-4 text-[13px]">
        {active.map(card)}
        {error && <span className="selectable text-problem">{error}</span>}
      </div>
    );
  }
  return (
    <div className="flex max-w-[560px] flex-col gap-3.5 text-[13px]">
      {/* Accounts still to set up on top, apart from the ones that report */}
      {pending.length > 0 && (
        <>
          <span className={heading}>{t("Other {tool} configurations: not set up yet", { tool: (assistant.harnesses.find((h) => h.capabilities.usage) ?? projectHarness(assistant)).shortName })}</span>
          {pending.map(card)}
        </>
      )}
      {active.length > 0 && pending.length > 0 && <span className={`${heading} mt-2`}>{t("Already set up")}</span>}
      {active.map(card)}
      {error && <span className="selectable text-problem">{error}</span>}
    </div>
  );
}

/**
 * The usage of every account that reports, in a few words in the middle of the session column's foot
 * (user, 2026-12-03): per account its colour, its name and the fullest of its limits, coloured by how it
 * stands; no bars, no pop-up. The figures of each limit are in the tooltip, the details a click away in
 * Activity.
 */
export function UsageSummary({ assistant }: { assistant: AssistantState }) {
  const all = useAccounts(assistant);
  const named = useNamedAccounts();
  const now = useNow();
  if (all.length === 0) return null;
  const reporting = all.filter((c) => c.usage);
  const rows = reporting.map((c) => {
    const limits = limitsOf(assistant.usage.find((u) => u.account === c.dir), now);
    const top = limits.reduce<Limit | null>((m, l) => (!m || l.window.used > m.window.used ? l : m), null);
    return { c, look: accountLook(named, c.dir), limits, top, standing: worst(limits) };
  });
  const tip = rows.length
    ? rows.map(({ look, limits }) => `${look.name}: ${limits.length ? limits.map((l) => `${limitName(l)} ${Math.round(l.window.used)} %`).join(" · ") : t("no figures yet")}`).join("\n")
    : t("usage: set up");
  // A status, not a row per account (user, 2026-12-19: with many accounts it was too much): only those running
  // short are named, the most used first; the account of the conversation shows its own beside the field
  const tight = rows.filter((r) => r.top && r.standing !== "fine").sort((a, b) => b.top!.window.used - a.top!.window.used);
  const SHOWN = 2;
  return (
    <button
      type="button"
      aria-label={t("AI usage")}
      title={`${t("AI usage")}\n${tip}\n${t("Click: details in Activity")}`}
      onClick={() => openView("activity")}
      className="flex h-7 min-w-0 items-center gap-2 overflow-hidden rounded-md px-1.5 text-[11.5px] whitespace-nowrap hover:bg-raised"
    >
      <Gauge className={`size-3.5 shrink-0 ${tight.length ? STANDING_TEXT[tight[0].standing] : "text-slate-500"}`} />
      {rows.length === 0 ? (
        <span className="text-slate-500">{t("usage: set up")}</span>
      ) : tight.length === 0 ? (
        <span className="truncate text-slate-400">{plural(rows.length, "account")} · {t("all fine")}</span>
      ) : (
        <>
          {tight.slice(0, SHOWN).map(({ c, look, top, standing }) => (
            <span key={`${c.harness} ${c.dir}`} className="flex min-w-0 items-center gap-1">
              <span className="size-2 shrink-0 rounded-[2px]" style={{ background: look.color }} />
              <span className="max-w-[5.5rem] min-w-0 truncate text-slate-400">{look.name}</span>
              <span className={`shrink-0 tabular-nums ${STANDING_TEXT[standing]}`}>{Math.round(top!.window.used)}%</span>
            </span>
          ))}
          {tight.length > SHOWN && <span className="shrink-0 text-slate-500">+{tight.length - SHOWN}</span>}
          {rows.length > tight.length && <span className="shrink-0 truncate text-slate-500">· {t("{n} fine", { n: rows.length - tight.length })}</span>}
        </>
      )}
    </button>
  );
}

/** A limit in the bar below the overview: its length (or its group of models), a short bar, the figure. In
 *  colour only once it gets tight. */
function BarLimit({ limit: l, name }: { limit: Limit; name: string }) {
  return (
    <span className="flex shrink-0 items-center gap-1.5">
      <span className="max-w-[7rem] truncate text-slate-500">{name}</span>
      <UsageBar limit={l} calm className="w-14" />
      <span className={`min-w-8 tabular-nums ${STANDING_TEXT[l.standing]}`}>{Math.round(l.window.used)} %</span>
      {l.standing === "limit" && <span className="text-slate-400">{t("starts over in {time}", { time: span(l.left) })}</span>}
    </span>
  );
}

/**
 * The bar below the overview (user, 2026-12-28): every account that reports, with each of its limits; there is
 * room for it here, unlike in the session column's foot (`UsageSummary`). An account with limits per group of
 * models shows the fullest one of each group. With many accounts it takes a second line rather than hide one.
 * A click opens the details above it: Activity belongs to a project.
 */
export function UsageBarOfAll({ assistant, className = "" }: { assistant: AssistantState; className?: string }) {
  const accounts = useAccounts(assistant).filter((c) => c.usage);
  const named = useNamedAccounts();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLElement>(null);
  useEscape(() => setOpen(false), open);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [open]);
  if (accounts.length === 0) return null;
  return (
    <footer ref={root} aria-label={t("AI usage")} className={`zone-bar relative flex shrink-0 border-t border-line bg-panel ${className}`}>
      <button
        type="button"
        aria-expanded={open}
        title={t("Click: details of each account")}
        onClick={() => setOpen(!open)}
        className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-x-6 gap-y-1 px-3 py-1 text-left text-[11.5px] whitespace-nowrap hover:bg-raised"
      >
        {accounts.map((c) => {
          const usage = assistant.usage.find((u) => u.account === c.dir);
          const look = accountLook(named, c.dir);
          const groups = groupsOf(usage, now);
          const shown =
            groups.length > 1
              ? groups.map((g) => ({ limit: g.limits.reduce((m, l) => (l.window.used > m.window.used ? l : m)), name: g.name ?? t("Whole account") }))
              : limitsOf(usage, now).map((l) => ({ limit: l, name: span(l.length) }));
          return (
            <span key={`${c.harness} ${c.dir}`} className="flex min-w-0 items-center gap-2.5">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="size-2 shrink-0 rounded-[2px]" style={{ background: look.color }} />
                <span className="max-w-[10rem] truncate font-medium text-slate-300">{look.name}</span>
              </span>
              {shown.length === 0 && <span className="text-slate-500">{t("no figures yet")}</span>}
              {shown.map(({ limit, name }) => (
                <BarLimit key={limit.key} limit={limit} name={name} />
              ))}
            </span>
          );
        })}
      </button>
      {open && (
        // In the middle, as the figures it belongs to
        <div className="absolute inset-x-0 bottom-full mx-auto w-[760px] max-w-full">
          <Panel up width="w-full">
            <div className="max-h-[60vh] overflow-y-auto p-4">
              <UsageCards assistant={assistant} onlySetUp />
            </div>
          </Panel>
        </div>
      )}
    </footer>
  );
}

/** How the account a session runs in stands, for beside its conversation's field: its most used limit,
 *  of the group of models its `model` belongs to when the account has groups. */
export function AccountUsage({ usage, model = null }: { usage: AccountUsageFigures | undefined; model?: string | null }) {
  const now = useNow();
  const limits = limitsOf(usage, now, model);
  if (limits.length === 0) return null;
  const top = limits.reduce((m, l) => (l.window.used > m.window.used ? l : m));
  const own = groupOf(usage, model);
  // All groups in the tooltip, this model's marked: what another model would have left is worth knowing
  const line = (l: Limit) => `${limitName(l)}: ${Math.round(l.window.used)} %` + (l.unstarted ? "" : ` · ${t("starts over in {time}", { time: span(l.window.resetsAt - Math.floor(now / 1000)) })}`);
  const tip = limitsOf(usage, now)
    .sort((a, b) => Number(b.group === own) - Number(a.group === own))
    .map((l) => (own !== null && l.group === own ? `${line(l)} (${t("this model")})` : line(l)))
    .join("\n");
  return (
    <button type="button" onClick={() => openView("activity")} title={`${tip}\n${t("Click: details in Activity")}`} className={`shrink-0 rounded px-1 tabular-nums hover:bg-raised ${STANDING_TEXT[worst(limits)]}`}>
      {top.label} {Math.round(top.window.used)} %
    </button>
  );
}
