# TODO

<!-- Nächste Kennungen: T60, I10. Aufbau und Regeln: global, „Aufgaben, Ideen, Roadmap“. -->

## Offene Punkte
- [ ] T1 D13: Erlaubnisfragen aus CodeDeck beantworten („Allow once“)
  - Im Dummy gezeigt; berührt D5 (`docs/ENTSCHEIDUNGEN.md`).

## Aufgaben
- [ ] T6 Binärdateien in älteren Änderungen ansehen
  - Nutzer, 2026-11-26
  - Für „Nicht committet“ gebaut (`ChangeRow.tsx`: ein Klick öffnet die Datei auf der Platte). Offen für Commits, Snapshots und den Vergleich im Weg (`Way.tsx`): den Stand aus Git holen (`git show <rev>:<pfad>` über `Git::run`) und als temporäre Datei mit gleicher Endung im Viewer öffnen; neuer Befehl mit Mock in `backend.ts`; Knopf „vorher“, wenn es einen alten Stand gibt; gelöschte Binärdateien zeigen so den alten Stand. Dabei klären, ob der Knopf „Dirq“ Binärdateien aus dem Patch weglässt.
- [~] T38 Praxistest im Alltag über alle Etappen
  - Sammelbogen: `docs/praxistest-entschlacken-5.md`; Abschnitt 10 ist der frühere Praxistest „Ort der Sitzung“ (T2, Nutzer 2026-12-04: jetzt).
  - Danach Durchgang mit dem Nutzer: Begriffe, Abstände, Farben (Orange nur für „du bist dran“), was fehlt, was zu viel ist.
- [ ] T47 Feinarbeiten aus Praxistest und Kandidaten umsetzen
  - Fertig, wenn: die Funde aus dem Praxistest (T38) vom Nutzer bewertet, freigegeben und abgearbeitet sind.
  - Aus T39 (2026-12-04): vor 0.6.0 T5 und T7 (erledigt), toter Code der Anhänge in T50; nach 0.6.0 Hinweis „committet, neue Session?“, Tests je Runde, große Dateien aufteilen; I1 bleibt Idee.
- [ ] T4 Praxistest Wayland
  - früher U5, G3/S7; Nutzer (2026-12-04): bald Nutzer mit Wayland, Test auf diesem Rechner möglich.
  - Eigener Testplan: Willkommen mit Warnkasten, `codedeck --toggle` als Kürzel im Desktop, Wege in eine Session (kein Fenster nach vorn, eigenes Terminal), Markierung in der Taskleiste, Meldungen, Tray, Autostart, Platzierung der Fenster.
- [ ] T59 Handbuch-Anhang „Wayland und X11“ fertigstellen
  - `bespex.github.io`, `manual/de/anhang/wayland.md` (heute Entwurf), mit dem Kürzel je Desktop (Cinnamon, GNOME, KDE); Ergebnisse aus T4.
- [ ] T56 Release Notes 0.6.0 schreiben
  - `release-notes/0.6.0.md` im Format der bisherigen (New, Changed), über alles seit 0.4.19; 0.5.0 erscheint nicht einzeln (Nutzer, 2026-12-04: zwei Umbaustufen, 0.5 ohne Release).
- [ ] T57 Version 0.6.0 taggen und veröffentlichen
  - Version in `package.json`, `src-tauri/tauri.conf.json`, `Cargo.toml`; Tag `v0.6.0` startet `.github/workflows/release.yml`; AUR über `../aur`.
- [ ] T58 Markenbild `brand/board.png` auf den neuen Stand bringen

## Ideen
<!-- Entwürfe. Nicht ohne ausdrückliche Freigabe umsetzen. Sortiert nach Kosten/Nutzen, das günstigste zuerst (2026-11-30). -->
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
