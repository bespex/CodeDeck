// Markdown as a session writes it, taken apart into blocks (`MarkdownText` shows them): paragraphs,
// headings, code and lists, nested as far as they are indented. Small on purpose, no raw HTML.

export type List = { kind: "list"; ordered: boolean; start: number; indent: number; items: Item[] };
/** An item with what is indented under it: a list of its own, e.g. the points of a numbered step */
type Item = { text: string; sub: List | null };
export type Block = { kind: "code"; text: string } | { kind: "heading"; level: number; text: string } | List | { kind: "text"; text: string };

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
