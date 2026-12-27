# Gespräch: mit einer Session im Deck arbeiten

Konzept, Stand 2026-12-17. Freigegeben (D36), Etappen E23 bis E28 in `ROADMAP.md`; E23 (Halter und Protokoll) ist
gebaut, von E24 der Reiter, das Eingabefeld und der Start „Im Deck“ (offen: Zustand je Session, Kürzel). Entwurf der Ansicht:
`.scratch/gespraech-reiter/index.html`. Protokollproben: `.scratch/claude-chat-durchstich/`.

## 1. Worum es geht

Heute gilt: CodeDeck zeigt, der Chat steuert, und CodeDeck tippt nie in eine Session (`KONZEPT.md` 1.5 und 4.3,
Entscheidung D5). Der Nutzer will davon weg: Ein Reiter **Gespräch** führt eine Session im Deck.

Vorgaben des Nutzers (2026-12-17):

- **Alternative, kein Ersatz.** Sessions im Terminal und in der Desktop-App bleiben, wie sie sind; nichts davon
  wird schlechter oder verschwindet. Das Gespräch im Deck ist ein zweiter Weg, und zwischen beiden lässt sich wechseln.
- **Dauerhaft „inoffiziell“** (bis 2026-12-17 „experimentell“, das klang vorläufig; Nutzer). Die Funktion trägt das Etikett auf Dauer (Lizenz, nicht dokumentiertes Protokoll).
- **Der Reiter steht vorn.** Reihenfolge: Gespräch, Werkbank, Änderungen, Aktivität: vom Auftrag über das, was
  entsteht, zu dem, was sich geändert hat.
- **Mehrere Sessions zugleich** müssen gut gehen, im Zusammenspiel mit der Sitzungsspalte (Abschnitt 5).

Der neue Leitsatz: **CodeDeck tippt nie in ein Terminal. Es führt eigene Sessions über die Schnittstelle, die das
Werkzeug dafür anbietet.** `send-keys` bleibt verboten: Es schreibt blind in eine Oberfläche, deren Zustand CodeDeck
nicht kennt.

## 2. Was geprüft ist

Gegen Claude Code 2.1.351 auf diesem Rechner, mit `claude -p --input-format stream-json --output-format stream-json
--verbose --permission-prompt-tool stdio`:

| Fall | Ergebnis |
|---|---|
| Mehrere Prompts in einem Prozess | geht, nächste Runde in unter 1 s |
| Antwort als Strom | geht (`--include-partial-messages`), am Ende `result` |
| Dateien je Schritt | jeder Tool-Aufruf nennt den vollen Pfad |
| Erlaubnisfrage | Anfrage mit Befehl, Beschreibung und Vorschlägen („ab jetzt ohne Nachfrage“); Erlauben und Ablehnen mit Begründung |
| Rückfrage (`AskUserQuestion`) | Frage, Optionen, Mehrfachwahl kommen an; die Antwort landet bei der KI |
| Plan-Freigabe (`ExitPlanMode`) | der Plan kommt als Markdown; nach „Erlauben“ wechselt die Session von selbst in den normalen Modus und setzt um |
| Abbrechen | Steuernachricht `interrupt`, die Session bleibt benutzbar |
| Modell und Modus wechseln | `set_model`, `set_permission_mode` mitten in der Session |
| Bilder | als Bildblock im Prompt, wird erkannt |
| Subagenten | eigene Meldungen (`task_started`, `task_progress`), Schritte tragen `parent_tool_use_id` |
| Slash-Befehle | `/context`, `/compact`, `/model` gehen als Prompt; die Liste aller Befehle und Skills (hier 79) liefert `initialize` |
| Stammdaten | `initialize` liefert Modelle, Befehle, Konto, Modus; `rate_limit_event` den Stand des Kontingents |
| Fortsetzen | ein zweiter Prozess mit `--resume <id>` hat den Verlauf |
| Hooks | laufen wie in jeder Session: Snapshots, Journal und Sitzungsspalte arbeiten unverändert weiter |

Nicht geprüft: Befehle, die in der TUI einen Dialog öffnen (`/config`, `/permissions`, `/mcp`, `/login`,
`/resume`), Hintergrund-Aufgaben über lange Zeit, MCP-Rückfragen (Elicitation), sehr lange Sessions.

Antigravity bietet dasselbe über ACP (`agy acp`, Handshake geprüft), Codex über `codex app-server`. Beide sind nicht
durchgespielt.

## 3. Einschränkungen

1. **Eine Session lebt an einem Ort.** In eine laufende Terminal-Session lässt sich nichts hineingeben. Zwei Prozesse
   an derselben Session können laut Dokumentation Nachrichten verlieren. Also: entweder im Deck oder im Terminal, mit
   einem Wechsel, der beendet und mit derselben ID fortsetzt (Abschnitt 6).
   Geprüft und verworfen (2026-12-17): Claudes Hintergrund-Sessions (`claude --bg`, `claude attach`). Sie sind eine
   TUI im Daemon; ein Prompt von außen wird abgewiesen („That session is running in the background … attach … or
   stop first“). Gleichzeitig im Deck und im eigenen Fenster geht bei Claude also nicht, nacheinander schon.
2. **Das Steuerprotokoll ist nicht dokumentiert.** Anthropic beschreibt es nur über das TS/Python-SDK. Es kann sich mit
   jedem Update ändern. Folge: Versionsprüfung beim Start, Konformitätstest im Adapter, und ein Rückfall, der nichts
   kaputt macht (Abschnitt 8).
3. **Lizenz** (Recherche 2026-12-17, `code.claude.com/docs/en/legal-and-compliance`): Erlaubt ist ausdrücklich, dass
   ein Nutzer sich mit seinem Abo am unveränderten Claude Code anmeldet, auch wenn ein Produkt es für ihn startet.
   Verboten ist, in der eigenen App einen claude.ai-Login anzubieten, Zugangsdaten anzufassen oder Anfragen für Nutzer
   über Abo-Zugänge zu leiten. CodeDeck startet das unveränderte Programm, sieht keine Zugangsdaten und bietet keinen
   Login: Das passt zum erlaubten Fall. Nicht ausdrücklich geregelt ist der Betrieb über `-p`; die Kontingente gelten
   für „ordinary, individual usage“. Bedingungen für CodeDeck: Programm nie verändern oder mitliefern, nie Tokens
   lesen, „Claude Code“ nicht im Namen einer Funktion (im Text „führt Claude Code“ ist erlaubt). Eine verbindliche
   Auskunft gibt nur Anthropic. **Entschieden (Nutzer, 2026-12-17):** Die Funktion heißt dauerhaft „inoffiziell“ (zuerst „experimentell“, geändert am selben Tag, weil es vorläufig klang):
   am Startfeld („Im Deck · inoffiziell“), in den Einstellungen → Coding-Agents je Werkzeug (dort abschaltbar, mit
   einem Satz zum Warum) und im Handbuch. Kein Etikett im Reiter selbst: Es stünde sonst dauernd im Bild.
4. **CodeDeck wird zum Ort des Gesprächs.** Das ist viel Oberfläche (Markdown, Strom, Schritte, Anfragen). Der Umfang
   ist in Etappen geschnitten (Abschnitt 9), jede für sich brauchbar.

## 4. Der Reiter

Erster Reiter im Deck. Die neue Reihenfolge: **Gespräch · Werkbank · Änderungen · Aktivität**. Frage des Reiters:
**„Was sagst du der Session, was sagt sie dir?“**

Die Reihenfolge gilt für alle, auch für den, der nur im Terminal arbeitet: Für eine Terminal-Session zeigt der Reiter,
was CodeDeck von ihr weiß (4.5), er ist also nie leer. Ein Projekt öffnet in dem Reiter, den es zuletzt zeigte; beim
ersten Mal in Gespräch, wenn eine Session im Deck läuft, sonst wie heute in Änderungen. Mitzuziehen: die Führung
durch das Fenster (`WindowHelp`), die Tipps der Glocke, Handbuch und Webseite.

Er zeigt immer **eine** Session. Welche, bestimmt die Sitzungsspalte: Ein Klick auf eine Karte wählt sie (die Spalte
bleibt das Radar, sie bekommt keine zweite Liste im Reiter). Oben im Reiter eine Zeile mit Zeichen, Titel, Konto und
dem Ort der Session.

### 4.1 Eine Runde ist ein Block

Kein endloses Protokoll, sondern Blöcke, je Runde einer. Das ist die Einheit, die CodeDeck schon überall hat
(Snapshots, Journal, Aktivität).

| Teil | Inhalt |
|---|---|
| Dein Prompt | wie geschrieben, mit seinen Referenzen und Bildern; beim Überfahren „Noch einmal“ und „Kopieren“ |
| Arbeit | **eine** leise Zeile: „14 Schritte · 4 Dateien · 2 Befehle · 1 Subagent“. Während der Runde zeigt sie den laufenden Schritt. Aufgeklappt: die Schritte als Zeilen, Befehle mit Ausgabe, Subagenten eingerückt |
| Antwort | Markdown, gestreamt. Pfade im Text sind anklickbar (`action-text`): Klick zeigt die Datei im Dateibaum, außerhalb des Projekts im Dateimanager, Doppelklick öffnet sie im Betrachter; passt ein Name auf mehrere, wählt man (`src/namedPath.ts`, `fileops::named`) |
| Fuß der Runde | die Dateien der Runde als Dateizeilen (`FileLine`: ±, angesehen, ⚑, „Im Baum zeigen“), „Runde in Änderungen“ (`showTurn`), „Auf den Stand davor“ |

Zwischentexte der KI („Ich sehe mir erst … an“) stehen in der aufgeklappten Arbeit, nicht in der Antwort: Die Antwort
ist, was am Ende zählt. Ältere Runden schrumpfen auf Prompt und erste Zeile der Antwort.

### 4.2 Antwort und Dateien verbinden

- **Aus den Schritten:** Jeder Schreibschritt nennt die Datei. Der Fuß der Runde ist damit genau, nicht geschätzt.
- **Aus dem Text:** Pfade und Dateinamen werden gegen die Projektdateien geprüft (`project_files`); nur Treffer
  werden zu Links. Klick: im Baum zeigen und Steckbrief; Doppelklick: im Betrachter öffnen (Marq, Dirq, …).
- **Neu entstanden:** Ein Entwurf in `.scratch/` erscheint im Fuß als Entwurf mit Titel und „Ansehen“, wie in der
  Werkbank. Veröffentlichte Links (Regel in den Startregeln) werden als „↗ veröffentlicht“ gezeigt.
- **Rückweg:** In Änderungen und im Steckbrief einer Datei führt „Runde im Gespräch“ zu dem Block, der sie schrieb.

### 4.3 Anfragen der KI

Eine Anfrage ist die **Entscheidung** der Gestaltungsregeln: ein Band am Ende des laufenden Blocks, die einzige
farbige Fläche (Amber). Drei Arten:

| Art | Zeigt | Antworten |
|---|---|---|
| Erlaubnis | Befehl bzw. Diff der Änderung, der Grund | Erlauben · „Ab jetzt ohne Nachfrage“ (der Vorschlag des Werkzeugs, im Klartext) · Ablehnen, mit Satz an die KI |
| Rückfrage | Frage, Optionen mit Beschreibung, Mehrfachwahl | Option(en) wählen oder eigener Text |
| Plan | der Plan als Markdown, „In Marq öffnen“ | Umsetzen · Umsetzen ohne Nachfragen bei Dateien · Weiter planen, mit Hinweis |

Tastatur: Ziffern wählen, Enter bestätigt, Esc lehnt ab bzw. plant weiter.

Dieselbe Anfrage steht an der **Session-Karte**. Einfache (Erlaubnis, Rückfrage mit einer Wahl) lassen sich dort
gleich beantworten, ohne den Reiter zu öffnen; „Antworten“ springt sonst zum Band. Damit ist der offene Punkt T1
(D13) für Sessions im Deck erledigt.

### 4.4 Das Eingabefeld

Unten, wächst mit dem Text bis zu einem Drittel der Höhe. `Strg+Enter` schickt (Enter macht eine neue Zeile: Prompts
sind hier oft lang; einstellbar).

- **`@` Datei:** Suche wie in der Dateiliste, setzt eine Referenz im Format D29 (`src/reference.ts`).
- **Ziehen:** Dateien aus Baum, Änderungen und Werkbank, eine Session, ein Plan-Eintrag: jeweils als Referenz.
- **`/` Befehl:** die Befehle und Skills der Session mit Beschreibung. Was einen Dialog der TUI braucht, trägt
  „öffnet im Terminal“.
- **Bilder:** Einfügen aus der Zwischenablage und Ziehen; kleine Vorschau am Feld.
- **Vorbereitete Prompts:** „Bereit zum Start“ lässt sich hierher ziehen (ersetzt Zwischenablage plus Terminal).
- **`@ai`-Kommentare:** Knopf „3 Kommentare schicken“, sobald es offene gibt (die Referenz mit Kommentaren).
- **Während der Runde:** Das Feld bleibt offen. Schicken (Klick, Strg+Enter) reiht ein („kommt nach dieser Runde“,
  zurückholbar); Alt+Enter, langes Drücken oder Rechtsklick auf den Knopf (Wahl Einreihen/Einwerfen) wirft ein (Alt+Klick nur, wo der Fenstermanager Alt mit der Maus nicht selbst nimmt): die Nachricht geht in die laufende Runde und wird nach dem nächsten
  Schritt gelesen (nur wo das Werkzeug das kann, `Capabilities.interject`). Der Knopf zeigt bei gehaltener Taste
  „Einreihen“ oder „Einwerfen“ und behält seine Breite; zwischen Runden schickt jede Taste einfach ab. In der
  Web-Ansicht bietet langes Drücken beides an. „Stopp“ (Esc, zweimal) bricht ab.
- **Leise Zeile darunter:** Modell, Modus (Planen · Nachfragen · Dateien ohne Nachfrage · Automatisch), Denkaufwand;
  rechts Kontext in Prozent (Klick: Aufschlüsselung, „Zusammenfassen“) und der Stand des Kontos.

Der angefangene Text bleibt je Session erhalten, auch über einen Neustart.

### 4.5 Zustände

| Zustand | Der Reiter zeigt |
|---|---|
| Keine Session gewählt | das Eingabefeld allein: Der erste Prompt startet eine neue Session (Konto wie bei „Neue Session“) |
| Session im Deck | das Gespräch, wie oben |
| Session im Terminal | was CodeDeck von ihr weiß (Prompts und Schlussworte je Runde aus dem Journal), statt des Eingabefelds „Hierher holen“ und „Terminal“ |
| Werkzeug ohne Schnittstelle, oder Protokoll passt nicht | wie „im Terminal“, mit einem Satz, warum |
| Beendete Session | lesbar; das Eingabefeld setzt sie fort |

## 5. Mehrere Sessions zugleich

Grundsatz: **Die Sitzungsspalte ist die Liste, der Reiter ist das Blatt.** Es gibt keine zweite Liste, keine Reiter
im Reiter. Sessions im Deck und im Terminal stehen gemischt in derselben Spalte, in Startreihenfolge wie heute.

### 5.1 Wechseln

- Ein Klick auf eine Karte zeigt ihr Gespräch. Die gezeigte Karte trägt den Strich in ihrer Farbe (wie die gewählte
  Zeile im Baum); der Kopf des Reiters trägt dasselbe Zeichen, damit man nie rätselt, mit wem man spricht.
- Beim Öffnen oder Wechseln eines Projekts zeigt der Reiter nur eine eigene Session des Projekts (die zuletzt gewählte,
  sonst die neueste im Deck), nie eine aus einem Projekt darin oder einem Ordner außerhalb; die zeigt nur ein Klick.
- Je Session bleibt erhalten, was man verließ: Stelle im Verlauf, angefangener Text, Aufgeklapptes.
- Tastatur: `Alt+↓`/`Alt+↑` nächste/vorige Session, `Alt+W` die nächste, die wartet.
- Das Zeichen der Karte führt weiter zum Ort der Session (Terminal, Desktop), wie heute.

### 5.2 Wissen, was die anderen tun, ohne hinzusehen

- Die Karte zeigt wie heute Zustand und das eine, was zählt; für Deck-Sessions kommt der laufende Schritt live.
- **Zwischenruf:** Braucht eine *andere* Session dich, erscheint über dem Eingabefeld eine Zeile: Zeichen, Frage in
  einem Satz, die Antwort gleich daran (Erlauben, Ablehnen bzw. die Optionen) und „Zeigen“. Höchstens zwei Zeilen,
  dann „2 weitere warten“. So bleibt man im eigenen Gespräch und hält die anderen trotzdem am Laufen.
- Dieselbe Antwort an der Karte (4.3). Zwischenruf und Karte zeigen dieselbe Anfrage; wer zuerst antwortet, gilt.
- **Fertig, noch nicht gelesen:** wie heute `Session.seen`. Gelesen ist eine Runde, wenn ihr Ende im Reiter zu sehen
  war. Am Reiter Gespräch steht ein Punkt, solange eine nicht gezeigte Session wartet oder Ungelesenes hat.
- Meldungen des Desktops, Fenstertitel und Projektleiste arbeiten unverändert (`attention.rs`).

### 5.3 Aufträge verteilen

- **Einreihen je Session:** Jede hat ihre eigene Warteschlange; man kann drei Sessions nacheinander beauftragen,
  ohne auf eine zu warten.
- **„In neuer Session“** am Eingabefeld (`Strg+Umschalt+Enter`): Der geschriebene Text startet eine neue Session im
  Deck (Konto wie die gezeigte), die gezeigte läuft weiter. Für die Nebenfrage, die den Faden nicht stören soll.
- **Auf eine Karte ziehen:** ein vorbereiteter Prompt gibt ihn dieser Session (bei Deck-Sessions direkt, eingereiht,
  wenn sie arbeitet; bei Terminal-Sessions wie heute über die Zwischenablage); eine Datei legt ihre Referenz in den
  angefangenen Text dieser Session.
- **Antwort weitergeben:** an einer Antwort „An andere Session …“ gibt sie als Referenz weiter (Zweite Meinung,
  Übergaben und „Ablösen“ nutzen denselben Weg statt der Zwischenablage).

### 5.4 Zwei nebeneinander (später)

„Daneben öffnen“ (`Strg`+Klick auf eine Karte, oder die Karte ins Deck ziehen) teilt den Reiter in zwei Gespräche,
jedes mit eigenem Eingabefeld; das mit dem Fokus trägt den Strich. Höchstens zwei, bei schmalem Fenster wieder eines.
Gedacht für Planer neben Umsetzer oder Prüfer neben Autor. Erst bauen, wenn Wechsel und Zwischenruf im Alltag nicht
reichen.

### 5.5 Neue Session: wo?

„Neue Session ▾“ bekommt im Startfeld die Wahl **Im Terminal** / **Im Deck · inoffiziell**. Der Klick ohne ▾ nimmt
die letzte Wahl; ohne je gewählt zu haben das Terminal, damit sich für niemanden etwas ändert. Werkzeuge ohne
`converse` zeigen die Wahl nicht.

## 5a. Was im Terminal bleibt

Dialoge der TUI (`/config`, `/permissions`, `/mcp`, `/login`, `/resume`), der Shell-Modus `!`, Hintergrund-Aufgaben
im Detail, Vim-Modus, alles Neue, das CodeDeck noch nicht kennt. „Im Terminal weiter“ steht dafür immer in der
Kopfzeile des Reiters. Und natürlich jede Session, die man lieber dort führt.

## 6. Der Wechsel zwischen Deck und Terminal

Der Wechsel ist der Zugang zu „genau dieser Session“ in ihrem eigenen Fenster: dieselbe ID, der ganze Verlauf, alle
Funktionen des Werkzeugs. Nutzer (2026-12-17): Gibt es diesen Zugang, müssen die selteneren Funktionen (Bilder,
Slash-Befehle, Modellwechsel) nicht alle ins Deck. Darum ist der Wechsel früh dran (G3), und G5 ist Komfort.

- **Hierher holen** (Terminal → Deck): nur, wenn die Session nicht mitten in einer Runde ist (das weiß CodeDeck aus
  den Hooks; sonst „nach dieser Runde“). CodeDeck beendet sie im Terminal (wie „Beenden“ heute) und setzt sie mit
  derselben ID im Deck fort.
- **Im Terminal weiter** (Deck → Terminal): umgekehrt, über das vorhandene „Fortsetzen“.
- Zu finden (2026-12-25) am Ort auf der Karte („Deck“, „Remote“, „Außerhalb“), als Knopf unter „Ganze Session“, im
  Reiter Gespräch einer Remote-Session und im Menü der Session. Geht es gerade nicht (Runde läuft, nicht von CodeDeck
  gestartet), bleibt der Eintrag ausgegraut stehen und nennt den Grund.
- Die ID bleibt: Farbe, Kurzname, Snapshots, Journal und Aktivität laufen durch.
- Die Karte zeigt den Ort mit einem Zeichen. Eine Session im Deck bietet kein „Terminal anhängen“ an (`doors::ways`
  entscheidet), damit nie zwei an ihr schreiben.
- Sessions, die CodeDeck nicht gestartet hat (fremdes Terminal, Desktop-App, Fernzugriff), lassen sich nicht holen.

## 7. Wer die Session hält

Ein kleiner eigener Prozess je Session, `codedeck talk`, gestartet in tmux wie heute die Berichte der Zweiten Meinung
(unsichtbar). Er startet das Werkzeug, übersetzt über den Adapter und spricht mit dem Socket des Hubs.

Warum nicht als Kind des Fensters: Eine Runde darf nicht sterben, wenn CodeDeck beendet oder neu gestartet wird; das
gilt heute für jede Session und soll so bleiben.

So gebaut (E23, `src-tauri/src/talk.rs`):

- Aufruf `codedeck talk --harness <id> --session <id> [--resume] [--account <dir>] [--model <name>] [--read-only]`
  im Ordner des Projekts. Je Session höchstens ein Halter; ein zweiter wird abgewiesen.
- Eigener Socket `talk/<session>.sock` im Socket-Ordner, nicht der des Hubs: Ein Fenster bleibt verbunden und bekommt
  erst alles bisher Gesagte, dann das Laufende, je Zeile `{"n": <Platz>, "told": …}`; es schickt `Said` je Zeile.
  Gestreamte Textstücke haben keinen Platz und werden nicht aufbewahrt, der ganze Text folgt.
- Das Gesagte steht auch in `~/.local/state/codedeck/talk/<session>.jsonl`: Eine später fortgesetzte Session zeigt,
  was war. Endete ein Halter mitten in einer Runde, schließt der nächste sie ab (`Ended`).
- Einwerfen (`Said::Interject`): Der Halter schreibt die Nachricht nur, während ein Schritt offen ist; dann liest das
  Werkzeug sie sicher in derselben Runde. Ohne offenen Schritt wartet sie (`Queued` mit `now`) bis zum nächsten
  Schritt; endet die Runde vorher, ist sie der nächste Prompt. Geschrieben meldet er `Interjected` (das Werkzeug sagt
  sie nicht zurück); im Verlauf steht sie unter der Arbeit der Runde. Ein Halter meldet im `hello`, ob er einwerfen kann
  (`interjects`); einem älteren schickt CodeDeck sie als Prompt, er würde das Wort sonst verwerfen. Beginnt das Werkzeug trotzdem eine Runde von sich aus (die Nachricht kam, als der Schritt gerade
  endete), meldet der Halter sie als `Asked` mit dem Eingeworfenen.
- Der Halter, nicht das Werkzeug, reiht Prompts während einer Runde ein (`Queued`, zurückholbar) und meldet den
  Prompt (`Asked`) und die erledigte Anfrage (`Settled`), damit alle Fenster dasselbe sehen. Antworten zwei Fenster
  auf dieselbe Anfrage, gilt die erste.
- Das Werkzeug endet mit seinem Halter. Hooks der Session laufen wie immer und erreichen den Hub.

## 8. Adapter

Neuer optionaler Teil `Conversation` im Trait `Harness`, Fähigkeit `converse`. Das Frontend fragt nur die Fähigkeit.

| Neutral | Bedeutung |
|---|---|
| `Facts` | Modelle, Modi (je Modus eine Art: Plan, Fragen, Dateien ändern, Auto, sonstige; die Worte dazu hat das Frontend), Befehle (mit „braucht Terminal“), Konto |
| `Text` | Stück der Antwort |
| `Step` | Schritt: Art (lesen, schreiben, Befehl, suchen, Subagent, anderes), Titel, Datei, Ausgabe, Elternschritt |
| `Request` | Erlaubnis, Rückfrage oder Plan, mit Kennung |
| `TurnDone` | Ende, mit Ergebnis oder Fehler |
| `State` | Modell, Modus, Kontext, Kontingent |
| `Bound` | die eigene ID des Gesprächs, wo das Werkzeug sie selbst vergibt (Codex); der nächste Halter setzt darunter fort |
| hinein | `Prompt` (Text, Bilder), `Answer` (zu einer Kennung), `Stop`, `SetModel`, `SetMode` |

Claude: alles in `harness/claude.rs` (Rohprotokoll in Rust; kein Node-Beipack). Der Konformitätstest läuft gegen
aufgezeichnete Ströme; ein Test gegen das echte Programm ist von Hand auslösbar. Beim Start prüft der Adapter die
Antwort auf `initialize`: Fehlen erwartete Felder, gilt `converse` für diese Version als aus, der Reiter sagt es.

Antigravity: ACP bildet sich fast eins zu eins ab. Codex: `app-server`; dort liegen die Sessions im Daemon, Deck und
Terminal könnten gleichzeitig an einer hängen (nicht geprüft).

## 9. Etappen (Vorschlag)

Die Etappen stehen als E23 bis E28 in `ROADMAP.md` (G1 = E23, erledigt; G2 = E24 …).

| Etappe | Danach läuft | Prüfung |
|---|---|---|
| G1 Halter und Protokoll | `codedeck talk` führt eine Claude-Session; neutrale Ereignisse im Hub; Test-Adapter `Fake` spricht mit | Konformitätstest, eine Runde von Hand über den Socket |
| G2 Lesen und Schreiben | neue Reihenfolge der Reiter; Reiter mit Blöcken je Runde, Strom, Arbeit, Fuß mit Dateien; Eingabefeld mit Text, Stopp, Einreihen; Start „Im Deck · inoffiziell“; Wechsel zwischen Sessions über die Spalte, Zustand je Session | eine echte Aufgabe nur im Deck, ohne Anfragen; zwei Sessions im Wechsel |
| G3 Antworten und Wechsel | Erlaubnis, Rückfrage, Plan im Reiter, an der Karte und als Zwischenruf; „Im Terminal weiter“ und „Hierher holen“; Ansicht für Terminal-Sessions | ein Tag Arbeit: Terminal nur für Sonderfälle, Wechsel ohne verlorene Runde |
| G4 Referenzen und Verteilen | `@`, Ziehen aus Baum, Änderungen und Werkbank (auch auf eine Karte), vorbereitete Prompts, `@ai`-Kommentare schicken, „In neuer Session“, „An andere Session …“ | was heute über die Zwischenablage geht, geht direkt |
| G5 Komfort (nach Bedarf) | `/`-Befehle, Bilder, Modell, Modus, Denkaufwand, Kontext | je Punkt einzeln; bis dahin über den Wechsel ins Terminal |
| G6 Antigravity | `converse` über ACP | dieselben Prüfungen wie G2 und G3 |
| später | Codex; zwei Gespräche nebeneinander (5.4) | |

Die Plan-Freigabe gehört zu G3, nicht zu G5: Sie ist eine Anfrage wie die anderen und technisch dieselbe Nachricht.

## 10. Was sich sonst ändert, sobald freigegeben

- `KONZEPT.md` 1.5 („Keinen eigenen Chat“), 4.3 (Leitsatz, vier Reiter), 2.4; `ENTSCHEIDUNGEN.md`: neue Entscheidung
  ersetzt D5 in Teilen, D13 wird entschieden; `tmux.rs`-Kopf.
- Zweite Meinung „als Gespräch“, Übergaben und „Ablösen“ können ihren Text direkt geben, statt über die
  Zwischenablage.
- „Antworten“ an einer Karte führt bei einer Deck-Session in den Reiter Gespräch, bei einer Terminal-Session wie
  heute ins Terminal.

## 11. Offen

- Entschieden (Nutzer, 2026-12-17): Der Reiter heißt „Gespräch“ / „Conversation“, Strg+Enter schickt.
- Ein abgebrochener Schritt kommt als beendet mit dem Hinweistext des Werkzeugs, nicht als abgebrochen markiert.
- Länge des Aufbewahrten: Ein Fenster bekommt beim Verbinden alles; bei sehr langen Sessions nur das Ende schicken.
- Welche Slash-Befehle ohne TUI nicht gehen (Liste durch Probe je Befehl, in G4).
- Kürzel `Alt+↓`/`Alt+↑`/`Alt+W`: gegen die vorhandenen prüfen (Dialog Tastenkürzel).
