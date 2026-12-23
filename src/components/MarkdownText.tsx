// Text of a session as it writes it: Markdown, shown with its paragraphs, lists, headings, code, tables,
// quotes and links. Small on purpose and without raw HTML: what a session says is text, never markup to run.

import { Fragment, type MouseEvent, type ReactNode } from "react";
import { blocksOf, inlineOf, webAddress, type Block, type Inline, type List, type Table } from "../markdown";

/** A word in backticks that reads like a path: a dot or a slash, no spaces; a line may follow (`a.ts:12`). */
const pathLike = (code: string) => /^[\w@~./+-]+(:\d+([:-]\d+)?)?$/.test(code) && /[./]/.test(code) && /[A-Za-z]/.test(code);

type OnPath = (path: string, at: MouseEvent, how: { open: boolean; line?: number }) => void;

/** The clicks on a path: the first shows it, with `opens` a double click opens it. */
function clicks(text: string, onPath: OnPath, opens = false) {
  const [, path, line] = /^(.*?)(?::(\d+).*)?$/.exec(text)!;
  const go = (open: boolean) => (e: MouseEvent) => onPath(path, e, { open, line: line ? Number(line) : undefined });
  return { onClick: (e: MouseEvent) => (!opens || e.detail < 2) && go(false)(e), onDoubleClick: opens ? go(true) : undefined };
}

/** What a click on a path or a link does; without `onLink` a link opens as the page opens links (the web view). */
interface Ways {
  onPath?: OnPath;
  onLink?: (url: string) => void;
  /** A double click on a path opens it (`how.open`) */
  opens?: boolean;
}

function parts(list: Inline[], ways: Ways): ReactNode[] {
  return list.map((p, i) => {
    switch (p.kind) {
      case "text":
        return <Fragment key={i}>{p.text}</Fragment>;
      case "code":
        if (ways.onPath && pathLike(p.text)) {
          return (
            <button key={i} type="button" {...clicks(p.text, ways.onPath, ways.opens)} className="action-text !m-0 !px-1 !py-0 font-mono text-[0.92em]">
              {p.text}
            </button>
          );
        }
        return (
          <code key={i} className="rounded bg-raised px-1 font-mono text-[0.92em]">
            {p.text}
          </code>
        );
      case "strong":
        return <strong key={i}>{parts(p.parts, ways)}</strong>;
      case "em":
        return <em key={i}>{parts(p.parts, ways)}</em>;
      case "del":
        return <del key={i}>{parts(p.parts, ways)}</del>;
      case "link": {
        // Only to the web or a mail: a link to a path is a path, anything else stays text
        if (!webAddress(p.href)) {
          if (ways.onPath && pathLike(p.href)) {
            return (
              <button key={i} type="button" title={p.href} {...clicks(p.href, ways.onPath, ways.opens)} className="action-text !m-0 !px-0.5 !py-0">
                {parts(p.parts, ways)}
              </button>
            );
          }
          return <Fragment key={i}>{parts(p.parts, ways)}</Fragment>;
        }
        const onLink = ways.onLink;
        return (
          <a
            key={i}
            href={p.href}
            target="_blank"
            rel="noopener noreferrer"
            title={p.href}
            onClick={onLink ? (e) => (e.preventDefault(), onLink(p.href)) : undefined}
            className="text-ai underline decoration-ai/40 underline-offset-2 hover:decoration-ai"
          >
            {parts(p.parts, ways)}
          </a>
        );
      }
    }
  });
}

const inline = (text: string, ways: Ways) => parts(inlineOf(text), ways);

function ListOf({ list, ways }: { list: List; ways: Ways }) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag start={list.ordered && list.start !== 1 ? list.start : undefined} className={`flex flex-col gap-0.5 pl-5 ${list.ordered ? "list-decimal" : "list-disc"}`}>
      {list.items.map((item, j) => (
        <li key={j}>
          {inline(item.text, ways)}
          {item.sub && (
            <div className="mt-0.5">
              <ListOf list={item.sub} ways={ways} />
            </div>
          )}
        </li>
      ))}
    </Tag>
  );
}

/** A table scrolls sideways rather than squeezing its columns (user, 2026-12-18: tables were hard to read). */
function TableOf({ table, ways }: { table: Table; ways: Ways }) {
  const align = (c: number) => (table.align[c] === "right" ? "text-right" : table.align[c] === "center" ? "text-center" : "text-left");
  return (
    <div className="max-w-full overflow-x-auto rounded-md border border-line">
      <table className="min-w-full border-collapse text-[12.5px] leading-snug">
        <thead className="bg-raised">
          <tr>
            {table.head.map((cell, c) => (
              <th key={c} className={`border-b border-line px-2.5 py-1.5 font-semibold whitespace-nowrap text-slate-100 ${align(c)}`}>
                {inline(cell, ways)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r} className="border-t border-line/60 first:border-t-0 even:bg-raised/30">
              {row.map((cell, c) => (
                <td key={c} className={`px-2.5 py-1.5 align-top ${align(c)}`}>
                  {inline(cell, ways)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Blocks({ blocks, ways }: { blocks: Block[]; ways: Ways }) {
  return (
    <>
      {blocks.map((b, i) => {
        switch (b.kind) {
          case "code":
            return (
              <pre key={i} className="deck-well overflow-x-auto px-3 py-2 font-mono text-[12px] leading-snug">
                {b.text}
              </pre>
            );
          case "heading":
            return (
              <p key={i} className={`font-semibold text-slate-100 ${b.level <= 2 ? "mt-1 text-[14px]" : ""}`}>
                {inline(b.text, ways)}
              </p>
            );
          case "list":
            return <ListOf key={i} list={b} ways={ways} />;
          case "table":
            return <TableOf key={i} table={b} ways={ways} />;
          case "quote":
            return (
              <blockquote key={i} className="flex flex-col gap-2 border-l-2 border-line pl-3 text-slate-400">
                <Blocks blocks={b.blocks} ways={ways} />
              </blockquote>
            );
          case "rule":
            return <hr key={i} className="my-1 border-line" />;
          default:
            return (
              <p key={i} className="whitespace-pre-wrap">
                {inline(b.text, ways)}
              </p>
            );
        }
      })}
    </>
  );
}

/** `onPath`: a path the text names was clicked (with `opens` double clicks too); `onLink`: a web address (else it opens as a link of the page). */
export function MarkdownText({ text, onPath, onLink, opens, className = "", find = false }: { text: string; onPath?: OnPath; opens?: boolean; onLink?: (url: string) => void; className?: string; find?: boolean }) {
  return (
    // `find`: the search in the conversation looks in here (`FindBar`)
    <div data-find={find || undefined} className={`selectable flex min-w-0 flex-col gap-2 leading-relaxed ${className}`}>
      <Blocks blocks={blocksOf(text)} ways={{ onPath, onLink, opens }} />
    </div>
  );
}
