// A small choice that opens upwards: for a row at the foot of a view, where a native list would open
// around its chosen entry in the middle of the window.

import { useEffect, useRef, useState } from "react";
import { Check, ChevronUp } from "lucide-react";
import { useEscape } from "./DialogFrame";

/**
 * A small choice that opens upwards, above the field one writes in (user, 2026-12-17: the native
 * list opened around the chosen entry, in the middle of the window, and was too big).
 */
export function DropUp({
  label,
  title,
  value,
  shown,
  options,
  onChoose,
}: {
  label: string;
  title: string;
  value: string | null;
  shown: string;
  options: { id: string; label: string; about?: string }[];
  onChoose: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEscape(() => setOpen(false), open);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("mousedown", away);
    return () => window.removeEventListener("mousedown", away);
  }, [open]);
  return (
    <span ref={box} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-haspopup="listbox"
        aria-expanded={open}
        title={title}
        onClick={() => setOpen(!open)}
        className={`flex h-6 max-w-44 items-center gap-1 rounded-md px-1.5 text-[12px] text-slate-300 hover:bg-raised hover:text-slate-100 ${open ? "bg-raised" : ""}`}
      >
        <span className="truncate">{shown}</span>
        <ChevronUp className="size-3 shrink-0 text-slate-500" />
      </button>
      {open && (
        <ul role="listbox" aria-label={label} className="absolute bottom-full left-0 z-30 mb-1 max-h-72 min-w-full overflow-y-auto rounded-md border border-line bg-raised py-0.5 text-[12px] shadow-lg">
          {options.map((o) => (
            <li key={o.id} role="option" aria-selected={o.id === value}>
              <button
                type="button"
                onClick={() => (setOpen(false), o.id !== value && onChoose(o.id))}
                className={`flex w-full items-start gap-1.5 px-2 py-1 text-left hover:bg-overlay-hover ${o.id === value ? "text-slate-50" : "text-slate-300"}`}
              >
                <Check className={`mt-0.5 size-3 shrink-0 ${o.id === value ? "text-ai" : "invisible"}`} />
                <span className="flex flex-col">
                  <span className="whitespace-nowrap">{o.label}</span>
                  {o.about && <span className="w-60 text-[11px] leading-snug whitespace-normal text-slate-500">{o.about}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
