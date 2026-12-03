# TODO

<!-- Nächste Kennungen: T44, I10. Aufbau und Regeln: global, „Aufgaben, Ideen, Roadmap“. -->

## Offene Punkte
- [ ] T1 D13: Erlaubnisfragen aus CodeDeck beantworten („Allow once“)
  - Im Dummy gezeigt; berührt D5 (`docs/ENTSCHEIDUNGEN.md`).
- [ ] T2 Praxistest „Ort der Sitzung“
  - aus MVP 3, 2026-11-30 hierher verschoben
  - tmux-Name und „von überall erreichbar“ an der Karte, Remote Control aus, Sitzung ohne tmux (`docs/praxistest-3-vorarbeit.md` Teil 1).
- [ ] T3 Praxistest „Sitzungen im Hintergrund“
  - früher U4, Stand 2026-11-29 nicht im Alltag geprüft
  - `/background` in einer Sitzung; alte als beendet mit Verweis, neue „im Hintergrund“; „Terminal“ öffnet das Anhängen; Frage am Rundenende erscheint als „fragt“; nach Neustart von CodeDeck wieder da.
- [ ] T4 Praxistest Wayland
  - früher U5, G3/S7
  - auf einem Wayland-Rechner, als eigener Testplan, zuletzt.
- [ ] T41 Fertig-Meldung länger auf dem Desktop stehen lassen
  - Nutzer, 2026-12-03: 10 Sekunden gewünscht.
  - Cinnamon bestimmt die Dauer selbst (`org.cinnamon.desktop.notifications notification-duration`, gilt für alle Programme) und übergeht den Wunsch der App; nur „kritische“ Meldungen laufen dort anders.

## Aufgaben
- [ ] T5 Zeichen einer Session per Rechtsklick einstellen
  - Nutzer, 2026-11-30
  - Rechtsklick auf das Zeichen (Buchstabe) öffnet ein eigenes kleines Menü: Farbe aus den Session-Farben wählen (braucht einen neuen Befehl im Backend, heute vergibt `identity.rs` die Farbe nur automatisch), Kurzname ändern (`rename_session` kann das schon), „Zurücksetzen“ auf automatische Farbe und Buchstabe. Kein Icon statt Buchstabe: das Zeichen trägt auch die Ecke „läuft in einem anderen Projekt“ und ist in der Projektliste klein. Gilt überall, wo `GoBadge`/`SessionBadge` steht.
- [ ] T6 Binärdateien in älteren Änderungen ansehen
  - Nutzer, 2026-11-26
  - Für „Nicht committet“ gebaut (`ChangeRow.tsx`: ein Klick öffnet die Datei auf der Platte). Offen für Commits, Snapshots und den Vergleich im Weg (`Way.tsx`): den Stand aus Git holen (`git show <rev>:<pfad>` über `Git::run`) und als temporäre Datei mit gleicher Endung im Viewer öffnen; neuer Befehl mit Mock in `backend.ts`; Knopf „vorher“, wenn es einen alten Stand gibt; gelöschte Binärdateien zeigen so den alten Stand. Dabei klären, ob der Knopf „Dirq“ Binärdateien aus dem Patch weglässt.
- [ ] T7 Prüfung „jeder `invoke` hat einen registrierten Befehl“
  - früher U8.8
  - Als Skript neben `cargo test` und `tsc` (heute nur einmal von Hand; die Rust-Seite prüft `registration::every_command_is_registered`).
- [ ] T29 Probe: zweite Meinung ohne Fenster
  - `codex exec -s read-only` und `claude -p` nur lesend: vollständiger Bericht, Ausgabe live lesbar, Kosten.
- [ ] T30 Dialog „Zweite Meinung“
  - Wer, Worauf, Als: Bericht/Gespräch; an Session, Station, Datei, Ordner.
  - Ersetzt Review- und Partner-Dialog.
- [ ] T31 Bericht im Hintergrund
  - Mit „mitlesen“; Befunde an den Dateien und im Steckbrief.
- [ ] T32 „Befunde an …“
  - Haken je Befund, Referenz kopieren, Terminal öffnen; die Erkennung bleibt.
- [ ] T33 „Weitergeben an …“ im Steckbrief
- [ ] T34 Backend aufräumen: `pairs.rs`, Rollen Planer/Umsetzer, Ergebnis-Dialog
  - Stand 2026-12-03: `pairs.rs` und die Rollen Planer/Umsetzer sind weg (auch im Frontend); offen ist nur der Ergebnis-Dialog, der mit T30–T32 ersetzt wird.
- [ ] T42 Testlauf 3: E5, E6, E8 und Feinschliff vom 2026-12-03
  - Warum: E8 kam vor E7, und nach E8 kamen Leisten, Farben und „Bereit zum Start“ dazu; Testlauf 4 bleibt nach E7.
  - Fertig, wenn: der Nutzer den Testplan durchgegangen ist und die Befunde behoben oder eingeplant sind.
  - Siehe: docs/praxistest-entschlacken-3.md
- [ ] T43 Testlauf 4: E7
  - Warum: die zweite Meinung startet Sessions und schreibt Befunde an Dateien; das soll in der echten App stimmen, bevor E9 beginnt.
  - Fertig, wenn: der Nutzer den Testplan durchgegangen ist und die Befunde behoben oder eingeplant sind.
  - Siehe: docs/UMSETZUNG.md (Testläufe unter „E: CodeDeck entschlacken“); Testplan `docs/praxistest-entschlacken-4.md` entsteht mit E7.
- [ ] T38 Praxistest im Alltag über alle Etappen
  - Danach Durchgang mit dem Nutzer: Begriffe, Abstände, Farben (Orange nur für „du bist dran“), was fehlt, was zu viel ist.
- [ ] T39 Kandidaten der Feinjustierung durchgehen
  - Hinweis „committet, neue Session?“; Tests je Runde aus den Befehlen der Session (früher MVP 4.3).
  - Kennnummer je Kommentar (I1, nur nach Freigabe); große Dateien aufteilen (früher U13.8); toten Code der Anhänge entfernen.
- [ ] T40 `KONZEPT.md`, Karte in `AGENTS.md`, Hilfetexte und Führung (`WindowHelp`) nachziehen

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
