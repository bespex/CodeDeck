# ROADMAP: CodeDeck entschlacken

Ziel: CodeDeck zeigt, was der Chat nicht zeigt (Sessions, Dateien, Änderungen, Entwürfe, Plan), und gibt Referenzen statt eigener Abläufe, mit drei Reitern und ruhigen Ansichten.

Stand: 2026-12-03

Konzept in `docs/ENTSCHLACKEN.md`; Einzelheiten je Etappe, Testläufe und Arbeitsweise in `docs/UMSETZUNG.md` unter „E: CodeDeck entschlacken“.

## E1: Weglassen

Status: erledigt

Ergebnis: Nächster Prompt, Anhängen, Paare und Planen/Umsetzen sind aus der Oberfläche; „Referenz kopieren“ an Datei, Session und Plan; Startregeln neu und unter Einstellungen → Coding-Agents; „Früher“ zugeklappt (Prüfung im Testlauf 1).

## E2: Leitdateien im neuen Format

Status: erledigt

Ergebnis: Neues Format in der globalen Regel und in CodeDecks Dateien; der Plan liest es, „Als Nächstes“ steht in jeder Ansicht, IDEAS.md ist weg (Prüfung im Testlauf 1).

## E3: Aufbau und Dateibrowser

Status: offen

Ziel: Dateien stehen neben den Sessions, jede Datei hat überall dieselbe Zeile, und der Steckbrief sagt, was mit der gewählten Datei ist.

Voraussetzung: E1

- [ ] T12 Neue Spaltenfolge
- [ ] T13 Baustein Dateizeile
- [ ] T14 Filter hinter dem Trichter
- [ ] T15 Anheften für Dateien und Ordner statt „Wichtig“
- [ ] T16 Steckbrief

Prüfung (Testlauf 1): Dateien stehen direkt neben den Sessions; eine geänderte Datei sagt im Steckbrief, wer sie wann geändert hat, und lässt sich dort auf den Stand vor einer Runde setzen.

## E4: Änderungen als Weg

Status: offen

Ziel: Der Reiter zeigt den Weg von „nicht committet“ bis „gepusht“, nach Session gegliedert, mit Commit und Push dort, worauf sie wirken.

Voraussetzung: E3

- [ ] T17 Vorschau des Wegs zur Abnahme, dann bauen
- [ ] T18 Stationen mit Aktion im Kopf
- [ ] T19 Trail-Spalte entfällt
- [ ] T20 „Schau dir das an“ als Chip und ⚑

Prüfung (Testlauf 2): Im Testprojekt mit zwei Sessions: je Session sichtbar, was sie geändert hat; Commit und Push eindeutig; Vergleichen und Zurückgehen ohne Trail-Spalte; mit zwei Repositories hat jedes seinen Weg.

## E5: Werkbank: Plan und Entwürfe

Status: offen

Ziel: Die Werkbank zeigt oben den Plan, darunter die Entwürfe als Einheiten mit ihren Einstiegen; alles andere ist leise oder weg.

Voraussetzung: E2, E3

- [ ] T21 Entwürfe als Einheit
- [ ] T22 Anheften statt Behalten
- [ ] T23 Ins Projekt verschieben
- [ ] T24 Plan-Kachel neu
- [ ] T25 Alte Zonen der Werkbank entfernen

Prüfung: Ein Entwurf mit zwei Varianten und einer TSX-Komponente ist ein Eintrag mit drei Einstiegen, lässt sich anheften und ins Projekt verschieben; der Plan lässt sich ohne KI umsortieren.

## E6: Kommentare als der eine Weg zur KI

Status: offen

Ziel: Jede Anweisung an einer Stelle ist ein `@ai`-Kommentar in der Datei; CodeDeck zählt offen und erledigt.

Voraussetzung: E3

- [ ] T26 `@ai`-Zählung seit dem Commit
- [ ] T27 Kommentare als `@ai` in die Datei schreiben
- [ ] T28 „Referenz mit Kommentaren“ für Datei und Ordner

Prüfung (Testlauf 3): Ein Kommentar aus Dirq landet in der Datei; nach der Runde steht „@ai 0/3“ an der Datei und „3 erledigt“ an der Session.

## E7: Zweite Meinung als Werkzeug

Status: offen

Ziel: Eine zweite KI prüft über einen kleinen Dialog, als Bericht ohne Fenster oder als Gespräch; die Befunde stehen an den Dateien, der Rückweg ist eine Referenz.

Voraussetzung: E4

- [ ] T29 Probe: zweite Meinung ohne Fenster
- [ ] T30 Dialog „Zweite Meinung“
- [ ] T31 Bericht im Hintergrund
- [ ] T32 „Befunde an …“
- [ ] T33 „Weitergeben an …“ im Steckbrief
- [ ] T34 Backend aufräumen: `pairs.rs`, Rollen Planer/Umsetzer, Ergebnis-Dialog

Prüfung: Eine Zweite Meinung von Codex als Bericht zu einer Claude-Session, Befunde an den Dateien, zwei davon per Referenz an Claude; dieselbe Prüfung als Gespräch.

## E8: Projektleiste und Startseite

Status: offen

Ziel: Links stehen die angehefteten Projekte mit Namen, alle anderen im Dropdown; ein Projekt, das sich meldet, erscheint vorübergehend; ohne Projekt zeigt das Fenster eine schlanke Startseite.

Voraussetzung: E3

- [ ] T35 Leiste mit Zeichen und kurzem Namen
- [ ] T36 Vorübergehende Zeichen in der Leiste
- [ ] T37 Startseite ohne Projekt

Prüfung (Testlauf 4): Eine Session in einem nicht angehefteten Projekt wird fertig, sein Zeichen erscheint und verschwindet nach dem Ansehen; ohne Projekt beginnt der Tag auf der Startseite.

## E9: Feinjustierung

Status: offen

Ziel: Was nach dem Umbau auffällt, ist bewertet und geplant.

Voraussetzung: E1–E8

- [ ] T38 Praxistest im Alltag über alle Etappen
- [ ] T39 Kandidaten der Feinjustierung durchgehen
- [ ] T40 `KONZEPT.md`, Karte in `AGENTS.md`, Hilfetexte und Führung (`WindowHelp`) nachziehen

Prüfung: Neue Liste der Feinarbeiten, vom Nutzer freigegeben.

## Später

- Andere bespex-Projekte auf das neue Leitdatei-Format umstellen.
- MVP 4 „Für andere benutzbar“: Ersteinrichtung (4.1), Tutorial (4.2), Qiew-Rückkanal (4.4), Worktrees (4.5), Handbuch (4.6, Einleitung de fertig); Einzelheiten in `docs/UMSETZUNG.md`.
- Token sparen (früher U7): Tokens je Runde, teure Lesezugriffe sperren, Kosten der Startregeln; zusammen mit „Was die KI beim Start liest“ (früher U9.2).
- Leitdateien pflegen, soweit nach E2 und E6 noch nötig (früher U9: Schnell festhalten, sensible Inhalte vor dem Commit prüfen).
- 3.4 Tagesliste und 3.3b Neustart überstehen (`docs/SITZUNGEN.md` A12, A13, B9, B10, B12).
- „Schau dir das an“: Alltagstauglichkeit beim echten Programmieren, eigene Prüfregeln, weitere Sprachen.
- Karte / Blast Radius (P9); opencode-Adapter über ein Plugin (mit Probe G4).
