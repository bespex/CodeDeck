// "On other devices" in the head of the conversation (docs/WEBZUGRIFF.md): a session in the deck can be
// followed and led from a phone, tablet or another computer in the local network. The chip says whether that is on; its panel
// leads the way from wherever one stands: switch web access on, pair a device, scan to open this one.

import { useEffect, useRef, useState } from "react";
import { Copy, MonitorSmartphone } from "lucide-react";
import { onWebChanged, openSettings, webPair, webSessionLink, webStatus, webSwitch, type WebPairing, type WebStatus } from "../../../backend";
import { plural, t } from "../../../i18n";
import { useEscape } from "../../DialogFrame";

function useWebStatus(): WebStatus | null {
  const [status, setStatus] = useState<WebStatus | null>(null);
  useEffect(() => {
    const read = () => void webStatus().then(setStatus, () => {});
    read();
    return onWebChanged(read);
  }, []);
  return status;
}

export function PhoneAccess({ session }: { session: string }) {
  const status = useWebStatus();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEscape(() => setOpen(false), open);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);
  if (!status) return null;
  const ready = status.running && status.devices.length > 0;
  return (
    <span ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        title={ready ? t("Open this session on another device") : t("Follow and lead this session from a phone, tablet or another computer in your local network")}
        className={`flex h-6 items-center gap-1 rounded-md px-1.5 hover:bg-raised hover:text-slate-100 ${open ? "bg-raised text-slate-100" : ""}`}
      >
        <span className="relative">
          <MonitorSmartphone className={`size-3.5 ${status.running ? "text-ai" : ""}`} />
          {ready && <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-added" />}
        </span>
        {t("On other devices")}
      </button>
      {open && (
        <div className="surface-overlay absolute top-full right-0 z-40 mt-1.5 w-80 rounded-lg p-3 text-[12px] whitespace-normal text-slate-300">
          <Panel session={session} status={status} />
        </div>
      )}
    </span>
  );
}

function Panel({ session, status }: { session: string; status: WebStatus }) {
  const [error, setError] = useState<string | null>(null);
  const [pairing, setPairing] = useState<WebPairing | null>(null);
  const [link, setLink] = useState<{ url: string; svg: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const devices = status.devices.length;
  // A device that paired with the code shown: the code is used up, the scan for this session comes next
  const [devicesAtPairing, setDevicesAtPairing] = useState(devices);
  useEffect(() => {
    if (pairing && devices > devicesAtPairing) setPairing(null);
  }, [devices, devicesAtPairing, pairing]);
  const ready = status.running && devices > 0;
  useEffect(() => {
    if (ready) void webSessionLink(session).then(setLink, (e) => setError(String(e)));
  }, [ready, session, status.address, status.portUsed]);
  const act = (p: Promise<unknown>) => (setError(null), void p.catch((e) => setError(String(e))));
  const pair = () => (setDevicesAtPairing(devices), act(webPair().then(setPairing)));
  const settings = (
    <button type="button" className="action-text rounded px-0.5" onClick={() => void openSettings("web")}>
      {t("Settings…")}
    </button>
  );

  return (
    <>
      <div className="mb-1.5 flex items-center gap-2 text-[13px] font-semibold text-slate-100">
        <MonitorSmartphone className="size-4 text-ai" />
        {t("This session on other devices")}
      </div>
      {!status.on ? (
        <>
          <p className="mb-2.5">{t("Read along, answer its questions and send the next prompt from a phone, tablet or another computer in your local network, also while you are away from the desk.")}</p>
          <button type="button" onClick={() => act(webSwitch(true))} className="mb-2 rounded-md border border-ai/60 px-2.5 py-1 text-slate-100 hover:bg-raised">
            {t("Switch on web access")}
          </button>
          <p className="text-[11px] text-slate-500">{t("Only sessions in the deck, only in your local network, only on devices you paired.")}</p>
        </>
      ) : !status.running ? (
        <p className={status.error ? "text-problem" : ""}>{status.error ?? t("Starting…")}</p>
      ) : pairing ? (
        <div className="flex flex-col items-center gap-2 text-center">
          <div className="rounded bg-white p-1" dangerouslySetInnerHTML={{ __html: pairing.svg }} />
          <div className="text-slate-100">{t("Scan with the device's camera")}</div>
          <div>{t("It leads through installing CodeDeck's certificate once, then pairs. Valid for 5 minutes, once.")}</div>
          <div>
            {t("Code")} <code className="selectable text-[13px] text-slate-100">{pairing.code}</code>
          </div>
        </div>
      ) : devices === 0 ? (
        <>
          <p className="mb-2.5">{t("Web access is on. Pair a device once; after that a scan here opens this conversation on it.")}</p>
          <button type="button" onClick={pair} className="rounded-md border border-ai/60 px-2.5 py-1 text-slate-100 hover:bg-raised">
            {t("Pair a device…")}
          </button>
        </>
      ) : (
        <div className="flex flex-col items-center gap-2 text-center">
          {link && <div className="rounded bg-white p-1" dangerouslySetInnerHTML={{ __html: link.svg }} />}
          <div className="text-slate-100">{t("Scan with a paired device, or open the address there: it opens this conversation.")}</div>
          {link && (
            <div className="flex max-w-full items-center gap-1">
              <code className="selectable min-w-0 truncate text-[11px] text-slate-400">{link.url}</code>
              <button
                type="button"
                title={copied ? t("Copied") : t("Copy the address")}
                onClick={() => void navigator.clipboard.writeText(link.url).then(() => setCopied(true))}
                className="grid size-5 shrink-0 place-items-center rounded hover:bg-raised hover:text-slate-100"
              >
                <Copy className={`size-3 ${copied ? "text-added" : ""}`} />
              </button>
            </div>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-problem">{error}</p>}
      <div className="mt-3 flex items-center gap-2 border-t border-line pt-2 text-[11px] text-slate-500">
        {status.running && <span>{devices === 0 ? t("No device paired.") : t("{devices} paired", { devices: plural(devices, "device") })}</span>}
        <span className="ml-auto flex items-center gap-3">
          {status.running && devices > 0 && !pairing && (
            <button type="button" className="action-text rounded px-0.5" onClick={pair}>
              {t("Pair another…")}
            </button>
          )}
          {settings}
        </span>
      </div>
    </>
  );
}
