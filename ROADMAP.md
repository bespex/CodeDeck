# ROADMAP: CodeDeck entschlacken

<!-- Status je Etappe: offen, in Arbeit, erledigt. „Reihenfolge:“ nennt die Aufgaben aus TODO.md in der Folge ihrer Umsetzung, ✓ = erledigt. Etappen in Reihenfolge der Umsetzung. Ersetzt die Roadmap „CodeDeck ersetzt das Start-Script“ (Nutzer, 2026-12-03); deren Reste stehen unter „Später“ und in TODO.md. -->

Ziel: CodeDeck zeigt, was der Chat nicht zeigt (Sessions, Dateien, Änderungen, Entwürfe, Plan), und gibt Referenzen statt eigener Abläufe; die Oberfläche hat drei Reiter, keinen Nächsten Prompt, keine Paare, und jede Ansicht hat einen ruhigen Zustand und Aktionen beim Überfahren.
Stand: 2026-12-03

Konzept: `docs/ENTSCHLACKEN.md`. Einzelheiten je Etappe (Dateien, Abnahme) in `docs/UMSETZUNG.md` unter „E: CodeDeck entschlacken“, Entscheidungen D29–D35 in `docs/ENTSCHEIDUNGEN.md`. Jede Etappe endet mit `cargo test`, `tsc`, den Node-Tests, einem Screenshot der Vorschau und einem Commit. Der Nutzer arbeitet erst nach E8 wieder mit CodeDeck; Lücken zwischen den Etappen (z. B. Zeilenkommentare zwischen E1 und E6) sind in Kauf genommen (Nutzer, 2026-12-03). Getestet wird in vier Testläufen des Nutzers in der echten App, je mit kurzem Testplan in `docs/praxistest-entschlacken-<n>.md`; der Praxistest im Alltag gehört zu E9. Testlauf 1 nach E1–E3 (E1 und E2 bergen wenig Risiko, E3 ist der Baustein, auf dem E4–E6 aufbauen, und soll vorher stimmen). Testlauf 2 nach E4 (Commit, Push und Zurücksetzen berühren Git; Fehler dort sollen nicht unter weiteren Umbauten liegen). Testlauf 3 nach E5 und E6 (Ablauf der Entwürfe und Kommentare schreiben in Dateien; die alten Marken „Behalten“ und „Wichtig“ müssen übernommen sein). Testlauf 4 nach E7 und E8. Was Daten verändert (Git, Dateien, Papierkorb, globale Regel), sichern zusätzlich automatische Tests in einem Temp-Repository. Reihenfolge: zuerst Einfaches und Wirksames, dann die großen Umbauten, zuletzt die Feinjustierung.

## E1: Weglassen
Status: erledigt
Ergebnis: Nächster Prompt, Anhängen, Paare und Planen/Umsetzen sind aus der Oberfläche; „Referenz kopieren“ an Datei, Session und Plan; Startregeln neu und unter Einstellungen → Coding-Agents; „Früher“ zugeklappt (Prüfung im Testlauf 1).

## E2: Leitdateien im neuen Format
Status: in Arbeit
Ziel: TODO.md ist der Vorrat, ROADMAP.md nennt Etappen und Reihenfolge; CodeDeck liest daraus verlässlich den nächsten Schritt.
Voraussetzung: E1

Reihenfolge: T9 ✓ → T10 ✓ → T11 ✓ → T8

Prüfung: Die Zeile „Als Nächstes“ nennt die richtige Aufgabe; IDEAS.md gibt es nicht mehr; eine neue Session legt Aufgaben im Format an.

## E3: Aufbau und Dateibrowser
Status: offen
Ziel: Dateien stehen neben den Sessions, jede Datei hat überall dieselbe Zeile, und der Steckbrief sagt, was mit der gewählten Datei ist.
Voraussetzung: E1

Reihenfolge: T12 → T13 → T14 → T15 → T16

Prüfung (Testlauf 1): Dateien stehen direkt neben den Sessions; eine geänderte Datei sagt im Steckbrief, wer sie wann geändert hat, und lässt sich dort auf den Stand vor einer Runde setzen.

## E4: Änderungen als Weg
Status: offen
Ziel: Der Reiter zeigt den Weg von „nicht committet“ bis „gepusht“, nach Session gegliedert, mit Commit und Push dort, worauf sie wirken.
Voraussetzung: E3

Reihenfolge: T17 → T18 → T19 → T20

Prüfung (Testlauf 2): Im Testprojekt mit zwei Sessions: je Session sichtbar, was sie geändert hat; Commit und Push eindeutig; Vergleichen und Zurückgehen ohne Trail-Spalte; mit zwei Repositories hat jedes seinen Weg.

## E5: Werkbank: Plan und Entwürfe
Status: offen
Ziel: Die Werkbank zeigt oben den Plan, darunter die Entwürfe als Einheiten mit ihren Einstiegen; alles andere ist leise oder weg.
Voraussetzung: E2, E3

Reihenfolge: T21 → T22 → T23 → T24 → T25

Prüfung: Ein Entwurf mit zwei Varianten und einer TSX-Komponente ist ein Eintrag mit drei Einstiegen, lässt sich anheften und ins Projekt verschieben; der Plan lässt sich ohne KI umsortieren.

## E6: Kommentare als der eine Weg zur KI
Status: offen
Ziel: Jede Anweisung an einer Stelle ist ein `@ai`-Kommentar in der Datei; CodeDeck zählt offen und erledigt.
Voraussetzung: E3

Reihenfolge: T26 → T27 → T28

Prüfung (Testlauf 3): Ein Kommentar aus Dirq landet in der Datei; nach der Runde steht „@ai 0/3“ an der Datei und „3 erledigt“ an der Session.

## E7: Zweite Meinung als Werkzeug
Status: offen
Ziel: Eine zweite KI prüft über einen kleinen Dialog, als Bericht ohne Fenster oder als Gespräch; die Befunde stehen an den Dateien, der Rückweg ist eine Referenz.
Voraussetzung: E4

Reihenfolge: T29 → T30 → T31 → T32 → T33 → T34

Prüfung: Eine Zweite Meinung von Codex als Bericht zu einer Claude-Session, Befunde an den Dateien, zwei davon per Referenz an Claude; dieselbe Prüfung als Gespräch.

## E8: Projektleiste und Startseite
Status: offen
Ziel: Links stehen die angehefteten Projekte mit Namen, alle anderen im Dropdown; ein Projekt, das sich meldet, erscheint vorübergehend; ohne Projekt zeigt das Fenster eine schlanke Startseite.
Voraussetzung: E3

Reihenfolge: T35 → T36 → T37

Prüfung (Testlauf 4): Eine Session in einem nicht angehefteten Projekt wird fertig, sein Zeichen erscheint und verschwindet nach dem Ansehen; ohne Projekt beginnt der Tag auf der Startseite.

## E9: Feinjustierung
Status: offen
Ziel: Was nach dem Umbau auffällt, ist bewertet und geplant.
Voraussetzung: E1–E8

Reihenfolge: T38 → T39 → T40

Prüfung: Neue Liste der Feinarbeiten, vom Nutzer freigegeben.

## Später
- Andere bespex-Projekte auf das neue Leitdatei-Format umstellen (nach E2).
- MVP 4 „Für andere benutzbar“: Ersteinrichtung (4.1), Tutorial (4.2), Qiew-Rückkanal (4.4), Worktrees (4.5), Handbuch (4.6, Einleitung de fertig); Einzelheiten in `docs/UMSETZUNG.md`.
- Token sparen (früher U7): Tokens je Runde, teure Lesezugriffe sperren, Kosten der Startregeln; zusammen mit „Was die KI beim Start liest“ (früher U9.2).
- Leitdateien pflegen, soweit nach E2 und E6 noch nötig (früher U9: Schnell festhalten, sensible Inhalte vor dem Commit prüfen).
- 3.4 Tagesliste und 3.3b Neustart überstehen (`docs/SITZUNGEN.md` A12, A13, B9, B10, B12).
- „Schau dir das an“: Alltagstauglichkeit beim echten Programmieren, eigene Prüfregeln, weitere Sprachen.
- Karte / Blast Radius (P9); opencode-Adapter über ein Plugin (mit Probe G4).
