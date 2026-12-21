// Above the field: the account's limit is used up, or cut the latest turn off. Once it has started over, one
// click goes on with what was cut off (user, 2026-12-19). The web view has the same above its field (src/web/App.tsx).

import { useState } from "react";
import { Gauge, Play } from "lucide-react";
import type { AssistantState, Session } from "../../../backend";
import { useNow } from "../../../attention";
import { lang, LOCALE, t } from "../../../i18n";
import { say } from "../../../talk";
import { busy, GO_ON, type Talk } from "../../../talkModel";
import { blockedUntil, resetAt } from "../../../usage";
import { inLanguage } from "../../../userLanguage";

export function LimitNote({ session, talk, open, usage }: { session: Session; talk: Talk; open: boolean; usage: AssistantState["usage"] }) {
  const now = useNow();
  const [failed, setFailed] = useState<string | null>(null);
  // A click counts once: until the turn it starts is told, the button must not send it again
  const [asked, setAsked] = useState<number | null>(null);
  const until = blockedUntil(usage, session.account, now, session.model);
  const cutOff = session.status === "idle" && !!session.cutOff && !busy(talk) && asked !== session.turnDone;
  if (!open || (until === null && !cutOff)) return null;
  const goOn = () => {
    setAsked(session.turnDone);
    setFailed(null);
    say(session.id, { kind: "prompt", text: inLanguage(lang, GO_ON) }).catch((e) => {
      setAsked(null);
      setFailed(String(e));
    });
  };
  return (
    <div className={`flex shrink-0 items-center gap-2 border-t border-line bg-panel px-4 py-1.5 text-[12px] ${until !== null ? "text-problem" : "text-changed"}`}>
      <Gauge className="size-3.5 shrink-0" />
      <span className="min-w-0">
        {[cutOff && `${t("The limit of its account cut its turn off: there is work left")}.`, until !== null && t("The limit of its account is used up. It can go on from {time}.", { time: resetAt(until, now, LOCALE) }), failed].filter(Boolean).join(" ")}
      </span>
      {cutOff && until === null && (
        <button type="button" onClick={goOn} title={t("Asks the session to go on where it left off")} className="ml-auto flex h-6 shrink-0 items-center gap-1.5 rounded-md bg-brand-fill px-2.5 font-semibold text-on-accent hover:bg-brand-fill-hover">
          <Play className="size-3.5" />
          {t("Continue")}
        </button>
      )}
    </div>
  );
}
