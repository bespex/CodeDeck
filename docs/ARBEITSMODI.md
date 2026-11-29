# Arbeitsmodi mit zwei KIs: Bedienkonzept

Status: **freigegeben** (Nutzer, 2026-11-28); Umsetzung als Etappe U12 in `ROADMAP.md`. Grundlage: Architektur in `docs/KI-ANBINDUNG.md`,
Werkzeug je Projekt in `docs/SITZUNGEN-PRUEFUNG.md` (K6), Startregeln in `docs/KONZEPT.md` 4.5,
Gestaltungsregeln in 4.7.

## 1. Die Idee in einem Absatz

Ein Arbeitsmodus ist eine **Voreinstellung, kein Regelwerk**. Er sagt CodeDeck, mit welchen Rollen du in
einem Projekt meist arbeitest (z. B. Planer, Coder und Prüfer) und welches Konto, auf Wunsch mit welchem
Modell, welche Rolle spielt.
CodeDeck macht daraus drei Erleichterungen: KI-Sessions **in einer Rolle starten**, Arbeit an die andere
Rolle **weitergeben** und im richtigen Moment den passenden nächsten Schritt **vorschlagen**. Du kannst
jederzeit anders arbeiten: jede KI mit jedem Konto starten, ohne Rolle, in beliebiger Reihenfolge.

**Leitsätze**

1. **Freiheit vor Ablauf.** CodeDeck leitet und schlägt vor, es erzwingt keine Reihenfolge und sperrt nichts.
2. **Sichtbar, aber nicht komplizierter.** Welcher Modus gilt und welche KI in welcher Rolle arbeitet, ist
   auf einen Blick zu sehen, an zwei Stellen und mit je einem Wort (Abschnitt 5). Kein neuer Reiter, keine
   neue Spalte, keine neue Farbe.
3. **„Allein“ ist der Standard und sieht aus wie heute.**
4. **Rollen, nicht Werkzeuge.** Eine Rolle ist ein Konto, auf Wunsch mit Modell; das Werkzeug kommt mit dem
   Konto. Opus und Sonnet im selben Claude-Konto sind genauso möglich wie Claude und Codex.
5. **Projektdateien fasst CodeDeck nur auf deinen ausdrücklichen Wunsch an.**
6. **Jede Aktion nennt ihr Ziel.** Im Modus wählt man beim Weitergeben nie eine KI aus: „Umsetzen lassen“ geht
   an den Coder, „Prüfen lassen“ an den Prüfer. Deshalb trägt ein Modus bis zu drei Rollen, ohne die
   Bedienung schwerer zu machen.

## 2. Was CodeDeck überhaupt tun kann

CodeDeck steuert keine KI. Es kann nur beeinflussen, **was sie liest** und **wie sie startet**, und es sieht
über Hooks und Logs, **was geschieht**.

| Hebel | Wirkung | Verlässlich | Nutzen im Modus |
|---|---|---|---|
| Startparameter (nur bei KI-Sessions, die CodeDeck startet): Konto, Modell, nur lesend, erster Prompt | erzwingt, als einziger Hebel | ja | Prüfer startet nur lesend; Planer mit Opus, Coder mit Sonnet |
| Startregeln über den Hook „Session beginnt“ (gibt es schon) | Rollenauftrag im Kontext | meist; eine Bitte, keine Garantie | „Du bist Prüfer, ändere nichts“ |
| Anhänge zum nächsten Prompt (gibt es schon) | Inhalt der Übergabe, wörtlich sichtbar | ja | Diff, Bericht, Plan-Schritt, Befunde |
| Projektanweisungen (`CLAUDE.md`, `AGENTS.md`) | dauerhaft, für alle KI-Sessions gleich | ja | nur gemeinsame Regeln, keine Rollen |
| Beobachten (Hooks, Logs) | weiß, wann eine Runde fertig ist, wer was schrieb | ja | Vorschläge zur richtigen Zeit |

Daraus folgt: Verlässlich sind Startparameter und Übergabe. Der Rollenauftrag ist eine gute Bitte. Das
Konzept baut deshalb auf Starten und Weitergeben, nicht auf Kontrolle.

## 3. Drei Bausteine, und der Modus als Bündel

1. **Rollen als Startvorlagen.** „KI-Session starten als Prüfer“ heißt: das Konto der Rolle, ihr Modell (falls
   gewählt), ihre Startweise (z. B. nur lesend) und ihr Rollenauftrag in den Startregeln. Eine Startvorlage ist ein
   Menüeintrag am `+`, sonst nichts.
2. **Weitergeben.** Das Ergebnis einer Runde (Änderungen, Bericht, offene Funde, Plan-Schritt) wird mit einem
   Klick der nächste Prompt einer KI-Session der anderen Rolle. Du siehst ihn vorher im Reiter Nächster
   Prompt und änderst, was du willst. Der Rückweg (Befunde an den Coder) ist dasselbe in Gegenrichtung.
3. **Vorschläge.** An der Karte einer fertigen Runde steht die passende nächste Aktion („Prüfen lassen“), an
   der Karte eines knappen Kontos „Ablösen“. Ein Vorschlag ist ein Knopf, kein Zwang; wer ihn nicht nimmt,
   merkt nichts davon.

Ein **Modus** ist ein benanntes Bündel aus zwei oder drei Startvorlagen und den Vorschlägen, die dazu passen. Weil
er nichts erzwingt, ist auch ein Wechsel leicht (Abschnitt 6.3).

Bausteine 1 und 2 helfen auch ohne Modus: „Prüfen lassen“ mit freier Wahl des Kontos ist auch im Modus
„Allein“ nützlich. Deshalb werden sie zuerst gebaut (Abschnitt 9).

## 4. Die Modi

| Modus | Rollen | Vorschläge |
|---|---|---|
| **Allein** | – | wie heute |
| **Coder und Prüfer** | Coder (schreibt), Prüfer (startet nur lesend) | Runde des Coders fertig → „Prüfen lassen“; Prüfer fertig → „Befunde an den Coder“ |
| **Staffel** | Hauptkonto, Ablösung (beide schreiben, nacheinander) | Hauptkonto knapp oder wartet auf Reset → „Ablösen“; nach dem Reset → „Zurückgeben“ |
| **Planer und Umsetzer** | Planer (Plan, Dokumente), Umsetzer (Code) | am Plan-Schritt „Umsetzen lassen“; Etappe abgehakt → „Etappe abnehmen“ |
| **Planer, Coder, Prüfer** | alle drei | der klassische Kreis: Plan-Schritt → „Umsetzen lassen“ → Runde fertig → „Prüfen lassen“ → „Befunde an den Coder“ → Etappe abgehakt → „Etappe abnehmen“ |

Intern sind die Modi mit Rollen ein Satz aus drei Plätzen (Planer, Coder bzw. Umsetzer, Prüfer), von denen
einer oder zwei leer bleiben; Staffel ist ein eigener Fall (zwei Plätze derselben Art). Der Bau bleibt
dadurch klein, angeboten werden trotzdem die benannten Modi.

**Coder und Prüfer im Einzelnen** (zuerst bauen)

- Der Rollenauftrag des Prüfers bittet: nichts ändern, die gegebenen Änderungen gegen Aufgabe und Plan prüfen,
  Befunde nach Gewicht ordnen, je Befund Datei, Zeile und Satz nennen.
- „Prüfen lassen“ gibt mit: die Änderungen der Runde (als Git-Befehl, wie heute), den Bericht des Coders, den
  Plan-Schritt, offene Funde aus „Schau dir das an“, deine Zeilenkommentare.
- Die Antwort des Prüfers ist sein Bericht. CodeDeck übernimmt Befunde mit Datei und Zeile als
  Zeilenkommentare in den Diff der Runde (mit dem Zeichen des Prüfers); was keine Zeile nennt, bleibt ein
  Befund am Bericht. Zuerst wird der Bericht gelesen; eine Prüfdatei mit festem Format kommt nur, wenn
  das unzuverlässig ist (Entscheidung 3).
- „Befunde an den Coder“ hängt sie an den nächsten Prompt der Coder-Session. Du schreibst dort wie gewohnt.

## 5. Sichtbarkeit ohne Mehraufwand

Genau zwei Stellen zeigen den Modus, und nur wenn er nicht „Allein“ ist:

```
┌ Sessionspalte ───────────────────────────────┐
│ Planer Opus · Coder Sonnet · Prüfer Codex +▾ │   ← ersetzt „Work ▾“: Modus in einer Zeile
├──────────────────────────────────────────────┤
│ [B] Coder · Per-client rate limit   ● fertig │   ← Rolle als leises Wort vor dem Titel,
│     …                     [Prüfen lassen]    │     Werkzeug als Zeichen am Schild
│ [E] Prüfer · Review Runde 7       ● arbeitet │
└──────────────────────────────────────────────┘
```

- **Kopf der Sessionspalte:** eine Zeile mit den Rollen; hinter jeder steht, was sie unterscheidet: das
  Modell, wenn die Rollen dasselbe Werkzeug nutzen, sonst das Werkzeug. In schmaler Spalte nur die
  Rollennamen, der Rest im Tooltip. Ein Klick öffnet den Dialog des Modus. Der Pfeil am `+` bietet je Rolle
  „als …“ und „ohne Rolle …“ (jedes Konto).
- **Karte einer KI-Session:** die Rolle als ein leises Wort vor dem Titel; das Werkzeug als kleines Zeichen
  am Schild, nur wenn im Projekt KI-Sessions verschiedener Werkzeuge stehen. Eine KI-Session ohne Rolle
  sieht aus wie heute.

Alles Weitere erscheint nur, wenn es etwas zu sagen gibt: der Vorschlag als Knopf auf der Karte, „geprüft“
oder „ungeprüft“ im Kopf einer Runde in Änderungen, die Rolle im Tooltip einer Runde. Rollen und Werkzeuge
bekommen **keine** Farbe (4.7: Indigo bleibt „die KI“, Orange „dein Handeln“).

## 6. Einstellen

### 6.1 Je Projekt, mit wenigen Parametern

**Projektmenü → „Arbeitsmodus …“** (auch für eine ganze Gruppe). Gespeichert in `projects.json`, wie Konto und
Tagesliste. Neue Projekte starten mit „Allein“.

```
Arbeitsmodus für orbit-api
  ○ Allein   ● Coder und Prüfer   ○ Staffel   ○ Planer und Umsetzer

  Coder    [⬡ Work · Claude    ▾]  [wie im Konto ▾]
  Prüfer   [⬡ Privat · Codex   ▾]  [wie im Konto ▾]   ✓ startet nur lesend

  ▸ Mehr: Rollenaufträge ansehen und ändern · Prüfumfang · Schwelle der Staffel
                                              [Abbrechen] [Übernehmen]
```

Jeder Parameter hat einen Standard, mit dem der Modus ohne Zutun läuft; sichtbar sind nur Konto und Modell
der Rollen, alles andere liegt unter „Mehr“. Gespeichert werden nur Abweichungen.

**Modell je Rolle.** Die zweite Auswahl an jeder Rolle steht auf „wie im Konto“ (das, was das Werkzeug
ohnehin nimmt). Die Liste liefert der Adapter (`Harness::models`): bei Claude die Kurznamen Opus, Sonnet,
Haiku, die immer auf das aktuelle Modell zeigen; bei Codex, was die CLI für das Abo anbietet (Probe).
Gestartet wird mit dem Startparameter des Werkzeugs (Claude `--model`, Codex `-m`). Das Modell einer
KI-Session steht wie heute im Tooltip ihrer Karte.

| Modus | Parameter unter „Mehr“ | Standard |
|---|---|---|
| alle | Rollenauftrag je Rolle (als vorbereiteter Prompt in `.scratch/prompts/`) | mitgelieferter Text |
| Coder und Prüfer | Prüfumfang: die Runde / alles nicht Committete | die Runde |
| Staffel | Ablösen vorschlagen ab | 90 % oder Reset |
| Staffel | Ablösung innerhalb eines Kontos mit anderem Modell (z. B. Opus → Sonnet) | – (Konto und Modell der Ablösung bestimmen das) |
| Planer und Umsetzer | Abnahme je Etappe / je Schritt | je Etappe |

Bewusst **kein** Parameter „automatisch prüfen“ im ersten Wurf (Freiheit vor Ablauf); er kann später als
Option kommen, wenn er sich im Alltag wünschenswert zeigt.

### 6.2 Werkzeuge und Konten

- **Erkennen ist automatisch**, für jedes Werkzeug mit Adapter: ob es installiert ist und welche Konten es hat
  (heute Claude: `~/.claude`, `$CLAUDE_CONFIG_DIR`, `~/.claude-*`). Ein Werkzeug ohne Adapter erkennt
  CodeDeck nicht.
- **Einstellungen → „KI-Werkzeuge“** zeigt je Werkzeug: installiert, Konten, verbunden, was es kann. Dort wird
  verbunden und benannt, nicht ausgewählt.
- **Ausgewählt wird ein Konto, nie ein Werkzeug.** Im Dialog je Rolle; die Liste ist nach Werkzeug gruppiert
  und sagt je Konto, ob es zur Rolle passt (nicht verbunden: ausgegraut mit „verbinden“; kann nicht nur
  lesend starten: wählbar, mit Hinweis).
- **Vorschlag für die zweite Rolle:** ein Konto eines anderen Werkzeugs, sonst ein anderes Konto desselben,
  sonst dasselbe Konto.
- **Gemeinsame Projektanweisungen:** Liest das zweite Werkzeug eine andere Datei (Codex, opencode:
  `AGENTS.md`) und fehlt sie, bietet der Dialog an, sie als kurzen Verweis auf `CLAUDE.md` anzulegen. Nur
  mit Haken, die einzige Datei, die ein Modus anlegt.

### 6.3 Modus wechseln

Weil der Modus nichts erzwingt, ist ein Wechsel klein: neue Rollen und Konten wählen, fertig. Zu klären ist
nur, was der alte Modus offen ließ; der Dialog fragt das, falls es etwas gibt (Standard: behalten):

- **KI-Sessions mit einer Rolle** laufen weiter und behalten ihre Rolle bis zu ihrem Ende; ihre Startregeln
  lassen sich nachträglich nicht ändern.
- **Offene Befunde** des Prüfers werden normale Zeilenkommentare.
- **Dateien** (ein angelegter Verweis, Rollenaufträge in `.scratch/prompts/`) bleiben liegen.

## 7. Wie CodeDeck die Rolle einer KI-Session kennt

- **Von CodeDeck gestartet:** Die Rolle wird beim Start mitgegeben (`CODEDECK_ROLE`, wie heute
  `CODEDECK_SESSION`). `codedeck hook` liest sie beim Ereignis „Session beginnt“ und gibt den passenden
  Rollenauftrag mit den Startregeln aus.
- **Von Hand gestartet:** keine Rolle, außer das Konto gehört eindeutig zu einer Rolle. Die Karte bietet
  leise „Rolle geben“ an; nötig ist das nicht.
- Eine fortgesetzte KI-Session behält ihre Rolle (je Projekt gespeichert, wie Farbe und Kurzname).

## 8. Technische Voraussetzungen

| | Claude Code | Codex CLI | opencode |
|---|---|---|---|
| Ereignisse je Schritt | Hooks (heute) | Hooks nach demselben Muster: SessionStart, UserPromptSubmit, PreToolUse (auch `apply_patch`), PermissionRequest, Stop u. a.; Text von SessionStart geht in den Kontext (laut offizieller Doku, Stand 2026-11) | Plugins (JS/TS) bzw. Server mit Ereignisstrom |
| Startregeln je Rolle | ja | ja, über SessionStart | über ein Plugin, prüfen |
| Snapshot vor dem Schreiben | ja | über PreToolUse, prüfen | über Plugin-Ereignis, prüfen |
| Nur lesend starten | Planmodus | Sandbox „read-only“ | Agent ohne Schreibrechte, prüfen |
| Verbrauch | ja | prüfen | je Anbieter, meist nicht |
| Hinweis | – | Hooks muss man in Codex einmal als vertrauenswürdig bestätigen | kostenlose Modelle über „Zen“ ohne Konto, die Auswahl wechselt |

Angaben zu Codex und opencode aus deren Doku, **nicht selbst geprüft**; das klärt je eine Probe vor dem Adapter.

## 9. Vorgehen

1. **Weitergeben und Startvorlage, ohne Modus, mit Claude allein.** „Prüfen lassen“ an der Karte einer fertigen
   Runde (Konto frei wählbar, nur lesend, Rollenauftrag), neue Anhangsart „Bericht“, Befunde mit Datei und
   Zeile als Zeilenkommentare, „Befunde an …“ zurück. Prüfbar mit zwei Claude-Konten oder einem Konto
   zweimal; nützlich auch ohne Modus.
2. **Codex-Adapter.** Probe (Hooks, Konten, Verbrauch, nur lesend), dann Adapter. Danach geht Schritt 1 mit
   Codex als Prüfer.
3. **Modus „Coder und Prüfer“** als dünne Schicht: Dialog mit Konto und Modell je Rolle, Rollenzeile im Kopf,
   Rolle an der Karte, `+` mit Rollen, Vorschlag „Prüfen lassen“ als Standardaktion.
4. **Staffel**, auch innerhalb eines Kontos mit anderem Modell (Opus → Sonnet); mit Claude allein möglich.
5. **opencode-Adapter** (Plugin-Weg; prüft, ob die Schnittstelle auch ohne Hooks trägt).
6. **Planer und Umsetzer** und **Planer, Coder, Prüfer** (der Planer-Platz kommt zu den vorhandenen Rollen).

Prüfung nach Schritt 3: In einem Projekt im Modus Coder und Prüfer eine Runde mit zwei Klicks prüfen lassen,
die Befunde stehen im Diff und gehen mit einem Klick zurück; eine KI-Session ohne Rolle lässt sich jederzeit
starten; im Modus Allein ist kein Unterschied zu heute zu sehen.

## 10. Entscheidungen (Nutzer, 2026-11-28)

1. Die Modi Coder und Prüfer, Staffel, Planer und Umsetzer sowie Planer, Coder, Prüfer (als klassischer
   Kreis nachgetragen); „Allein“ ist Standard. Bis zu drei Rollen je Modus, weil jede Aktion ihr Ziel nennt.
2. Der Rollenauftrag kommt nur über die Startregeln; Projektdateien bleiben unberührt (außer dem Verweis
   `AGENTS.md` auf Wunsch).
3. Befunde werden zuerst aus dem Bericht des Prüfers gelesen; eine Prüfdatei mit festem Format nur, wenn
   das unzuverlässig ist.
4. Vorgehen wie in Abschnitt 9; als zweite KI zuerst Codex, opencode danach zum kostenlosen Testen.
5. Kein „automatisch prüfen“ im ersten Wurf.
6. Je Rolle lässt sich neben dem Konto ein Modell wählen (Standard: wie im Konto).
