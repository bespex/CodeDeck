// What a session led from the deck asks, answered where one is (T113, docs/GESPRAECH.md 4.3 and 5.2): at its
// card in the sessions column, and as an interjection above the field while one talks to another session.
// Simple asks (a permission, a question with one choice) are answered right there; the rest opens the band.

import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import type { Session } from "../../../backend";
import { useSessionMarks } from "../../../assistant";
import { t } from "../../../i18n";
import { say, showRequestOf, useOpenRequest } from "../../../talk";
import type { Ask, Reply, Request } from "../../../talkModel";
import { SessionBadge } from "../../SessionBadge";

/** The ask in one line: the command it wants to run, the question, or that a plan waits. */
function askLine(ask: Ask): string {
  if (ask.about === "permission") return ask.text.split("\n")[0] || ask.title;
  if (ask.about === "question") return ask.questions[0]?.text ?? t("A question");
  return t("A plan to approve");
}

/** The choices that fit in a line: one question with a single choice of at most four options. */
function simpleChoices(ask: Ask): string[] | null {
  if (ask.about !== "question" || ask.questions.length !== 1) return null;
  const q = ask.questions[0];
  return !q.multi && q.options.length > 0 && q.options.length <= 4 ? q.options.map((o) => o.label) : null;
}

const small = "flex h-[22px] shrink-0 items-center rounded border px-1.5 text-[11px] leading-none font-medium disabled:opacity-50";

/** The answers of one ask, as small buttons; what does not fit opens the band. */
function Answers({ session, request, onFailed, withShow }: { session: string; request: Request; onFailed: (why: string) => void; withShow: boolean }) {
  const [sent, setSent] = useState(false);
  const answer = (reply: Reply) => {
    setSent(true);
    say(session, { kind: "answer", request: request.id, reply }).catch((e) => {
      setSent(false);
      onFailed(String(e));
    });
  };
  const ask = request.ask;
  const choices = simpleChoices(ask);
  const stop = (e: React.MouseEvent) => e.stopPropagation();
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-1" onClick={stop}>
      {ask.about === "permission" && (
        <>
          <button
            type="button"
            disabled={sent}
            onClick={() => answer({ is: "allow" })}
            className={`${small} border-changed bg-changed text-[var(--sx-on-warn,var(--color-base))] hover:brightness-110`}
          >
            {t("Allow")}
          </button>
          <button type="button" disabled={sent} onClick={() => answer({ is: "deny", why: null })} className={`${small} border-line text-slate-200 hover:bg-overlay-hover`}>
            {t("Deny")}
          </button>
        </>
      )}
      {choices?.map((label) => (
        <button
          key={label}
          type="button"
          disabled={sent}
          onClick={() => answer({ is: "chosen", answers: [{ labels: [label] }] })}
          className={`${small} max-w-40 border-changed/60 text-slate-100 hover:bg-overlay-hover`}
        >
          <span className="truncate">{label}</span>
        </button>
      ))}
      {withShow && (
        <button
          type="button"
          onClick={() => showRequestOf(session)}
          title={t("Open its conversation at the question")}
          className={`${small} gap-0.5 ${ask.about === "plan" || (ask.about === "question" && !choices) ? "border-changed bg-changed text-[var(--sx-on-warn,var(--color-base))] hover:brightness-110" : "border-line text-slate-300 hover:bg-overlay-hover"}`}
        >
          {ask.about === "permission" || choices ? t("Show") : t("Answer")}
          <ArrowUpRight className="size-3" />
        </button>
      )}
    </span>
  );
}

/** At the card of a deck session that asks: the ask in a line or two, the answers below it. */
export function CardAsk({ session, fallback }: { session: string; fallback: string }) {
  const request = useOpenRequest(session);
  const [failed, setFailed] = useState<string | null>(null);
  if (!request) return <span className="line-clamp-2 text-slate-200">{fallback}</span>;
  const line = askLine(request.ask);
  return (
    <span className="flex flex-col gap-1.5">
      {request.ask.about === "permission" ? (
        <code title={request.ask.text} className="selectable line-clamp-2 rounded bg-base/70 px-1.5 py-0.5 font-mono text-[11px] break-all text-slate-200">
          {line}
        </code>
      ) : (
        <span title={line} className="line-clamp-2 text-slate-200">
          {line}
        </span>
      )}
      {/* "Answer" at the card's foot opens the band: here only what answers at once */}
      {(request.ask.about === "permission" || simpleChoices(request.ask)) && <Answers session={session} request={request} onFailed={setFailed} withShow={false} />}
      {failed && <span className="selectable text-[11px] text-problem">{t("The answer did not reach the session: {why}", { why: failed })}</span>}
    </span>
  );
}

/** How many interjections stand above the field before "n more wait". */
const SHOWN = 2;

/**
 * Other sessions of the project that ask while one talks to this one (docs/GESPRAECH.md 5.2): a line each
 * above the field, with the answer right there, so one stays in one's own conversation.
 */
export function Interjections({ sessions, shown }: { sessions: Session[]; shown: string }) {
  const asking = sessions.filter((s) => s.id !== shown && s.status === "waiting" && s.doors[0] === "deck");
  if (asking.length === 0) return null;
  return (
    <div className="flex flex-col gap-1 px-4 pt-2">
      {asking.slice(0, SHOWN).map((s) => (
        <Interjection key={s.id} session={s} />
      ))}
      {asking.length > SHOWN && <p className="text-[11px] text-slate-500">{t("{n} more wait", { n: asking.length - SHOWN })}</p>}
    </div>
  );
}

function Interjection({ session }: { session: Session }) {
  const request = useOpenRequest(session.id);
  const mark = useSessionMarks().of(session.id);
  const [failed, setFailed] = useState<string | null>(null);
  if (!request) return null;
  const line = askLine(request.ask);
  return (
    <div className="flex min-w-0 items-center gap-2 rounded-md border border-changed/40 bg-area-wait px-2 py-1 text-[12px]">
      {mark && <SessionBadge mark={mark} />}
      <span title={failed ?? line} className={`min-w-0 flex-1 truncate ${failed ? "text-problem" : "text-slate-200"} ${!failed && request.ask.about === "permission" ? "font-mono text-[11.5px]" : ""}`}>
        {failed ? t("The answer did not reach the session: {why}", { why: failed }) : line}
      </span>
      <Answers session={session.id} request={request} onFailed={setFailed} withShow />
    </div>
  );
}
