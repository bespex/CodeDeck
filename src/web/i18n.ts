// The web view's language: the one CodeDeck speaks on the computer (`/api/hello`). The same
// dictionary as the windows, without their machine settings.
import { de, nouns } from "../i18n.de";

export let lang: "en" | "de" = navigator.language.toLowerCase().startsWith("de")
  ? "de"
  : "en";

export function setLang(next: string) {
  if (next === "en" || next === "de") lang = next;
  document.documentElement.lang = lang;
}

const missing = new Set<string>();
(
  window as unknown as { missingTranslations: () => string[] }
).missingTranslations = () => [...missing];

export function t(
  text: string,
  values?: Record<string, string | number>,
): string {
  let s = text;
  if (lang === "de") {
    const found = de[text];
    if (found === undefined) missing.add(text);
    s = found ?? text;
  }
  return values
    ? s.replace(/\{(\w+)\}/g, (m, k: string) =>
        k in values ? String(values[k]) : m,
      )
    : s;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  if (lang === "de") {
    const forms = nouns[one];
    if (forms) return `${n} ${n === 1 ? forms[0] : forms[1]}`;
    missing.add(`noun: ${one}`);
  }
  return `${n} ${n === 1 ? one : many}`;
}

/** How long ago, short: "now", "4 min", "2 h", "yesterday", else the date. */
export function ago(at: number, now = Date.now()): string {
  const min = Math.round((now - at) / 60_000);
  if (min < 1) return t("now");
  if (min < 60) return `${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h`;
  if (h < 48) return t("yesterday");
  return new Date(at).toLocaleDateString(lang === "de" ? "de-DE" : "en-GB", {
    day: "numeric",
    month: "short",
  });
}

export function clock(at: number): string {
  return new Date(at).toLocaleTimeString(lang === "de" ? "de-DE" : "en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
}
