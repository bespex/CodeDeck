// A draft or page a turn laid out (T123): a request to look at it, not a change made on the way. It
// stands at the end of the answer with its title, a picture and "View" as the one thing to do; once
// looked at, it is quieter.

import { useEffect, useState } from "react";
import { ArrowUpRight, Check, FolderTree, LayoutTemplate, Quote } from "lucide-react";
import { openAs } from "../../../apps";
import { openUrl, scratchThumbnail, scratchTitles, type PublishedPage } from "../../../backend";
import { revealInTree } from "../../../fileView";
import { plural, t } from "../../../i18n";
import { baseName } from "../../../paths";
import { filesReference } from "../../../reference";
import type { TurnDraft } from "../../../talkModel";
import { KindIcon } from "../zones";

/** How a draft is named in a word: icons when it is only pictures, else a draft. */
export function draftWord(draft: TurnDraft): string {
  return draft.entries.every((e) => draft.pictures.includes(e)) && draft.entries.length > 1 ? plural(draft.entries.length, "icon") : t("Draft");
}

/** The title a draft gives itself (its first page or Markdown file), else its folder's name. */
export function useDraftTitle(draft: TurnDraft): string {
  const [title, setTitle] = useState<string | null>(null);
  const page = draft.entries.find((e) => /\.(html?|md|markdown)$/i.test(e));
  useEffect(() => {
    let alive = true;
    if (page) void scratchTitles([page]).then((found) => alive && setTitle(found[0]), () => {});
    return () => {
      alive = false;
    };
  }, [page]);
  return title ?? baseName(draft.folder);
}

function Picture({ path }: { path: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    void scratchThumbnail(path).then((s) => alive && setSrc(s), () => {});
    return () => {
      alive = false;
    };
  }, [path]);
  return src ? <img src={src} alt="" className="max-h-full max-w-full object-contain p-1" draggable={false} /> : <span className="scale-150"><KindIcon path={path} /></span>;
}

/** Its picture: the icons themselves (up to three), else its first picture, else the sign of its kind. */
function Thumb({ draft }: { draft: TurnDraft }) {
  const icons = draft.entries.every((e) => draft.pictures.includes(e)) && draft.entries.length > 1;
  if (icons)
    return (
      <span className="flex shrink-0 items-center gap-1.5">
        {draft.entries.slice(0, 3).map((p) => (
          <span key={p} className="flex size-11 items-center justify-center overflow-hidden rounded-md border border-line bg-base">
            <Picture path={p} />
          </span>
        ))}
      </span>
    );
  const first = draft.pictures[0] ?? draft.entries[0];
  return (
    <span className="flex h-20 w-32 shrink-0 items-center justify-center overflow-hidden rounded-md border border-line bg-base">
      <Picture path={first} />
    </span>
  );
}

const frame = (seen: boolean) =>
  `mt-3 flex gap-3.5 rounded-[10px] border p-3 ${seen ? "border-line" : "border-ai/40 bg-gradient-to-b from-ai/[0.07] to-ai/[0.02]"}`;
const kind = (seen: boolean) => `flex items-center gap-1.5 text-[11px] font-semibold tracking-wider uppercase ${seen ? "text-slate-500" : "text-ai"}`;
const main = (seen: boolean) =>
  `rounded-md border px-2.5 py-1 text-[12px] ${seen ? "border-line bg-raised text-slate-200 hover:brightness-110" : "border-ai bg-ai font-semibold text-on-accent hover:brightness-110"}`;
const quiet = "flex items-center gap-1.5 rounded-md border border-line bg-raised px-2.5 py-1 text-[12px] text-slate-200 hover:brightness-110";

export function DraftCard({ draft, seen, onSeen }: { draft: TurnDraft; seen: boolean; onSeen: () => void }) {
  const title = useDraftTitle(draft);
  const icons = draft.entries.every((e) => draft.pictures.includes(e)) && draft.entries.length > 1;
  const view = () => {
    void openAs(draft.entries[0], "view");
    onSeen();
  };
  const meta = [
    icons ? plural(draft.entries.length, "icon") : draft.entries.length > 1 ? t("{first} and {n} more", { first: baseName(draft.entries[0]), n: draft.entries.length - 1 }) : baseName(draft.entries[0]),
    draft.revised ? t("revised in this turn") : t("new in this turn"),
    ...(draft.within ? [t("in {repo}", { repo: draft.within })] : []),
  ].join(" · ");
  return (
    <div className={frame(seen)}>
      <button type="button" onClick={view} title={t("View")} className="shrink-0 rounded-md hover:brightness-110">
        <Thumb draft={draft} />
      </button>
      <div className="min-w-0">
        <p className={kind(seen)}>
          {seen ? <Check className="size-3" /> : <LayoutTemplate className="size-3" />}
          {seen ? t("viewed") : t("Draft to look at")}
        </p>
        <p className="mt-0.5 truncate text-[14px] font-semibold text-slate-100">{title}</p>
        <p className="truncate text-[12px] text-slate-500">{meta}</p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={view} className={main(seen)}>
            {seen ? t("View again") : t("View")}
          </button>
          <button type="button" onClick={() => revealInTree(draft.folder)} className={quiet}>
            <FolderTree className="size-3.5 text-slate-400" />
            {t("Show in the file list")}
          </button>
          <button type="button" onClick={() => void navigator.clipboard.writeText(filesReference([{ path: draft.folder, isDir: true }]))} className={quiet}>
            <Quote className="size-3.5 text-slate-400" />
            {t("Reference")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PageCard({ page, seen, onSeen }: { page: PublishedPage; seen: boolean; onSeen: () => void }) {
  const open = () => {
    void openUrl(page.url);
    onSeen();
  };
  return (
    <div className={frame(seen)}>
      <button type="button" onClick={open} className="flex h-20 w-32 shrink-0 items-center justify-center rounded-md border border-line bg-base text-ai hover:brightness-110">
        <ArrowUpRight className="size-7" />
      </button>
      <div className="min-w-0">
        <p className={kind(seen)}>
          {seen ? <Check className="size-3" /> : <ArrowUpRight className="size-3" />}
          {seen ? t("viewed") : t("Published")}
        </p>
        <p className="mt-0.5 truncate text-[14px] font-semibold text-slate-100">{page.title || page.url}</p>
        <p className="truncate text-[12px] text-slate-500" title={page.url}>
          {page.url}
        </p>
        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={open} className={main(seen)}>
            ↗ {t("Open")}
          </button>
          <button type="button" onClick={() => void navigator.clipboard.writeText(page.url)} className={quiet}>
            <Quote className="size-3.5 text-slate-400" />
            {t("Copy link")}
          </button>
        </div>
      </div>
    </div>
  );
}
