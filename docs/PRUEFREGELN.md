# Prüfregeln: „Schau dir das an“

Wie CodeDeck in Änderungen findet, was einen Blick verdient (Roadmap U10), und wie man das ausbaut.
CodeDeck versteht keinen Code. Es wendet feste Regeln auf den Diff an, den es ohnehin hat: Status und
Dateimodus aus `git diff --raw` (`Change`), Zeilen aus dem geparsten Patch (`src/diff.ts`). Alles läuft
im Frontend, ohne Backend-Aufruf, und ist rein (kein React), damit es ohne Build testbar ist.

## Aufbau

```
src/flags/
  index.ts       Motor: Kontext bauen, alle Regeln mit einem Emitter laufen lassen, zusammenführen, sortieren
  types.ts       Formen: Flag, Rule, LinePattern, LanguagePack, FileContext, PatchContext
  kinds.ts       Katalog der Hinweisarten: Gewicht, Grund, Warum, Rückfrage an die KI (Reihenfolge = Anzeige)
  languages.ts   Sprachpakete als Daten (Rust, JS/TS, Java, Kotlin); Prosa-Endungen
  context.ts     was Regeln immer wieder fragen, einmal berechnet (Sprache, Rolle, Test, generiert …)
  util.ts        kleine Helfer (Endung, Kürzen, ersetzte Zeilen paaren, Pfade)
  rules/
    index.ts     Register: jede Regel, in der Reihenfolge, in der sie läuft
    files.ts     Schicht 1: gelöscht, ausführbar, groß, neu geschrieben, Build und CI
    manifests.ts Schicht 1: Abhängigkeiten, Tabelle je Paketverwaltung
    secrets.ts   Schicht 1: Schlüsselverdacht (Wert wird maskiert)
    guides.ts    Schicht 1: Leitdateien (Anweisungen, Ideen, als erledigt markiert)
    lines.ts     Schicht 2: wendet das Sprachpaket der Datei an (kennt selbst keine Sprache)
    prose.ts     Schicht 2: Markdown (Abschnitte, TODO, Platzhalter, Entscheidungen, Links), Zahlen in Prosa
src/components/views/LookCard.tsx   Karte: Zeichen je Art, Zustände, Ansehen/Nachfragen/Passt so, „Was wird geprüft?“ aus dem Register
tools/flags-test.mjs                Tests, auch für den Aufbau selbst (Ids, Endungen, Übersetzungen, Erweiterung)
```

Ablauf: `ScopeProvider` in `ChangesView.tsx` (jede Auswahl hat einen: nicht Committetes je Repository,
Runde, Commit, Snapshot, Vergleich) ruft `flagsOf` mit Patch und Leitdateien und meldet das Ergebnis
über `FoundContext` an die Karte; beim Abbau meldet er es wieder ab.

**Schichten.** Schicht 1 braucht keine Sprache und gilt für jedes Projekt. Schicht 2 gehört zu einer
Dateiart. Für Code ohne Sprachpaket (`CODE_WITHOUT_RULES`) sagt die Fußzeile der Karte ehrlich, dass nur
Schicht 1 lief; Schweigen darf nie wie „alles in Ordnung“ aussehen.

**Gewichte.** `check` „Bitte prüfen“, `beyond` „Wirkt über die Datei hinaus“, `tidy` „Vor dem Commit
aufräumen“. Das Gewicht hängt an der Art (`kinds.ts`), nicht an der Regel.

**Zusammenfassen.** Derselbe Pfad mit derselben Art ergibt einen Eintrag mit Anzahl („3×“), die erste
Stelle wird gezeigt. `separate: true` hält Einträge mit anderem `detail` getrennt (z. B. je entfernter
Überschrift).

## Ausbauen

**Eine Sprache** (z. B. Python): ein Eintrag in `LANGUAGES` (`languages.ts`) mit Endungen, Mustern auf
neuen Zeilen (`added`: Art, Muster, optional `skip`), `testCase`, `commentedCode`, `todo`; die Endung aus
`CODE_WITHOUT_RULES` nehmen; einen Fall in `tools/flags-test.mjs`. Am Motor ändert sich nichts.

**Eine Paketverwaltung**: ein Eintrag in `MANIFESTS` (`rules/manifests.ts`): Dateiname und woran eine
Abhängigkeitszeile zu erkennen ist.

**Eine Schlüsselart**: ein Muster in `SECRETS` (`rules/secrets.ts`).

**Eine Hinweisart**: ein Eintrag in `KINDS` (`kinds.ts`) mit Gewicht, Grund, Warum (beide gehen durch
`t()`, deutsche Fassung in `src/i18n.de.ts`, der Test prüft das) und Rückfrage (Englisch, geht so an die
KI). Ein Zeichen in `ICON` (`LookCard.tsx`) ist freiwillig; sonst ein allgemeines.

**Eine Regel**: ein `Rule` in einer Datei unter `rules/` (Id, Schicht, `about` als ein Satz, `patch`
und/oder `file`), eine Zeile in `rules/index.ts`, die deutsche Fassung von `about` (erscheint unter
„Was wird geprüft?“ unten in der Karte). `patch` läuft einmal je Diff (für alles ohne eigenen Diff: gelöschter Ordner, Moduswechsel),
`file` je lesbarer Datei (nicht gelöscht, binär oder erzeugt). Regeln melden nur über `emit`; sie lesen
den Kontext, nie das Backend.

**Abschalten**: `flagsOf(input, { off: new Set(["language"]) })` schaltet Regeln über ihre Id ab. Noch
ohne Oberfläche; Grundlage für eine Einstellung.

## Vorbereitet, noch nicht gebaut (ROADMAP „Später“)

- **Eigene Regeln** in den Einstellungen: Muster, Dateiart, Gewicht, Grund. Sie haben dieselbe Form wie
  die Muster eines Sprachpakets (`LinePattern`), laufen als eigene `Rule` mit Id `user:…` und melden die
  Art `custom` mit eigenen Worten (`Flag.text`, unübersetzt). Der Test „A rule from outside the
  registry“ zeigt den Weg; `flagsOf` nimmt die Regeln als dritten Parameter.
- **Was die KI selbst meldet**: Nennt sie im Schlussbericht, was sie gelöscht, abgeschaltet oder an
  Zahlen geändert hat (Startregel), wird das eine weitere Quelle: eine Regel, die den Bericht der Runde
  statt des Diffs liest und mit dem Zeichen der Session meldet.
- **Weitere Sprachen**: Python, Go, Shell als Pakete.

## Lärm prüfen

Jede neue Regel am echten Verlauf prüfen, nicht nur an Testfällen: `flagsOf` auf `git diff <von>..<bis>`
eines eigenen Projekts laufen lassen und jeden Treffer ansehen (Vorgehen und Beispiel in
`docs/NOTIZEN.md`, Eintrag „Schau dir das an“). Was in der Praxis meist harmlos ist, gehört in `skip`
oder fliegt raus; lieber ein Hinweis weniger als ein Kasten, den man wegklickt.
