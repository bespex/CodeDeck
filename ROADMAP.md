# ROADMAP: CodeDeck entschlacken

Ziel: CodeDeck zeigt, was der Chat nicht zeigt (Sessions, Dateien, Änderungen, Entwürfe, Plan), und gibt Referenzen statt eigener Abläufe, mit drei Reitern und ruhigen Ansichten; veröffentlicht als 0.6.0 mit passender Hilfe und Webseite.

Stand: 2026-12-04

Konzept in `docs/ENTSCHLACKEN.md`; Einzelheiten je Etappe, Testläufe und Arbeitsweise in `docs/UMSETZUNG.md` unter „E: CodeDeck entschlacken“.

## E1: Weglassen

Status: erledigt

Ergebnis: Nächster Prompt, Anhängen, Paare und Planen/Umsetzen sind aus der Oberfläche; „Referenz kopieren“ an Datei, Session und Plan; Startregeln neu und unter Einstellungen → Coding-Agents; „Früher“ zugeklappt (Prüfung im Testlauf 1).

## E2: Leitdateien im neuen Format

Status: erledigt

Ergebnis: Neues Format in der globalen Regel und in CodeDecks Dateien; der Plan liest es, „Als Nächstes“ steht in jeder Ansicht, IDEAS.md ist weg (Prüfung im Testlauf 1).

## E3: Aufbau und Dateibrowser

Status: erledigt

Ergebnis: Dateien stehen neben den Sessions; jede Datei im Baum hat dieselbe Zeile (Sessions seit dem Commit, Kreis für angesehen, `@ai n`, ⚑, Werkzeuge beim Überfahren); Filter hinter dem Trichter; Anheften statt „Wichtig“; Steckbrief mit Verlauf und „Stand davor“ (Prüfung im Testlauf 1, `docs/praxistest-entschlacken-1.md`).

## E4: Änderungen als Weg

Status: erledigt

Ergebnis: Änderungen zeigt je Repository den Weg Nicht committet (nach Session) → Committet, nicht gepusht → Remote mit den früheren Ständen; Commit und Push stehen im Kopf ihrer Station, die Trail-Spalte ist weg, „Schau dir das an“ ist ein Chip ⚑ an der Session (Prüfung im Testlauf 2, `docs/praxistest-entschlacken-2.md`).

## E5: Werkbank: Plan und Entwürfe

Status: erledigt

Ergebnis: Die Werkbank zeigt nur noch den Plan (Aufgaben der Etappe als Zeilen, Ziehen ordnet sie in der Roadmap um) und die Entwürfe (ein Eintrag je Ordner mit Einstiegen und Betrachter, anheften, ins Projekt verschieben); Übergaben, lose Dateien mit Aufräumen und Außerhalb stehen leise in der Fußzeile (Prüfung im Testlauf 3).

## E6: Kommentare als der eine Weg zur KI

Status: erledigt

Ergebnis: Kommentare aus Diff, Dirq und „Nachfragen“ landen als `@ai` in der Kommentarform der Sprache in der Datei; CodeDeck zählt `@ai offen/alle` seit dem Commit an Datei, Ordner und Steckbrief und „@ai n erledigt“ an der Sitzung; „Referenz mit Kommentaren“ für Datei und Ordner (Prüfung im Testlauf 3).

## E8: Projektleiste und Startseite

Status: erledigt

Ergebnis: Links die angehefteten Projekte, Rechtsklick zeigt alle, das Logo öffnet die Projektverwaltung; geprüft mit E5, E6 und dem Feinschliff vom 2026-12-03 (Testlauf 3, `docs/praxistest-entschlacken-3.md`).

## E10: Projekte verwalten

Status: erledigt

Ergebnis: Projekte pflegt man in einem Dialog mit Gruppenkarten (Strg+Umschalt+P), der zugleich die Startseite ist, rechts immer Überblick oder Details; die Heute-Liste ist weg, lange Listen zeigen ihren Scrollbalken (Testlauf 3).

## E7: Zweite Meinung als Werkzeug

Status: erledigt

Ergebnis: Eine zweite KI prüft über einen kleinen Dialog, als Bericht ohne Fenster (Mitlesen im Terminal) oder als Gespräch; die Befunde stehen an den Dateien und im Steckbrief, „Kopieren und … öffnen“ gibt die gewählten weiter, „Weitergeben an …“ startet eine Session mit einer Datei (Testlauf 4).

## E9: Feinjustierung

Status: offen

Ziel: Was nach dem Umbau im Alltag auffällt, ist bewertet und umgesetzt.

Voraussetzung: E1–E8, E10, E7

- [~] T38 Praxistest im Alltag über alle Etappen
- [x] T39 Kandidaten der Feinjustierung durchgehen
- [x] T7 Prüfung „jeder `invoke` hat einen registrierten Befehl“
- [x] T5 Zeichen einer Session per Rechtsklick einstellen
- [ ] T47 Feinarbeiten aus Praxistest und Kandidaten umsetzen

Prüfung: Die Liste der Feinarbeiten ist vom Nutzer freigegeben und abgearbeitet.

## E11: Texte in der App

Status: erledigt

Ziel: Jeder Text in CodeDeck beschreibt die Oberfläche, wie sie nach dem Umbau ist.

Voraussetzung: E9

- [x] T48 Führung und Willkommensseite nachziehen
- [x] T49 Tipps der Glocke, Tooltips und Leerzustände nachziehen
- [x] T50 Reste weggefallener Teile aus Texten und Code entfernen
- [x] T51 Übersetzungen prüfen

Prüfung: Führung und Willkommen einmal durchgeklickt (Deutsch und Englisch), `window.missingTranslations()` leer, kein Text nennt Trail, Anhängen, Nächster Prompt oder Paare.

## E12: Doku

Status: erledigt

Ziel: Konzept, Karte und README beschreiben den neuen Stand.

Voraussetzung: E11

- [x] T40 `KONZEPT.md`, Karte in `AGENTS.md` und README nachziehen

Prüfung: `KONZEPT.md` Teil 4 und README nennen nur, was es gibt; jede Datei der Karte existiert.

## E13: Webseite

Status: in Arbeit

Ziel: Produktseite und veröffentlichtes Handbuch zeigen CodeDeck 0.6.

Voraussetzung: E11

- [x] T52 Produktseite von CodeDeck erneuern
- [x] T53 Bilder für Produktseite und Handbuch neu aufnehmen
- [x] T54 Einleitung und Tutorial des Handbuchs auf Deutsch nachziehen
- [x] T55 Einleitung und Tutorial des Handbuchs auf Englisch nachziehen
- [ ] T59 Handbuch-Anhang „Wayland und X11“ fertigstellen

Prüfung: Webseite lokal gebaut und vom Nutzer abgenommen; kein veröffentlichter Text nennt Weggefallenes.

## E14: Release 0.6.0

Status: offen

Ziel: CodeDeck 0.6.0 ist als .deb, AppImage und im AUR zu haben.

Voraussetzung: E12, E13

- [ ] T4 Praxistest Wayland
- [ ] T56 Release Notes 0.6.0 schreiben
- [ ] T57 Version 0.6.0 taggen und veröffentlichen
- [ ] T58 Markenbild `brand/board.png` auf den neuen Stand bringen

Prüfung: Wayland-Test bestanden; Release auf GitHub mit beiden Paketen, AppImage-Updater findet 0.6.0, AUR-Paket gebaut, Webseite verweist auf 0.6.0.

## Später

- Andere bespex-Projekte auf das neue Leitdatei-Format umstellen.
- MVP 4 „Für andere benutzbar“: Ersteinrichtung (4.1), Tutorial (4.2), Qiew-Rückkanal (4.4), Worktrees (4.5), Handbuch (4.6, Einleitung de fertig); Einzelheiten in `docs/UMSETZUNG.md`.
- Token sparen (früher U7): Tokens je Runde, teure Lesezugriffe sperren, Kosten der Startregeln; zusammen mit „Was die KI beim Start liest“ (früher U9.2).
- Leitdateien pflegen, soweit nach E2 und E6 noch nötig (früher U9: Schnell festhalten, sensible Inhalte vor dem Commit prüfen).
- 3.3b Neustart überstehen (`docs/SITZUNGEN.md` A13, B9, B10, B12).
- „Schau dir das an“: Alltagstauglichkeit beim echten Programmieren, eigene Prüfregeln, weitere Sprachen.
- Nach 0.6.0 (Nutzer, 2026-12-04): Hinweis „committet, neue Session?“, Tests je Runde (früher MVP 4.3), große Dateien aufteilen (`backend.ts`, `bridge.rs`, `lib.rs`, `FilesPanel.tsx`).
- Karte / Blast Radius (P9); opencode-Adapter über ein Plugin (mit Probe G4).
