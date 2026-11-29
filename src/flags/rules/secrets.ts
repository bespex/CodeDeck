// Layer 1, secrets: patterns that look the same in every language. A new kind of key is one entry
// in SECRETS. The value is masked before it is shown anywhere.

import type { Rule } from "../types.ts";

export const SECRETS: RegExp[] = [
  /\bsk-(live|proj|ant|test)?-?[A-Za-z0-9_-]{16,}/,
  /\bgh[pousr]_[A-Za-z0-9]{30,}/,
  /\bgithub_pat_[A-Za-z0-9_]{30,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
/** `password = "…"` and the like with a literal value: not one read from the environment */
const ASSIGNMENT = /\b(pass(word)?|passwd|secret|api[_-]?key|access[_-]?key|auth[_-]?token|token)\w*["']?\s*[:=]\s*["']([^"'\s]{8,})["']/i;
const NOT_A_SECRET = /\$\{|process\.env|env\(|example|changeme|placeholder|your[_-]|xxx|\*\*\*|<[^>]+>/i;

/** Shows the start of a secret, never the whole of it. */
function mask(line: string, value: string): string {
  const keep = Math.min(6, Math.floor(value.length / 3));
  return line.replace(value, `${value.slice(0, keep)}…`);
}

export function secretIn(text: string): string | null {
  for (const re of SECRETS) {
    const m = text.match(re);
    if (m) return mask(text, m[0]);
  }
  const m = text.match(ASSIGNMENT);
  if (m && !NOT_A_SECRET.test(m[3])) return mask(text, m[3]);
  return null;
}

export const secrets: Rule = {
  id: "secrets",
  layer: 1,
  about: "What looks like an access key, token, private key or a password written into the code",
  file: (f, emit) => {
    for (const l of f.adds) {
      const s = secretIn(l.text);
      if (s) emit("secret", f.path, { at: l, snippet: s });
    }
  },
};
