// What a reviewer answered (docs/UMSETZUNG.md U12.1 step 6): its findings and its verdict, read from
// its closing words. The brief asks for three parts with headings in the user's language ("Checked",
// "Findings", "Verdict") and one finding per line as `[must] path:line – sentence`; reviewers keep to
// it mostly, not always, so the reading is lenient: a weight may be missing or translated, a place
// may be missing, a finding may span several lines. No imports: tested on its own.

export type Weight = "must" | "should" | "could";

export interface Finding {
  weight: Weight | null;
  /** Project-relative, as the reviewer wrote it; `null` for a finding about the whole */
  path: string | null;
  /** A line of that file, if the finding names one */
  line: number | null;
  /** A section of that file (`path#heading`), for a document */
  section: string | null;
  text: string;
}

export interface ReviewResult {
  checked: string | null;
  findings: Finding[];
  verdict: string | null;
}

const WEIGHTS: Record<string, Weight> = { must: "must", muss: "must", should: "should", sollte: "should", could: "could", "könnte": "could", koennte: "could" };

type Part = "checked" | "findings" | "verdict" | null;

/** Which part a heading opens, in English or German. */
function partOf(heading: string): Part {
  const h = heading.toLowerCase();
  if (/check|geprüft|gepruft/.test(h)) return "checked";
  if (/finding|befund/.test(h)) return "findings";
  if (/verdict|urteil|fazit/.test(h)) return "verdict";
  return null;
}

/** A path: with an extension or a folder in it, so that a plain word is none. */
const PATH = String.raw`[\w./@+-]*(?:\.[A-Za-z]\w*|\/[\w.@+-]+)`;
/** `path:line`, `path:12-14`, `path line 12`, `path#section`, or a file alone: the place, then the rest. */
const AT_LINE = new RegExp(String.raw`^\x60?(${PATH})\x60?(?::(\d+)(?:[-–]\d+)?|\s+(?:line|Zeile)\s+(\d+))\x60?\s*(?:[–—:-]\s*)?(.+)$`);
const AT_SECTION = new RegExp(String.raw`^\x60?(${PATH})#([^\x60–—]+?)\x60?\s*[–—:-]\s+(.+)$`);
const AT_FILE = new RegExp(String.raw`^\x60?(${PATH})\x60?\s*[–—:]\s+(.+)$`);

/** One line of the findings part, or `null` when it is none (a continuation, nothing). */
export function findingOf(raw: string): Finding | null {
  let s = raw.trim().replace(/^[-*•]\s+|^\d+[.)]\s+/, "");
  if (!s) return null;
  let weight: Weight | null = null;
  const tagged = s.match(/^\[([^\]]+)\]\s*/) ?? s.match(/^\*\*([^*]+)\*\*:?\s*/);
  if (tagged && WEIGHTS[tagged[1].trim().toLowerCase()]) {
    weight = WEIGHTS[tagged[1].trim().toLowerCase()];
    s = s.slice(tagged[0].length);
  }
  const line = s.match(AT_LINE);
  if (line) return { weight, path: line[1], line: Number(line[2] ?? line[3]), section: null, text: line[4].trim() };
  const section = s.match(AT_SECTION);
  if (section) return { weight, path: section[1], line: null, section: section[2].trim(), text: section[3].trim() };
  // A file alone counts only with a weight: else "README: ..." in a sentence would be one
  const file = weight ? s.match(AT_FILE) : null;
  if (file) return { weight, path: file[1], line: null, section: null, text: file[2].trim() };
  // Without a weight and without a place: a sentence, not a finding of its own
  return weight ? { weight, path: null, line: null, section: null, text: s.trim() } : null;
}

export function parseReview(text: string): ReviewResult {
  const result: ReviewResult = { checked: null, findings: [], verdict: null };
  let part: Part = null;
  const own: Record<"checked" | "verdict", string[]> = { checked: [], verdict: [] };
  for (const raw of text.split("\n")) {
    const heading = raw.match(/^\s*#{1,6}\s+(.*)$/) ?? raw.match(/^\s*\*\*([^*]+)\*\*:?\s*$/);
    if (heading) {
      part = partOf(heading[1]);
      continue;
    }
    if (part === "findings") {
      const found = findingOf(raw);
      if (found) result.findings.push(found);
      // A line that goes on from the last finding (wrapped, or a list below it)
      else if (raw.trim() && result.findings.length) {
        const last = result.findings[result.findings.length - 1];
        last.text = `${last.text} ${raw.trim()}`;
      }
    } else if (part === "checked" || part === "verdict") {
      own[part].push(raw);
    } else {
      // No headings at all: a finding may still stand on its own line
      const found = findingOf(raw);
      if (found && found.line) result.findings.push(found);
    }
  }
  const joined = (lines: string[]) => lines.join("\n").trim() || null;
  result.checked = joined(own.checked);
  result.verdict = joined(own.verdict);
  return result;
}

/** How many findings of each weight, the heaviest first. */
export function weighOf(findings: Finding[]): { must: number; should: number; could: number; other: number } {
  const n = { must: 0, should: 0, could: 0, other: 0 };
  for (const f of findings) n[f.weight ?? "other"] += 1;
  return n;
}
