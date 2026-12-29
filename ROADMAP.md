# ROADMAP: CodeDeck entschlacken

Ziel: CodeDeck zeigt, was der Chat nicht zeigt (Sessions, Dateien, Änderungen, Entwürfe, Plan), und gibt Referenzen statt eigener Abläufe, mit drei Reitern und ruhigen Ansichten; veröffentlicht als 0.6.0 mit passender Hilfe und Webseite.

Stand: 2026-12-29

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

Status: erledigt

Ergebnis: Testlauf 5 im Alltag ausgewertet (`docs/praxistest-entschlacken-5.md`), Feinarbeiten F1–F7 umgesetzt, darunter Werkzeuge beim Überfahren, die nichts mehr verdecken (`docs/ZEILENWERKZEUGE.md`); Reste als T62 und I10 in der TODO.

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

Status: erledigt

Ergebnis: Produktseite, Bilder und Handbuch (de, en) zeigen CodeDeck 0.6.

## E14: Release 0.6.0

Status: erledigt

Ergebnis: CodeDeck 0.6.0 ist seit 2026-12-05 als .deb (auch über APT) und AppImage veröffentlicht; AUR folgt als T63.

## E15: Nach dem Release

Status: in Arbeit

Ziel: Wayland ist mit KI-Agenten geprüft und beschrieben, die Reste der Veröffentlichung sind erledigt.

- [~] T4 Praxistest Wayland
- [ ] T59 Handbuch-Anhang „Wayland und X11“ fertigstellen
- [ ] T63 AUR-Paket für CodeDeck
- [ ] T58 Markenbild `brand/board.png` auf den neuen Stand bringen

Prüfung: Wayland-Test mit Sessions bestanden, Anhang veröffentlicht, AUR-Paket gebaut.

## E16: Weniger Hintergrundlast

Status: erledigt

Ergebnis: Im Leerlauf startet CodeDeck mit der vollen Projektliste 22 statt 386 Programme je Minute (gemessen mit `strace` am 2026-12-09: 10× `tmux list-panes`, einmal je Takt für alle Projekte, 12× `git status` aus der Abfrage des Fensters; diese seither alle 30 statt 5 s).

## E17: Daten sicher speichern

Status: erledigt

Ergebnis: Alle eigenen JSON-Dateien laufen über einen Speicher mit Sperre je Datei, eine unlesbare wird beiseitegelegt und gemeldet; schreibende Befehle laufen neben dem Hauptthread, jede Spalte fängt ihre Fehler selbst, unbehandelte Fehlschläge erscheinen als Hinweis.

## E18: Ruhiges Fenster

Status: erledigt

Ergebnis: Git-Protokoll, überfahrene Session und Ziehen der Trennlinie zeichnen das Fenster nicht mehr neu, die vier Spalten zeichnen nur bei geänderten Eingaben, Prüfregeln und Diff-Schlüssel rechnen je Diff, ein Arbeitsdiff wird nur für das betroffene Repository neu gelesen; `window.perfStats()` zählt die Zeichnungen je Spalte.

## E19: Einmal je Prozess

Status: erledigt

Ergebnis: Ein Takt für alle Brücken statt eines Threads je Projekt, ein Verbrauchsspeicher für den Prozess, die Übersicht liest Projektliste und Konten einmal je Abfrage und parst Pläne nur nach Änderung, „Übersicht geändert“ wird gebündelt, die Brücken entstehen beim Start neben dem Hauptthread.

## E20: Ein Weg statt vieler

Status: erledigt

Ergebnis: Geteilter Zustand im Frontend über `store`/`sharedReader`, ein Dialograhmen mit einem Esc-Stapel, Fensterdaten im Kontext statt durch alle Ebenen, Brücke fest an ihr Projekt, Sitzungsbefehle in `sessions.rs` mit Test der Snapshot-Verbindung, „Wartet auf dich“ nur im Backend, gemeinsames Handwerk der Adapter in `common.rs`.

## E21: Aufräumen

Status: erledigt

Ergebnis: Toter Befehl, tote Bausteine, Übersetzungen und rund 75 Exporte entfernt (`knip` nennt nur noch, was die Tests in `tools/` brauchen), Doppelungen zusammengelegt (`now_ms`/`ms_of`, `window::activate_x11`, `build_overview`, `sessionName`, `src/paths.ts`), Zustand einer Session als `bridge::Status`.

## E22: Antigravity CLI

Status: in Arbeit

Ziel: Sessions von agy (Antigravity CLI) sind in CodeDeck so eingebunden wie die von Claude Code und Codex: Live-Status, Snapshots vor dem Schreiben, Startregeln, Übergaben, Starten und Fortsetzen, Verbrauch.

- [x] T102 Adapter `harness/agy.rs`: Hooks in `~/.gemini/config/hooks.json`, Titel-Kommando für Warten, Abbruch und Verbrauch, Protokolle, Starten, ein Konto
- [ ] T103 Im Projektfenster prüfen: Verbinden, Session starten und fortsetzen, Startregeln, Übergabe, Zweite Meinung als Bericht
- [x] T105 Remote Control für agy: Start mit `--remote-control`, Link an der Sitzung (Zeichen „von überall erreichbar“), Tür „Im Browser öffnen“ für Werkzeuge ohne Desktop-App
- [ ] T104 Laufende agy-Sessions nach einem Neustart von CodeDeck wiederfinden (`Launcher::running`)

Prüfung: Eine agy-Session im Projektfenster durchläuft Start, Runde mit Schreiben, Freigabe, Abbruch und Ende mit richtigem Status und Snapshots.

## E23: Gespräch: Halter und Protokoll

Status: erledigt

Ergebnis: `codedeck talk` hält eine Session, die über die Schnittstelle des Werkzeugs geführt wird, und reicht neutrale Meldungen (`harness/conversation.rs`) über einen eigenen Socket an die Fenster; Claude Code ist angebunden (`harness/claude_talk.rs`), eine echte Runde mit Erlaubnisfrage, Abbruch und Folgefrage lief am 2026-12-17 über den Socket.

## E24: Gespräch: Lesen und Schreiben

Status: in Arbeit

Ziel: Eine Claude-Session lässt sich im Deck starten und im neuen ersten Reiter „Gespräch“ führen: Prompt, gestreamte Antwort, Arbeit und Dateien je Runde; mehrere Sessions im Wechsel über die Sitzungsspalte.

Voraussetzung: E23

- [x] T106 Reiter in neuer Reihenfolge: Gespräch, Werkbank, Änderungen, Aktivität
- [x] T107 Fenster hört die Halter: Verbindung im Prozess, Befehle, Ereignisse, Mock
- [x] T108 Session „Im Deck · experimentell“ starten
- [x] T109 Reiter Gespräch: Blöcke je Runde mit Strom, Arbeit und Dateien
- [x] T110 Eingabefeld: Schicken mit Strg+Enter, Stopp, Einreihen
- [x] T111 Zwischen Sessions wechseln, Zustand je Session
- [x] T120 Seitenleiste „Diese Runde“: was nur CodeDeck zur Runde weiß, neben dem Gespräch
- [x] T121 Runden im Fluss mit Trennlinie statt als Kacheln, Status am Reiter
- [x] T122 Zustand am Fuß der laufenden Runde
- [x] T123 Entwürfe in der Runde hervorheben

Prüfung: Eine echte Aufgabe nur im Deck erledigt (ohne Anfragen der KI), zwei Sessions im Wechsel; Sessions im Terminal arbeiten unverändert.

## E25: Gespräch: Antworten und Wechsel

Status: offen

Ziel: Erlaubnisse, Rückfragen und Pläne beantwortet man im Deck; eine Session wechselt zwischen Deck und Terminal, ohne eine Runde zu verlieren.

Voraussetzung: E24

- [~] T112 Anfragen im Reiter: Erlaubnis, Rückfrage, Plan
- [x] T113 Anfragen an der Session-Karte und als Zwischenruf
- [ ] T114 Wechsel Deck ↔ Terminal: „Im Terminal weiter“, „Hierher holen“
- [ ] T115 Reiter Gespräch für Terminal-Sessions aus dem Journal

Prüfung: Ein Arbeitstag, an dem das Terminal nur für Sonderfälle gebraucht wird; Wechsel in beide Richtungen mit vollem Verlauf.

## E26: Gespräch: Referenzen und Verteilen

Status: offen

Ziel: Was heute über die Zwischenablage zur KI geht, geht direkt ins Gespräch, auch an eine andere oder neue Session.

Voraussetzung: E25

- [ ] T116 Referenzen im Eingabefeld: `@` und Ziehen aus Baum, Änderungen und Werkbank
- [x] T117 Vorbereitete Prompts, „In neuer Session“, „An andere Session“

Prüfung: Übergabe, Zweite Meinung als Gespräch und ein vorbereiteter Prompt kommen ohne Zwischenablage an.

## E27: Gespräch: Komfort

Status: offen

Ziel: Die selteneren Funktionen des Werkzeugs sind im Deck, soweit sie sich im Alltag als nötig zeigen; bis dahin führt der Wechsel ins Terminal.

Voraussetzung: E25

- [x] T118 Slash-Befehle, Bilder, Modell, Modus und Kontext im Eingabefeld

Prüfung: je Punkt einzeln, nach Bedarf des Nutzers.

## E28: Gespräch mit Antigravity

Status: offen

Ziel: Sessions von agy lassen sich wie die von Claude Code im Deck führen (über ACP).

Voraussetzung: E25, E22

- [ ] T119 `converse` für agy über `agy acp`

Prüfung: dieselben Prüfungen wie E24 und E25 mit einer agy-Session.

## E29: Webzugriff: Konzept und Dummy

Status: in Arbeit

Ziel: Wie Deck-Sessions im lokalen Netz bedient werden, ist abgestimmt: Sicherheit, Koppeln, Aufbau und eine responsive Ansicht als Click-Dummy.

- [x] T127 Webzugriff: Konzept
- [x] T128 Webzugriff: Click-Dummy, responsiv vom Handy bis zum Chromebook
- [ ] T129 Webzugriff: Probe eigene Zertifizierungsstelle auf Android, iPhone und Chromebook

Prüfung: Der Nutzer gibt Konzept und Dummy frei; die Probe zeigt auf seinem Handy HTTPS ohne Warnung.

## E30: Webzugriff: Server und Koppeln

Status: erledigt

Ergebnis: CodeDeck stellt auf Wunsch HTTPS im lokalen Netz bereit (eigene Zertifizierungsstelle, Koppeln per QR-Code, Geräteliste unter Einstellungen → Webzugriff); Pixel 6 gekoppelt, ohne Gerät 401, fremder Host 421, entferntes Gerät nach 25 ms getrennt.

## E31: Webzugriff: Die Ansicht

Status: in Arbeit

Ziel: Vom Handy bis zum Chromebook lassen sich Deck-Sessions verfolgen und führen, wie im Dummy `design/click-dummy/web.html`.

Voraussetzung: E30

- [x] T133 Web-Ansicht: Gerüst und Sessions
- [x] T134 Web-Ansicht: Gespräch mit Anfragen, Eingabe, Einreihen, Stopp, Modus und Modell
- [x] T135 Web-Ansicht: Ergebnisse, Seitenleiste „Diese Runde“ und Vorschau (HTML, Bilder, Markdown)
- [~] T139 Web-Ansicht als App installierbar (Manifest, Symbole, Service Worker)
- [~] T136 Web-Ansicht: Menü der Session (Umbenennen, Farbe, Übergabe, Abschließen, Referenz, am Rechner zeigen)
- [ ] T137 Web-Ansicht: Bereich Dateien (Entwürfe, nicht Committetes, Baum, nur lesen)
- [ ] T138 Web-Ansicht: Bereich Verbindung, Vibration und Ton, „vom Gerät“ im Fenster und im Journal

Prüfung: Eine echte Aufgabe vom Handy aus zu Ende geführt (mit Erlaubnis und Rückfrage), am Chromebook mit Ergebnissen und Vorschau nebeneinander.

## E32: Projekte und Sessions auf einen Blick

Status: in Arbeit

Ziel: Sessions aller Projekte lassen sich an einer Stelle beantworten; geprüft wird weiter im Projekt, das einen Klick entfernt ist.

- [x] T144 Übersicht: Projektliste und Sessionliste statt Gruppenkarten, über dem Projekt oder in eigenem Fenster
- [x] T145 Übersicht: letzte Runde lesen und antworten
- [x] T146 Übersicht: „Im Projekt öffnen“ und nicht angesehene Dateien führen zur Session
- [x] T147 Taste „Nächste wartende Session“ (`Strg+.`)
- [x] T148 Übersicht auf den ersten Blick erkennen: Tafel nach Aufmerksamkeit statt Spalten, mit Rand über dem Projekt
- [x] T149 Zustände der Sessions in Übersicht und Projekt mit denselben Zeichen, Farben und Worten
- [x] T150 Übersicht: Leiste unten mit dem Verbrauch aller KI-Konten
- [x] T151 Übersicht: Rahmen aus Licht, Lichtkante oder Aura nach den Effekten des Themes
- [x] T152 Übersicht: Gespräch in der Mitte, Bahnen ohne eigene Farbe
- [x] T153 Übersicht heißt Leitstand, mit dem Untertitel „Projekte und Sessions“
- [x] T154 Projektleiste: Leitstand als Kachel (`Strg+L`), Logo als App-Menü, Zahnrad am Fuß
- [x] T155 Gemeinsame Daten und Regeln zu Projekten aus der Ansicht nach `src/projects.ts`

Prüfung: Einen Arbeitstag mit mindestens drei Projekten geführt: Wartendes nacheinander beantwortet, zum Prüfen ins Projekt und zurück, einmal mit der Übersicht in eigenem Fenster; die letzte Runde reicht zum Antworten.

## Später

- Webzugriff: Benachrichtigungen per Web Push, Zugang über Tailscale, neue Sessions und weitere Teile des Projektfensters im Browser (`docs/WEBZUGRIFF.md` 7).
- Gespräch: Codex über `codex app-server`; zwei Gespräche nebeneinander (`docs/GESPRAECH.md` 5.4).

- Andere bespex-Projekte auf das neue Leitdatei-Format umstellen.
- MVP 4 „Für andere benutzbar“: Ersteinrichtung (4.1), Tutorial (4.2), Qiew-Rückkanal (4.4), Worktrees (4.5), Handbuch (4.6, Einleitung de fertig); Einzelheiten in `docs/UMSETZUNG.md`.
- Token sparen (früher U7): Tokens je Runde, teure Lesezugriffe sperren, Kosten der Startregeln; zusammen mit „Was die KI beim Start liest“ (früher U9.2).
- Leitdateien pflegen, soweit nach E2 und E6 noch nötig (früher U9: Schnell festhalten, sensible Inhalte vor dem Commit prüfen).
- 3.3b Neustart überstehen (`docs/SITZUNGEN.md` A13, B9, B10, B12).
- „Schau dir das an“: Alltagstauglichkeit beim echten Programmieren, eigene Prüfregeln, weitere Sprachen.
- Nach 0.6.0 (Nutzer, 2026-12-04): Hinweis „committet, neue Session?“, Tests je Runde (früher MVP 4.3), große Dateien aufteilen (`backend.ts`, `bridge.rs`, `lib.rs`, `FilesPanel.tsx`).
- Karte / Blast Radius (P9); opencode-Adapter über ein Plugin (mit Probe G4).
