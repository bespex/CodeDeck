// Markdown as a session writes it, taken apart into blocks (`MarkdownText` shows them): paragraphs,
// headings, code, lists nested as far as they are indented, tables, quotes and rules; inside them code,
// links, bold, italic and struck text (`inlineOf`). Small on purpose, no raw HTML: what a session says is
// text, never markup to run.

export type List = { kind: "list"; ordered: boolean; start: number; indent: number; items: Item[] };
/** An item with what is indented under it: a list of its own, e.g. the points of a numbered step */
type Item = { text: string; sub: List | null };
export type Align = "left" | "center" | "right" | null;
export type Table = { kind: "table"; align: Align[]; head: string[]; rows: string[][] };
export type Block =
  | { kind: "code"; text: string }
  | { kind: "heading"; level: number; text: string }
  | List
  | { kind: "text"; text: string }
  | Table
  | { kind: "quote"; blocks: Block[] }
  | { kind: "rule" };

/** The cells of a table row: split at its pipes, not those in code or escaped. */
export function cellsOf(line: string): string[] {
  const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  const cells: string[] = [];
  let cell = "";
  let code = false;
  for (let i = 0; i < row.length; i++) {
    const c = row[i];
    if (c === "\\" && row[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (c === "`") {
      code = !code;
      cell += c;
    } else if (c === "|" && !code) {
      cells.push(cell.trim());
      cell = "";
    } else cell += c;
  }
  cells.push(cell.trim());
  return cells;
}

/** The line under a table's head: dashes per column, a colon where it aligns. */
const DELIMITER = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;

/** Where a line's text begins; a tab counts as four. */
const indentOf = (line: string) => (/^[ \t]*/.exec(line)?.[0] ?? "").replace(/\t/g, "    ").length;

/** The innermost last item of a list: where a wrapped line belongs. */
function lastItem(list: List): Item {
  const item = list.items[list.items.length - 1];
  return item.sub ? lastItem(item.sub) : item;
}

export function blocksOf(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ kind: "text", text: para.join("\n") });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      flush();
      const code: string[] = [];
      // To the closing fence, or the end while it is still being written
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      blocks.push({ kind: "code", text: code.join("\n") });
      continue;
    }
    // A table: a head with pipes, the line of dashes right under it, then its rows. While the second line is
    // still being written it is a paragraph, which turns into the table a moment later
    if (line.includes("|") && i + 1 < lines.length && DELIMITER.test(lines[i + 1]) && lines[i + 1].includes("-") && (line.trim().startsWith("|") || lines[i + 1].includes("|"))) {
      flush();
      const head = cellsOf(line);
      const align: Align[] = cellsOf(lines[i + 1]).map((d) => (d.startsWith(":") && d.endsWith(":") ? "center" : d.endsWith(":") ? "right" : d.startsWith(":") ? "left" : null));
      const rows: string[][] = [];
      for (i += 2; i < lines.length && lines[i].trim() && lines[i].includes("|"); i++) {
        const cells = cellsOf(lines[i]);
        // As many cells as the head: missing ones empty, extra ones dropped
        rows.push(head.map((_, c) => cells[c] ?? ""));
      }
      i--;
      blocks.push({ kind: "table", align: head.map((_, c) => align[c] ?? null), head, rows });
      continue;
    }
    // A quote: its lines without the ">", read as Markdown of their own
    if (/^\s{0,3}>/.test(line)) {
      flush();
      const inner: string[] = [];
      for (; i < lines.length && /^\s{0,3}>/.test(lines[i]); i++) inner.push(lines[i].replace(/^\s{0,3}> ?/, ""));
      i--;
      blocks.push({ kind: "quote", blocks: blocksOf(inner.join("\n")) });
      continue;
    }
    // Before the items: "* * *" is a rule, not a point
    if (RULE.test(line) && !(para.length && /^ {0,3}-+\s*$/.test(line))) {
      flush();
      blocks.push({ kind: "rule" });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(line);
    const last = blocks[blocks.length - 1];
    if (heading) {
      flush();
      blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
    } else if (item) {
      flush();
      const ordered = !!item[2];
      const indent = indentOf(line);
      const fresh = (): List => ({ kind: "list", ordered, start: item[2] ? Number(item[2]) : 1, indent, items: [{ text: item[3], sub: null }] });
      // Indented under an item: its own list there, so that the numbering around it goes on
      // (1. … with its points, then 2. …, not a new list starting at 1 again)
      let into: List | null = last?.kind === "list" ? last : null;
      while (into) {
        const above: Item = into.items[into.items.length - 1];
        if (indent > into.indent && above) {
          if (above.sub && indent >= above.sub.indent) {
            into = above.sub;
            continue;
          }
          above.sub = fresh();
          break;
        }
        // Points right under a numbered step, not indented (as models often write them): its points all the same
        if (into.ordered && !ordered && above) {
          if (above.sub && !above.sub.ordered) above.sub.items.push({ text: item[3], sub: null });
          else above.sub = { ...fresh(), indent: into.indent + 1 };
          break;
        }
        if (into.ordered === ordered) into.items.push({ text: item[3], sub: null });
        else if (into === last) blocks.push(fresh());
        else into.items.push({ text: item[3], sub: null });
        break;
      }
      if (!into) blocks.push(fresh());
    } else if (!line.trim()) {
      flush();
    } else if (/^\s{2,}\S/.test(line) && last?.kind === "list" && !para.length) {
      // A wrapped line of the item above
      const above = lastItem(last);
      above.text += ` ${line.trim()}`;
    } else {
      para.push(line);
    }
  }
  flush();
  return blocks;
}

/** What a line says, taken apart: code as it is, links, bold, italic, struck text. */
export type Inline =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "strong" | "em" | "del"; parts: Inline[] }
  | { kind: "link"; href: string; parts: Inline[] };

/** A web or mail address a link may lead to; anything else (a path, a script) is no link. */
export const webAddress = (href: string) => /^(https?:\/\/|mailto:)/i.test(href);

const INLINE: { kind: Inline["kind"] | "url" | "auto"; re: RegExp }[] = [
  { kind: "code", re: /^`([^`\n]+)`/ },
  { kind: "link", re: /^\[([^\]\n]+)\]\(<?([^)\s>]+)>?(?:\s+"[^"\n]*")?\)/ },
  { kind: "auto", re: /^<((?:https?:\/\/|mailto:)[^>\s]+)>/i },
  { kind: "url", re: /^https?:\/\/[^\s<>]*[^\s<>.,;:!?'")\]]/i },
  { kind: "strong", re: /^\*\*(?=\S)([\s\S]*?\S)\*\*/ },
  { kind: "strong", re: /^__(?=\S)([\s\S]*?\S)__(?![A-Za-z0-9])/ },
  { kind: "del", re: /^~~(?=\S)([\s\S]*?\S)~~/ },
  { kind: "em", re: /^\*(?=[^\s*])([^*\n]*?[^\s*])\*/ },
  { kind: "em", re: /^_(?=[^\s_])([^_\n]*?[^\s_])_(?![A-Za-z0-9])/ },
];

export function inlineOf(text: string): Inline[] {
  const out: Inline[] = [];
  let plain = "";
  const push = (part: Inline) => {
    if (plain) out.push({ kind: "text", text: plain });
    plain = "";
    out.push(part);
  };
  for (let i = 0; i < text.length; ) {
    const rest = text.slice(i);
    // Inside a word, "_" and a URL belong to the word (snake_case, a path with a scheme in it)
    const inWord = i > 0 && /[A-Za-z0-9]/.test(text[i - 1]);
    let hit: { kind: (typeof INLINE)[number]["kind"]; m: RegExpExecArray } | null = null;
    for (const { kind, re } of INLINE) {
      if (inWord && (kind === "url" || (kind === "em" && rest[0] === "_") || (kind === "strong" && rest[0] === "_"))) continue;
      const m = re.exec(rest);
      if (m) {
        hit = { kind, m };
        break;
      }
    }
    if (!hit) {
      // A backslash keeps the next sign as it is
      if (rest[0] === "\\" && /[\\`*_~[\]()<>|#]/.test(rest[1] ?? "")) {
        plain += rest[1];
        i += 2;
      } else {
        plain += rest[0];
        i++;
      }
      continue;
    }
    const { kind, m } = hit;
    if (kind === "code") push({ kind: "code", text: m[1] });
    else if (kind === "link") push({ kind: "link", href: m[2], parts: inlineOf(m[1]) });
    else if (kind === "auto" || kind === "url") push({ kind: "link", href: m[kind === "auto" ? 1 : 0], parts: [{ kind: "text", text: m[kind === "auto" ? 1 : 0] }] });
    else push({ kind: kind as "strong" | "em" | "del", parts: inlineOf(m[1]) });
    i += m[0].length;
  }
  if (plain) out.push({ kind: "text", text: plain });
  return out;
}
