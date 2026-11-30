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
4. **Rollen, nicht Werkzeuge.** Eine Rolle ist ein Konto; das Werkzeug kommt mit dem Konto. Das Modell wählt
   man in der Session selbst, CodeDeck zeigt es an jeder Karte (Entscheidung 15).
5. **Projektdateien fasst CodeDeck nur auf deinen ausdrücklichen Wunsch an.**
6. **Jede Aktion nennt ihr Ziel.** Im Modus wählt man beim Weitergeben nie eine KI aus: „Umsetzen lassen“ geht
   an den Coder, „Prüfen lassen“ an den Prüfer. Deshalb trägt ein Modus bis zu drei Rollen, ohne die
   Bedienung schwerer zu machen.

## 2. Was CodeDeck überhaupt tun kann

CodeDeck steuert keine KI. Es kann nur beeinflussen, **was sie liest** und **wie sie startet**, und es sieht
über Hooks und Logs, **was geschieht**.

| Hebel | Wirkung | Verlässlich | Nutzen im Modus |
|---|---|---|---|
| Startparameter (nur bei KI-Sessions, die CodeDeck startet): Konto, nur lesend, erster Prompt | erzwingt, als einziger Hebel | ja | Prüfer startet nur lesend |
| Startregeln über den Hook „Session beginnt“ (gibt es schon) | Rollenauftrag im Kontext | meist; eine Bitte, keine Garantie | „Du bist Prüfer, ändere nichts“ |
| Anhänge zum nächsten Prompt (gibt es schon) | Inhalt der Übergabe, wörtlich sichtbar | ja | Diff, Bericht, Plan-Schritt, Befunde |
| Projektanweisungen (`CLAUDE.md`, `AGENTS.md`) | dauerhaft, für alle KI-Sessions gleich | ja | nur gemeinsame Regeln, keine Rollen |
| Beobachten (Hooks, Logs) | weiß, wann eine Runde fertig ist, wer was schrieb | ja | Vorschläge zur richtigen Zeit |

Daraus folgt: Verlässlich sind Startparameter und Übergabe. Der Rollenauftrag ist eine gute Bitte. Das
Konzept baut deshalb auf Starten und Weitergeben, nicht auf Kontrolle.

## 3. Ein Mechanismus: die Übergabe

Überarbeitet 2026-11-29 nach dem Bau von „Prüfen lassen“ (U12.1) und dem Prüfgespräch, **freigegeben** (Nutzer,
2026-11-29): Prüfen, Plan prüfen, Umsetzen, Abnehmen und Ablösen sind dieselbe Bewegung. Arbeit geht mit einem
Auftrag von A nach B, das Ergebnis kommt zurück. Gebaut wird sie einmal, nicht je Rolle.

**Eine Übergabe** hat:

- **Von:** eine KI-Session (ihre letzte Runde, ihr Gespräch), die Änderungen eines Repositorys (nicht committet,
  nicht gepusht) oder Dateien und Ordner, wie sie sind (ein Konzept, eine Spezifikation).
- **An:** eine Rolle und eine KI-Session: eine neue in einem Konto deiner Wahl, oder eine, die schon
  läuft (der Prüfer von gestern, der Planer der Funktion, der Coder, dessen Arbeit es war).
- **Auftrag:** in deinen Worten, aus einer Vorlage der Rolle vorbelegt, mit einer Lücke `[…]` für das, was nur du
  weißt (wofür es da ist, worauf es diesmal ankommt). Vorher startet nichts.
- **Was mitgeht:** je nach Rolle Änderungen (als Git-Befehle), Prompts und Schlussworte der beteiligten Sessions
  (wörtlich, als Hinweis), eine Spezifikation, ein Bericht, gewählte Befunde.
- **Ergebnis:** die Antwort von B als Bericht, bearbeitbar; gelesen daraus Urteil und Befunde (Gewicht, Stelle
  freiwillig); daraus eine Anweisung an die nächste Session, vorbelegt und bearbeitbar.

| Übergabe | Rolle von B | schreibt B? | geht mit | Vorlage fragt |
|---|---|---|---|---|
| Prüfen | Prüfer | nein | Änderungen, Prompts, Schlussworte | Wofür ist es da? Worauf achten? |
| Plan prüfen | Umsetzer | nein, „setze noch nichts um“ | Spezifikation | Was ist unklar, widersprüchlich, nicht umsetzbar? |
| Umsetzen | Umsetzer | ja | freigegebene Spezifikation | „Plane die Umsetzung selbst; sag am Ende je Kriterium, wie es erfüllt ist“ |
| Abnehmen | Planer | nein | Spezifikation, Änderungen | Ist jedes Abnahmekriterium erfüllt? |
| Ablösen | Ablösung | ja | Prompts, Schlussworte, nicht Committetes, Plan | Wo stand die Arbeit, was ist der nächste Schritt? |
| Zurückgeben | die vorige Session | ja | gewählte Befunde, Anweisung | wie das Ergebnis es vorschlägt |
| Funktion planen | Planer | nein | deine grobe Beschreibung, das Projekt | Ziel, Verhalten, Grenzfälle, was nicht, Abnahmekriterien; kein Wie |

**Rollen** sind ein Wort und ein Auftrag hinter den Startregeln (`rules.rs`), sonst nichts: Prüfer, Planer,
Umsetzer, Ablösung. Wer nur liest, startet so, dass das Werkzeug es erzwingt (Claude ohne die schreibenden Werkzeuge, `--disallowedTools`; nicht der Planmodus, dort wartet Claude auf die Freigabe eines Plans, Codex
`-s read-only`). Eine Session behält ihre Rolle, wenn sie fortgesetzt wird.

**Dateien statt Verborgenem.** Jede Übergabe ist eine Datei in `.scratch/handovers/<Zeit>-<Name>.md` (Auftrag,
was mitgeht), ihr Ergebnis daneben (`…-result.md`), eine Spezifikation in `.scratch/specs/` (auf Wunsch in
`docs/`). Wer was an wen gab, steht in den Dateien und je Projekt im Backend, nicht nur im Browser-Speicher.

**CodeDeck tippt nie in eine Session.** Eine neue Session bekommt den Auftrag **als Text** als ersten Prompt (die
Shell liest ihn beim Start aus einer Datei, weil ein tmux-Befehl nur etwa 16 KB fasst); eine laufende bekommt ihn **als ganzen Text** über die Zwischenablage, unter einer Zeile, die die Datei
nennt (daran erkennt CodeDeck das Einfügen; die Datei bleibt als Protokoll), und sie öffnet sich dort, wo sie erreichbar ist: in der
Desktop-App, sonst im Terminal (Entscheidung 13). Die Übergabe sagt jedes Mal, welcher Weg es ist und wo einzufügen
ist.

## 4. Freie Arbeit und das Sessionpaar

Überarbeitet 2026-11-29 (Nutzer: „ein Sessionpaar, das wir fest verknüpfen, auch optisch“); ersetzt die Modi als
Vorbelegung je Projekt (frühere U12.7). Ein Modus gehört nicht zum Projekt, sondern zu einer Aufgabe: zu einem
**Paar** aus zwei Sessions, die zusammenarbeiten. In einem Projekt kann ein Feature mit Planer laufen und daneben
ein Bugfix frei.

**Freie Arbeit** (Standard): Jede Session startet neutral, wie heute. Einzelne Übergaben (eine Prüfung aus
Änderungen oder der Dateiliste) gehen weiterhin ohne Paar.

**Ein Paar entsteht später**, an der Karte einer Session: „Partner …“ wählt den Modus, die Rolle der vorhandenen
Session (bei Planen und Umsetzen: ist sie Planer oder Umsetzer?), das Konto des Partners, oder eine
vorhandene Session als Partner. Der Partner startet **sofort**; nur bei der Staffel startet er **nach einer
Regel** (siehe unten).

| Modus | Paar | was im Paar-Kopf als nächster Schritt steht |
|---|---|---|
| **Prüfen** | Coder, Prüfer (nur lesend) | Runde fertig → „Prüfen lassen“; Prüfung fertig → „Zurückgeben“; korrigiert → „Erneut prüfen lassen“ |
| **Planen und Umsetzen** | Planer (nur lesend, nimmt auch ab), Umsetzer | „Plan prüfen lassen“ → „Einwände an den Planer“ → „Umsetzen lassen“ → „Abnehmen lassen“ → „Zurückgeben“ |
| **Staffel** | zwei Konten, beide schreiben, **immer genau eine am Zug** | am Zug knapp → Partner übernimmt (Regel); nach dem Reset → „Zurück übernehmen“ |

**Im Paar nennt jede Aktion ihr Ziel**: Übergaben gehen an den Partner, die Auswahl „Wer übernimmt“ entfällt. Der
Dialog behält Auftrag mit `[…]`, Vorlage und Ergebnis, wie in Abschnitt 3.

**Später ein Trio** (Planer, Umsetzer, Prüfer): dieselben Regeln, ein Block mit drei Plätzen. Erst, wenn das Paar
sich im Alltag bewährt hat.

### 4.1 Die Staffel als Paar

Die abgelöste Session bleibt im Paar: Nach dem Reset kann sie wieder übernehmen. Damit nie zwei Sessions zugleich
im selben Arbeitsbaum schreiben, ist immer genau eine **am Zug**; die andere steht als „pausiert“ im Paar.

- **Regel zum Übernehmen** (je Paar zuschaltbar): Hat die Session am Zug ein Limit von 90 % erreicht **und** ist
  ihre Runde zu Ende (oder wartet sie auf den Reset), startet bzw. weckt CodeDeck den Partner mit der Übergabe
  (Prompts, Schlussworte, nicht Committetes). Mitten in einer Runde nie.
- **Zurück übernehmen**: Ist das Konto der pausierten Session wieder frei, schlägt der Paar-Kopf es vor (keine Regel
  im ersten Wurf); die Übergabe geht an die laufende pausierte Session (Zwischenablage, Terminal).
- Ohne Regel bleibt es beim Vorschlag „Ablösen“ wie heute (gebaut in U12.4).

### 4.2 Kontextgröße und Erneuern

Ein Partner läuft oft viele Runden mit und sammelt Kontext; er wird teurer, unschärfer und betriebsblind.

- **Sichtbar** an jeder Karte (nicht nur im Paar): wie voll ihr Kontext ist, als kleiner Balken mit Prozent;
  Quelle je Werkzeug aus dem Gesprächsprotokoll (Codex: `token_count` mit Kontextfenster; Claude: Verbrauch der
  letzten Antwort; vor dem Bau prüfen, gemeinsam mit U11.5).
- **Erneuern** im Paar-Kopf: eine neue Session in derselben Rolle und demselben Konto übernimmt den Platz, mit den
  Dateien des Paars (letzte Spezifikation, letzter Bericht) als Übergabe; die alte endet. Vorgeschlagen ab etwa
  70 % Kontext, nie automatisch.

### 4.3 Lebensdauer und gebrochene Paare

Das Paar ist im Backend gespeichert, nicht an Prozessen; es übersteht Neustarts von CodeDeck und von Sessions.
Was nicht mehr stimmt, zeigt der Paar-Kopf mit einem Vorschlag zur Reparatur:

| gebrochen | Anzeige | Vorschlag |
|---|---|---|
| Partner beendet (Prozess weg) | „Partner beendet“ | „Fortsetzen“ (dasselbe Gespräch) oder „Erneuern“ |
| Partner nicht mehr bekannt (Log weg, anderer Rechner) | „Partner fehlt“ | „Neuen Partner starten“ mit den Dateien des Paars |
| Übergabe hängt (lange „wartet auf Einfügen“) | „Auftrag nicht eingefügt“ | „Erneut kopieren“ oder „Verwerfen“ |
| Konto des Partners nicht verbunden oder gesperrt | „Konto nicht bereit“ | „Verbinden“ bzw. „anderes Konto“ |

Ein Paar endet, wenn der Nutzer es auflöst; nach einem Commit mit erledigtem Prüf- oder Abnahmestand schlägt der
Paar-Kopf das vor.

## 5. Sichtbarkeit ohne Mehraufwand

- **Karte einer KI-Session:** die Rolle als leises Wort vor dem Titel; im Paar steht der nächste Schritt im
  Paar-Kopf, ohne Paar **ein** Knopf für die nächste Übergabe (Text = Vorschlag); **eine** Zeile Stand, nur wenn es einen gibt: „wird geprüft“,
  „geprüft · 1 muss“, „seit der Prüfung geändert“, „Plan freigegeben“, „2 von 5 Kriterien offen“, „abgelöst durch
  B“. Eine Session ohne Übergabe sieht aus wie heute.
- **Werkbank, Zone „Übergaben“:** die Kette je Thema: was an wen ging, was zurückkam, was offen ist, die Dateien
  dazu. Erledigtes klappt zu. Hier sieht man auch Übergaben von gestern und von einem anderen Rechner.
- **Paar in der Sessionspalte:** ein Block mit einer Kopfzeile (Modus, Zustand, Kontext, der **eine** nächste
  Schritt) und der Hauptkarte; der Partner als kompakte Zeile darunter, die zur ganzen Karte wird, wenn er wartet,
  fertig oder gebrochen ist. Ein Paar ohne Neues lässt sich zuklappen. Keine Zeile im Kopf der Sessionspalte.
- **Vor dem Commit:** im Kopf der Runde bzw. des Repositorys unter Änderungen „geprüft“, „abgenommen“ oder
  „ungeprüft“, wenn es eine Übergabe dazu gab.

**Was eine Session gerade tut, auch in den ersten Sekunden** (Nutzer, 2026-11-29: „Ist denn immer klar, was eine
Session gerade tut? Insbesondere zu Beginn?“). Eine Session, die durch eine Übergabe entsteht oder eine bekommt, sagt
es jederzeit in Worten:

- **Titel von CodeDeck** beim Start, aus der Übergabe („Prüfung: Config defaults“, „Plan: Export als CSV“); änderbar
  wie jeder Titel. Der Titel des Werkzeugs (aus dem ersten Prompt, bei allen Prüfern gleich) tritt dahinter zurück.
- **Startkarte mit Rolle und Gegenstand:** „Prüfer für ‚Config defaults‘ wird gestartet · Codex Privat“ statt nur
  „Wird gestartet…“; die Rolle steht gleich an der Karte, nicht erst nach der ersten Meldung.
- **Zeile „Auftrag“ statt Prompt:** Gegenstand und Zweck („prüft Runde 7 von Claude Work · Wofür: …“); der Prompt
  „Prüfe, wie in Datei … verlangt“ tritt zurück; ein Klick öffnet die Datei der Übergabe.
- **Zustände einer Übergabe:** gegeben → *wartet auf Einfügen* (nur bei einer laufenden Session: Auftrag in der
  Zwischenablage, Knopf zum erneuten Kopieren) → *arbeitet am Auftrag* (erkannt am Dateinamen der Übergabe in ihrem
  Prompt) → *Ergebnis da* → *übergeben an …* oder *verworfen*.
- **An der Karte des Gebenden** der Stand seiner Übergabe („wird geprüft“, „geprüft · 1 muss“, „seit der Prüfung
  geändert“), an der Karte des Nehmenden der Stand seines Ergebnisses („Ergebnis offen“, „übergeben an Claude Work“).

Eine Session ohne Übergabe sieht aus wie heute.

Rollen bekommen **keine** Farbe (4.7: Indigo bleibt „die KI“, Orange „dein Handeln“).

## 6. Einstellen

### 6.1 Beim Zuschalten eines Partners

Kein Einstellungsdialog je Projekt: Modus, Rolle und Konto des Partners wählt man an der Karte, wenn das
Paar entsteht („Partner …“); ein Modell wählt man nicht (Entscheidung 15). Der Dialog merkt sich je Projekt,
was zuletzt gewählt war. Bei der Staffel kommt die Regel „übernehmen ab 90 % nach dem Rundenende“ als Haken dazu.

Bewusst **kein** automatisches Übergeben außerhalb der Staffel: jede Prüfung, jede Abnahme beginnt mit dir.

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
- **Gemeinsame Projektanweisungen** (Nutzer, 2026-11-30): eine Datei für alle Werkzeuge, `AGENTS.md`;
  Codex und opencode lesen sie direkt, Claude über eine `CLAUDE.md`, die nur `@AGENTS.md` importiert (darunter
  höchstens, was nur Claude betrifft; Weg aus der Dokumentation von Claude Code, kein Symlink). Hat ein Projekt
  nur `CLAUDE.md` und kommt ein zweites Werkzeug dazu, bietet der Dialog diese Aufteilung an (umbenennen, Import
  anlegen). Nur mit Haken, die einzigen Dateien, die ein Modus anfasst. So hält es auch CodeDeck selbst.

### 6.3 Kein Moduswechsel

Einen Moduswechsel gibt es nicht (Entscheidung 16): Der Modus gehört zum Paar, ein anderer Modus ist ein neues
Paar. Das alte Paar wird aufgelöst; seine Sessions laufen weiter und behalten ihre Rolle bis zu ihrem Ende,
offene Übergaben bleiben in der Zone „Übergaben“, Dateien bleiben liegen.

## 7. Wie CodeDeck die Rolle einer KI-Session kennt

- **Von CodeDeck gestartet:** Die Rolle steht an der tmux-Session (`@codedeck-role`) und im Fenster unter der
  Start-ID; meldet sich die Session, übernimmt sie die Rolle, auch wenn das Werkzeug eine eigene ID wählt
  (`Identity.role`). Mit den Startregeln geht der Rollenauftrag (gebaut in U12.1).
- **Von Hand gestartet:** keine Rolle, außer das Konto gehört eindeutig zu einer Rolle. Die Karte bietet
  leise „Rolle geben“ an; nötig ist das nicht.
- Eine fortgesetzte KI-Session behält ihre Rolle (je Projekt gespeichert, wie Farbe und Kurzname).

## 8. Technische Voraussetzungen

| | Claude Code | Codex CLI | opencode |
|---|---|---|---|
| Ereignisse je Schritt | Hooks (heute) | Hooks nach demselben Muster: SessionStart, UserPromptSubmit, PreToolUse (auch `apply_patch`), PermissionRequest, Stop u. a.; Text von SessionStart geht in den Kontext (laut offizieller Doku, Stand 2026-11) | Plugins (JS/TS) bzw. Server mit Ereignisstrom |
| Startregeln je Rolle | ja | ja, über SessionStart | über ein Plugin, prüfen |
| Snapshot vor dem Schreiben | ja | über PreToolUse, prüfen | über Plugin-Ereignis, prüfen |
| Nur lesend starten | ohne schreibende Werkzeuge (`--disallowedTools Edit,Write,MultiEdit,NotebookEdit`) | Sandbox „read-only“ | Agent ohne Schreibrechte, prüfen |
| Verbrauch | ja | prüfen | je Anbieter, meist nicht |
| Hinweis | – | Hooks muss man in Codex einmal als vertrauenswürdig bestätigen | kostenlose Modelle über „Zen“ ohne Konto, die Auswahl wechselt |

Angaben zu Codex oben aus der Doku; die Probe unten ersetzt sie. opencode ist noch nicht geprüft.

### 8.1 Probe Codex (2026-11-29, Codex CLI 0.172.0, Konto „go“, Modell gpt-6-luna)

Aufbau: Testrepository in `.scratch/codex-probe/repo` mit `.codex/hooks.json`, ein Skript an allen 14 Ereignissen,
das die Rohmeldung samt Prozesskette und Umgebung mitschreibt; Durchgang durch den Nutzer in tmux (Schreiben,
Netz, Abbruch, Ende, Fortsetzen, nur lesend). Quellcode von Codex zum Nachlesen: `github.com/openai/codex`,
`codex-rs/hooks/`.

| Frage | Ergebnis | Folge für den Adapter |
|---|---|---|
| Ereignisse | SessionStart (`source`: startup/resume/…), UserPromptSubmit (`prompt`, `turn_id`), PreToolUse/PostToolUse, PermissionRequest, Stop (`last_assistant_message`), Interrupt (Esc), SessionEnd, dazu Pre/PostModelRequest (Tokens je Anfrage). Felder wie bei Claude: `session_id`, `cwd`, `transcript_path`, `hook_event_name`; Format von `hooks.json` wie Claudes `settings.json` | `translate` fast wie bei Claude; Interrupt beendet die Runde sauber, `cut_short` nicht nötig |
| Startregeln | Klartext auf stdout von SessionStart kommt an (Testregel „PROBE“ in jeder Antwort befolgt, auch nach `resume`) | `reply` wie bei Claude |
| Schreiben | Codex schrieb Dateien per Shell (`python3 -c …`, `touch`), nicht mit `apply_patch`; Werkzeug heißt im Hook `Bash`. Bei `apply_patch` (laut Quellcode) steht der ganze Patch in `tool_input.command`, Pfade nur aus `*** Add/Update/Delete File:` | Snapshot vor jedem `Bash` und `apply_patch` (wie Claude mit Bash); Pfade aus dem Patch lesen |
| Erlaubnisfrage | `PermissionRequest` mit `tool_input.command` und `description` (Frage in Klartext, Sprache des Nutzers). Kein Notification-Ereignis. Im Arbeitsordner und bei `curl` (Netz gesperrt, Ausgabe leer) kam keine Frage | `PermissionRequest` → Waiting mit Befehl; „wartet auf Antwort“ gibt es nicht, eine Runde endet immer mit Stop oder Interrupt |
| Nur lesend | `codex -s read-only`: Schreiben fragt um Erlaubnis (nicht verweigert); `sandbox_policy` steht in der Sitzungsliste | Prüfer mit `-s read-only -a on-request`; „nur lesend“ heißt bei Codex „fragt vor dem Schreiben“ |
| Fortsetzen | `codex resume <id>` behält die ID, SessionStart mit `source: resume` | wie Claude `--resume` |
| Wo der Hook läuft | **im Daemon** (`codex app-server --managed-daemon`, Elternprozess 1), nicht im Terminal: kein `TMUX`, keine Umgebung der Sitzung. Die Oberfläche (`codex` im tmux-Pane) hat den Projektordner als `cwd` | Ort der Sitzung nicht aus dem Hook, sondern aus dem Titel des tmux-Panes: mit `tui.terminal_title=[…,"thread-id"]` in der `config.toml` schreibt Codex die Sitzungs-ID hinein (gekürzt auf 29 Zeichen, geprüft 2026-11-29, auch mit Daemon); als `-c` beim Start schaltet es den Daemon ab; `--no-daemon` verworfen (D28) |
| Laufende Sitzungen | `thread-writer-locks/<id>.lock` hält der Daemon auch für beendete Sitzungen: kein Zeichen für „läuft“ | `running` über Prozesse, nicht über Sperren |
| Sitzungsliste | `$CODEX_HOME/state_5.sqlite`, Tabelle `threads`: `id`, `cwd`, `title`, `name` (Kurztitel von Codex), `model`, `sandbox_policy`, `approval_mode`, `tokens_used`, `rollout_path`, `archived` | `past_sessions` aus SQLite (nur lesend öffnen) |
| Gesprächsprotokoll | `$CODEX_HOME/sessions/JJJJ/MM/TT/rollout-…-<id>.jsonl`; Zeilen `{timestamp,type,payload}`; schon im neuen Format: Prompts und Antworten als `event_msg` `item_completed` (`UserMessage`, `AgentMessage`, `CommandExecution`), Rundenende `task_complete` (`last_agent_message`), Abbruch `turn_aborted` | `read_log` neu schreiben; Format wandert gerade (`codex migrate-rollouts`), Lesen tolerant halten |
| Verbrauch | `event_msg` `token_count`: `rate_limits.primary`/`secondary` mit `used_percent`, `window_minutes`, `resets_at`; dazu `plan_type`. Konto „go“: ein Fenster von 30 Tagen (43200 min), kein zweites; `/status` bestätigt es („Monthly limit … resets 29 Dec“) und nennt „Server: Local background server“ | Verbrauch aus dem Protokoll, beliebig viele Fenster mit eigener Länge |
| Konten | alles unter `CODEX_HOME` (Vorgabe `~/.codex`): Anmeldung, Sitzungen, Daemon | Konto = ein `CODEX_HOME`-Verzeichnis, Start mit `CODEX_HOME=…` |
| Vertrauen der Hooks | jeder Hook einmal bestätigen; Hash über Ereignis, Matcher und Befehl in `config.toml` (`[hooks.state."<datei>:<ereignis>:<i>:<j>"] trusted_hash`); Projekt-Hooks nur in vertrauten Ordnern. Die Prüfung in Codex zeigt nur Befehl und Datei, ein Feld für Herkunft oder Beschreibung gibt es nicht (nur `statusMessage` während des Laufs) | Hooks in `$CODEX_HOME/hooks.json` (für alle Projekte), Befehl stabil halten und selbsterklärend (`codedeck hook --harness codex`), `statusMessage` „CodeDeck“; nach „Verbinden“ den Nutzer einmal zu `/hooks` schicken und sagen, welche Hooks von CodeDeck sind |
| Anweisungsdatei | `AGENTS.md` (auch `AGENTS.override.md`), `CLAUDE.md` nur über `project_doc_fallback_filenames` | `instruction_files` = `AGENTS.md`; gemeinsame Datei wie in 6.2 |

### 8.2 Probe Kontextgröße (2026-11-30, Claude Code 2.1.332, Codex CLI 0.172.0)

| | Claude Code | Codex CLI |
|---|---|---|
| Belegung | Protokoll: `usage` jeder Antwort des Hauptstrangs; gezählt wie Claude Code selbst nur die Eingabe (`input_tokens` + `cache_creation_input_tokens` + `cache_read_input_tokens`) | Protokoll: `event_msg` `token_count`, `info.last_token_usage.total_tokens` |
| Fenstergröße | nicht im Protokoll (auch nicht mit dem Modell: `claude-opus-5-5` ohne Hinweis auf 1 M); nur die Statuszeile bekommt sie (`context_window.context_window_size`, dazu `current_usage` mit denselben Feldern, laut offizieller Doku `code.claude.com/docs/en/statusline`); `null` früh in der Sitzung und nach `/compact` | `info.model_context_window` im selben Eintrag (Probe: 258400) |
| Folge | Belegung nach jeder Runde aus dem Protokoll, Fenster aus der Statuszeile, solange das Modell gleich bleibt; ohne verbundene Statuszeile ist das Fenster unbekannt: kein Balken, keine geschätzte Zahl (keine Tabelle je Modell: die Fenster der Modelle wechseln, eine falsche Zahl wäre schlimmer als keine) | Belegung und Fenster nach jeder Runde aus dem Protokoll, verlässlich |

Umgesetzt in U13.1: `harness::Context { used, window }` in `SessionInfo` (wie das Modell, statt eines eigenen `Harness::context(log)`), `Allowance::context_from_status_line`, `Session.context`; die Statuszeile meldet den Kontext je Session über den Socket (`usage::ContextMessage`), die Fenster hören nur von Änderungen.

## 9. Vorgehen

Stand 2026-11-29 (freigegeben):

1. **Prüfen lassen** (U12.1, gebaut): Dialog, Prüfer nur lesend, Ergebnis als Bericht, Anweisung zurück; auch für
   Repositorys und Dateien.
2. **Codex-Adapter** (U12.2, gebaut).
3. **Die Übergabe als ein Mechanismus** (U12.3): „Prüfen lassen“ und das Prüfgespräch umbauen zu „Weitergeben …“
   mit Rolle, Ziel (neue oder laufende Session) und Vorlage; Ergebnis-Dialog für jede Antwort; Übergaben als Dateien
   in `.scratch/handovers/`, die Kette je Projekt im Backend; Zone „Übergaben“ in der Werkbank; ein Knopf und eine
   Zeile Stand an der Karte. Prüfen funktioniert danach wie heute.
4. **Planen und Umsetzen** (U12.6): Rollen Planer (auch Abnehmer) und Umsetzer; „Funktion planen lassen“,
   Spezifikation in `.scratch/specs/`, „Plan prüfen lassen“ durch den Umsetzer, Freigabe, „Umsetzen lassen“,
   „Abnehmen lassen“ gegen die Kriterien.
5. **Staffel** (U12.4): „Ablösen“ ab 90 % oder beim Warten auf Reset, „Zurückgeben“ danach; auch innerhalb eines
   Kontos mit anderem Modell (überholt: nur zwischen Konten, Entscheidung 15).
6. **Sessionpaar** (U12.7, ersetzt die Modi je Projekt): Paar im Backend, optisch verbunden, Modus im Paar-Kopf,
   Partner von Hand zuschalten (sofort), Übergaben im Paar ohne Zielauswahl; der eine nächste Schritt im
   Paar-Kopf; gebrochene Partner mit Reparatur; Kontextgröße an jeder Karte und „Erneuern“; Staffel als Paar mit
   „am Zug“ und der Regel zum Übernehmen; Konto und Modell an jeder Karte. Danach, nach Erfahrung: das Trio (später). Heute Etappe U13.
7. **opencode-Adapter** (früher U12.5, zurückgestellt 2026-11-30).

Prüfung: Ein Prüfgespräch und ein Durchlauf Planen → Plan prüfen → Umsetzen → Abnehmen gehen über „Weitergeben …“,
jeder Schritt ist als Datei und in der Zone „Übergaben“ nachzulesen; ohne Modus und ohne Übergabe sieht CodeDeck aus
wie heute.

## 10. Entscheidungen (Nutzer, 2026-11-28)

1. Die Modi Coder und Prüfer, Staffel, Planer und Umsetzer sowie Planer, Coder, Prüfer (als klassischer
   Kreis nachgetragen); „Allein“ ist Standard. Bis zu drei Rollen je Modus, weil jede Aktion ihr Ziel nennt.
2. Der Rollenauftrag kommt nur über die Startregeln; Projektdateien bleiben unberührt (außer dem Verweis
   `AGENTS.md` auf Wunsch).
3. Befunde werden zuerst aus dem Bericht des Prüfers gelesen; eine Prüfdatei mit festem Format nur, wenn
   das unzuverlässig ist.
4. Vorgehen wie in Abschnitt 9; als zweite KI zuerst Codex, opencode danach zum kostenlosen Testen.
5. Kein „automatisch prüfen“ im ersten Wurf.
6. ~~Je Rolle lässt sich neben dem Konto ein Modell wählen (Standard: wie im Konto).~~ Ersetzt durch 15.
7. Die Prüfung bestimmt der Nutzer (Praxistest 2026-11-29: ein Klick legte zu viel fest, der letzte Prompt allein
   ist oft nicht der Auftrag, die Ausgabe kam auf Englisch). „Prüfen lassen“ öffnet einen Dialog: Was (die Runde
   oder alles nicht Committete; im Kopf eines Repositorys: nicht committet oder nicht gepusht), Prompts (die der
   beteiligten Sessions, wörtlich aus ihren Protokollen: alle seit dem letzten Commit, nur der letzte, keine),
   Worauf achten (Erfüllt den Zweck, Fehler & Randfälle, Architektur, Lesbarkeit, UI/UX, Texte & Übersetzung,
   Tests, Sicherheit, Leistung). Daraus ist der Prüfauftrag vorbelegt, frei änderbar, in der Sprache der
   Oberfläche; die Prompts stehen darin nur als Hinweis, denn CodeDeck weiß nie sicher, wofür die Arbeit da ist:
   das schreibt der Nutzer an die Stelle `[…]`, vorher startet nichts. Der Prüfer antwortet in dieser Sprache.
8. Das Übergebene (Änderungen als Git-Befehle, Auftrag, Schlussworte) geht nicht als Anhang, sondern in eine Datei
   in `.scratch/reviews/`, die der erste Prompt nennt: Anhänge warten auf die Session, für die der Nutzer sie
   gedacht hat, und ein langer Text passt in keinen tmux-Befehl.
9. Die Antwort des Prüfers hat drei Teile: Geprüft, Befunde (`[must|should|could] Pfad:Zeile – Satz`), Urteil.
   Befunde mit Zeile werden Zeilenkommentare im Diff der geprüften Arbeit, die übrigen stehen im Kopf; der
   Nutzer übernimmt, ändert oder verwirft sie. „An <Coder> übergeben“ hängt die übernommenen Befunde und das
   Urteil an den nächsten Prompt des Coders, öffnet sein Terminal und legt einen Satz zum Weiterarbeiten in die
   Zwischenablage (CodeDeck tippt nie in eine Session).
10. Das Ergebnis einer Prüfung ist ihr Bericht, nicht eine Liste von Zeilen (Nutzer, 2026-11-29: Architektur,
    Lesbarkeit oder ein Konzept haben keine Zeile; 100 Zeilenbefunde wären unbrauchbar). CodeDeck speichert die
    Antwort des Prüfers als `.scratch/reviews/<Name>-result.md`, der Nutzer kann sie vorher ändern. Befunde sind
    ein Inhaltsverzeichnis: Gewicht, freiwillig eine Stelle (Zeile, Datei, Abschnitt), Befunde zum Ganzen
    ausdrücklich erwünscht; der Rollenauftrag verlangt Gewichtung (etwa zehn ausgeführte Befunde, Wiederkehrendes
    als einer, Kleinigkeiten gezählt). Übergeben wird eine Anweisung an den Coder, vorbelegt aus den gewählten
    Befunden und dem Verweis auf den Bericht, vom Nutzer frei änderbar; Zeilenkommentare nur auf Wunsch.
    Als Nächstes: Prüfen von Dokumenten und Konzepten aus der Dateiliste (eine Datei, ein Ordner, ohne Diff).
11. Statt eines Modus „Coder und Prüfer“ mit Einstellungsdialog: das **Prüfgespräch** (Nutzer, 2026-11-29: „Es wird
    ein Dialog zwischen Coder und Prüfer mit dem Benutzer als Vermittler“). Coder liefert, Prüfer prüft, der Nutzer
    wählt, was weitergeht, über so viele Runden wie nötig. CodeDeck gibt dazu (a) einen dauerhaften Prüfer: eine
    erneute Prüfung geht an dieselbe Prüfer-Session, die die letzte Prüfung kennt („sind die Befunde behoben?“),
    oder auf Wunsch an eine neue; (b) den Stand des Gesprächs: an der Karte des Coders und im Kopf der Runde
    „geprüft · n muss offen“ oder „ungeprüft“, vor dem Commit sichtbar; (c) Vorgaben, die sich der Dialog je Projekt
    merkt (Prüfer, Chips). Rollenzeile, `+` mit Rollen und Modell je Rolle kommen erst mit Staffel und Planer.
12. **Sessionpaar statt Modus je Projekt** (Nutzer, 2026-11-29): Die erste Session startet neutral; an ihrer Karte
    wird ein Partner mit Modus zugeschaltet; beide sind fest und sichtbar verknüpft, der Modus steht am Paar. Nur
    in der Staffel startet der Partner nach einer Regel (und nur, wenn die Session am Zug ihre Runde beendet hat);
    in allen anderen Modi sofort. Die abgelöste Session der Staffel bleibt im Paar und kann nach dem Reset wieder
    übernehmen. Kontextgröße sichtbar machen ist wichtiger als Erneuern; gebrochene Partner zeigen und eine
    Reparatur vorschlagen; der Partner als kompakte Zeile, solange nichts von ihm ansteht. Später ein Trio.
13. **Übergeben an eine laufende Session bleibt Kopieren und Einfügen, die Desktop-App zuerst** (Nutzer,
    2026-11-30: „wir arbeiten fast ausschließlich in der Desktop-App von Claude; tmux wäre ein Bruch, der viele
    abbringt“). Erwogen und verworfen: CodeDeck schreibt über tmux in die Eingabe (setzt tmux voraus, bricht die
    Regel „nie in eine Session schreiben“); das Gespräch in einem zweiten Prozess fortsetzen (zwei Prozesse auf
    einem Gespräch). Später zu prüfen: eine Runde über den Codex-Daemon (`app-server`) starten, ohne Terminal. Die
    Anweisung kommt in die Zwischenablage, die Session öffnet sich in der Desktop-App, sonst im Terminal; Dialog und
    Karte sagen, wo einzufügen ist; erkannt wird das Einfügen am Prompt, auch aus der Desktop-App.
14. **Ein Modus ist Best Practice, bewusst gewählt** (Nutzer, 2026-11-30: „In einem Arbeitsmodus zu arbeiten ist
    die Entscheidung des Benutzers. Einschränkungen muss er kennen. Arbeitsmodi sollen Best-Practice-Arbeiten mit der
    KI anbieten.“). Jeder Modus hat eine kurze Arbeitsweise (`docs/UMSETZUNG.md` U13), die der Nutzer beim ersten
    Paar dieses Modus liest und bestätigt (einmal je Rechner, danach zugeklappt im Dialog und hinter „?“); CodeDeck hält sich daran, nennt Abweichungen im Paar-Kopf und sperrt nichts.
15. **Kein Modell zur Wahl, aber immer sichtbar** (Nutzer, 2026-11-30): Beim Start und beim Zuschalten wählt man nur
    das Konto; das Modell wechselt der Nutzer in der Session. Wichtiger ist die Anzeige: Konto und Modell stehen an
    jeder Karte, das Modell beobachtet aus dem Protokoll. Den einen Haupt-Agenten je Projekt (Kopfleiste) gibt es
    nicht mehr; das Projekt merkt sich nur das zuletzt gewählte Konto als Vorbelegung. Die Staffel geht deshalb nur
    zwischen Konten.
16. **Kein Moduswechsel** (Nutzer, 2026-11-30): ein anderer Modus ist ein neues Paar (6.3).
17. **Später:** das Trio (Planer, Coder, Prüfer) und der opencode-Adapter (Nutzer, 2026-11-30).
