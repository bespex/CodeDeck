// Popup shown once when a tool's offered models change since its last conversation (new models,
// removed models, renamed models, or a new tool default). Explicitly warns if an account's
// configured default model is no longer offered, and lets the user adjust defaults right here.

import { AlertTriangle, Sparkles, X } from "lucide-react";
import { setAccount, type HarnessInfo } from "../backend";
import { useAccounts } from "../accounts";
import { LOCALE, t } from "../i18n";
import { dismissModelNotice, offeredTo, useDeckSettings, useModelNotice } from "../talk";
import { compactModelNames } from "../talkModel";
import { DialogFrame } from "./DialogFrame";
import { AccountMark } from "./ProjectMark";

export function ModelChangesDialog({ harnesses }: { harnesses: HarnessInfo[] }) {
  const notice = useModelNotice();
  const allAccounts = useAccounts();
  const settings = useDeckSettings();
  if (!notice) return null;
  const tool = harnesses.find((h) => h.id === notice.harness);
  const toolName = tool?.name ?? notice.harness;
  const accounts = allAccounts.filter((a) => a.harness === notice.harness && a.kind !== "backup");
  const { added, removed, renamed, standardChanged } = notice.changes;
  const addedIds = new Set(added.map((m) => m.id));
  const removedIds = new Set(removed.map((m) => m.id));
  const affected = accounts.filter((a) => a.defaultModel && removedIds.has(a.defaultModel));
  const selectable = notice.models.filter((m) => !m.standard);

  return (
    <DialogFrame label={t("Models of {tool} changed", { tool: toolName })} onClose={dismissModelNotice} className="w-[480px] max-h-[80vh]">
      <header className="flex items-center gap-2 border-b border-overlay-line px-4 py-3">
        <Sparkles className="size-4 shrink-0 text-ai" />
        <div className="min-w-0 flex-1">
          <h2 className="truncate text-[14px] font-semibold text-slate-100">{t("Models of {tool} changed", { tool: toolName })}</h2>
          {notice.at && (
            <span className="text-[11px] text-slate-500">
              {new Date(notice.at).toLocaleDateString(LOCALE, { day: "2-digit", month: "2-digit", year: "numeric" })}
            </span>
          )}
        </div>
        <button type="button" onClick={dismissModelNotice} aria-label={t("Close")} className="grid size-6 place-items-center rounded text-slate-400 hover:bg-overlay-hover hover:text-slate-100">
          <X className="size-4" />
        </button>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-4 py-3.5">
        {affected.length > 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-changed/50 bg-changed/10 px-3 py-2 text-[12px] text-changed">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            <span>{t("A configured default model is no longer offered: choose another one below.")}</span>
          </div>
        )}

        <div className="flex flex-col gap-2.5 text-[12.5px]">
          {standardChanged && (
            <div className="flex flex-col gap-0.5">
              <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{t("Tool's default")}</span>
              <span className="text-slate-200">
                {standardChanged.from} → <b className="font-semibold text-slate-100">{standardChanged.to}</b>
              </span>
            </div>
          )}

          {added.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold tracking-wide text-added uppercase">{t("New")}</span>
              <ul className="flex flex-col gap-0.5 pl-3 text-slate-200">
                {compactModelNames(added).map((name) => (
                  <li key={name} className="list-disc">
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {removed.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{t("No longer offered")}</span>
              <ul className="flex flex-col gap-0.5 pl-3 text-slate-400">
                {compactModelNames(removed).map((name) => (
                  <li key={name} className="list-disc">
                    {name}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {renamed.length > 0 && (
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{t("Renamed")}</span>
              <ul className="flex flex-col gap-0.5 pl-3 text-slate-300">
                {renamed.map((r) => (
                  <li key={r.id} className="list-disc">
                    {r.from} → {r.to}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {accounts.length > 0 && selectable.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-overlay-line pt-3">
            <span className="text-[11px] font-semibold tracking-wide text-slate-400 uppercase">{t("Default model per account")}</span>
            <ul className="flex flex-col gap-2">
              {accounts.map((a) => {
                const missing = !!a.defaultModel && removedIds.has(a.defaultModel);
                const own = offeredTo(settings, a.harness, a.dir)?.models.filter((m) => !m.standard) ?? selectable;
                // Its choice stays in sight even where this account is not offered it
                const opts =
                  a.defaultModel && !own.some((m) => m.id === a.defaultModel)
                    ? [{ id: a.defaultModel, label: missing ? `${a.defaultModel} (${t("no longer offered")})` : a.defaultModel }, ...own]
                    : own;
                return (
                  <li key={a.dir} className="flex flex-wrap items-center gap-2">
                    <span className="flex min-w-0 flex-1 items-center gap-1.5">
                      <AccountMark account={a} size={16} />
                      <span className="truncate font-medium text-slate-200">{a.name}</span>
                      {missing && <span className="shrink-0 rounded bg-changed/15 px-1.5 py-0.5 text-[10.5px] font-medium text-changed">{t("affected")}</span>}
                    </span>
                    <select
                      value={a.defaultModel ?? ""}
                      onChange={(e) => void setAccount(a.dir, "defaultModel", e.target.value || null)}
                      aria-label={t("Default model")}
                      className={`max-w-[15rem] min-w-0 rounded-md border bg-base px-2 py-1 text-[12px] text-slate-200 ${missing ? "border-changed" : "border-overlay-line"}`}
                    >
                      <option value="">{t("the tool's default")}</option>
                      {opts.map((m) => (
                        <option key={m.id} value={m.id}>
                          {addedIds.has(m.id) ? `${m.label} · ${t("new")}` : m.label}
                        </option>
                      ))}
                    </select>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      <footer className="flex justify-end border-t border-overlay-line px-4 py-2.5">
        <button type="button" onClick={dismissModelNotice} className="rounded-md bg-brand-fill px-3 py-1 text-[12px] font-medium text-on-accent hover:bg-brand-fill-hover">
          {t("Done")}
        </button>
      </footer>
    </DialogFrame>
  );
}
