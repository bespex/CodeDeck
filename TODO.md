# TODO

<!-- Nächste Kennungen: T42, I9. Aufbau und Regeln: global, „Aufgaben, Ideen, Roadmap“. -->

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
  - In „jetzt“ gebaut (`FileSection` in `ChangesView.tsx`). Offen für Runde, Commit, Snapshot und Vergleich: den Stand aus Git holen (`git show <rev>:<pfad>` über `Git::run`) und als temporäre Datei mit gleicher Endung im Viewer öffnen; neuer Befehl mit Mock in `backend.ts`; Knopf „vorher“, wenn es einen alten Stand gibt; gelöschte Binärdateien zeigen so den alten Stand. Dabei klären, ob der Knopf „Dirq“ Binärdateien aus dem Patch weglässt.
- [ ] T7 Prüfung „jeder `invoke` hat einen registrierten Befehl“
  - früher U8.8
  - Als Skript neben `cargo test` und `tsc` (heute nur einmal von Hand; die Rust-Seite prüft `registration::every_command_is_registered`).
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
- [ ] T24 Plan-Kachel neu
  - Zustand als Chip, Aktionen beim Überfahren, höchstens 40 % der Höhe.
  - Ziehen sortiert die Aufgabenliste der Etappe in `ROADMAP.md` um.
- [ ] T25 Alte Zonen der Werkbank entfernen
  - Zu tun, Übergaben, Neu als eigene Zone, Außerhalb als Ablage.
- [ ] T26 `@ai`-Zählung seit dem Commit
  - Gesehen, dann gelöscht oder abgehakt = erledigt; `@ai n/m` an Datei, Ordner, Session.
- [ ] T27 Kommentare als `@ai` in die Datei schreiben
  - Am Diff, aus Dirq und aus „Nachfragen“, in der Kommentarform der Sprache; JSON als `/* @ai: … */`.
- [ ] T28 „Referenz mit Kommentaren“ für Datei und Ordner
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
- [ ] T35 Leiste mit Zeichen und kurzem Namen
  - Dropdown mit Suche, Anheften, „Projekte verwalten …“; die letzten drei entfallen
- [ ] T36 Vorübergehende Zeichen in der Leiste
  - Für meldende, nicht angeheftete Projekte.
- [ ] T37 Startseite ohne Projekt
  - Wartet auf dich, angeheftete Projekte mit „Als Nächstes“, Projekt öffnen.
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
  - Einen Entwurf aus „Noch offen“ im Schlussbericht, aus `@ai`-Hinweisen oder aus Dirq-Kommentaren anlegen; Bezug auf eine Runde; Vorlagen; „frische Session mit Zusammenfassung“ (siehe Roadmap U13.4, „Erneuern“).
  - Einschätzung (2026-11-30): Nutzen klein, Aufwand mittel bis groß; vieles ist inzwischen anders gelöst (Werkbank „Zu tun“ hängt `@ai`-Hinweise und Kommentare direkt an, „Erneuern“ kommt mit U13.4). Kandidat zum Streichen.
- I8 Woran habe ich am Tag X gearbeitet?
  - Idee des Nutzers (2026-11-15): CodeDeck weiß mehr als Git allein (Sitzungen mit Titel, Prompts, Zeiten, geschriebene Dateien, Sicherungspunkte, Commits je Projekt). Ein MCP-Server-Teil könnte das einer KI bereitstellen, um Arbeitszeiten und -themen zu erkennen. Braucht ein dauerhaftes Ereignisprotokoll je Projekt und eine Antwort darauf, was das Gerät verlassen darf.
  - Einschätzung (2026-11-30): Nutzen mittel, Aufwand groß (MCP-Server, Fragen zum Datenschutz); die Aktivität mit Journal (7 Tage) beantwortet die Frage heute schon in der Oberfläche.
