// The start rules in the settings (D29): the text every new session gets once, word for word.
// They used to stand under Next prompt; they change only with the programs installed (the rule for
// presentations needs Shoqe, D17), so a page one opens on purpose suffices.

import { useEffect, useState } from "react";
import { startRules, type StartRulesNow } from "../backend";
import { t } from "../i18n";

/** The rules with a sentence on when a session gets them. */
export function StartRules() {
  const [rules, setRules] = useState<StartRulesNow | null>(null);
  useEffect(() => {
    startRules().then(setRules, () => setRules(null));
  }, []);
  return (
    <section className="mt-6">
      <h3 className="mb-1 text-[13px] font-medium text-slate-100">{t("What every session gets at its start")}</h3>
      <p className="mb-3 max-w-prose text-[12px] text-slate-400">
        {t("Every new AI session gets these rules once when it starts while its project is open in CodeDeck, and again after its context was cleared or compacted. Short, fixed and always on; a coding agent that cannot take text at the start does not get them.")}
      </p>
      <RulesText text={rules?.text ?? null} />
      {rules && !rules.shoqe && (
        <p className="mt-2 max-w-prose pl-3.5 text-[12px] text-slate-500">
          {t("With Shoqe (the presentation viewer of Qiew) installed, sessions also get a rule to write presentations for it.")}
        </p>
      )}
    </section>
  );
}

/**
 * The rules laid out for reading: the opening line as a sentence, each rule as a point with a hanging
 * indent. Only the layout differs from what the session gets; the words are the same (D17).
 */
function RulesText({ text }: { text: string | null }) {
  if (text === null) return <p className="border-l-2 border-line pl-3 text-slate-500">…</p>;
  const intro: string[] = [];
  const rules: string[] = [];
  for (const line of text.split("\n").map((l) => l.trim()).filter(Boolean)) {
    if (line.startsWith("- ")) rules.push(line.slice(2));
    // A line that continues a rule (or the opening) belongs to what came before it
    else if (rules.length > 0) rules[rules.length - 1] += ` ${line}`;
    else intro.push(line);
  }
  return (
    <div className="selectable border-l-2 border-line pl-3 text-[13px] leading-relaxed text-slate-300">
      {intro.length > 0 && <p className="text-slate-400">{intro.join(" ")}</p>}
      <ul className="mt-1.5 flex flex-col gap-1.5">
        {rules.map((rule) => (
          <li key={rule} className="flex gap-2">
            <span className="mt-[9px] size-1 shrink-0 rounded-full bg-slate-500" />
            <span>{rule}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
