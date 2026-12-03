# TODO

## Offene Punkte & Prüfungen
<!-- Fragestellungen, offene Entscheidungen und notwendige Abklärungen -->
- [ ] **D13: Erlaubnisfragen aus CodeDeck beantworten** („Allow once“)? Im Dummy gezeigt; berührt D5 (`docs/ENTSCHEIDUNGEN.md`).
- [ ] **Praxistest „Ort der Sitzung“** (aus MVP 3, 2026-11-30 hierher verschoben): tmux-Name und „von überall erreichbar“ an der Karte, Remote Control aus, Sitzung ohne tmux (`docs/praxistest-3-vorarbeit.md` Teil 1).
- [ ] **Praxistest „Sitzungen im Hintergrund“** (früher U4, Stand 2026-11-29 nicht im Alltag geprüft): `/background` in einer Sitzung; alte als beendet mit Verweis, neue „im Hintergrund“; „Terminal“ öffnet das Anhängen; Frage am Rundenende erscheint als „fragt“; nach Neustart von CodeDeck wieder da.
- [ ] **Praxistest Wayland** (früher U5, G3/S7) auf einem Wayland-Rechner, als eigener Testplan, zuletzt.

## Geplante Aufgaben & Anpassungen
<!-- Konkrete Features, Refactorings und umsetzbare Arbeitspakete -->
- [ ] **Zeichen einer Session per Rechtsklick einstellen** (Nutzer, 2026-11-30). Rechtsklick auf das Zeichen (Buchstabe) öffnet ein eigenes kleines Menü: Farbe aus den Session-Farben wählen (braucht einen neuen Befehl im Backend, heute vergibt `identity.rs` die Farbe nur automatisch), Kurzname ändern (`rename_session` kann das schon), „Zurücksetzen“ auf automatische Farbe und Buchstabe. Kein Icon statt Buchstabe: das Zeichen trägt auch die Ecke „läuft in einem anderen Projekt“ und ist in der Projektliste klein. Gilt überall, wo `GoBadge`/`SessionBadge` steht.
- [ ] **Binärdateien in älteren Änderungen ansehen** (Nutzer, 2026-11-26). In „jetzt“ gebaut (`FileSection` in `ChangesView.tsx`). Offen für Runde, Commit, Snapshot und Vergleich: den Stand aus Git holen (`git show <rev>:<pfad>` über `Git::run`) und als temporäre Datei mit gleicher Endung im Viewer öffnen; neuer Befehl mit Mock in `backend.ts`; Knopf „vorher“, wenn es einen alten Stand gibt; gelöschte Binärdateien zeigen so den alten Stand. Dabei klären, ob der Knopf „Dirq“ Binärdateien aus dem Patch weglässt.
- [ ] **Prüfung „jeder `invoke` hat einen registrierten Befehl“** (früher U8.8) als Skript neben `cargo test` und `tsc` (heute nur einmal von Hand; die Rust-Seite prüft `registration::every_command_is_registered`). Passt gut zu E1, weil dort Befehle wegfallen.
