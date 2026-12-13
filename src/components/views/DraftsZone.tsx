// Drafts in the Workbench (E5, docs/ENTSCHLACKEN.md 5): one entry per draft folder of `.scratch/`,
// named by its content, with where it came from (session, request, time), its entry points with the
// viewer each opens in, and what lies in its subfolders as one quiet line. A page published by the same
// session is a tag on its draft; a page without a draft is an entry of its own. Below, folded and
// quiet, what is no draft: CodeDeck's handovers and reviews, and loose files. Drafts are also what a
// session makes in the end, so they stay until they expire as a whole or are moved into the project.

import { useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { Brush, ChevronDown, ChevronRight, Check, Copy, ExternalLink, FolderInput, FolderSearch, Globe, LocateFixed, PencilRuler, Trash2, X } from "lucide-react";
import { forgetFound, openPath, openUrl, scratchThumbnail, scratchTitles, scratchTrash, showInFileManager, type AssistantState, type OutsideFile, type PublishedPage, type WorkFile } from "../../backend";
import { TidyPanel } from "./TidyPanel";
import { OutsideFiles } from "./FoundTiles";
import { assetFolders, draftsOf, isPicture, readableName, type Draft } from "../../drafts";
import { askOf, type Ask } from "../../activity";
import { shortId, useSessionMarks } from "../../assistant";
import { markSeen, scratchKey, useNews, type News } from "../../news";
import { isKept, KeptContext, SCRATCH_DRAG, useExpiry, useLastMove } from "../../scratch";
import { MoveDialog } from "./MoveDialog";
import { revealInTree } from "../../fileView";
import { fileReference } from "../../reference";
import { openAs, AppName } from "../../apps";
import { FileTools, PinMark } from "../FileLine";
import { AlignedSigns, HoverTools, PinTool, ReferenceTool, SignPlace, SignsWithTools, Tool, ToolGap } from "../RowTools";
import { NewsTag, newsClass } from "../News";
import { SessionBadge } from "../SessionBadge";
import { useFold } from "../blocks";
import { age, size } from "./units";
import { KindIcon, MoreButton, Zone, ZoneEmpty, ZoneHead } from "./zones";
import { plural, T, t } from "../../i18n";
import { Tooltip, ToolTipBody } from "../Tooltip";
import { baseName } from "../../paths";

const DAY = 24 * 3600_000;
/** How soon counts as "soon" for expiry: said in amber. */
const SOON_MS = 3 * DAY;
/** Expiry is said only this close: "in 30 days" on every fresh draft would be noise. */
const SAID_MS = 7 * DAY;
/** Entry points shown before "all n": a folder of screenshots is all entry points. */
const ENTRIES = 5;

const newsItem = (f: WorkFile) => ({ key: scratchKey(f.path), time: f.modified, changes: true });

/**
 * Pinned (T22, D32): on top and never tidied up. Stored in the Workbench's own list (`kept` in
 * `files.json`, user 2026-12-03: a pinned draft does not show in the tree's pinned group); a mark
 * "keep" from before on a file inside counts for the whole draft.
 */
const pinnedDraft = (d: Draft, kept: string[]) => isKept(d.path, kept) || kept.some((k) => k.startsWith(`${d.path}/`));
/** Pins a draft, or unpins it with every old mark inside it, so it does not stay pinned through one. */
const pinDraft = (d: Draft, on: boolean, kept: string[], keep: (path: string, on: boolean) => void) => {
  if (on) keep(d.path, true);
  else kept.filter((k) => k === d.path || k.startsWith(`${d.path}/`)).forEach((k) => keep(k, false));
};

export function DraftsZone(props: { files: WorkFile[]; pages: PublishedPage[]; outside: OutsideFile[]; asks: Ask[]; assistant: AssistantState; error: string | null; onChanged: () => void }) {
  const { files, pages, asks } = props;
  const [tidying, setTidying] = useState(false);
  const [told, setTold] = useState<string | null>(null);
  const trash = async (paths: string[], what: string) => {
    try {
      await scratchTrash(paths);
      setTold(t("{what} moved to the trash", { what }));
    } catch (e) {
      setTold(String(e));
    }
    props.onChanged();
  };
  const outside = props.outside.filter((f) => !f.fetched);
  const sorted = useMemo(() => draftsOf(files), [files]);
  const { kept } = useContext(KeptContext);
  // Pinned drafts first (T22), each group newest first
  const drafts = useMemo(() => [...sorted.drafts].sort((a, b) => Number(pinnedDraft(b, kept)) - Number(pinnedDraft(a, kept))), [sorted.drafts, kept]);
  const { loose, own } = sorted;
  const anyPinned = drafts.some((d) => pinnedDraft(d, kept));
  const marks = useSessionMarks();
  const titles = useTitles(drafts);
  // Who made a draft: the writer of its entry points, the newest first
  const writerOf = (d: Draft) => d.entries.map((e) => marks.writer(e.path)).find((w) => w) ?? null;
  // A page goes with the newest draft of the session that published it; the others stand alone
  const pagesOf = new Map<string, PublishedPage[]>();
  const alone: PublishedPage[] = [];
  for (const p of pages) {
    const draft = drafts.find((d) => writerOf(d) === p.session);
    if (draft) pagesOf.set(draft.path, [...(pagesOf.get(draft.path) ?? []), p]);
    else alone.push(p);
  }
  const count = drafts.length + alone.length;
  return (
    <Zone section="new">
      <ZoneHead
        icon={PencilRuler}
        title={t("Drafts")}
        count={count}
        note={count > 0 ? (anyPinned ? t("pinned first, then newest") : t("newest first")) : undefined}
        says={t("What the AI sessions drafted for you to look at, one entry per folder in .scratch/")}
        help={
          <>
            <span>{t("A folder in .scratch/ with something to look at on its top is one draft. The files on its top are its entry points, each opens in its viewer; what lies in its subfolders belongs to it.")}</span>
            <span className="mt-1.5">{t("A page published by the same session shows as a tag on its draft. Files right in .scratch/ and folders with nothing to look at are loose files, below.")}</span>
          </>
        }
      />
      <MovedLine />
      {count === 0 && <ZoneEmpty icon={PencilRuler}>{t("No drafts yet. Sessions put them into a folder of their own in .scratch/.")}</ZoneEmpty>}
      <ul className="flex flex-col">
        {drafts.map((d) => {
          const writer = writerOf(d);
          return <DraftCard key={d.path} draft={d} title={titles.get(d.path) ?? readableName(d.name)} session={writer} ask={askOf(asks, writer, d.modified)} pages={pagesOf.get(d.path) ?? []} />;
        })}
        {alone.map((p) => (
          <PageCard key={p.url} page={p} ask={askOf(asks, p.session, p.at)} />
        ))}
      </ul>
      {props.error && <p className="selectable mt-1 text-[12px] text-problem">{props.error}</p>}
      {(files.length > 0 || outside.length > 0) && (
        <div className="mt-2 border-t border-line pt-1.5">
          {told && <p className="selectable mb-1 px-1 text-[12px] text-slate-300">{told}</p>}
          {own.length > 0 && <FooterGroup id="own" title={t("Handovers and reviews")} note={t("in .scratch/, written by CodeDeck")} files={own} />}
          {files.length > 0 && (
            <FooterGroup
              id="loose"
              title={t("Loose files")}
              note={t("scripts, data and outputs; they expire by the rules")}
              files={loose}
              onTrash={(f) => void trash([f.path], baseName(f.path))}
              aside={
                <div className="flex items-center gap-4">
                  <button type="button" onClick={() => setTidying(!tidying)} aria-pressed={tidying} title={t("Shows what can probably go, what to look at first and what stays; what you tick goes to the trash")} className="action-text flex items-center gap-1 rounded px-1.5 text-[12px] text-slate-400">
                    <Brush className="size-3.5" />
                    {t("Tidy up…")}
                  </button>
                  <button type="button" onClick={() => void showInFileManager(".scratch")} aria-label={t("Show in file manager")} title={t("Opens this folder in the file manager")} className="action-text rounded p-1 text-slate-500">
                    <FolderSearch className="size-3.5" />
                  </button>
                </div>
              }
            >
              {tidying && (
                <TidyPanel
                  files={files}
                  assistant={props.assistant}
                  onCancel={() => setTidying(false)}
                  onTrash={(paths) => {
                    setTidying(false);
                    void trash(paths, plural(paths.length, "file"));
                  }}
                />
              )}
            </FooterGroup>
          )}
          {outside.length > 0 && <OutsideGroup files={props.outside} open={outside.length} />}
        </div>
      )}
    </Zone>
  );
}

/** How the last move into the project went, from the dialog or by dragging; the draft is gone from the list. */
function MovedLine() {
  const moved = useLastMove();
  if (!moved) return null;
  return (
    <p className={`mb-1.5 flex items-center gap-1.5 px-1 text-[12px] ${moved.error ? "text-problem" : "text-slate-300"}`}>
      {moved.error ? (
        <span className="selectable">{moved.error}</span>
      ) : (
        <>
          <Check className="size-3.5 shrink-0 text-added" />
          <T text="Moved into the project: {path}" path={<button type="button" onClick={() => moved.to && revealInTree(moved.to)} className="action-text font-mono">{moved.to}</button>} />
        </>
      )}
    </p>
  );
}

/** The titles drafts give themselves, read from their first page or Markdown file; folder → title. */
function useTitles(drafts: Draft[]): Map<string, string> {
  const [titles, setTitles] = useState<Map<string, string>>(new Map());
  const asked = drafts.map((d) => [d.path, d.entries.find((e) => /\.(html?|md|markdown)$/i.test(e.path))] as const).filter((x): x is readonly [string, WorkFile] => !!x[1]);
  const key = asked.map(([, e]) => `${e.path}@${e.modified}`).join("|");
  useEffect(() => {
    let alive = true;
    if (asked.length === 0) return;
    scratchTitles(asked.map(([, e]) => e.path))
      .then((found) => alive && setTitles(new Map(asked.flatMap(([path], i) => (found[i] ? [[path, found[i]!] as const] : [])))))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // Asked again only when an entry changed; the array itself is new on every draw
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return titles;
}

/** A picture of the draft: its first picture, on top or among its assets; else the sign of its main kind. */
function Thumb({ draft }: { draft: Draft }) {
  const picture = draft.entries.find((e) => isPicture(e.path)) ?? draft.assets.find((e) => isPicture(e.path));
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setSrc(null);
    if (picture) void scratchThumbnail(picture.path).then((s) => alive && setSrc(s), () => {});
    return () => {
      alive = false;
    };
  }, [picture?.path, picture?.modified]);
  // The picture opens the draft: its first entry point (index.* first) in its viewer
  const first = draft.entries[0].path;
  return (
    <Tooltip
      content={
        <ToolTipBody
          label={t("View {name}", { name: baseName(first) })}
          says={
            <>
              <T text="Opens it in {app}" app={<AppName path={first} role="view" />} />
              <br />
              {t("Drag it into the file list to move the draft into the project.")}
            </>
          }
        />
      }
    >
      <button
        type="button"
        // Only the picture moves the draft: dragging the whole card went off while selecting its text (user, 2026-12-04)
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(SCRATCH_DRAG, draft.path);
          e.dataTransfer.effectAllowed = "move";
        }}
        onClick={() => openAs(first, "view")}
        className="flex h-14 w-20 shrink-0 cursor-pointer items-center justify-center overflow-hidden rounded-md border border-line bg-base hover:border-slate-500"
      >
        {src ? <img src={src} alt="" className="max-h-full max-w-full object-contain p-1" draggable={false} /> : <span className="scale-150"><KindIcon path={first} /></span>}
      </button>
    </Tooltip>
  );
}

/** Where a draft or page came from: the session, its request, when. */
function From({ session, ask, at, children }: { session: string | null; ask?: Ask; at: number; children?: React.ReactNode }) {
  const marks = useSessionMarks();
  const mark = marks.of(session);
  const sep = <span className="text-slate-600">·</span>;
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-[11.5px] text-slate-500">
      {mark && <SessionBadge mark={mark} />}
      {session && <span className="shrink-0 text-slate-400">{mark?.title ?? t("session {id}", { id: shortId(session) })}</span>}
      {ask && (
        <>
          {sep}
          <span className="min-w-0 truncate" title={ask.text}>
            „{ask.text}“
          </span>
        </>
      )}
      {session && sep}
      <span className="shrink-0">{age(at, Date.now())}</span>
      {children}
    </div>
  );
}

function DraftCard({ draft, title, session, ask, pages }: { draft: Draft; title: string; session: string | null; ask?: Ask; pages: PublishedPage[] }) {
  const all = [...draft.entries, ...draft.assets];
  const newsOf = useNews().of;
  // New when something in it is new; changed when it was seen before and changed since
  const news: News | null = all.map((f) => newsOf(newsItem(f))).reduce<News | null>((n, x) => (n === "new" || x === "new" ? "new" : (n ?? x)), null);
  const { kept, keep } = useContext(KeptContext);
  const [rules] = useExpiry();
  const keptHere = pinnedDraft(draft, kept);
  // A draft goes as a whole, by the days of drafts, from its newest change
  const expires = keptHere || !rules.on || rules.days.draft <= 0 ? null : draft.modified + rules.days.draft * DAY;
  const [error, setError] = useState<string | null>(null);
  const [allEntries, setAllEntries] = useState(false);
  const [moving, setMoving] = useState(false);
  const folders = assetFolders(draft);
  const now = Date.now();
  return (
    <li
      onClickCapture={() => news && all.forEach((f) => markSeen(newsItem(f)))}
      className={`group/draft flex gap-3 border-b border-line/60 px-2.5 py-2.5 last:border-b-0 ${news ? "my-1" : ""} ${newsClass(news)}`}
    >
      <Thumb draft={draft} />
      {moving && <MoveDialog draft={draft} title={title} onClose={() => setMoving(false)} />}
      <div className="min-w-0 flex-1">
        <div className="flex min-h-[22px] min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-[13.5px] font-medium text-slate-100" title={draft.path}>
            {title}
          </span>
          <NewsTag news={news} />
          {pages.map((p) => (
            <button key={p.url} type="button" onClick={() => void openUrl(p.url)} title={`${p.title}\n${p.url}\n${t("The same session published it; a click opens it")}`} className="action-text shrink-0 text-[11px] font-medium text-moved">
              ↗ {t("published")}
            </button>
          ))}
          {/* In the flow at the right, where there is room: the tools cover nothing; the pin stands rightmost, as in
              the file tree (user, 2026-12-09) */}
          <span className="ml-auto flex shrink-0 items-center gap-1.5">
            <HoverTools show="group-hover/draft:flex group-has-[:focus-visible]/draft:flex">
              <Tool find icon={LocateFixed} label={t("Show in tree")} says={t("Opens the folders on the way in the file list and lights it up")} onClick={() => revealInTree(draft.path)} />
              <Tool icon={FolderInput} label={t("Move into the project…")} says={t("The draft goes in as its folder; you choose where")} hint={t("Also: drag it onto a folder of the file list")} onClick={() => setMoving(true)} />
              <Tool icon={FolderSearch} label={t("Open in file manager")} onClick={() => void openPath(draft.path).catch((e) => setError(String(e)))} />
              <ToolGap />
              <PinTool
                pinned={keptHere}
                says={keptHere ? t("It goes back among the others and may be tidied up again by the rules") : t("On top of the drafts, and never tidied up")}
                onClick={() => pinDraft(draft, !keptHere, kept, keep)}
              />
              <ToolGap />
              <ReferenceTool text={() => fileReference(draft.path, true)} says={t("Names the draft's folder, to paste into a chat")} />
              <ToolGap />
              <Tool icon={Trash2} danger label={t("Move to trash")} says={t("The whole draft into the trash, where it can still be brought back")} onClick={() => void scratchTrash([draft.path]).catch((e) => setError(String(e)))} />
            </HoverTools>
            {keptHere && <PinMark onUnpin={() => pinDraft(draft, false, kept, keep)} />}
          </span>
        </div>
        <From session={session} ask={ask} at={draft.modified}>
          <span className="text-slate-600">·</span>
          <code className="shrink-0 font-mono text-[11px]">{draft.path}/</code>
          {expires !== null && expires - now < SAID_MS && (
            <>
              <span className="text-slate-600">·</span>
              <span className={`shrink-0 ${expires - now < SOON_MS ? "text-changed" : ""}`} title={t("Goes to the trash {when}, unless pinned", { when: new Date(expires).toLocaleDateString() })}>
                {expiresIn(expires - now)}
              </span>
            </>
          )}
        </From>
        {error && <p className="selectable text-[12px] text-problem">{error}</p>}
        <AlignedSigns as="ul" className="mt-1">
          {(allEntries ? draft.entries : draft.entries.slice(0, ENTRIES)).map((e) => (
            <EntryRow key={e.path} file={e} />
          ))}
        </AlignedSigns>
        {draft.entries.length > ENTRIES + 1 && <MoreButton all={allEntries} count={draft.entries.length} onClick={() => setAllEntries(!allEntries)} />}
        {draft.assets.length > 0 && (
          <div className="mt-0.5 pl-6 text-[11px] text-slate-500" title={draft.assets.map((f) => f.path.slice(draft.path.length + 1)).join("\n")}>
            + {folders.length > 0 ? `${folders.join(", ")} ` : ""}({plural(draft.assets.length, "file")}, {size(draft.assets.reduce((n, f) => n + f.size, 0))})
          </div>
        )}
      </div>
    </li>
  );
}

/** When a draft expires, in words. */
function expiresIn(ms: number): string {
  const days = Math.ceil(ms / DAY);
  return days <= 0 ? t("tidied up today") : days === 1 ? t("tidied up tomorrow") : t("tidied up in {n} days", { n: days });
}

/** An entry point: its name and the viewer it opens in; double click views, middle click edits. */
function EntryRow({ file }: { file: WorkFile }) {
  const name = baseName(file.path);
  return (
    <li
      onDoubleClick={() => openAs(file.path, "view")}
      onAuxClick={(e) => e.button === 1 && openAs(file.path, "edit")}
      title={`${file.path}\n${t("Double-click: view · middle click: edit")}`}
      className="group relative flex h-7 min-w-0 cursor-default items-center gap-2 rounded px-1.5 select-none hover:bg-raised/60"
    >
      <span className="flex w-4 shrink-0 justify-center">
        <KindIcon path={file.path} />
      </span>
      <span className="min-w-0 truncate font-mono text-[12px] text-slate-200">{name}</span>
      <span className="shrink-0 text-[11px] text-slate-500">
        <AppName path={file.path} role="view" />
      </span>
      {/* Room enough here: the tools stand left of the size and cover nothing (user, 2026-12-09) */}
      <SignsWithTools tools={<FileTools lean locate path={file.path} isDir={false} last={<ReferenceTool text={() => fileReference(file.path)} says={t("Names the file, to paste into a chat")} />} />}>
        <span className="text-[11px] text-slate-500 tabular-nums">{size(file.size)}</span>
      </SignsWithTools>
    </li>
  );
}

/** A page published by a session without a draft of it here: there is no file, only the address. */
function PageCard({ page, ask }: { page: PublishedPage; ask?: Ask }) {
  const [copied, setCopied] = useState(false);
  return (
    <li className="group/draft flex gap-3 border-b border-line/60 py-2.5 last:border-b-0">
      <span className="flex h-14 w-20 shrink-0 items-center justify-center rounded-md border border-line bg-base text-moved">
        <Globe className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex min-h-[22px] min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-[13.5px] font-medium text-slate-100">{page.title}</span>
          <span className="shrink-0 text-[11px] font-medium text-moved">↗ {t("only published")}</span>
          <span className="ml-auto flex shrink-0 items-center">
            <HoverTools show="group-hover/draft:flex group-has-[:focus-visible]/draft:flex">
              <Tool icon={ExternalLink} label={t("Open the page in the browser")} onClick={() => void openUrl(page.url)} />
              <Tool
                icon={Copy}
                label={copied ? t("Copied") : t("Copy the link")}
                onClick={() => {
                  void navigator.clipboard.writeText(page.url);
                  setCopied(true);
                }}
              />
              <ToolGap />
              <Tool icon={X} danger label={t("Forget")} says={t("Take it off this list; the page stays")} onClick={() => void forgetFound(page.url)} />
            </HoverTools>
          </span>
        </div>
        <From session={page.session} ask={ask} at={page.at} />
        <button type="button" onClick={() => void openUrl(page.url)} className="action-text mt-1 max-w-full truncate font-mono text-[11px] text-slate-400">
          {page.url}
        </button>
      </div>
    </li>
  );
}

/** A quiet folded line below the drafts: what is in .scratch/ but no draft. */
function FooterGroup(props: { id: string; title: string; note: string; files: WorkFile[]; aside?: ReactNode; onTrash?: (f: WorkFile) => void; children?: ReactNode }) {
  const { title, note, files } = props;
  const fold = useFold(`drafts.footer.${props.id}`, false);
  const { kept, keep } = useContext(KeptContext);
  const Chevron = fold.open ? ChevronDown : ChevronRight;
  const now = Date.now();
  // What it opened (tidying up) shows also while the list is folded
  const open = fold.open || !!props.children;
  return (
    <div>
      <div className="flex min-w-0 items-center gap-1">
        <button type="button" aria-expanded={open} onClick={fold.toggle} className="flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded px-1 text-left text-[12px] hover:bg-raised/40">
          <Chevron className="size-3.5 shrink-0 text-slate-500" />
          <span className="shrink-0 font-medium text-slate-300">{title}</span>
          <span className="shrink-0 text-slate-400 tabular-nums">{files.length}</span>
          <span className="min-w-0 truncate text-slate-500">· {note}</span>
        </button>
        {props.aside && <span className="flex shrink-0 items-center gap-0.5 pr-1">{props.aside}</span>}
      </div>
      {props.children && <div className="mt-1 pl-5">{props.children}</div>}
      {fold.open && (
        <AlignedSigns as="ul" className="mb-1 pl-5">
          {files.map((f) => (
            <li
              key={f.path}
              onDoubleClick={() => openAs(f.path, "view")}
              onAuxClick={(e) => e.button === 1 && openAs(f.path, "edit")}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData(SCRATCH_DRAG, f.path);
                e.dataTransfer.effectAllowed = "move";
              }}
              title={`${f.path}\n${t("Double-click: view · middle click: edit")}`}
              className="group relative flex h-7 min-w-0 cursor-default items-center gap-2 rounded px-1.5 select-none hover:bg-raised/60"
            >
              <span className="flex w-4 shrink-0 justify-center">
                <KindIcon path={f.path} />
              </span>
              <span className="min-w-0 truncate font-mono text-[12px] text-slate-300">{f.path.slice(".scratch/".length)}</span>
              <SignsWithTools
                tools={
                  <FileTools
                    lean
                    locate
                    path={f.path}
                    isDir={false}
                    last={
                      <>
                        <PinTool pinned={isKept(f.path, kept)} says={isKept(f.path, kept) ? undefined : t("Never tidied up by itself")} onClick={() => keep(f.path, !isKept(f.path, kept))} />
                        <ToolGap />
                        <ReferenceTool text={() => fileReference(f.path)} says={t("Names the file, to paste into a chat")} />
                        {props.onTrash && (
                          <>
                            <ToolGap />
                            <Tool icon={Trash2} danger label={t("Move to trash")} says={t("Into the trash, where it can still be brought back")} onClick={() => props.onTrash!(f)} />
                          </>
                        )}
                      </>
                    }
                  />
                }
              >
                <SignPlace kind="facts">
                  <span className="text-[11px] text-slate-500 tabular-nums">
                    {age(f.modified, now)} · {size(f.size)}
                  </span>
                </SignPlace>
                <SignPlace kind="pin">{isKept(f.path, kept) && <PinMark onUnpin={() => keep(f.path, false)} />}</SignPlace>
              </SignsWithTools>
            </li>
          ))}
        </AlignedSigns>
      )}
    </div>
  );
}

/** Files a session left outside the project, not fetched yet: a quiet line until opened (was the store "Outside"). */
function OutsideGroup({ files, open }: { files: OutsideFile[]; open: number }) {
  const fold = useFold("drafts.footer.outside", false);
  const Chevron = fold.open ? ChevronDown : ChevronRight;
  return (
    <div>
      <button type="button" aria-expanded={fold.open} onClick={fold.toggle} className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded px-1 text-left text-[12px] hover:bg-raised/40">
        <Chevron className="size-3.5 shrink-0 text-slate-500" />
        <span className="shrink-0 font-medium text-slate-300">{t("Outside the project")}</span>
        <span className="shrink-0 text-changed tabular-nums">{open}</span>
        <span className="min-w-0 truncate text-slate-500">· {t("written by AI sessions elsewhere, e.g. in /tmp; fetch what you want to keep")}</span>
      </button>
      {fold.open && (
        <div className="mb-1 pl-5">
          <OutsideFiles files={files} />
        </div>
      )}
    </div>
  );
}
