// Text of a session as it writes it: Markdown, shown with its paragraphs, lists, headings and
// code. Small on purpose and without raw HTML: what a session says is text, never markup to run.

import { Fragment, type ReactNode } from "react";
import { blocksOf, type List } from "../markdown";

/** A word in backticks that reads like a path: a dot or a slash, no spaces. */
const pathLike = (code: string) => /^[\w@~./-]+$/.test(code) && /[./]/.test(code) && /[A-Za-z]/.test(code);

function inline(text: string, onPath?: (path: string) => void): ReactNode[] {
  // Code first: what is in backticks is taken as it is
  return text.split(/(`[^`\n]+`)/g).map((part, i) => {
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) {
      const code = part.slice(1, -1);
      if (onPath && pathLike(code)) {
        return (
          <button key={i} type="button" onClick={() => onPath(code)} className="action-text !m-0 !px-1 !py-0 font-mono text-[0.92em]">
            {code}
          </button>
        );
      }
      return (
        <code key={i} className="rounded bg-raised px-1 font-mono text-[0.92em]">
          {code}
        </code>
      );
    }
    return <Fragment key={i}>{part.split(/(\*\*[^*\n]+\*\*)/g).map((p, j) => (p.length > 4 && p.startsWith("**") && p.endsWith("**") ? <strong key={j}>{p.slice(2, -2)}</strong> : p))}</Fragment>;
  });
}

function ListOf({ list, onPath }: { list: List; onPath?: (path: string) => void }) {
  const Tag = list.ordered ? "ol" : "ul";
  return (
    <Tag start={list.ordered && list.start !== 1 ? list.start : undefined} className={`flex flex-col gap-0.5 pl-5 ${list.ordered ? "list-decimal" : "list-disc"}`}>
      {list.items.map((item, j) => (
        <li key={j}>
          {inline(item.text, onPath)}
          {item.sub && (
            <div className="mt-0.5">
              <ListOf list={item.sub} onPath={onPath} />
            </div>
          )}
        </li>
      ))}
    </Tag>
  );
}

/** `onPath`: a path the text names was clicked. */
export function MarkdownText({ text, onPath, className = "" }: { text: string; onPath?: (path: string) => void; className?: string }) {
  return (
    <div className={`selectable flex flex-col gap-2 leading-relaxed ${className}`}>
      {blocksOf(text).map((b, i) => {
        if (b.kind === "code") {
          return (
            <pre key={i} className="deck-well overflow-x-auto px-3 py-2 font-mono text-[12px] leading-snug">
              {b.text}
            </pre>
          );
        }
        if (b.kind === "heading") {
          return (
            <p key={i} className={`font-semibold text-slate-100 ${b.level <= 2 ? "mt-1 text-[14px]" : ""}`}>
              {inline(b.text, onPath)}
            </p>
          );
        }
        if (b.kind === "list") return <ListOf key={i} list={b} onPath={onPath} />;
        return (
          <p key={i} className="whitespace-pre-wrap">
            {inline(b.text, onPath)}
          </p>
        );
      })}
    </div>
  );
}
