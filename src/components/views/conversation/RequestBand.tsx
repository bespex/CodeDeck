// What a session led from the deck asks: a permission, a question or a plan to approve, as the one
// coloured area of the tab with the answers right at it (docs/GESPRAECH.md 4.3).

import { useState } from "react";
import { openUrl } from "../../../backend";
import { revealInTree } from "../../../fileView";
import { t } from "../../../i18n";
import { relativeTo } from "../../../paths";
import { useProjectLook } from "../../../projectLook";
import { say } from "../../../talk";
import type { Ask, Reply, Request } from "../../../talkModel";
import { MarkdownText } from "../../MarkdownText";

/** What the session asks: the one coloured area of the tab, with the answers right at it. */
export function RequestBand({ session, request }: { session: string; request: Request }) {
  const [why, setWhy] = useState("");
  const [sent, setSent] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const root = useProjectLook(undefined)?.path ?? "";
  const answer = (reply: Reply) => {
    setSent(true);
    setFailed(null);
    say(session, { kind: "answer", request: request.id, reply }).catch((e) => {
      setSent(false);
      setFailed(String(e));
    });
  };
  const ask = request.ask;
  return (
    <div data-event="waiting" className={`mt-3 rounded-lg border border-changed/60 bg-area-wait px-4 py-3 ${sent ? "opacity-60" : ""}`}>
      {failed && <p className="selectable mb-2 text-[12px] text-problem">{t("The answer did not reach the session: {why}", { why: failed })}</p>}
      {ask.about === "question" ? (
        <Questions ask={ask} disabled={sent} onAnswer={(answers) => answer({ is: "chosen", answers })} onDecline={() => answer({ is: "deny", why: null })} />
      ) : (
        <>
          <p className="mb-1.5 text-[12px] font-semibold text-changed">{ask.about === "plan" ? t("A plan to approve") : t("May the session do this?")}</p>
          {ask.about === "plan" ? (
            <div className="deck-well mb-2.5 max-h-80 overflow-y-auto px-3 py-2">
              <MarkdownText text={ask.text} onPath={(path) => revealInTree(relativeTo(root, path))} onLink={(url) => void openUrl(url)} />
            </div>
          ) : (
            <>
              <pre className="selectable deck-well mb-1.5 overflow-x-auto px-3 py-2 font-mono text-[12px] whitespace-pre-wrap">{ask.text}</pre>
              {ask.reason && <p className="selectable mb-2 text-[12px] text-slate-400">{ask.reason}</p>}
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={sent} onClick={() => answer({ is: "allow" })} className="rounded-md bg-changed px-3 py-1 text-[12px] font-semibold text-black/90 hover:brightness-110">
              {ask.about === "plan" ? t("Carry out") : t("Allow")}
            </button>
            {ask.offers.map((offer) => (
              <button
                key={offer.id}
                type="button"
                disabled={sent}
                onClick={() => answer({ is: "allow", offer: offer.id })}
                className="rounded-md border border-line bg-raised px-3 py-1 text-[12px] hover:brightness-110"
              >
                {offerWord(ask, offer.what, offer.text)}
              </button>
            ))}
            <button type="button" disabled={sent} onClick={() => answer({ is: "deny", why: ask.about === "permission" && ask.no_reason ? null : why })} className="rounded-md border border-line px-3 py-1 text-[12px] hover:bg-raised">
              {ask.about === "plan" ? t("Keep planning") : t("Deny")}
            </button>
            {!(ask.about === "permission" && ask.no_reason) && (
              <input
                value={why}
                onChange={(e) => setWhy(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && why.trim() && answer({ is: "deny", why })}
                placeholder={ask.about === "plan" ? t("What should be different") : t("… and tell the session why")}
                className="deck-well min-w-40 flex-1 border border-line px-2 py-1 text-[12px] outline-none focus:border-ai"
              />
            )}
          </div>
        </>
      )}
    </div>
  );
}

function offerWord(ask: Ask, what: "edits_free" | "rule", text: string | null): string {
  if (what === "rule") return t("From now on without asking: {rule}", { rule: text ?? "" });
  return ask.about === "plan" ? t("Carry out, change files without asking") : t("Change files without asking from now on");
}

function Questions({
  ask,
  disabled,
  onAnswer,
  onDecline,
}: {
  ask: Extract<Ask, { about: "question" }>;
  disabled: boolean;
  onAnswer: (answers: { labels: string[]; text: string | null }[]) => void;
  onDecline: () => void;
}) {
  const [chosen, setChosen] = useState<string[][]>(() => ask.questions.map(() => []));
  const [own, setOwn] = useState<string[]>(() => ask.questions.map(() => ""));
  const complete = ask.questions.every((_, i) => chosen[i].length > 0 || own[i].trim());
  const send = () =>
    complete &&
    onAnswer(
      ask.questions.map((_, i) => ({
        labels: chosen[i],
        text: own[i].trim() || null,
      })),
    );
  return (
    <div className="flex flex-col gap-3">
      {ask.questions.map((q, i) => (
        <div key={q.text}>
          <p className="selectable mb-1.5 text-[12px] font-semibold text-changed">{q.text}</p>
          <div className="flex flex-col gap-1">
            {q.options.map((o) => {
              const on = chosen[i].includes(o.label);
              return (
                <button
                  key={o.label}
                  type="button"
                  disabled={disabled}
                  aria-pressed={on}
                  onClick={() => setChosen(chosen.map((c, j) => (j !== i ? c : q.multi ? (on ? c.filter((l) => l !== o.label) : [...c, o.label]) : on ? [] : [o.label])))}
                  className={`rounded-md border px-3 py-1.5 text-left text-[12px] ${on ? "border-changed bg-raised text-slate-100" : "border-line hover:bg-raised"}`}
                >
                  {o.label}
                  {o.description && <span className="block text-[11px] text-slate-400">{o.description}</span>}
                </button>
              );
            })}
            <input
              value={own[i]}
              disabled={disabled}
              onChange={(e) => setOwn(own.map((w, j) => (j === i ? e.target.value : w)))}
              onKeyDown={(e) => e.key === "Enter" && send()}
              placeholder={t("Your own answer …")}
              className="deck-well border border-line px-2 py-1 text-[12px] outline-none focus:border-ai"
            />
          </div>
        </div>
      ))}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={disabled || !complete}
          onClick={send}
          className="rounded-md bg-changed px-3 py-1 text-[12px] font-semibold text-black/90 hover:brightness-110 disabled:opacity-50"
        >
          {t("Answer")}
        </button>
        <button type="button" disabled={disabled} onClick={onDecline} className="rounded-md border border-line px-3 py-1 text-[12px] hover:bg-raised">
          {t("Do not answer")}
        </button>
      </div>
    </div>
  );
}
