//! The few pages the server writes itself: the way in (install the authority, pair) and, until the
//! web view of E31 is built, a plain list of the sessions in the deck. In the interface's language.

fn de() -> bool {
    crate::tray::german()
}

/// German or English, as the interface speaks.
fn t<'a>(en: &'a str, de_text: &'a str) -> &'a str {
    if de() { de_text } else { en }
}

fn page(title: &str, body: &str) -> String {
    format!(
        r##"<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#1b1e22"><title>{title}</title><style>
body{{margin:0;background:#1b1e22;color:#d2d6da;font:16px/1.5 system-ui,sans-serif}}
main{{max-width:520px;margin:0 auto;padding:28px 18px}}
h1{{font-size:22px;color:#f5f6f7;margin:0 0 14px}} h2{{font-size:16px;color:#f5f6f7;margin:22px 0 6px}}
a,button{{color:#fff}} .btn{{display:inline-block;padding:12px 18px;border-radius:10px;border:0;background:#bd4f00;color:#fff;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}}
.quiet{{color:#959ca4;font-size:14px}} .step{{display:flex;gap:12px;margin:14px 0}} .n{{flex:0 0 26px;height:26px;border-radius:50%;background:#2e3238;color:#f5f6f7;text-align:center;font-size:14px;line-height:26px}}
input{{width:100%;box-sizing:border-box;padding:11px 13px;border-radius:10px;border:1px solid #3a3f46;background:#24272c;color:#f5f6f7;font:inherit}}
.warn{{color:#e0a868}} .bad{{color:#e66a78}} li{{margin:6px 0}} code{{font-size:14px}}
</style></head><body><main>{body}</main></body></html>"##,
        lang = if de() { "de" } else { "en" },
    )
}

/// Plain HTTP, before the device trusts CodeDeck: how to install its authority, then on to pairing.
pub fn install(address: &str, port: u16, code: Option<&str>) -> String {
    let next = match code {
        Some(code) => format!("https://{address}:{port}/pair?code={}", code.replace(|c: char| !c.is_ascii_alphanumeric() && c != '-', "")),
        None => format!("https://{address}:{port}/"),
    };
    let body = format!(
        r#"<h1>{title}</h1>
<p>{intro}</p>
<div class="step"><span class="n">1</span><div>{s1}</div></div>
<div class="step"><span class="n">2</span><div><a class="btn" href="/codedeck-ca.crt">{s2}</a></div></div>
<div class="step"><span class="n">3</span><div>{s3}</div></div>
<div class="step"><span class="n">4</span><div><a class="btn" href="{next}">{s4}</a></div></div>
<p class="quiet">{why}</p>"#,
        title = t("Trust this computer once", "Diesem Rechner einmal vertrauen"),
        intro = t(
            "CodeDeck made its own certificate authority. Installed once, the connection is encrypted and the browser stops warning.",
            "CodeDeck hat eine eigene Zertifizierungsstelle. Einmal installiert, ist die Verbindung verschlüsselt und der Browser warnt nicht mehr."
        ),
        s1 = t(
            "<b>Android:</b> allow Chrome the local network: Settings → Apps → Chrome → Permissions → Local network (Chrome may also ask by itself).",
            "<b>Android:</b> Chrome das lokale Netzwerk erlauben: Einstellungen → Apps → Chrome → Berechtigungen → Lokales Netzwerk (Chrome fragt eventuell auch selbst)."
        ),
        s2 = t("Download the certificate", "Zertifikat herunterladen"),
        s3 = t(
            "<b>Android:</b> Settings → Security &amp; privacy → More security settings → Encryption &amp; credentials → Install a certificate → <b>CA certificate</b>, then pick the file.<br><b>iPhone:</b> open the file, Settings → Profile downloaded → Install; then General → About → Certificate Trust Settings → turn it on.<br><b>Chromebook:</b> chrome://certificate-manager → Local certificates → Custom → Import, tick “Trust for websites”.",
            "<b>Android:</b> Einstellungen → Sicherheit und Datenschutz → Weitere Sicherheitseinstellungen → Verschlüsselung &amp; Anmeldedaten → Zertifikat installieren → <b>CA-Zertifikat</b>, dann die Datei wählen.<br><b>iPhone:</b> Datei öffnen, Einstellungen → Profil geladen → Installieren; dann Allgemein → Info → Zertifikatsvertrauen → einschalten.<br><b>Chromebook:</b> chrome://certificate-manager → Lokale Zertifikate → Benutzerdefiniert → Importieren, „Für Websites vertrauen“ ankreuzen."
        ),
        s4 = t("Go on to pairing", "Weiter zum Koppeln"),
        why = t(
            "The certificate vouches only for this computer and addresses of your local network, for no other website. Android then says “Network may be monitored”: that only means an authority of your own is installed.",
            "Das Zertifikat beglaubigt nur diesen Rechner und Adressen deines lokalen Netzes, keine andere Webseite. Android sagt danach „Netzwerk wird möglicherweise überwacht“: Das heißt nur, dass eine eigene Zertifizierungsstelle installiert ist."
        ),
    );
    page(t("CodeDeck: trust this computer", "CodeDeck: Rechner vertrauen"), &body)
}

/// HTTPS, the device trusts CodeDeck: name it and pair.
pub fn pair(code: Option<&str>) -> String {
    let code = code.unwrap_or_default().replace(|c: char| !c.is_ascii_alphanumeric() && c != '-', "");
    let body = format!(
        r#"<h1>{title}</h1>
<p><label class="quiet" for="name">{name_label}</label><input id="name" autocomplete="off"></p>
<p><label class="quiet" for="code">{code_label}</label><input id="code" value="{code}" autocomplete="off"></p>
<p class="warn">{lock}</p>
<p><button class="btn" id="go">{go}</button></p><p id="out" class="bad"></p>
<script>
const nameField = document.getElementById("name");
(async () => {{
  let name = "";
  try {{
    const d = navigator.userAgentData && await navigator.userAgentData.getHighEntropyValues(["model", "platform"]);
    if (d) name = [d.model || d.platform, (d.brands || []).map(b => b.brand).find(b => /Chrome|Edge|Opera/.test(b))].filter(Boolean).join(" · ");
  }} catch {{}}
  if (!name) name = /iPhone/.test(navigator.userAgent) ? "iPhone" : /Android/.test(navigator.userAgent) ? "Android" : /CrOS/.test(navigator.userAgent) ? "Chromebook" : "Browser";
  nameField.value = name;
}})();
document.getElementById("go").onclick = async () => {{
  const res = await fetch("/api/pair", {{ method: "POST", headers: {{ "content-type": "application/json" }}, body: JSON.stringify({{ code: document.getElementById("code").value, name: nameField.value }}) }});
  if (res.ok) location.href = "/";
  else document.getElementById("out").textContent = (await res.json().catch(() => ({{}}))).error || res.statusText;
}};
</script>"#,
        title = t("Pair this device", "Dieses Gerät koppeln"),
        name_label = t("Name on the computer", "Name am Rechner"),
        code_label = t("Code from CodeDeck", "Code aus CodeDeck"),
        lock = t(
            "Whoever holds this device can run commands on your computer through your sessions. Keep a screen lock on it.",
            "Wer dieses Gerät in der Hand hat, kann über deine Sessions Befehle auf deinem Rechner ausführen. Halte es mit einer Bildschirmsperre geschützt."
        ),
        go = t("Pair", "Koppeln"),
    );
    page(t("CodeDeck: pair", "CodeDeck: koppeln"), &body)
}

/// HTTPS without a paired device's cookie.
pub fn not_paired() -> String {
    let body = format!(
        "<h1>CodeDeck</h1><p>{}</p>",
        t(
            "This device is not paired. In CodeDeck on your computer: Settings → Web access → Pair a device, then scan the code.",
            "Dieses Gerät ist nicht gekoppelt. In CodeDeck am Rechner: Einstellungen → Webzugriff → Gerät koppeln, dann den Code scannen."
        )
    );
    page("CodeDeck", &body).replace("<body>", "<body data-unpaired=\"1\">")
}
