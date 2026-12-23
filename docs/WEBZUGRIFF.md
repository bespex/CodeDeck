# Webzugriff: Deck-Sessions im lokalen Netz

Konzept, Stand 2026-12-17, abgestimmt (Etappe E29 in `ROADMAP.md`). Zielbild als Click-Dummy:
`design/click-dummy/web.html`.

## 1. Worum es geht

Eine Session „Im Deck“ läuft im Halter `codedeck talk` und wird im Projektfenster geführt (`docs/GESPRAECH.md`).
Vom Handy, vom Chromebook oder von einem zweiten Laptop aus ist sie heute nicht erreichbar. Wer nicht am Rechner
sitzt, verpasst Fragen, und die Session steht still.

Vorgaben des Nutzers (2026-12-17):

- **Vom Handy bis zum Laptop**, schlicht: ein einfacher Blick in die Arbeit der KI, auf großen Schirmen Liste und
  Session nebeneinander.
- **Volle Bedienung von Anfang an**, keine Stufe „nur lesen“.
- **Nur Deck-Sessions.** Sessions im Terminal oder in der Desktop-App erscheinen nicht.
- **Inhalt:** Verbindung, Überblick über die Sessions, Ergebnisse einer Session, Anfragen der KI, der nächste Prompt.
  Dazu Umbenennen, „An eine frische Session übergeben“ (Clear mit Übergabe), Abschließen und was sonst praktisch ist.
  Dazu die Vorschau dessen, was eine Runde erzeugt hat (HTML, Bilder, Markdown).
- **Keine neuen Sessions** im ersten Wurf, aber die Oberfläche lässt Platz dafür und für weitere Teile von CodeDeck
  (Abschnitt 7). Gebaut wird davon nichts.
- **Nur das lokale Netz.** Tailscale kommt vielleicht später als zweiter Weg.

## 2. Was es schon gibt

Der Halter bedient beliebig viele Zuhörer gleichzeitig (`talk.rs`, `Holder::serve`, `inner.windows`). Jeder
Zuhörer bekommt beim Verbinden das bisher Gesagte und danach alles Neue, und jeder kann sprechen (`Said`). Das
Projektfenster ist heute ein solcher Zuhörer (`talks.rs`). Der Webserver wird ein weiterer, am Halter ändert sich
nichts.

Die Runden setzt `src/talkModel.ts` aus den Meldungen zusammen, ohne Tauri. Die Web-Ansicht nutzt dieselbe Datei.
Die Session erzählt also im Fenster und im Browser dasselbe.

## 3. Verbindung und Sicherheit

Wer die Seite bedienen darf, darf Erlaubnisse erteilen. Das ist so mächtig, wie selbst am Rechner zu sitzen.
Deshalb gilt:

- **Aus, bis der Nutzer es einschaltet**, unter Einstellungen → Webzugriff. Ein Zeichen in der Kopfleiste und im
  Tray zeigt, wenn es läuft.
- **Nur im lokalen Netz:** Der Server lauscht auf den Adressen des Rechners und nimmt nur Anfragen aus privaten
  Bereichen an (10/8, 172.16/12, 192.168/16, fe80::/10, fd00::/8). Eine Portfreigabe am Router ist nicht nötig, und
  CodeDeck richtet keine ein.
- **HTTPS über eine eigene Zertifizierungsstelle:** CodeDeck erzeugt beim ersten Einschalten eine Stelle für diesen
  Rechner. Ihr Schlüssel liegt nur im Konfigurationsordner (`0600`). Sie trägt eine Namensbeschränkung (`nameConstraints`) auf die Adressen dieses Rechners: Selbst mit ihrem Schlüssel ließe sich keine fremde Seite beglaubigen. Damit stellt CodeDeck sich ein Zertifikat für
  die IP-Adressen und `<rechner>.local` aus und erneuert es, wenn sich eine Adresse ändert. Der Nutzer installiert
  die Stelle einmal je Gerät; die Seite führt ihn je Gerät durch die Einstellungen. Danach gibt es kein Warnen mehr,
  und Benachrichtigungen sowie „Zum Startbildschirm“ gehen. Ob das auf Android, iPhone und Chromebook wirklich so
  läuft, klärt die Probe T129.
- **Koppeln per QR-Code:** Einstellungen → Webzugriff → „Gerät koppeln“ zeigt einen QR-Code mit Adresse und
  Einmal-Code, 5 Minuten gültig und einmal benutzbar. Das Gerät bekommt dafür ein eigenes Geheimnis als Cookie
  (`HttpOnly`, `Secure`, `SameSite=Lax`: eine installierte App öffnet Android wie einen Link aus einer anderen App, ein Strict-Cookie ginge dabei nicht mit; was etwas ändert, prüft `Origin`). Im Fenster erscheint „Handy (Chrome, Android) gekoppelt“. Ohne
  Kamera gibt es denselben Code als 8 Zeichen zum Abtippen.
- **Geräteliste:** je Gerät Name (aus dem Browser, umbenennbar), gekoppelt am, zuletzt gesehen. „Entfernen“
  trennt das Gerät sofort, auch eine offene Verbindung. „Alle entfernen“ ist für den Notfall.
- **Was ein Gerät darf:** Deck-Sessions sehen und führen, Dateien der Projekte dieser Sessions lesen (nur, was eine Deck-Session geschrieben hat, Abschnitt 6).
  Nicht erlaubt: Dateien schreiben, Befehle ausführen, Einstellungen ändern, Geräte koppeln.
- **Spuren:** Was vom Gerät kommt (Prompt, Erlaubnis, Stopp, Übergabe), steht im Journal mit dem Gerät als Quelle,
  im Fenster an der Runde als „vom Handy“.
- **Schutz im Browser:** strenge Content-Security-Policy, Prüfung von `Origin` bei jeder Anfrage, die etwas ändert,
  und am WebSocket. Nach falschen Codes beim Koppeln wird gedrosselt.
- **Pflicht des Nutzers:** Bildschirmsperre auf dem Gerät. Die Seite sagt das beim Koppeln einmal.

Nur HTTP, ohne Zertifikat, gibt es nicht. Das Mitlesen im WLAN und eine Seite ohne Benachrichtigungen wären ein
schlechter Tausch.

### 3.1 Probe auf Android (2026-12-17, Pixel 6, Android 17, Chrome 159)

- Eigene Zertifizierungsstelle mit Namensbeschränkung auf IP und `<rechner>.local`: Chrome nimmt sie an. HTTPS
  ohne Warnung, sicherer Kontext, Benachrichtigungen, Vibration, Service Worker, „App installieren“: alles grün.
- **Android 17 sperrt Apps vom lokalen Netz** (`ACCESS_LOCAL_NETWORK`). Ohne diese Berechtigung verlässt keine
  Anfrage von Chrome das Handy, die Seite bleibt weiß. Die Koppel-Anleitung muss das als ersten Schritt nennen.
- Das Installieren der Stelle ist tief in den Einstellungen versteckt (Sicherheit → Weitere → Verschlüsselung &
  Anmeldedaten → Zertifikat installieren → CA-Zertifikat) und verlangt mehrere Bestätigungen. Für andere Nutzer ist
  das eine Hürde, siehe Abschnitt 3.2.
- Ein Server, der den TLS-Handshake im Annahme-Thread macht, hängt, sobald ein Client die Verbindung öffnet und
  schweigt. Der Handshake gehört in die Verbindung selbst (mit Tokio ohnehin so).

### 3.2 Ein leichterer Weg für andere

Entschieden (Nutzer, 2026-12-17): Im ersten Wurf bleibt die eigene Stelle, mit einer Koppel-Seite, die Schritt für
Schritt durch die Einstellungen führt (zuerst die Berechtigung „lokales Netz“). Die Domain von be spex ist Idee I30
in `TODO.md`, für die Zeit, wenn andere CodeDeck nutzen.

| Weg | Was der Nutzer tut | Haken |
|---|---|---|
| Eigene Stelle (heute) | Zertifikat tief in den Einstellungen installieren, einmal je Gerät | umständlich, Hinweis „Netzwerk wird möglicherweise überwacht“ |
| Echtes Zertifikat über eine Domain von be spex (wie Plex mit `*.plex.direct`) | nichts | be spex betreibt dafür DNS und stellt Zertifikate aus; manche Router (FritzBox) blocken solche Namen auf lokale Adressen (DNS-Rebind-Schutz), dann braucht es dort eine Ausnahme |
| Tailscale | App installieren, anmelden | fremder Dienst, Konto |
| Nur HTTP | nichts | mitlesbar im WLAN, keine Benachrichtigungen, kein „App installieren“ |

## 4. Aufbau

- **Server im CodeDeck-Prozess** (wie `hub.rs`): solange CodeDeck läuft, auch nur im Tray (Autostart
  `--tray`). Das passt, denn die Halter leben ohnehin unabhängig vom Fenster.
- **Rust:** Tokio ist über Tauri schon da. Vorschlag: `axum` mit `tokio-rustls` für HTTP und WebSocket, `rcgen` für
  Stelle und Zertifikate. Wie viel davon schon im Abhängigkeitsbaum liegt, ist beim Bauen zu prüfen (`cargo tree`).
- **Ein WebSocket je Gerät** trägt alles Laufende: Gesagtes aller Deck-Sessions (aus `Talks`, wie `talk_told`),
  Änderungen an der Sessionliste, Zustand der Verbindung. Gesprochenes geht als `Said` zurück an den Halter, über
  denselben Weg wie `talk_say`.
- **HTTP** für alles Einmalige: Sessionliste, Ergebnisse einer Runde, Dateien, Koppeln.
- **Frontend:** zweiter Einstieg im selben Vite-Projekt (`web.html`, `src/web/`), mit `talkModel.ts`, `markdown.ts`,
  `i18n.ts` und dem Theme-Kit. Die Bausteine des Fensters (`Turns`, `RequestBand`, `Composer`) werden nicht
  übernommen, wo sie Tauri oder die Fensterbreite voraussetzen. Wo es ohne Verrenkung geht, teilen beide denselben
  Baustein. Ausgeliefert wird das Ganze aus dem Programm heraus (eingebettet wie die Fensteroberfläche).
- **Vorschau:** wie `backend.ts` mit Mock, damit `npx vite` die Web-Ansicht ohne Server zeigt.
- **Wer gerade antwortet:** Fenster und Browser sehen dieselbe Anfrage. Wer zuerst antwortet, gilt. Der andere sieht
  „beantwortet vom Handy“ bzw. „am Rechner beantwortet“. Das regelt der Halter heute schon: Die Anfrage ist danach
  weg.

## 5. Die Ansicht

Zielbild ist der erste Entwurf `design/click-dummy/web.html` (Nutzer, 2026-12-17: nach dem Vergleich mit einer
schlichten Fassung, die zum Vergleich in `.scratch/web-entwurf-2/` liegt). Drei Breiten, gleiche Teile:

| Breite | Aufbau |
|---|---|
| Handy (bis ~700 px) | eine Spalte: Sessions → Gespräch (Reiter Gespräch / Ergebnisse) → Vorschau als ganze Seite; unten die Leiste mit den Bereichen |
| Tablett, kleiner Laptop (~700–1100 px) | zwei Spalten: Sessions links, Gespräch rechts; Ergebnisse als Reiter, Vorschau als Ebene |
| Chromebook, Laptop (ab ~1100 px) | drei Spalten: Sessions, Gespräch, Seitenleiste „Diese Runde“ (Entwürfe, geschriebene Dateien, Vorschau); Bereiche als schmale Leiste links |

**Kopfzeilen** (Nutzer, 2026-12-17): Die Sessionsliste hat oben Logo, „CodeDeck“ und ☰; das Menü zeigt Rechner und
Verbindung, dieses Gerät, „Als App installieren“ (wenn Chrome es anbietet), „Neu laden“ und „Dieses Gerät abmelden“.
Eine Session hat dieselbe Kopfzeile mit dem Projektnamen und ⋯ für ihr Menü, darunter eine Zeile mit Kürzel, Titel,
Zustand, Konto und Modell. Der Bereich „Verbindung“ ist damit ins ☰ gewandert; die Leiste der Bereiche (unten bzw.
links) kommt wieder, sobald es mehr als die Sessions gibt (Dateien, T137).

**Sessions:** „Wartet auf dich“ oben, darunter nach Projekt: Projekte, die gerade arbeiten oder fragen, zuerst (unter
sich nach Namen), dann nach der letzten Arbeit. Die Projektfarbe am linken Rand der Karte haben nur Projekte, die in
der letzten Stunde gearbeitet haben, arbeiten oder fragen (Nutzer, 2026-12-23; `src/web/order.ts`). Je Session eine Karte: Zeichen und Farbe wie im
Fenster, Titel, Zustand mit Zeit, Frage bzw. Schlussworte in zwei Zeilen, Konto und Modell.

**Gespräch:** Runden mit Trennlinie „Runde n · Uhrzeit · Dauer“, Prompt, Arbeit eingeklappt („5 steps · 2 files“),
Antwort als Markdown mit anklickbaren Pfaden, darunter Entwürfe der Runde als Karte, Antwort und Referenz kopieren.
Anfragen der KI als Band über dem Eingabefeld (Erlaubnis mit „Immer für …“, Rückfrage mit Optionen, Plan).
Eingabefeld mit Bild (Kamera oder Galerie), Slash-Befehlen, Modus, Modell, Senden, Einreihen während einer Runde
(zurücknehmbar) und Stopp. Ein Prompt vom Gerät trägt „vom Pixel 6“.

**Menü der Session** (⋯ im Kopf): Umbenennen, Farbe und Kurzname, „An eine frische Session übergeben …“ (der Prompt
lässt sich vorher ansehen), „Abschließen …“ (Schlusswort, Commit ohne Push, Entwürfe behalten), Referenz kopieren,
am Rechner zeigen.

**Darstellung** (Nutzer, 2026-12-17): Hell, Dunkel oder wie das Gerät, im ☰, je Browser gemerkt (`src/web/theme.ts`).
Beide mit guten Kontrasten; Kopfzeilen und Menüs liegen als eigene, erhabene Flächen mit Schatten über dem Inhalt,
Menüs über einem abgedunkelten, leicht unscharfen Hintergrund.

**Tokens und Kontext:** In der Kopfzeile einer Session links vom ⋯ ein Chip mit dem knappsten Limit ihres Kontos
und dem Kontext (Anteil, wo das Werkzeug die Fenstergröße nennt, sonst die Tokens). Ein Tipp öffnet die Tafel:
jedes Limit mit Balken, Zeitmarke, „Neustart in …“ und Einschätzung wie in CodeDeck (`src/web/usage.ts`, dieselbe
Regel wie `src/usage.ts`), darunter der Kontext dieser Session.

**Als App (T139):** Die Seite bringt ein Manifest, Symbole und einen Service Worker mit (`public/manifest.webmanifest`,
`public/web-sw.js`, `public/web-icon-*.png`); Chrome bietet dann „App installieren“ an. Die App öffnet ohne
Browser-Rahmen und zeigt ihr Gerüst sofort, auch ohne Verbindung. Der Service Worker hält nur die Seite und ihre
Skripte, nie `/api/` oder `/f/`. Manifest und Symbole kommen ohne Cookie (Browser holen das Manifest ohne).
Die App hängt an der Adresse, unter der sie installiert wurde: eine feste IP im Router (DHCP-Reservierung) hält sie;
der Rechnername `<rechner>.local` ist noch zu prüfen.

**Verbindung:** Streifen oben, nur wenn etwas nicht stimmt; Senden und Antworten sind dann gesperrt, Getipptes
bleibt. Rechner, Gerät und „Gerät abmelden“ stehen im ☰; Vibration und Ton bei offener Seite kommen mit T138 dazu.

## 6. Dateien

- **Ergebnisse einer Session:** Entwürfe (`.scratch/…`), geschriebene Dateien mit ±. Ein Tipp öffnet die Vorschau.
- **Bereich Dateien:** je Projekt mit Deck-Session Entwürfe, nicht Committetes und der Baum, nur lesen.
- **Vorschau:** Markdown gerendert, Bilder, HTML in einem abgeschotteten `iframe` (`sandbox`), sonst Text mit
  Zeilennummern; „In eigenem Tab öffnen“.
- **Grenze:** nur unterhalb der Projektordner mit Deck-Sessions, ohne Symlinks nach draußen und ohne `.git`; der
  Server prüft den Pfad selbst (`src-tauri/src/web/files.rs`).
- **Adresse:** `/f/<freigabe>/<pfad>`. Die Freigabe ist ein Zufallsname je Projektordner, kommt mit den Sessions nur
  an gekoppelte Geräte, gilt 12 Stunden und verfällt, wenn der Server stoppt oder ein Gerät entfernt wird. So
  laden die eigenen Links eines Entwurfs (Styles, Bilder) im Rahmen ohne Gerätecookie; der Rahmen läuft mit
  `sandbox` (auch als Header), die Skripte eines Entwurfs handeln also nie als CodeDecks Seite.

## 7. Später

Plan und Änderungen als Bereiche, neue Session, „Im Terminal weiter“, Benachrichtigungen per Web Push, Zugang über
Tailscale bzw. Domain von be spex (I30).

## 8. Entschieden

Nutzer, 2026-12-17:

1. Der Webzugriff läuft auch, wenn CodeDeck nur im Tray ist.
2. Port fest 7420. Ist er belegt, weicht CodeDeck aus und zeigt die Adresse; in den Einstellungen änderbar.
3. Hinweis im ersten Wurf: Vibration und Ton, solange die Seite offen ist. Web Push kommt später.
4. Die Seite spricht die Sprache der CodeDeck-Oberfläche.
