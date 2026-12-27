# TODO

<!-- Nächste Kennungen: T148, I34. Aufbau und Regeln: global, „Aufgaben, Ideen, Roadmap“. -->

## Offene Punkte
- [ ] T1 D13: Erlaubnisfragen aus CodeDeck beantworten („Allow once“)
  - Im Dummy gezeigt; berührt D5 (`docs/ENTSCHEIDUNGEN.md`).
  - 2026-12-17: Für Sessions im Deck entschieden (D36) und als T112/T113 geplant. Offen bleibt nur, ob auch Sessions im Terminal so beantwortet werden (ginge bei Claude Code über einen Hook, `docs/GESPRAECH.md` 2).

- [ ] T100 Eigenes kleines Programm für Hook und Statuszeile?
  - Warum: `codedeck hook` und `codedeck statusline` laden bei jedem Aufruf die ganze Oberfläche (129 Bibliotheken, 20–30 ms im Release-Build), während die KI wartet; ein Bash-Befehl der KI löst zwei Hooks aus.
  - Zu klären: zweites Programm im Paket, eigenes Crate oder kleiner Starter unter dem alten Namen (ohne Übergang); bei neuem Hook-Befehl Übergang für verbundene Konten, Codex verlangt eine neue Freigabe unter `/hooks`; AppImage.
  - Fertig, wenn: Hook und Statuszeile laden keine GUI-Bibliotheken mehr (`ldd`), messbar wenige Millisekunden je Aufruf, verbundene Konten laufen ohne Zutun weiter.
  - [ ] Messprobe: zweites Programm im selben Paket, Einstellungen unverändert; `ldd` und Zeit vergleichen
  - [ ] Weg entscheiden (Vorschlag: kleiner Starter)
  - Siehe: docs/HOOK-PROGRAMM.md, docs/ANALYSE.md (3.3, 5)

## Aufgaben
- [ ] T6 Binärdateien in älteren Änderungen ansehen
  - Nutzer, 2026-11-26
  - Für „Nicht committet“ gebaut (`ChangeRow.tsx`: ein Klick öffnet die Datei auf der Platte). Offen für Commits, Snapshots und den Vergleich im Weg (`Way.tsx`): den Stand aus Git holen (`git show <rev>:<pfad>` über `Git::run`) und als temporäre Datei mit gleicher Endung im Viewer öffnen; neuer Befehl mit Mock in `backend.ts`; Knopf „vorher“, wenn es einen alten Stand gibt; gelöschte Binärdateien zeigen so den alten Stand. Dabei klären, ob der Knopf „Dirq“ Binärdateien aus dem Patch weglässt.
- [~] T4 Praxistest Wayland
  - früher U5, G3/S7; Nutzer (2026-12-04): bald Nutzer mit Wayland, Test auf diesem Rechner möglich.
  - 2026-12-05: erster Lauf mit dem lokalen .deb, CodeDeck läuft unter Wayland; noch ohne KI-Agenten.
  - Eigener Testplan: Willkommen mit Warnkasten, `codedeck --toggle` als Kürzel im Desktop, Wege in eine Session (kein Fenster nach vorn, eigenes Terminal), Markierung in der Taskleiste, Meldungen, Tray, Autostart, Platzierung der Fenster.
- [ ] T59 Handbuch-Anhang „Wayland und X11“ fertigstellen
  - `bespex.github.io`, `manual/de/anhang/wayland.md` (heute Entwurf), mit dem Kürzel je Desktop (Cinnamon, GNOME, KDE); Ergebnisse aus T4.
- [ ] T58 Markenbild `brand/board.png` auf den neuen Stand bringen
- [ ] T63 AUR-Paket für CodeDeck
  - Warum: Nach dem Release 0.6.0 gibt es im AUR weder `codeck-bin` noch `codedeck-bin`; die frühere Vorbereitung dafür ist am 2026-12-24 entfernt, die AUR-Ablage der be-spex-Apps wird neu aufgesetzt.
  - Fertig, wenn: das Paket mit der aktuellen Version im AUR liegt.
- [ ] T62 „Ablösen“ bei knappem Konto im Alltag prüfen
  - Im Testlauf 5 nicht testbar (kein Konto knapp); dazu die offenen Kästchen in Abschnitt 10 des Bogens, soweit noch nicht gesehen.
- [~] T112 Anfragen im Reiter: Erlaubnis, Rückfrage, Plan
  - Stand: Band für alle drei Arten gebaut, Erlaubnis in der Vorschau geprüft. Offen: Rückfrage und Plan mit einer echten Session im Fenster prüfen.
  - Siehe: docs/GESPRAECH.md#43-anfragen-der-ki
- [ ] T114 Wechsel Deck ↔ Terminal: „Im Terminal weiter“, „Hierher holen“
  - Ort (Nutzer, 2026-12-17): im ⋯-Menü der Session, nicht als Knopf; der Eintrag sagt ausführlich, was wohin wechselt
  - Siehe: docs/GESPRAECH.md#6-der-wechsel-zwischen-deck-und-terminal
- [ ] T115 Reiter Gespräch für Terminal-Sessions aus dem Journal
  - Siehe: docs/GESPRAECH.md#45-zustände
- [ ] T116 Referenzen im Eingabefeld: `@` und Ziehen aus Baum, Änderungen und Werkbank
  - Siehe: docs/GESPRAECH.md#44-das-eingabefeld
- [ ] T119 `converse` für agy über `agy acp`
  - Handshake geprüft (2026-12-17), Rest offen; erst testbar, wenn das Kontingent wieder reicht.
  - Siehe: docs/GESPRAECH.md#8-adapter

- [ ] T129 Webzugriff: Probe eigene Zertifizierungsstelle auf Android, iPhone und Chromebook
  - Wegwerf-Server in `.scratch/web-ca-probe/`; geprüft wird: keine Warnung, Benachrichtigungen erlaubt, als App installierbar.
  - 2026-12-17: Android (Pixel 6, Android 17) alles grün, nach Berechtigung „lokales Netz“ für Chrome. Offen: iPhone, Chromebook.
  - Siehe: docs/WEBZUGRIFF.md#3-verbindung-und-sicherheit
- [~] T139 Web-Ansicht als App installierbar (Manifest, Symbole, Service Worker)
  - Warum: Auf dem Handy wie eine App: eigenes Symbol, eigenes Fenster, sofortiger Start, Grundlage für Web Push
  - Fertig, wenn: Chrome auf Android „App installieren“ anbietet und die App ohne Browser-Rahmen startet, auch ohne Verbindung mit ihrem Gerüst
  - [ ] Offen: Rechnername `<rechner>.local` statt IP, damit eine neue IP im WLAN die App nicht abhängt (auf dem Handy prüfen)
  - Siehe: docs/WEBZUGRIFF.md#5-die-ansicht
- [~] T136 Web-Ansicht: Menü der Session (Umbenennen, Farbe, Übergabe, Abschließen, Referenz, am Rechner zeigen)
  - Steht: Kopfzeilen mit ☰ und ⋯, Umbenennen mit Kurzname und Farbe, Referenz kopieren, Am Rechner zeigen
  - [ ] An eine frische Session übergeben (Prompt vorher ansehen)
  - [ ] Abschließen (Schlusswort, Commit ohne Push, Entwürfe behalten)
- [ ] T137 Web-Ansicht: Bereich Dateien (Entwürfe, nicht Committetes, Baum, nur lesen)
- [ ] T138 Web-Ansicht: Bereich Verbindung, Vibration und Ton, „vom Gerät“ im Fenster und im Journal
- [~] T140 Gespräch im Deck: Nachricht in die laufende Runde einwerfen
  - Warum: Bisher reihte der Halter alles bis zum Rundenende ein; Hinweise wie „nimm die andere Datei“ kamen zu spät.
  - Steht: Fähigkeit `interject`, `Said::Interject`/`Told::Interjected`, Halter schickt nur bei offenem Schritt (sonst wartet es, endet die Runde vorher, wird es der nächste Prompt), Alt+Enter und Knopfwort im Fenster, langes Drücken in der Web-Ansicht, Anzeige in der Runde; Tests im Halter und im Modell.
  - Fertig, wenn: mit einer echten Deck-Session aus dem Dev-Build geprüft (Fenster und Handy).
  - Siehe: docs/GESPRAECH.md (Während der Runde)
- [ ] T147 Taste „Nächste wartende Session“ (`Strg+.`)
  - Fertig, wenn: sie in der Übersicht in der Liste weiterspringt und im Projektfenster zur nächsten wartenden Session, auch in einem anderen Projekt.
  - Siehe: docs/PROJEKTE-UND-SESSIONS.md

## Ideen
<!-- Entwürfe. Nicht ohne ausdrückliche Freigabe umsetzen. Sortiert nach Kosten/Nutzen, das günstigste zuerst (2026-11-30). -->
- I33 Ortswahl auch bei Übergabe, Staffel und Fortsetzen
  - Die Sitzungsspalte und vorbereitete Prompts starten seit 2026-12-18 über zwei Knöpfe je Ort (Deck, Remote) mit eigenem Panel; Übergabe, Staffel und Fortsetzen zeigen den Ort noch nicht. Offen: letzte Wahl je Projekt statt je Rechner.
- I30 Webzugriff ohne Zertifikat-Installation: echtes Zertifikat über eine Domain von be spex
  - Wie Plex (`*.plex.direct`): CodeDeck bekommt einen Namen unter `bespex.run`, der auf die lokale Adresse zeigt, mit Let's-Encrypt-Zertifikat; andere Nutzer koppeln dann nur per QR-Code. Braucht einen kleinen Dienst für DNS und Zertifikate bei be spex; Router mit DNS-Rebind-Schutz (FritzBox) brauchen eine Ausnahme. Angehen, sobald andere CodeDeck nutzen (Nutzer, 2026-12-17).
  - Siehe: docs/WEBZUGRIFF.md#32-ein-leichterer-weg-für-andere
- I23 Darstellung im Reiter Gespräch einstellbar
  - Nutzer (2026-12-17): manche wollen kleinen, andere größeren Text. Vorschlag: Schriftgröße (klein, normal, groß) für Verlauf und Eingabefeld; Lesebreite (ganze Breite oder etwa 80 Zeichen, mittig); Dichte (kompakt: Runden ohne Karte, nur Trennlinien); Eingabefeld beim Fokus größer. Als Schnelleinstellung am Reiter, je Rechner.
- I1 Kennnummer je Kommentar
  - Ein `@ai`-Kommentar bekommt eine kurze Kennung (z. B. `@ai[3]:`), damit man sich im Chat auf einen einzelnen beziehen kann. Nutzer (2026-12-03): erst bauen, wenn er sie vermisst; heute genügt die Referenz auf die ganze Datei.
- I2 Einstellungsseite für Zeiten
  - Wunsch des Nutzers (2026-11-15): einstellbar, wie lange eine fertige Runde als wartend gilt und ab wann Sitzungen unter „Früher“ einklappen.
  - Einschätzung (2026-11-30): Nutzen klein bis mittel, Aufwand klein (zwei Rechner-Einstellungen statt fester Werte in `SessionsPanel.tsx` und `attention.ts`).
- I6 Dirq meldet „angesehen“ zurück
  - Dirq teilt CodeDeck je Datei mit, was dort tatsächlich angesehen oder abgehakt wurde (über den Hub, wie heute die Zeilenkommentare). Dann zählt „angesehen“ auch für Dateien, die über den Knopf „Dirq“ für alle Dateien gelesen wurden; heute markiert nur der Doppelklick auf eine einzelne Datei sie als angesehen. Braucht eine Erweiterung in Dirq.
  - Einschätzung (2026-11-30): Nutzen mittel, Aufwand mittel, braucht zusätzlich eine Änderung in Dirq.
- I7 Entwürfe aus vorhandenen Quellen
  - Einen Entwurf aus „Noch offen“ im Schlussbericht, aus `@ai`-Hinweisen oder aus Dirq-Kommentaren anlegen; Bezug auf eine Runde; Vorlagen; „frische Session mit Zusammenfassung“.
  - Einschätzung (2026-11-30, Stand 2026-12-03 nachgezogen): Nutzen klein, Aufwand mittel bis groß; vieles ist inzwischen anders gelöst (`@ai`-Kommentare stehen seit E6 in den Dateien und gehen per „Referenz mit Kommentaren“ an die KI, Folgeaufträge legen Sessions als vorbereitete Prompts ab, „Bereit zum Start“). Kandidat zum Streichen.
- I8 Woran habe ich am Tag X gearbeitet?
  - Idee des Nutzers (2026-11-15): CodeDeck weiß mehr als Git allein (Sitzungen mit Titel, Prompts, Zeiten, geschriebene Dateien, Sicherungspunkte, Commits je Projekt). Ein MCP-Server-Teil könnte das einer KI bereitstellen, um Arbeitszeiten und -themen zu erkennen. Braucht ein dauerhaftes Ereignisprotokoll je Projekt und eine Antwort darauf, was das Gerät verlassen darf.
  - Einschätzung (2026-11-30): Nutzen mittel, Aufwand groß (MCP-Server, Fragen zum Datenschutz); die Aktivität mit Journal (7 Tage) beantwortet die Frage heute schon in der Oberfläche.
- I9 Eigene Rundenansicht
  - Vorschlag des Nutzers (2026-12-03): Runden einer Session in einer eigenen Ansicht, ggf. als Dialog, statt verschachtelt im Weg (die Fassung in der Vorschau zu E4 war zu kleinteilig). Heute gibt es an der Session nur „Bericht in Marq“; eine Runde aus Karte oder Aktivität öffnet sich als Vergleich ihrer zwei Snapshots.
- I10 „Schau dir das an“ in Dirq zeigen
  - Dirq bekommt die Funde (⚑) je Datei mit, damit sie auch dort auffallen; heute sieht eine Datei mit ⚑ in Dirq aus wie jede andere (Testlauf 5, F8). Braucht eine Erweiterung in Dirq, wie I6.
- I11 „Von der Liste nehmen“ mit „Rückgängig“
  - Zeichen, Konto, Nadel und Platz in der Leiste gehen dabei sofort verloren, auch bei mehreren Projekten auf einmal; eine Meldung mit „Rückgängig“ stellt sie wieder her. Aus der Durchsicht der Projektpflege (2026-12-13), wie I12 bis I21.
- I12 Meldende Projekte in der Leiste immer sichtbar
  - Bei vielen angehefteten Projekten rutscht der Bereich unter dem Strich aus dem Bild, und die Leiste zeigt keinen Scrollbalken. Der Bereich steht dann fest unten (`ProjectBar.tsx`).
- I13 `Strg+1` bis `Strg+9` für die Projektleiste
  - Zeigt das n-te angeheftete Projekt; sinnvoll, seit man die Reihenfolge selbst bestimmt.
- I14 „Arbeitet“ in der Projektleiste
  - Die Leiste zeigt nur „fragt“ und „fertig“; ein ruhiger Ring in der KI-Farbe sagt, dass dort gerade eine Session arbeitet.
- I16 Nadeln in der Projektauswahl unterscheiden
  - Angeheftet und nicht angeheftet haben dasselbe Symbol, nur in anderem Grau; angeheftet gefüllt oder in der Akzentfarbe.
- I17 „Projekt schließen“ heißt „Fenster schließen“
  - Der Eintrag (`Strg+W`) schließt das Fenster; das Projekt bleibt auf der Liste, seine Sessions laufen weiter.
- I18 Ein Eintrag „Projekt hinzufügen“
  - „Projekt hinzufügen“ und „Projekt öffnen“ im Menü „Hinzufügen“ unterscheiden sich kaum: ein Eintrag, danach „Öffnen“ in der Meldung.
- I19 Schmale Startseite: Details über der Liste
  - Bei 700 px Breite nimmt die Detailspalte fast die Hälfte ein; schmal legt sie sich über die Liste.
- I20 Auswahl und Projektverwaltung auf `useEscape`/`DialogFrame`
  - `Picker`, `Manage` und `OverviewApp` behandeln Esc selbst, entgegen der Regel für Dialoge.
- I21 `OverviewApp.tsx` aufteilen
  - Leiste, Kopfzeile und `App` holen gemeinsame Helfer (`useOverview`, `recentOf`, `reportOf`, `windowItems`, …) aus der Ansicht; Daten und Regeln nach `src/projects.ts`.
