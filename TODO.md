# TODO

<!-- Der Vorrat: jede Aufgabe einmal, mit Kennung (T, Ideen I; nie wiederverwendet), Details eingerückt darunter.
     Was wann drankommt, sagt „Reihenfolge:“ in ROADMAP.md. Nächste Kennungen: T41, I9. -->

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

## Aufgaben
- [ ] T5 Zeichen einer Session per Rechtsklick einstellen
  - Nutzer, 2026-11-30
  - Rechtsklick auf das Zeichen (Buchstabe) öffnet ein eigenes kleines Menü: Farbe aus den Session-Farben wählen (braucht einen neuen Befehl im Backend, heute vergibt `identity.rs` die Farbe nur automatisch), Kurzname ändern (`rename_session` kann das schon), „Zurücksetzen“ auf automatische Farbe und Buchstabe. Kein Icon statt Buchstabe: das Zeichen trägt auch die Ecke „läuft in einem anderen Projekt“ und ist in der Projektliste klein. Gilt überall, wo `GoBadge`/`SessionBadge` steht.
- [ ] T6 Binärdateien in älteren Änderungen ansehen
  - Nutzer, 2026-11-26
  - In „jetzt“ gebaut (`FileSection` in `ChangesView.tsx`). Offen für Runde, Commit, Snapshot und Vergleich: den Stand aus Git holen (`git show <rev>:<pfad>` über `Git::run`) und als temporäre Datei mit gleicher Endung im Viewer öffnen; neuer Befehl mit Mock in `backend.ts`; Knopf „vorher“, wenn es einen alten Stand gibt; gelöschte Binärdateien zeigen so den alten Stand. Dabei klären, ob der Knopf „Dirq“ Binärdateien aus dem Patch weglässt.
- [ ] T7 Prüfung „jeder `invoke` hat einen registrierten Befehl“
  - früher U8.8
  - Als Skript neben `cargo test` und `tsc` (heute nur einmal von Hand; die Rust-Seite prüft `registration::every_command_is_registered`).
- [ ] T8 Globale Regel für die Leitdateien neu
  - `~/.codex/AGENTS.md`: Kennungen T/I, Detail eingerückt, Ideen in TODO, `Reihenfolge:`.
  - Entwurf vorher mit dem Nutzer.
- [ ] T12 Spalten: Projekte, Sessions, Dateien, Deck (Trail-Spalte bis E4)
- [ ] T13 Baustein Dateizeile
  - Zeichen der Sessions, Kreis als Knopf für angesehen, `@ai n/m`, ⚑.
  - Werkzeuge beim Überfahren; Doppel- und Mittelklick.
- [ ] T14 Filter hinter dem Trichter, gewählte als Chips; Esc und Klick daneben schließen
- [ ] T15 Anheften für Dateien und Ordner statt „Wichtig“
  - Gruppe oben mit höchstens fünf.
  - Hervorhebung besonderer Dateien nach Regeln (vorher festlegen).
- [ ] T16 Steckbrief
  - Überblick ohne Auswahl; Zeichenleiste, zwei Knöpfe, ⋯.
  - Verlauf mit Diff und Zurücksetzen; Vorschau für Bilder mit gemerkter Wahl.
- [ ] T17 Vorschau des Wegs zur Abnahme, dann bauen
- [ ] T18 Stationen mit Aktion im Kopf
  - Commit nimmt alles, Index in Klartext (D35).
  - Sessions als Zeilen mit ihren Dateien; Runden beim Überfahren (früher U10.4).
- [ ] T19 Trail-Spalte entfällt
  - Vergleichen, Zurück vor eine Runde, ältere Commits und Sicherungspunkte, Remote-Chip, Sitzungsfilter, mehrere Repositories wandern in den Weg.
- [ ] T20 „Schau dir das an“ als Chip und ⚑
  - Dirq für eine Datei per Doppelklick, für Session oder Station beim Überfahren.
- [ ] T21 Entwürfe als Einheit
  - Ordner mit Einstiegen oben, Zubehör in Unterordnern (`unit_of`, zugleich früher U8.7).
  - Betrachter je Art, Veröffentlichtes in der Liste, Fußzeile.
- [ ] T22 Anheften statt Behalten
- [ ] T23 Ins Projekt verschieben
  - Fenster mit Verzeichnisbaum und Vorschlag; Ziehen auf einen Ordner im Baum.
- [ ] T24 Plan-Kachel: Zustand als Chip, Aktionen beim Überfahren, Ziehen schreibt `Reihenfolge:`, höchstens 40 % Höhe
- [ ] T25 Alte Zonen entfallen (Zu tun, Übergaben, Neu als eigene Zone, Außerhalb als Ablage)
- [ ] T26 `@ai`-Zählung seit dem Commit
  - Gesehen, dann gelöscht oder abgehakt = erledigt; `@ai n/m` an Datei, Ordner, Session.
- [ ] T27 Kommentare als `@ai` in die Datei schreiben
  - Am Diff, aus Dirq und aus „Nachfragen“, in der Kommentarform der Sprache; JSON als `/* @ai: … */`.
- [ ] T28 „Referenz mit Kommentaren“ für Datei und Ordner
- [ ] T29 Probe: `codex exec -s read-only` und `claude -p` nur lesend (vollständiger Bericht, Ausgabe live lesbar, Kosten)
- [ ] T30 Dialog „Zweite Meinung“ (Wer, Worauf, Als: Bericht/Gespräch) an Session, Station, Datei, Ordner; ersetzt Review- und Partner-Dialog
- [ ] T31 Bericht im Hintergrund mit „mitlesen“; Befunde an den Dateien und im Steckbrief
- [ ] T32 „Befunde an …“: Haken je Befund, Referenz kopieren, Terminal öffnen; Erkennung bleibt
- [ ] T33 „Weitergeben an …“ im Steckbrief
- [ ] T34 Backend aufräumen: `pairs.rs`, Rollen Planer/Umsetzer, Ergebnis-Dialog
- [ ] T35 Leiste mit Zeichen und kurzem Namen
  - Dropdown mit Suche, Anheften, „Projekte verwalten …“; die letzten drei entfallen
- [ ] T36 Vorübergehende Zeichen für meldende, nicht angeheftete Projekte
- [ ] T37 Startseite ohne Projekt: Wartet auf dich, angeheftete Projekte mit „Als Nächstes“, Projekt öffnen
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
- I3 Vorbereitete Prompts übergeben
  - Einen vorbereiteten Prompt einer wartenden Session als Anhang des nächsten Prompts geben (das Starten einer neuen Session mit einem vorbereiteten Prompt gibt es seit U13.0 im Startfeld). Berührt D20 und D21.
  - Einschätzung (2026-11-30): Nutzen mittel, Aufwand klein (ein weiterer Anhangsteil über `createPart`, der Editor gibt es schon).
- I4 Anhänge an einen Entwurf
  - Büroklammer-Menü mit „nächster Prompt“ oder „Entwurf …“, damit sich Anhänge an einem vorbereiteten Prompt sammeln.
  - Einschätzung (2026-11-30): Nutzen klein bis mittel, Aufwand mittel; am besten zusammen mit „Vorbereitete Prompts übergeben“, sonst entbehrlich.
- I5 Externe Dateien anhängen
  - Idee des Nutzers (2026-11-15, bei 2.1 zurückgestellt): eine Datei von außerhalb des Projekts als Kopie nach `.scratch/attached/` holen und ihren Pfad anhängen, per Ziehen aus dem Dateimanager auf den Nächsten Prompt oder Knopf „Attach a file from elsewhere…“. Nur der Pfad ginge auch, dann fragt Claude meist um Erlaubnis. Siehe auch `docs/DATEISPALTE.md` B7.
  - Einschätzung (2026-11-30): Nutzen mittel, Aufwand mittel (Ziehen aus dem Dateimanager ins Fenster, Kopie in `.scratch/`, Ablauf nach U8.5).
- I6 Dirq meldet „angesehen“ zurück
  - Dirq teilt CodeDeck je Datei mit, was dort tatsächlich angesehen oder abgehakt wurde (über den Hub, wie heute die Zeilenkommentare). Dann zählt „angesehen“ auch für Dateien, die über den Knopf „Dirq“ für alle Dateien gelesen wurden; heute markiert nur der Doppelklick auf eine einzelne Datei sie als angesehen. Braucht eine Erweiterung in Dirq.
  - Einschätzung (2026-11-30): Nutzen mittel, Aufwand mittel, braucht zusätzlich eine Änderung in Dirq.
- I7 Entwürfe aus vorhandenen Quellen
  - Einen Entwurf aus „Noch offen“ im Schlussbericht, aus `@ai`-Hinweisen oder aus Dirq-Kommentaren anlegen; Bezug auf eine Runde; Vorlagen; „frische Session mit Zusammenfassung“ (siehe Roadmap U13.4, „Erneuern“).
  - Einschätzung (2026-11-30): Nutzen klein, Aufwand mittel bis groß; vieles ist inzwischen anders gelöst (Werkbank „Zu tun“ hängt `@ai`-Hinweise und Kommentare direkt an, „Erneuern“ kommt mit U13.4). Kandidat zum Streichen.
- I8 Woran habe ich am Tag X gearbeitet?
  - Idee des Nutzers (2026-11-15): CodeDeck weiß mehr als Git allein (Sitzungen mit Titel, Prompts, Zeiten, geschriebene Dateien, Sicherungspunkte, Commits je Projekt). Ein MCP-Server-Teil könnte das einer KI bereitstellen, um Arbeitszeiten und -themen zu erkennen. Braucht ein dauerhaftes Ereignisprotokoll je Projekt und eine Antwort darauf, was das Gerät verlassen darf.
  - Einschätzung (2026-11-30): Nutzen mittel, Aufwand groß (MCP-Server, Fragen zum Datenschutz); die Aktivität mit Journal (7 Tage) beantwortet die Frage heute schon in der Oberfläche.
