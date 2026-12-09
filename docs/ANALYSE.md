# CodeDeck: Analyse von Architektur und Performance

Stand 2026-12-09, Commit `366307d`. Die Maßnahmen aus Abschnitt 5 stehen als Etappen E16 bis E21 in `ROADMAP.md`
und als Aufgaben in `TODO.md`; was umgesetzt ist, steht dort und in `docs/NOTIZEN.md`.

Vier Agenten haben parallel und nur lesend geprüft: Architektur und Performance, jeweils für das Backend (Rust,
rund 19.500 Zeilen) und das Frontend (TypeScript, rund 27.800 Zeilen). Die wichtigsten Befunde habe ich danach selbst
am Code und mit eigenen Messungen nachgeprüft; was ich nicht nachgeprüft habe, ist als „Befund des Agenten“
gekennzeichnet.

## 1. Kurzfassung

**Architektur:** Die Grenzen zwischen den Fachteilen sind sauber. Unsauber ist die Verdrahtung dazwischen: Dieselbe
Aufgabe ist an vielen Stellen von Hand gelöst, und ein älteres Modell („ein Fenster wechselt sein Projekt“) steckt
noch im Code, obwohl es das nicht mehr gibt. Schnörkel gibt es wenige.

**Performance:** Es gibt keine einzelne langsame Funktion. Die Kosten entstehen durch Vervielfachung, und zwar an drei
Stellen:

1. **Je Projekt statt je Prozess.** Was einmal für den Rechner gilt (laufende Sessions, Verbrauch der Konten), wird
   für jedes Projekt auf der Liste einzeln abgefragt und verarbeitet. Bei dir sind das 43 Projekte.
2. **Bei jedem Ereignis alles.** Ein Hook-Ereignis oder eine gespeicherte Datei baut den ganzen Zustand neu, schickt
   ihn an alle Fenster, und jedes Fenster zeichnet sich komplett neu, oft mehrfach hintereinander.
3. **Dasselbe mehrfach.** Dieselben Daten werden von mehreren Stellen unabhängig geholt, und drei Git-Aufrufe sind
   durch ihre Optionen fünf- bis fünfzigmal teurer als nötig.

Fast alles lässt sich beheben, indem CodeDeck weniger tut. Die meisten Maßnahmen entfernen Code oder ändern eine
Zeile; nur zwei fügen etwas hinzu (Abschnitt 5).

## 2. Was gemessen wurde

Gemessen an der laufenden Release-Instanz auf diesem Rechner, während eine Session im Projekt arbeitete, und an
diesem Repository (311 Dateien unter Git).

| Was | Wert | Quelle |
|---|---|---|
| Projekte auf der Liste | 43 | `projects.json`, selbst gelesen |
| Threads des Prozesses | 95 bis 100 | selbst gemessen |
| CPU des Prozesses über 37 Minuten | rund 10 % eines Kerns | selbst gemessen |
| CPU des Web-Prozesses (das Fenster) | 35 bis 40 % eines Kerns, während Sessions arbeiten; 0 bis 1 % in ruhigen Phasen | Agenten |
| Gestartete Kindprozesse | 386 je Minute, davon 84 % `tmux list-panes -a` | selbst gemessen (193 in 30 s, 162 davon tmux) |
| `git status` wie CodeDeck es aufruft | 32 ms; mit `--ignored=matching` 5 ms | selbst gemessen |
| Suche nach `@ai`-Markern (`git grep`) | 66 ms; mit einfacher Vorauswahl 8 ms | selbst gemessen |
| Commit-Verlauf mit `--shortstat` (60 Commits) | 264 ms; ohne 5 ms | Agent; bei 200 Commits selbst gemessen: 432 ms gegen 4 ms |
| Ein Aufruf von `codedeck hook` | 38 ms, 36 MB; lädt 129 Bibliotheken | Agent; Zahl der Bibliotheken selbst geprüft |
| Neuzeichnen des Fensters je Ereignis | 1.632 von 1.633 Komponenten, 13 bis 17 ms | Agent, in Chromium mit Beispieldaten |
| JavaScript-Bundle | ein Block mit 1.305 kB, davon 263 kB Editor (CodeMirror) | Agent, Datei selbst gesehen |

Einschränkungen: Die Zahlen zum Neuzeichnen stammen aus Chromium mit den kleinen Beispieldaten der Vorschau, nicht
aus WebKitGTK mit einem echten Projekt. Sie zeigen die Richtung, nicht den genauen Wert. In WebKitGTK selbst konnte
niemand ein Profil aufnehmen (das System erlaubt es nicht).

## 3. Performance: wo die Last entsteht

### 3.1 Je Projekt statt je Prozess (Backend)

- **Ein Thread je Projekt fragt alle 6 Sekunden den ganzen Rechner ab.** Jedes Projekt auf der Liste hat eine eigene
  „Brücke“ mit eigenem Thread (`bridge.rs:281-293`). Jeder fragt, welche Sessions laufen: Das startet
  `tmux list-panes -a` und liest die Sitzungsdateien der Werkzeuge, bevor geprüft wird, ob das Projekt überhaupt eine
  lebende Session hat (`bridge.rs:342-347`, `harness/codex.rs:306`). Die Antwort ist für alle 43 gleich; nur der
  Filter auf den Projektordner unterscheidet sich. Das sind die 330 tmux-Prozesse je Minute.
- **Der Verbrauch wird 43-mal verarbeitet.** Eine Verbrauchsmeldung der Statuszeile geht an jede Brücke
  (`hub.rs:137`), jede hat ihre eigene Kopie, schreibt dieselbe `usage.json` und meldet ihren ganzen Zustand neu
  (`bridge.rs:798-803`). Verbrauch gehört zu einem Konto, nicht zu einem Projekt.
- **Die Übersicht rechnet quadratisch.** Jedes Hook-Ereignis meldet „Übersicht geändert“ an alle Fenster
  (`bridge.rs:316`). Jedes sichtbare Fenster fragt dann den Stand aller Projekte ab, und für jedes einzelne wird
  `projects.json` neu gelesen und der Plan (ROADMAP, TODO) neu geparst (`windows.rs:228-262`). Bei 43 Projekten sind
  das je Ereignis und Fenster rund 43 Lesevorgänge der Projektliste und 43 Planzeilen (Befund der Agenten, aus dem
  Code hergeleitet).
- **Ein Thread je Projekt je Ereignis.** Jedes Hook-Ereignis startet 43 kurzlebige Threads (`hub.rs:147-150`); ein
  Session-Start hinterlässt 43 Threads, die 46 Sekunden schlafen, von denen 42 nichts tun (`bridge.rs:825-836`).

### 3.2 Bei jedem Ereignis alles (Frontend)

- **Das ganze Fenster zeichnet sich bei jeder Änderung neu.** Der Zustand liegt in `App`, und nirgends im Frontend
  gibt es `memo`. Ein Hook-Ereignis, das Überfahren einer Session-Karte, der 5-Sekunden-Takt: jedes Mal alle Spalten.
- **Jeder protokollierte Git-Befehl zeichnet das Fenster neu.** Das Git-Protokoll liegt im Wurzelzustand
  (`src/git.ts:112` und `:124`). Ein Arbeitsdiff sind 6 protokollierte Befehle. Eine gespeicherte Datei löst so nicht
  ein Neuzeichnen aus, sondern etwa 6 je geändertem Repository plus eines je Marker-Suche.
- **Der 5-Sekunden-Takt setzt den Status ohne Vergleich.** `setRepos(next)` läuft auch, wenn sich nichts geändert hat
  (`src/git.ts:84`): 12-mal je Minute das ganze Fenster für nichts.
- **Arbeit je Diff wird bei jedem Ereignis wiederholt.** Die Prüfregeln („Schau dir das an“) und die Schlüssel für
  „angesehen“ hängen in einer Berechnung, die auch von den Sessions abhängt (`src/uncommitted.ts:135-185`). Jedes
  Hook-Ereignis rechnet sie neu; bei einem Patch von 1 MB sind das rund 10 ms je Durchlauf (Befund des Agenten).
- **Das Journal wird bei jedem Hook-Ereignis ganz gelesen**, solange Werkbank oder Aktivität offen sind
  (`src/timeline.ts:25`, `journal.rs:142`). Bei diesem Projekt sind das 487 kB und 3.350 Zeilen.

### 3.3 Dasselbe mehrfach, und teurer als nötig

- **Drei Git-Aufrufe mit teuren Optionen** (alle selbst nachgemessen, Tabelle oben):
  - `git status --ignored` läuft durch jeden ignorierten Ordner (`git.rs:254`), alle 5 Sekunden je Fenster. Mit
    `--ignored=matching` kostet es ein Sechstel. Sichtbarer Unterschied: Ein Ordner, der nur Ignoriertes enthält,
    wird nicht mehr als Ganzes gemeldet, sondern seine ignorierten Unterordner.
  - Die Marker-Suche benutzt einen aufwendigen regulären Ausdruck (`markers.rs:28`). Eine einfache Vorauswahl auf
    `@ai` findet eine Obermenge in einem Achtel der Zeit; die genaue Entscheidung trifft ohnehin `marker_text`.
  - Der Commit-Verlauf holt mit `--shortstat` die Zeilenzahlen aller 60 Commits bei jedem Wechsel von HEAD und jedem
    Projektwechsel (`history.rs:151`). Die Zahlen eines Commits ändern sich nie und lassen sich je Hash merken.
- **Ein Schreiben in `.scratch/` löst die ganze Git-Runde aus:** 10 Git-Prozesse für einen Ordner, den Git ignoriert
  (`watch.rs:84-87`). Sessions legen dort ständig Entwürfe ab.
- **Jede Dateiänderung liest den Arbeitsdiff jedes geänderten Repositorys neu**, nicht nur des betroffenen
  (`src/uncommitted.ts:84` und `:96`). Mit den Sammelprojekten auf deiner Liste vervielfacht sich das.
- **Dieselben Daten, mehrere Leser:** das Projekt-Aussehen 6-mal, vorbereitete Prompts 3-mal, die Rechner-
  Einstellungen 4-mal je Änderung, Leitdateien und Plan je 2-mal (dabei wird das ganze Projekt bis zu viermal
  durchlaufen, `guides.rs:94-97`).
- **`pending_sessions` fragt alle 3 Sekunden tmux**, auch wenn nichts gestartet wurde und das Fenster verborgen ist
  (`src/pending.ts:38`).
- **Jeder Hook lädt die ganze Oberfläche.** `codedeck hook` ist dasselbe Programm wie die App: Bevor es das Ereignis
  weiterreicht, lädt das System 129 Bibliotheken (WebKit, GTK). Das kostet 38 ms bei jedem Bash und jedem Edit der KI,
  während die KI wartet. Ein eigenes kleines Programm käme auf wenige Millisekunden.

### 3.4 Einzelnes

- **Zwei Daueranimationen** (`.ai-dot`, `.working-pill` in `src/index.css:444-490`) bewegen `box-shadow`, was der
  Browser bei jedem Bild neu berechnen muss. In Chromium kostete das im Leerlauf 35-mal so viel wie alles Abfragen
  zusammen. Ob WebKitGTK sich genauso verhält, ist nicht gemessen; das könnte aber die 35 bis 40 % des Web-Prozesses
  erklären. Prüfen lässt es sich mit `top`, während eine Session in einem sichtbaren Fenster arbeitet.
- **Verborgene Werkzeuge sind 47 % des DOM.** Die Werkzeuge jeder Zeile sind immer da und nur versteckt
  (`RowTools.tsx`); sie zeichnen sich bei jedem Durchlauf mit.
- **Start:** Alle 43 Brücken werden vor dem ersten Fenster auf dem Hauptthread gebaut; jede liest ihr Journal ganz
  und startet tmux zweimal (`lib.rs:1850`, `bridge.rs:270-296`).
- **730 kB Icon-Daten** (`lucide.json`) werden geladen, sobald irgendein Projektzeichen gezeichnet wird, auch wenn es
  nur ein Buchstabe ist (`ProjectMark.tsx:16`).

## 4. Architektur

### 4.1 Was sauber ist

- **Die Grenze zu den KI-Werkzeugen hält.** Außerhalb von `harness/` kommt kein Werkzeugname vor; Fähigkeiten leiten
  sich aus den optionalen Teilen ab; Konformitätstests laufen über alle Adapter.
- **Git geht durch eine Stelle** mit gehärteter Umgebung, Whitelist der Aktionen und Protokoll. Snapshots benutzen
  einen eigenen Index und fassen den des Nutzers nie an.
- **Der Kern ist frei von Tauri und gut getestet:** `Inner::take_in` hat 19 Tests und gibt zurück, was zu tun ist,
  statt selbst zu handeln.
- **Die Grenze Frontend–Backend stimmt.** Alle 135 Befehle passen in Namen, Argumenten und Rückgabe zu ihrer
  Rust-Signatur; kein `invoke` steht außerhalb von `backend.ts`. Generierte Typen wären mehr Aufwand als Nutzen.
- **Strenge Typen und vollständige Übersetzung:** kein einziges `any`, keine fehlende Übersetzung bei 1.765 Texten,
  keine Komponente fragt nach dem Namen eines Werkzeugs.
- **Dateiwächter:** nicht rekursiv, nur geöffnete Ordner, gebündelt über 150 ms.
- **Vertrauensgrenzen:** Pfade werden aufgelöst und geprüft, der Socket ist nur für den Nutzer lesbar, Kommentare aus
  Dirq werden validiert.

### 4.2 Was nicht sauber ist

**Backend**

- **Speichern in JSON-Dateien: 14 Lader, 5 Schreibweisen, keine Sperre.** Jedes Modul liest und schreibt seine Datei
  selbst (`projects.rs:94`, `accounts.rs:56`, `identity.rs:207` und elf weitere). Eine kaputte Datei wird als leer
  gelesen; das nächste Speichern überschreibt sie dann. Bei `projects.json` heißt das: ein Syntaxfehler, dann ein
  hinzugefügtes Projekt, und die Liste hat einen Eintrag statt 43 (selbst am Code geprüft, `projects.rs:93-108`). Für
  die Dateien der Werkzeuge macht CodeDeck es richtig (bei Parse-Fehler nicht anfassen, einmalige Sicherung), für
  seine eigenen nicht.
- **Die einzige Sperre ist der Hauptthread.** Befehle, die Dateien schreiben, laufen absichtlich auf dem Hauptthread,
  damit sie nacheinander laufen (`lib.rs:121-124`). Das ist unvollständig, weil andere Threads dieselben Dateien
  schreiben, und es zwingt langsame Arbeit auf den UI-Thread: Ein großer Drop von Dateien friert alle Fenster ein
  (`lib.rs:609`).
- **Die Brücke trägt noch das alte Modell.** Sie ist seit D25 fest an ein Projekt gebunden, hat aber weiter ein
  wechselbares Projekt, 11 Aufrufe von `use_project` und zwei Prüfungen „hat das Projekt inzwischen gewechselt“
  (`bridge.rs:261`, `:351`, `:470`). Wer eine neue Methode schreibt, muss an etwas denken, das es nicht mehr gibt.
- **435 Zeilen Sitzungs- und Übergabelogik stehen in der Befehlsschicht** (`lib.rs:1279-1714`) und sind dort nicht
  testbar. Sonst ist `lib.rs` dünn.
- **Das zentrale Versprechen hat keinen Test seiner Verbindung:** „Snapshot vor dem ersten Schreiben, Snapshot am Ende
  der Runde“ ist in seinen Teilen getestet, aber `Bridge::handle`, das beides zusammensetzt, nicht.
- **Die zwei Adapter wiederholen ihr Handwerk:** Hooks eintragen, Einstellungen lesen, Sichern und Schreiben, Konten
  finden. `common.rs` hat 63 Zeilen; rund 120 Zeilen gehören dorthin.
- **„Wartet auf dich“ wird zweimal entschieden,** in Rust (`bridge.rs:125-136`) und in TypeScript
  (`src/attention.ts:27-44`), durch Kommentare im Gleichschritt gehalten. Für die Wege in eine Session gilt schon das
  bessere Muster: Das Backend entscheidet, das Frontend zeigt.

**Frontend**

- **25 handgeschriebene Abonnenten-Listen in drei Dialekten.** Jede geteilte Tatsache bringt 15 bis 20 kopierte
  Zeilen mit. Zwei der drei Dialekte können eine Änderung zwischen Zeichnen und Abonnieren verpassen.
- **Projekt, Git und Sessions wandern als Props** (80 Weitergaben), während Abgeleitetes schon über Kontext läuft.
  „Welches Projekt“ hat vier verschiedene Kanäle.
- **Der Dialograhmen ist sechsmal kopiert, „Klick daneben oder Esc schließt“ siebenmal.** Welche Ebene Esc bekommt,
  ist je Stelle anders gelöst.
- **`FilesPanel` und `Way` tun alles in einer Funktion** und geben jeder Zeile ein großes Bündel mit; deshalb lassen
  sich Zeilen nicht vom Neuzeichnen ausnehmen.
- **Nichts fängt einen Fehler beim Zeichnen.** Ein unerwarteter Wert in einer Ansicht leert das ganze Fenster eines
  Programms, das den ganzen Tag laufen soll. Rund 20 Aktionen (anheften, umbenennen) melden einen Fehlschlag nicht.
- **Die dokumentierten Bausteine sind tot:** `Section`, `Row`, `Document`, `Decision` aus `blocks.tsx` benutzt
  niemand; `AGENTS.md` nennt sie noch als Grundlage neuer Ansichten.

### 4.3 Ungenutztes Potenzial

- **Der eine Hub** könnte einen Takt für alle Projekte speisen statt 43.
- **„Backend entscheidet, Frontend zeigt“** gibt es für die Wege in eine Session; für „wartet auf dich“ noch nicht.
- **`fs_changed` kennt die geänderten Pfade** schon; die Leser von Git-Status, Diff und Markern nutzen sie nicht, um
  Unbetroffenes zu überspringen.
- **`window.perfStats()`** (`src/perf.ts`, „Diagnose kopieren“) misst Befehle in der echten App. Damit lässt sich
  jede Maßnahme vorher und nachher belegen.
- **React 19.3 ist installiert:** `useEffectEvent` ersetzt acht Hilfskonstruktionen mit Refs,
  `useSyncExternalStore` ist das richtige Fundament für den einen Speicher-Helfer.

## 5. Maßnahmen

Geordnet nach Verhältnis von Gewinn zu Aufwand. Aufwand: S = bis etwa eine Stunde, M = ein halber bis ein Tag.

### Paket A: weniger tun, je eine kleine Änderung

Jede Maßnahme steht für sich, Risiko gering.

| Nr. | Maßnahme | Wirkung | Aufwand |
|---|---|---|---|
| A1 | `look_at_remote` und `look_at_parked` kehren früh zurück, wenn das Projekt keine lebende Session hat | rund 330 tmux-Prozesse je Minute fallen weg | S |
| A2 | `git status --ignored=matching`; Remotes nur beim Neueinlesen | 32 → 5 ms alle 5 s je Fenster | S |
| A3 | Marker-Suche mit einfacher Vorauswahl; Zähldatei nur bei Änderung schreiben | 66 → 8 ms je Dateiänderung und Repository | S |
| A4 | Änderungen nur unter `.scratch/` lösen keine Git-Runde aus | 10 Git-Prozesse je Entwurf weniger | S |
| A5 | Git-Status vor `setRepos` vergleichen | 12 Neuzeichnungen je Minute im Leerlauf weg | S |
| A6 | `pending_sessions` nur abfragen, solange etwas gestartet und noch stumm ist | 20 tmux-Prozesse je Minute und Fenster weg | S |
| A7 | Journal nur bei Prompt und Rundenende neu lesen | kein Lesen von 487 kB je Hook-Ereignis | S |
| A8 | Nachlese-Thread und Ereignis-Threads nur für betroffene Projekte | 43 → 1 bis 2 Threads je Ereignis | S |
| A9 | Animationen nur über `opacity` | vermutlich der größte Teil der Last des Web-Prozesses; erst messen | S |
| A10 | `lucide.json` nur laden, wenn ein Zeichen ein Icon ist | 730 kB je Fenster weniger | S |
| A11 | Zeilenzahlen der Commits je Hash merken | 264 → 5 ms je Verlauf | S–M |

### Paket B: einmal je Prozess statt je Projekt

| Nr. | Maßnahme | Wirkung | Aufwand |
|---|---|---|---|
| B1 | Ein Takt für den Prozess: jedes Werkzeug einmal fragen, Ergebnis an die Brücken verteilen | 42 Threads weniger; ersetzt A1 dauerhaft | M |
| B2 | Ein Verbrauchsspeicher für den Prozess, ein Ereignis | 43 Dateischreibvorgänge und 43 Zustandsmeldungen je Verbrauchsänderung werden zu je einem | S–M |
| B3 | `overview_state`: Projektliste einmal lesen, Planzeile je Datei-Zeitstempel merken, nur melden, wenn sich Gezeigtes ändert | Übersicht rechnet linear statt quadratisch | M |
| B4 | Brücken beim Start nicht auf dem Hauptthread bauen; Journal erst beim ersten Schreiben kürzen | schnelleres erstes Fenster | M |

### Paket C: das Fenster zeichnet nur, was sich ändert

| Nr. | Maßnahme | Wirkung | Aufwand |
|---|---|---|---|
| C1 | Git-Protokoll in einen eigenen kleinen Speicher, den nur das Protokoll liest | rund 6 Neuzeichnungen je gespeicherter Datei und Repository weg | S |
| C2 | Überfahrene Session nicht im Wurzelzustand halten | kein Neuzeichnen beim Bewegen der Maus über die Liste | S–M |
| C3 | Berechnung je Diff von der je Session trennen; `ChangeRow` nimmt den vorhandenen Schlüssel | Prüfregeln laufen je Diff einmal statt je Ereignis | S |
| C4 | Arbeitsdiff nur für das Repository neu lesen, in dem sich etwas änderte | 6 Git-Prozesse je unbeteiligtem Repository weg | M |
| C5 | Eingaben stabil machen, dann `memo` auf die vier Spalten | ein Ereignis zeichnet nur die betroffene Spalte | M, mittleres Risiko (veraltete Ansicht bei Fehler) |
| C6 | Trennlinie schreibt beim Ziehen nur die CSS-Variable | kein Neuzeichnen je Mausbewegung | S |

### Paket D: ein Weg statt vieler (Architektur)

| Nr. | Maßnahme | Wirkung | Aufwand |
|---|---|---|---|
| D1 | Ein `store.rs` für alle JSON-Dateien: kaputte Datei wird beiseitegelegt und gemeldet, Schreiben mit Sperre je Datei | schließt das Risiko, die Projektliste zu verlieren; entfernt 14 Lader | M |
| D2 | Danach: schreibende Befehle vom Hauptthread nehmen | ein großer Drop friert kein Fenster mehr ein | S |
| D3 | Ein Speicher-Helfer im Frontend (rund 15 Zeilen) und gemeinsame Leser je Datum | rund 350 Zeilen weniger, mehrere Abfragen je Ereignis weniger | M |
| D4 | Kontext für Projekt, Git und Sessions | rund 80 Prop-Weitergaben weg | M |
| D5 | Ein Dialograhmen und ein `useDismiss` | rund 150 Zeilen weniger, Esc überall gleich | M, Tastatur je Dialog prüfen |
| D6 | Brücke fest an ihr Projekt: `use_project` und die Wechselprüfungen entfallen | 60 bis 80 Zeilen weniger | M |
| D7 | Sitzungslogik aus `lib.rs` in ein eigenes Modul; ein Test für die Snapshot-Verbindung | testbar; behebt zwei Fehler (Abschnitt 6) | M |
| D8 | „Wartet auf dich“ einmal im Backend entscheiden | eine Quelle für das zentrale Signal | S–M |
| D9 | Gemeinsames Handwerk der Adapter nach `common.rs` | rund 120 Zeilen weniger, dritter Adapter billiger | S–M |

### Paket E: aufräumen

- Toten Befehl `line_texts` samt `lineTexts` entfernen; der Registrierungstest soll prüfen, dass ein Wrapper auch
  benutzt wird.
- Tote Bausteine in `blocks.tsx` löschen, `AGENTS.md` berichtigen.
- 9 sicher tote und rund 76 vermutlich tote Schlüssel in `i18n.de.ts`; rund 60 unnötige Exporte.
- Veraltete Namen und Kommentare: „SIDEBAR“ für das Tastenkürzel, Rollen der entfernten Sessionpaare, der Ordner
  `~/.local/state/codedeck/pairs/`, den nichts mehr liest.
- Kleine Doppelungen zusammenlegen: Session-Name (10 Stellen), Pfadhelfer (44 Stellen inline), „jetzt in ms“
  (16 Stellen), X11-Aktivierung (2), Übersichtsfenster bauen (2).
- `enum Status` statt Zeichenketten für den Zustand einer Session (63 Vergleiche).

### Zwei Maßnahmen, die Code hinzufügen

- **Fehlergrenze je Spalte** und ein Fänger für unbehandelte Fehler: rund 40 Zeilen. Ohne sie leert ein Fehler in
  einer Ansicht das ganze Fenster.
- **Eigenes kleines Programm für den Hook:** 38 ms → wenige ms je Hook. Aufwand M, mittleres Risiko, weil Paketierung
  und der Hook-Befehl in den Einstellungen der Werkzeuge betroffen sind. Der einfache Weg (zweites Programm im selben
  Paket) ist ungeprüft.

## 6. Fehler, die dabei auffielen

| Fehler | Stelle (damals) | Stand (geprüft 2026-12-09) |
|---|---|---|
| Kaputte `projects.json` (ebenso Konten, Dateimarken, Sessions) wird beim nächsten Speichern überschrieben | `projects.rs:93-108` | behoben (E17: `store.rs` legt eine kaputte Datei beiseite und meldet sie) |
| Zwei Brücken schreiben `sessions.json` gleichzeitig über dieselbe Zwischendatei; bei einem Sammelprojekt über dem Projekt geht eine Änderung verloren | `hub.rs:147-150`, `bridge.rs:848` | behoben (E17: Sperre je Datei, `identity::save_to` liest unter der Sperre neu) |
| Konto beim Fortsetzen und beim Neustart in umgekehrter Reihenfolge gewählt; ein Neustart könnte das Gespräch im falschen Konto suchen | `lib.rs:1539` gegen `:1566` | behoben (E20: Fortsetzen und Neustart wählen über `sessions::account_to_go_on`) |
| Lesebefehle legen für ungeprüfte Pfade eine Brücke an; ein von der Liste genommenes Projekt entsteht beim nächsten Abfragen neu | `windows.rs:75-83`, sechs Befehle in `lib.rs` | behoben (E20: Lesebefehle nehmen `windows::known_bridge`, legen keine Brücke an) |
| Eine Stelle mit `lock().unwrap()` entgegen D25: ein vergiftetes Git-Protokoll bricht jeden späteren Git-Befehl ab | `git.rs:352` | behoben (E17: kein `lock().unwrap()` mehr außerhalb der Tests) |
| „In das Projekt verschoben: …“ bleibt nach einem Projektwechsel im anderen Projekt stehen | `scratch.ts:21`, `DraftsZone.tsx:158-172` | behoben (`useLastMove` zeigt die Meldung nur im Projekt, in dem verschoben wurde) |
| Ersatzname einer Session an drei Stellen aus den ersten 8 Zeichen der ID; Codex-IDs beginnen gleich, die Übersicht zeigt dann gleiche Namen | `OverviewApp.tsx:203`, `reference.ts:39`, `review.ts:175` | behoben (`shortId` nimmt die letzten 8 Zeichen) |
| „Angesehen“ und „Passt so“: mit zwei Fenstern überschreibt das zuletzt schreibende die Marken des anderen | `reviewed.ts:23-70`, `LookCard.tsx:97-115` | behoben (beide lesen vor jeder Änderung neu und folgen dem `storage`-Ereignis) |
| Zwei Texte ohne Übersetzung, eine Stelle mit `hover:underline` statt `action-text` | `FilesPanel.tsx:861`, `Way.tsx:204`, `OverviewApp.tsx:1207` | behoben (kein `hover:underline` mehr, jeder `t()`-Text hat eine Übersetzung) |
| In der Vorschau tun die Felder für den Ablauf der Entwürfe nichts (der Mock meldet keine Änderung) | `backend.ts:2857-2863` | behoben (der Mock meldet geänderte Einstellungen wie die App) |

## 7. Was nicht geprüft wurde

- Kein Profil in WebKitGTK: Wofür der Web-Prozess seine 35 bis 40 % braucht, ist hergeleitet, nicht gemessen.
- Ein Dateibaum mit 5.000 Dateien und die Kette nach `fs_changed` ließen sich in der Vorschau nicht nachstellen; diese
  Teile sind aus dem Code gelesen.
- Was der Hauptthread mit seinen 10 % tut, ist nicht aufgeschlüsselt.
- Der einfache Weg zum eigenen Hook-Programm wurde nicht gebaut.

## 8. Vorschlag zur Reihenfolge

1. **Paket A** zuerst: elf kleine Änderungen, die zusammen den größten Teil der Hintergrundlast nehmen. Vorher und
   nachher mit „Diagnose kopieren“ und `top` messen.
2. **D1 und die Fehler aus Abschnitt 6:** Der Verlust der Projektliste ist das einzige Risiko für deine Daten.
3. **C1, C3 und C5** für ein ruhigeres Fenster, dann **B1 bis B3**, damit die Last nicht mehr mit der Länge der
   Projektliste wächst.
4. **Paket D** (Rest) und **Paket E** nach Gelegenheit, jeweils wenn die Stelle ohnehin angefasst wird.
