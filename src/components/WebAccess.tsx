import { useEffect, useState } from "react";
import { onWebChanged, webPair, webRenameDevice, webStatus, webSwitch, webUnpair, type WebPairing, type WebStatus } from "../backend";
import { t } from "../i18n";

/**
 * Settings → Web access (docs/WEBZUGRIFF.md): the sessions in the deck from a phone or another
 * computer in the local network. On and off, the port, pairing a device by QR code, the paired devices.
 */
export function WebAccess() {
  const [status, setStatus] = useState<WebStatus | null>(null);
  const [pairing, setPairing] = useState<WebPairing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [port, setPort] = useState("");

  useEffect(() => {
    const read = () => void webStatus().then((s) => (setStatus(s), setPort(String(s.port))));
    read();
    return onWebChanged(read);
  }, []);

  // A device that paired with the code shown: the code is used up, the box goes
  const devices = status?.devices.length ?? 0;
  const [devicesAtPairing, setDevicesAtPairing] = useState(0);
  useEffect(() => {
    if (pairing && devices > devicesAtPairing) setPairing(null);
  }, [devices, devicesAtPairing, pairing]);
  useEffect(() => {
    if (!pairing) return;
    const left = pairing.untilMs - Date.now();
    const timer = setTimeout(() => setPairing(null), Math.max(0, left));
    return () => clearTimeout(timer);
  }, [pairing]);

  if (!status) return null;
  const act = (p: Promise<unknown>) => void p.catch((e) => setError(String(e)));
  const switchTo = (on: boolean) => (setError(null), setPairing(null), act(webSwitch(on)));
  const savePort = () => {
    const n = Number(port);
    if (Number.isInteger(n) && n >= 1024 && n <= 65534 && n !== status.port) act(webSwitch(status.on, n));
    else setPort(String(status.port));
  };
  const pair = () => (setError(null), setDevicesAtPairing(devices), act(webPair().then(setPairing)));
  const where = status.running && status.address ? `https://${status.address}:${status.portUsed} · ${status.host}.local` : null;

  return (
    <>
      <h3 className="mb-1 font-semibold text-slate-100">{t("Web access")}</h3>
      <p className="mb-2 text-[12px] text-slate-400">{t("Follow and lead the sessions in the deck from your phone or another computer in your local network. Only sessions in the deck, nothing else of CodeDeck.")}</p>

      <Row label={t("Web access")} note={where ?? (status.on ? (status.error ?? t("Starting…")) : t("Off: nothing listens."))} bad={!!status.error}>
        <input type="checkbox" checked={status.on} onChange={() => switchTo(!status.on)} />
      </Row>
      <Row label={t("Port")} note={status.portUsed && status.portUsed !== status.port ? t("Taken: CodeDeck uses {n} and the one after it.", { n: status.portUsed }) : t("HTTPS here, the one after it for installing the certificate.")}>
        <input value={port} onChange={(e) => setPort(e.target.value)} onBlur={savePort} onKeyDown={(e) => e.key === "Enter" && savePort()} inputMode="numeric" className="w-20 rounded border border-overlay-line bg-base px-1.5 py-0.5 text-right" />
      </Row>

      <div className="mt-4 mb-1 flex items-center gap-2">
        <h4 className="flex-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">{t("Paired devices")}</h4>
        <button className="rounded-md border border-overlay-line px-2.5 py-1 text-slate-100 hover:bg-overlay-hover disabled:opacity-40" disabled={!status.running} onClick={pair}>
          {t("Pair a device…")}
        </button>
      </div>

      {pairing && (
        <div className="mb-2 flex flex-wrap items-center gap-4 rounded-lg border border-overlay-line bg-base p-3">
          <div className="rounded bg-white p-1" dangerouslySetInnerHTML={{ __html: pairing.svg }} />
          <div className="flex max-w-xs flex-col gap-1.5 text-[12px] text-slate-300">
            <div className="text-[13px] text-slate-100">{t("Scan with the phone's camera")}</div>
            <div>{t("It leads through installing CodeDeck's certificate once, then pairs. Valid for 5 minutes, once.")}</div>
            <div>
              {t("Or open")} <code className="text-slate-100 select-all">{pairing.url}</code>
            </div>
            <div>
              {t("Code")} <code className="text-[14px] text-slate-100 select-all">{pairing.code}</code>
            </div>
            <button className="action-text self-start" onClick={() => setPairing(null)}>
              {t("Close")}
            </button>
          </div>
        </div>
      )}

      {status.devices.length === 0 && <div className="py-2 text-[12px] text-slate-500">{t("No device paired.")}</div>}
      {status.devices.map((d) => (
        <div key={d.id} className="flex items-center gap-3 border-b border-overlay-line/60 py-2">
          <div className="min-w-0 flex-1">
            <input
              defaultValue={d.name}
              onBlur={(e) => e.target.value.trim() && e.target.value !== d.name && act(webRenameDevice(d.id, e.target.value))}
              className="w-full rounded border border-transparent bg-transparent px-1 text-slate-100 hover:border-overlay-line focus:border-overlay-line"
              title={t("Rename")}
            />
            <div className="px-1 text-[12px] text-slate-500">{t("Paired {when} · last seen {seen}", { when: day(d.pairedMs), seen: day(d.seenMs) })}</div>
          </div>
          <button className="rounded-md border border-overlay-line px-2 py-0.5 text-slate-200 hover:bg-overlay-hover" onClick={() => act(webUnpair(d.id))}>
            {t("Remove")}
          </button>
        </div>
      ))}
      {status.devices.length > 1 && (
        <button className="action-text mt-2 text-[12px]" onClick={() => act(webUnpair(null))}>
          {t("Remove all devices")}
        </button>
      )}

      <p className="mt-4 text-[12px] text-slate-500">{t("What a device sends runs on this computer as if you sat here: prompts, permissions, stop. Keep a screen lock on your devices. A removed device loses access at once.")}</p>
      {error && <p className="mt-2 text-[12px] text-problem">{error}</p>}
    </>
  );
}

function Row(props: { label: string; note: string; bad?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 border-b border-overlay-line/60 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-slate-100">{props.label}</div>
        <div className={`text-[12px] break-all ${props.bad ? "text-problem" : "text-slate-500"}`}>{props.note}</div>
      </div>
      {props.children}
    </div>
  );
}

function day(ms: number): string {
  return new Date(ms).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
