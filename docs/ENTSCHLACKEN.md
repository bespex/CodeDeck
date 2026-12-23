# CodeDeck entschlacken: Konzept

Stand 2026-12-03, freigegeben vom Nutzer (Roadmap E1–E9). Entstanden aus einem Gespräch über die Frage, ob CodeDeck
richtig auf die Arbeit mit KI-Werkzeugen ausgerichtet ist; die Vorschau dazu lag in `.scratch/entschlacken/`
(Fassungen 1 und 2, Rückmeldungen des Nutzers in `gedanken.md`). Vorgänger: `docs/NUTZEN-UND-CHANCEN.md` (Review vom
2026-12-02), dessen Vorschläge zu Lage, Vorhaben und Tagesbild zurückgestellt sind.

## Ausgangslage

Wertvoll im Alltag sind: die Projektliste mit Sessions, Meldungen und Verbrauch; der Dateibrowser (der Nutzer wechselt
meist zwischen Sessionliste und Dateibrowser); die Änderungen der letzten Session und des offenen Commits.

Kaum genutzt wird, was CodeDeck als eigenen Ablauf anbietet: Nächster Prompt mit Anhängen, Übergaben mit Dialog und
Vorlage, Sessionpaare mit Modi, Planpflege in einer eigenen Kachel. Diese Abläufe konkurrieren mit dem Chat, in dem der
Nutzer ohnehin tippt und Referenzen setzt. Dazu kommt eine überfrachtete Oberfläche mit Teilen, die nicht verlässlich
oder bequem genug sind, um hinzusehen.

## Leitsätze

1. **CodeDeck zeigt, der Chat steuert.** CodeDeck liefert Referenzen (Pfad, Datei mit Kommentaren, Befunde), keine
   eigenen Abläufe mit Dialogen und Vorlagen.
2. **Was nicht verlässlich ist, wird nicht gezeigt.**
3. **Ein Baustein, überall gleich:** Dateizeile, Anheften, Referenz kopieren.
4. **Zustand ruhig, Aktion beim Überfahren.** Chips und Zeichen sagen, wie es ist; Knöpfe erscheinen, wenn die Maus da
   ist. Nur die eine Aktion eines Bereichs (Commit, Push) steht dauerhaft, und zwar dort, worauf sie wirkt.
5. **Wenig Rahmen:** Gliederung über Abstand und Überschriften, nicht über Kästen und Linien.
6. **Werkzeugkasten, kein Workflow.** Nichts erzwingt eine Reihenfolge.

## 1. Aufbau

- Spalten von links: **Projektleiste**, **Sessions**, **Dateien**, **Deck**. Die Trail-Spalte entfällt; was sie kann,
  steht in „Änderungen“ (Abschnitt 4).
- Deck mit drei Reitern: **Änderungen** („Was ist seit dem letzten Push passiert?“), **Werkbank** („Was steht an, was
  ist entstanden?“), **Aktivität** (wie heute). Der Reiter **Nächster Prompt** entfällt.
- Über dem Deck die Zeile **Als Nächstes**: `Per-client limits (1/3) › Konfiguration der Limits dokumentieren`, mit
  Referenz und „Plan“. Kennungen (T13, M2) nur im Tooltip und in der kopierten Referenz.
- Sessions: laufende oben, darunter „Neue Session“, „Früher“ als eine zugeklappte Zeile.

## 2. Projektleiste und Startseite

- Leiste etwa 64 px breit: oben ▾ für alle Projekte (Dropdown mit Suche, Anheften, „Projekte verwalten …“), darunter
  die **angehefteten** Projekte mit Zeichen und kurzem Namen (etwa acht Zeichen, Tooltip mit dem ganzen), unter einem
  Strich **vorübergehend** die nicht angehefteten Projekte, in denen eine Session wartet, bis sie angesehen ist. Die
  „letzten drei“ entfallen. Fenstertitel, Taskleiste und Desktop-Meldung bleiben.
- Ohne offenes Projekt zeigt das Fenster rechts der Leiste die Startseite: „Wartet auf dich“ über alle Projekte, die
  angehefteten Projekte als Zeilen (Name, „Als Nächstes“, laufende Sessions, nicht gepusht), „Projekt öffnen …“.

## 3. Dateibrowser

**Dateizeile** (derselbe Baustein im Baum, in Änderungen, in der Werkbank):

```
Ruhe:       M  src/limiter.rs                 +64 −12   ⚑   @ai 1/3   ▪▪   ○
Überfahren: M  src/limiter.rs   [Diff 👁 ✎ 📁 >_ ⋯]       ⚑   @ai 1/3   ▪▪   ○
```

- Zeichen der Sessions, die seit dem Commit geändert haben (nicht die Runde); `@ai offen/gesamt`; ⚑ Hinweis aus „Schau
  dir das an“; ganz rechts der Kreis für angesehen, der selbst der Knopf ist und beim Überfahren an seinem Platz bleibt.
- Werkzeuge beim Überfahren, links vom Dauerhaften: in Änderungen zuerst „Diff“ (Dirq), im Baum zuerst „Ansehen“; dann
  Bearbeiten, Browser (bei HTML), Dateimanager, Terminal, ⋯ (= Rechtsklick-Menü).
- Doppelklick zeigt, worum es in der Ansicht geht: in Änderungen den Diff in Dirq, im Baum die Datei. Mittelklick ist
  überall Bearbeiten.

**Angesehen** setzt nur der Nutzer (Kreis oder Doppelklick in Dirq). Gespeichert wird ein Fingerabdruck des Diffs
(`src/reviewed.ts`): Ändert sich die Datei wieder, ist der Kreis leer. Sperrt nie etwas.

**Filter** hinter einem Trichter in der Suche, nur die gewählten als Chips darunter; schließt mit Esc und mit Klick
daneben. Gruppennamen links, damit jede Zeile sich als Satz liest:

```
Was        ☐ geändert   ☐ neu   ☐ gelöscht   ☐ noch nicht angesehen
Von        ☐ L Limiter   ☐ K Konzept Werkbank   ☐ ohne Session
Markiert   ☐ @ai offen   ☐ ⚑ Hinweis   ☐ 📌 angeheftet   ☐ Leitdatei
Auch       ☐ von Git ignoriert   ☐ ausgeblendet
```

**Anheften** (Dateien und Ordner) ersetzt „Wichtig“: Gruppe „Angeheftet“ oben, höchstens fünf, darunter „+ n weitere“.
Ein Klick wählt den Eintrag im Baum (Ordner öffnen, hinscrollen). Angeheftete Zeilen tragen im Baum ein kleines 📌,
ein Klick darauf löst sie. Besondere Dateien und Ordner hebt CodeDeck nach **Regeln** hervor, wie früher „Wichtig“:
Build-Einstiege (`package.json`, `Cargo.toml`, `pyproject.toml`, `go.mod`, `Makefile`, …) und die üblichen Hauptordner
(`src`, `docs`, `tests`, `lib`, `app`) im Hauptordner jedes Repositorys (Nutzer, 2026-12-03); Leitdateien haben ihr
Zeichen.

**Steckbrief** unter dem Baum, immer sichtbar; ohne Auswahl (oder nach Esc) ein Überblick über den Baum:

```
limiter.rs   geändert                                   📌
src/limiter.rs · 184 Zeilen · Rust
[👁 ✎ 📁 >_ ⋯]                         [Diff in Dirq] [⧉ Referenz]

Seit Commit    +70 −14 · L Limiter, K Konzept Werkbank
Angesehen      ○ noch nicht
Hinweis        ⚑ Test-Schwelle geändert, Zeile 112        ← Klick: Diff an der Stelle
Zweite Meinung 2 Befunde, 1 muss                           ← Klick: Befunde aufklappen
Verlauf        14:52  L „Per-client limits …“  +58 −10     ← Überfahren: Diff · Auf diesen Stand
```

- Eine Zeichenleiste (dieselben Werkzeuge wie beim Überfahren), höchstens zwei Textknöpfe je nach Lage („Diff in Dirq“
  bei geänderten Dateien; „Referenz“ bzw. „Referenz mit Kommentaren“), alles andere im ⋯.
- Aktionen hängen an der Information: Zurücksetzen am Verlaufseintrag, der Hinweis führt zur Stelle.
- Reiter **Vorschau** für Bilder (später mehr). Die letzte Wahl gilt für die laufende Sitzung von CodeDeck: Vorschau,
  wo es eine gibt, sonst Steckbrief.

## 4. Änderungen: ein Weg mit drei Stationen

```
●  Nicht committet · 6 Dateien · +189 −44                               [Commit …]
│  L  Limiter            3 Runden · 4 Dateien      ✓ Tests  ⚑ 1  Codex: 3 Befunde
│       M  src/limiter.rs                          +64 −12   ⚑           ○
│          [must] :88 Client-ID kommt ungeprüft aus dem Header …
│       A  src/limits/client.rs                    +58 −0                ◉
│  K  Konzept Werkbank   1 Runde · 2 Dateien       @ai 3/3 erledigt
│  ·  ohne Session       README.md                                       ○
○  Committet, nicht gepusht · 2 Commits · +175 −5                       [Push]
│     a41c9e2  Add token bucket limiter            L  13:50
○  origin/main                                ▸ ältere Commits und Sicherungspunkte
```

- Die **Session** ist die Einheit (eine Runde kann CodeDeck nicht als abgeschlossene Arbeit erkennen). Ihre Dateien
  stehen zusammengefasst seit dem Commit. Runden erscheinen nicht im Weg (Nutzer, 2026-12-03: zu kleinteilig); an der
  Session steht beim Überfahren „Bericht in Marq“ mit Fragen und Schlussworten ihrer Runden. Zurückgehen und Vergleichen
  gehen über die Snapshots unter „Frühere Stände“. Eine Datei, die zwei Sessions geändert haben, steht bei beiden.
- **Gruppieren und Filtern** erst ab acht Dateien je Repository (Nutzer, 2026-12-24); darunter stehen sie nach Session.
- **Zeilen** (Nutzer, 2026-12-03): rechts das Bedienelement (Kreis an der Datei, Chip ⚑ an der Session), davor immer ±
  bzw. die Zahl der Dateien, links davon, was nur manchmal da ist. Die Werkzeuge beim Überfahren liegen immer an
  derselben Stelle über Zeichen und Zahlen, wie im Dateibaum. Kein Baum der Änderungen.
- **Commit** im Kopf von „Nicht committet“ (ein Klick klappt die Zeile für die Nachricht auf), **Push** im Kopf von
  „Committet, nicht gepusht“ mit der Zusammenfassung des Pushs. Commits standardmäßig seit dem letzten Push, ältere
  aufklappbar. Kein Vormerken (Git-Index); liegt etwas im Index, sagt die Commit-Zeile es in Klartext.
- Keine Kästen: Sessions sind Zeilen, Dateien eingerückt, die Linie links verbindet die Stationen (sie ersetzt den
  Trail). Ein Commit, ein Snapshot oder ein Vergleich öffnet sich im Weg, die Ansicht wechselt nicht. Vergleichen,
  Zurückgehen, Remote (als Station), Sitzungsfilter und mehrere Repositories (je Repository ein Weg) bleiben erhalten.
- Dirq: eine Datei per Doppelklick; alle Dateien einer Session oder Station beim Überfahren ihres Kopfes.
- „Schau dir das an“ nur als Chip an der Session und ⚑ an der Datei.
- `/clear` ergibt schon heute eine neue Session (`docs/SITZUNGEN-PRUEFUNG.md` E6). Dass eine Session eine Änderung
  herbeiführt und danach eine neue beginnt, soll die Oberfläche vermitteln, ohne zu erziehen (Feinjustierung, E9).

## 5. Werkbank: Plan und Entwürfe

- **Plan** oben: laufende Etappe mit Fortschritt, je Aufgabe eine Zeile mit Zustand als Chip (erledigt, als Nächstes,
  offen), Aktionen beim Überfahren (als Nächstes, Referenz, in Marq öffnen), Ziehen zum Sortieren ordnet die
  Aufgabenliste der Etappe in der Roadmap um. Höchstens etwa 40 % der Höhe, sonst aufklappen; weitere Etappen, Aufgaben ohne Etappe
  und Ideen zugeklappt.
- **Entwürfe** darunter, als Einheiten: Ein Ordner in `.scratch/` ist ein Entwurf. Die Dateien oben im Ordner sind
  seine **Einstiege** (`index.*` zuerst, Varianten, Komponenten), Zubehör liegt in Unterordnern. Jeder Einstieg mit
  seinem Betrachter (Hyqe für HTML, Trisq für TSX/JSX, Marq für Markdown, PDF, Cusq für CSV). Einzelne Dateien oben in
  `.scratch/` sind Entwürfe mit einem Einstieg.
- **Anheften** statt Behalten: oben und nie aufgeräumt. (Behalten und Anheften waren zwei Fragen, Lebensdauer und
  Sichtbarkeit; bei Entwürfen fallen sie zusammen.)
- **Veröffentlichtes** steht in derselben Liste: als Schild „↗ veröffentlicht“ am lokalen Entwurf derselben Session,
  sonst als eigener Eintrag „↗ nur veröffentlicht“.
- **Fußzeile**, leise und zugeklappt: Übergaben und Prüfungen (`.scratch/handovers/`, von CodeDeck geschrieben und
  verzeichnet, daher sicher erkannt), lose Dateien (Skripte, Ausgaben), vorbereitete Prompts.
- **Ins Projekt verschieben:** Fenster mit aufklappbarem Verzeichnisbaum, Vorschlag vorgewählt (`docs/` für Markdown,
  `design/` für HTML und TSX); der Entwurf kommt immer als sein Ordner hinein. Dazu Ziehen auf einen Ordner im Baum.
- Was ins Projekt gewandert ist, zeigt die Werkbank nicht mehr.

## 6. Kommentare: der eine Weg zur KI an einer Stelle

- Anweisungen an einer Stelle sind `@ai`-Kommentare in der Datei (Marq, Hyqe, Editor; CodeDeck liest sie mit
  `markers.rs`). Referenz auf die ganze Datei: „Referenz mit Kommentaren“. Einzelne Kommentare referenziert man selten
  (Kennnummer als Idee in IDEAS bzw. TODO).
- **Erledigt** auf zwei Wegen: Die KI **löscht** den Kommentar (Startregel; so auch in Qiew festgelegt,
  `apps/marq/KOMMENTARE.md`). Der Nutzer **hakt ab** in Marq oder Hyqe, wenn er ihn selbst erledigt. CodeDeck zählt
  beides als erledigt.
- **Zählung** `@ai offen/gesamt` seit dem letzten Commit: CodeDeck merkt sich jeden gesehenen Kommentar; ist er weg oder
  abgehakt, ist er erledigt (heute schon für angehängte, `src/markers.ts`).
- **Kommentare am Diff**, aus Dirq und „Nachfragen“ bei ⚑ schreibt CodeDeck als `@ai`-Kommentar in der Kommentarform der
  Sprache über die Zeile. In JSON wie in JSONC, JSON5 und JSONH als `/* @ai: … */`; die Datei ist dann bis zur Klärung
  kein gültiges JSON (vom Nutzer so akzeptiert, vorerst).
- Keine Ablage von Kommentaren in Scratch-Dateien.

## 7. Zwei KIs als Werkzeugkasten

Paare, Modi, Paar-Kopf, „am Zug“, Rollen Planer und Umsetzer entfallen. Jedes Werkzeug ist **eine Datei und ein neuer
Lauf**; CodeDeck tippt nie in eine Session.

- **Zweite Meinung** (heute: Codex prüft Claudes Arbeit). Kleiner Dialog am Knopf, ohne Vorlage:

  ```
  Zweite Meinung zu  Limiter · 4 Dateien seit dem Commit
  Wer        (● Codex · go)  (○ Claude · Work)  (○ Claude · Private)
  Worauf     [optional: worauf soll sie achten?                ]
  Als        (● Bericht)  (○ Gespräch)
  ```

  Was geprüft wird, folgt aus dem Ort des Knopfs (Session, Station, Datei, Ordner). **Bericht** (Standard) läuft ohne
  Fenster (`codex exec -s read-only`, `claude -p` ohne schreibende Werkzeuge), „mitlesen“ zeigt die Ausgabe live im
  Terminal. **Gespräch** läuft wie heute in tmux. Befunde stehen an den Dateien (Änderungen, Steckbrief) und an der Karte.
- **Rückweg als Referenz** (zum Ausprobieren, Nutzer 2026-12-03): „Befunde an Limiter …“ mit Haken je Befund kopiert
  einen Satz mit Verweis auf die Ergebnisdatei und öffnet das Terminal; das Einfügen erkennt CodeDeck am Dateinamen wie
  heute. Erweist sich der Text als besser, ist die Umstellung klein.
- **Weitergeben** (später: Codex plant, Claude baut): im Steckbrief einer Datei „Weitergeben an …“, neue Session mit der
  Datei als erstem Prompt. Abnehmen = Zweite Meinung gegen dieselbe Datei.
- **Ablösen** bei knappem Konto bleibt (U12.4).

## 8. Leitdateien: TODO und ROADMAP

Zwei Dateien; `IDEAS.md` entfällt in allen Projekten (CodeDeck zuerst, die anderen danach). `TODO.md` ist der Vorrat
mit allen Details, `ROADMAP.md` die lesbare Übersicht.

```
# TODO                                          # ROADMAP: <Vorhaben>
## Offene Punkte                                ## E2: Limits je Client
- [ ] T7 Reicht „alles committen“?              Status: in Arbeit
## Aufgaben                                     Ziel: …
- [ ] T13 Konfiguration dokumentieren           - [x] T12 Limits aus der Config lesen
  - Warum: …                                    - [~] T13 Konfiguration dokumentieren
  - Fertig, wenn: …                             - [ ] T14 Fehlermeldung mit Reset-Zeit
  - Siehe: docs/KONZEPT.md#limits               Prüfung: …
## Ideen
- I4 Limits je Team
```

Der genaue Wortlaut steht in der globalen Regel (`~/.codex/AGENTS.md`, „Aufgaben, Ideen, Roadmap“). Entschieden dabei
(Nutzer, 2026-12-03):

- Die Roadmap nennt die Aufgaben mit Titel statt nur mit Kennung; erledigte bleiben so lesbar. Der Titel steht damit
  zweimal, es gilt der aus `TODO.md`.
- Kennungen haben höchstens drei Ziffern (nach 999 wieder ab 1); die nächsten freien stehen im Kopf der `TODO.md`,
  weil erledigte Aufgaben gelöscht werden.
- Leerzeilen zwischen den Feldern einer Etappe, sonst laufen sie in der Markdown-Ansicht zusammen.
- Tasqlet bleibt die private Liste des Nutzers; die KI erreicht es über dessen MCP-Server. In CodeDeck nichts Eigenes,
  höchstens später „Nach Tasqlet“ im Menü eines Kommentars.

## 9. Was mit dem Nächsten Prompt wegfällt

| Heute dort | Künftig |
|---|---|
| Anhänge (Dateien, Kommentare, Änderungen, Plan) | „Referenz“ an Datei, Session, Plan; Kommentare stehen in den Dateien |
| Startregeln, wörtlich sichtbar | Einstellungen → Coding-Agents, „Was jede Session beim Start bekommt“ |
| Vorbereitete Prompts | Startfeld „Neue Session“ (gibt es) und Fußzeile der Werkbank |
| Zeilenkommentare | `@ai` in der Datei (Abschnitt 6) |
| Einfügen über den Hook beim nächsten Prompt | entfällt |

## Zurückgestellt

- Aus `docs/NUTZEN-UND-CHANCEN.md`: Lage-Zeile, Vorhaben, Tagesbild, vorgemerkte Aufträge, Erfahrung je Modell.
- Trio (Planer, Umsetzer, Prüfer) entfällt mit den Paaren.
