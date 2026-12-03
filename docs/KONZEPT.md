# CodeDeck und Claude: wie es zusammenspielt

Dieses Dokument erklärt, was CodeDeck für dich als Anwender tut (Teil 1) und wie CodeDeck und
Claude Code dafür zusammenarbeiten (Teil 2). Teil 3 nennt die Lücken des heutigen Stands, Teil 4
beschreibt das abgestimmte Zielbild. Wie es umgesetzt wird, steht in `ROADMAP.md` und `docs/UMSETZUNG.md`; das hier ist das Warum
und das Wie im Großen.

Teil 1 und 2 beschreiben CodeDeck, wie es heute gebaut ist. Wo Teil 4 davon abweicht (Werkstatt,
Reiter, Sitzungen starten), gilt Teil 4 als Ziel. Anschauen lässt sich das Zielbild im Click-Dummy
unter `design/click-dummy/`.

Zwei Grundsätze gelten für alles, was CodeDeck tut, und an ihnen wird jede Funktion gemessen:

> **1. Sehen.** Du siehst jederzeit, was gerade geschieht und wie der Stand ist: was die KI tut,
> was sie geändert hat, was gesichert ist und was noch nicht.
>
> **2. Einfach bedienen.** CodeDeck und KI bedienst du ohne Nachdenken: keine Befehle lernen, keine
> Konfiguration von Hand, nichts, was du dir merken musst. Was du tun kannst, siehst du dort, wo du
> hinschaust.

---

# Teil 1: Was CodeDeck für dich tut

*Stand der heutigen App. Reiter, Startseite und Sitzungsverwaltung des Zielbilds stehen in Teil 4.*

## 1.1 Das Problem

Mit Claude Code arbeitest du im Terminal: Du schreibst, was du willst, und Claude liest Dateien,
schreibt Code, führt Befehle aus. Das ist mächtig, aber das Terminal zeigt dir nur einen
durchlaufenden Text. Nach einer Viertelstunde stellen sich Fragen, die das Terminal schlecht
beantwortet:

- **Was hat Claude eigentlich alles geändert?** Die Meldungen sind längst hochgescrollt.
- **Arbeitet Claude noch, oder wartet es auf mich?** Vielleicht steht seit fünf Minuten eine
  Rückfrage im anderen Fenster.
- **Ist das gut so, oder will ich zurück?** Und wohin zurück, wenn noch nichts committet war?
- **Was davon ist schon sicher?** Committet? Gepusht? Oder nur im Arbeitsverzeichnis?
- **Wie sage ich Claude „genau hier, diesen Absatz“,** ohne Pfade abzutippen und Stellen zu
  beschreiben?
- **Was läuft in den anderen Sitzungen,** die ich gestern oder in einem zweiten Terminal gestartet
  habe?

## 1.2 Die Aufteilung: Werkstatt und Leitstand

CodeDeck ersetzt Claude Code nicht und hat keinen eigenen Chat. Die Rollen sind klar getrennt:

```
┌────────────────────────────┐   ┌──────────────────────────────────────────────────────┐
│  Claude Code (Terminal)    │   │  CodeDeck                                            │
│  = die Werkstatt           │   │  = der Leitstand daneben                             │
│                            │   │                                                      │
│  Hier sprichst du mit      │   │  Hier siehst du, was dabei herauskommt, und          │
│  Claude und gibst Aufträge.│   │  greifst ein: prüfen, zurückgehen, Hinweise geben,   │
│                            │   │  committen.                                          │
│  > Bau den Limiter um …    │   │                                                      │
│  ● Edit src/limit.rs       │   │  (Aufbau siehe unten)                                │
│  ● Edit src/main.rs        │   │                                                      │
└────────────────────────────┘   └──────────────────────────────────────────────────────┘
```

Du redest mit Claude dort, wo du es gewohnt bist. CodeDeck läuft daneben als „stilles Radar“: Es
redet nicht dazwischen, es zeigt.

So ist CodeDeck aufgebaut:

```
┌─ Dateien ────────────┬─ Deck ──────────────────────────────────┬─ Sessions ──────────────┐
│ ▾ src            main│  Activity  Changes  Next prompt ②  …    │ Sessions                │
│   ● limit.rs         │ ┌──────────────────────────────────────┐│ ● Rate limiter fix      │
│   ● main.rs          │ │ Uncommitted changes                  ││   working · opus        │
│     util.rs          │ │  ~ src/limit.rs   +40 −12            ││   limit.rs, main.rs     │
│ ▸ docs               │ │  ~ src/main.rs    +3  −1             ││ ○ Doku überarbeiten     │
│   README.md          │ │                                      ││   turn done             │
│                      │ │  (Diff der gewählten Datei)          ││                         │
│                      │ │                                      ││ Next prompt             │
│  ● = von Claude      │ └──────────────────────────────────────┘│   📄 docs/api.md        │
│      geändert        │ Trail │ ● jetzt  ⚓ vor Claudes Runde    │   for: any session      │
├──────────────────────┴───────┴──────────────────────────────────┴─────────────────────────┤
│ main ↑1 · Claude: 1 working                                    git status --porcelain … │
└───────────────────────────────────────────────────────────────────────────────────────────┘
```

- **Links, die Dateien:** der Projektbaum. Was Claude geändert hat, trägt einen Punkt.
- **Mitte, das Deck:** die Änderungen (was ist anders, als Baum oder als Diff), die Dokumente mit
  Hinweisen für Claude, und am linken Rand der **Trail**, die Zeitleiste des Projekts.
- **Rechts, Sessions und Next prompt:** welche Claude-Sitzungen im Projekt arbeiten und was sie tun;
  darunter, was an deinen nächsten Prompt angehängt wird.
- **Unten, die Statusleiste:** Branch, Zustand von Claude in einem Wort, der letzte Git-Befehl.

## 1.3 Ein Vormittag mit CodeDeck

Die folgenden Szenen zeigen, wie sich die Arbeit anfühlt. In jeder steht, was du tust, was du
siehst, und welcher der beiden Grundsätze dabei greift.

### Szene 1: Ankommen

Du öffnest CodeDeck im Projekt. Rechts stehen schon die Sitzungen von gestern Abend, mit dem
Titel, den Claude Code ihnen gegeben hat („Rate limiter fix“), dem Modell und den Dateien, die sie
geschrieben haben. Im Dateibaum tragen diese Dateien einen Punkt. Auf dem Trail siehst du, was
davon committet ist und was nicht.

*Sehen:* Du weißt in zwei Sekunden, wo du gestern aufgehört hast, ohne ein Terminal hochzuscrollen.

### Szene 2: Einen Auftrag geben

Im Terminal schreibst du: „Bau den Limiter auf Token-Bucket um.“ In CodeDeck pulsiert die Sitzung
rechts: **working**. Sobald Claude die erste Datei anfasst, erscheint auf dem Trail ein **⚓ Snapshot**:
CodeDeck hat den Stand unmittelbar *davor* gesichert. Dann bekommt `limit.rs` im Baum seinen Punkt,
die Sitzung listet die Datei, die Trail-Linie oben wird amber: Hier gibt es Änderungen, die noch
nirgends gesichert sind außer im Snapshot.

*Sehen:* Du verfolgst live, welche Dateien Claude anfasst. *Einfach:* Du hast nichts dafür getan,
der Snapshot entsteht von selbst.

### Szene 3: Claude wartet auf dich

Claude will einen Befehl ausführen und fragt um Erlaubnis. Du bist gerade in einem anderen
Fenster. In CodeDeck wird der Punkt der Sitzung orange: **waiting for you**, darunter steht, worauf
sie wartet; die Statusleiste zeigt es auch.

*Sehen:* Keine Sitzung wartet mehr unbemerkt minutenlang auf eine Antwort.

### Szene 4: Das Ergebnis prüfen

Die Sitzung meldet **turn done**. Du klickst rechts auf `limit.rs`, und das Deck zeigt den Diff.
Die Ansicht **Changes → Structure** zeigt dir als Baum, was neu, gelöscht, verschoben oder geändert
ist, also die Form der Änderung statt hundert Zeilen Diff. Wer es nebeneinander will, öffnet den
Diff mit einem Knopf in Dirq.

*Sehen:* Erst die Übersicht, dann das Detail. *Einfach:* Ein Klick auf die Datei, wo immer sie steht.

### Szene 5: Das war nichts, zurück

Der Umbau gefällt dir nicht. Du klickst auf dem Trail auf den ⚓ von vorhin: CodeDeck zeigt, was
sich seitdem geändert hat, und bietet **Go back to here** an. Nach einer Rückfrage stehen die
Dateien wieder wie vor Claudes Runde, auch neu angelegte sind wieder weg. Vorher hat CodeDeck den
aktuellen Stand selbst noch einmal gesichert (↶ auf dem Trail): Wenn du es dir anders überlegst,
gehst du damit wieder vorwärts.

*Sehen:* Du siehst vorher, was zurückgenommen wird. *Einfach:* Kein `git stash`, kein
`git checkout --`, kein Risiko, etwas endgültig zu verlieren.

### Szene 6: Hinweise direkt im Dokument

Du liest `docs/api.md` in deinem Editor und denkst: „Dieser Absatz braucht ein Beispiel.“ Statt es
Claude umständlich zu beschreiben, schreibst du an die Stelle:

```markdown
<!-- @ai: Hier ein kurzes Beispiel mit curl ergänzen -->
```

Der Reiter **Next prompt** zeigt sofort eine ①. Dort stehen alle solchen Hinweise des Projekts mit Datei und
Zeile. Du klickst **Attach**. Beim nächsten Prompt, den du im Terminal abschickst (auch nur
„mach weiter“), bekommt Claude die Hinweise mitgeliefert und arbeitet sie ab. Sind die Kommentare
danach aus den Dateien verschwunden, zeigt Next prompt **1 of 1 done**.

*Einfach:* Du markierst dort, wo du gerade liest, in deinem gewohnten Editor. *Sehen:* Du siehst,
was übergeben ist, was wartet und was erledigt ist.

### Szene 7: Claude gezielt auf Dateien lenken

Für den nächsten Schritt soll Claude sich an `docs/api.md` und dem Ordner `src/http/` orientieren.
Du ziehst beide auf **Next prompt** (oder klickst im Baum die Büroklammer); damit sind sie angehängt.
Mit dem nächsten Prompt bekommt Claude die Pfade und liest selbst, was es braucht. Bis dahin stehen
sie in „Next prompt“, und du kannst jeden Anhang wieder entfernen.

*Einfach:* Ziehen statt Pfade tippen. *Sehen:* Claude bekommt nie heimlich Kontext. Nur was du
ausdrücklich übergibst, und du siehst, dass es wartet.

### Szene 8: Sichern

Du committest (Klick auf den Branch am Repo-Ordner oder in der Statusleiste; vor dem Ausführen
zeigt CodeDeck den genauen Git-Befehl). Die Trail-Linie wird gestrichelt amber: committet, aber
nur auf deinem Rechner. Nach dem Push wird sie ruhig grau, und am obersten Commit steht `origin`.

*Sehen:* Die Farbe der Linie sagt dir ohne Lesen, wie sicher deine Arbeit gerade ist.

## 1.4 Der Mehrwert auf einen Blick

| Deine Frage | Im Terminal allein | In CodeDeck |
|---|---|---|
| Was hat Claude geändert? | Hochscrollen, `git status` | Punkte im Baum, Liste je Sitzung, Changes-Ansicht |
| Arbeitet Claude oder wartet es? | Ins richtige Terminal schauen | Status je Sitzung, orange bei Rückfrage |
| Wie komme ich zurück? | `git stash`/`checkout`, nur für Committetes sicher | ⚓ vor jeder Runde, „Go back“, auch wieder vorwärts |
| Wie sicher ist meine Arbeit? | `git status`, `git log origin..` | Drei Farben auf dem Trail |
| Wie zeige ich Claude eine Stelle? | Pfad und Stelle beschreiben | `@ai`-Kommentar an die Stelle, „Attach“ |
| Was sieht Claude zusätzlich? | Unklar | Nur was an den nächsten Prompt angehängt ist (sichtbar bis zum Absenden), und die festen Startregeln |
| Was lief gestern, was läuft parallel? | Mehrere Terminals durchsehen | Alle Sitzungen des Projekts rechts, mit Titel |

## 1.5 Was CodeDeck bewusst nicht tut

- **Keinen eigenen Chat.** Mit Claude sprichst du in Claude Code. Zwei Orte zum Reden wären einer
  zu viel.
- **Keinen Editor.** Gelesen und bearbeitet wird in den Programmen, die du dafür hast (für viele
  Formate die Qiew-Viewer).
- **Keinen Kontext ohne dein Zutun.** Claude bekommt von CodeDeck nur, was du übergibst. Im Zielbild
  kommen wenige feste Startregeln hinzu, die du wörtlich einsehen kannst (4.5).
- **Nichts an Git vorbei.** Jeder Git-Befehl läuft sichtbar über die Kommandozeile und steht im
  Protokoll; deine Branches und dein Index bleiben unberührt, auch beim Sichern.
- **Die KI nicht ausbremsen.** Claude schreibt direkt („optimistic flow“), es gibt keine
  Genehmigungsschleife je Änderung. Abgesichert wird durch die Snapshots: lieber hinterher einfach
  zurück, als vorher jedes Mal fragen.

---

# Teil 2: Wie CodeDeck und Claude zusammenarbeiten

*Stand der heutigen App. Hooks, Logs, Git und Übergabe bleiben im Zielbild die Grundlage; hinzu kommen
tmux und die Startregeln (Teil 4).*

## 2.1 Die Beteiligten und ihre Wege

```
                         du
            ┌────────────┴─────────────┐
            │ tippst Aufträge          │ schaust, prüfst, klickst
            ▼                          ▼
     ┌─────────────┐  ① Hooks    ┌─────────────┐
     │ Claude Code │ ──────────▶ │  CodeDeck   │
     │             │ ◀────────── │             │
     │             │ ④ Übergabe  │             │
     └──────┬──────┘  (mit dem   └──┬───────┬──┘
            │        nächsten Prompt)│       │
            │ schreibt Dateien       │ ③ Git │ ② Logs lesen
            ▼                        ▼       ▼
     ┌──────────────────────────────────┐  ┌──────────────────────┐
     │ Projekt: Dateien + Git-Repos     │  │ Claude-Code-Logs     │
     │ (+ Snapshots unter refs/codedeck/)   │  │ (~/.claude/projects) │
     └──────────────────────────────────┘  └──────────────────────┘
```

CodeDeck hat vier Wege, um zu wissen, was geschieht, und einen, um etwas zurückzugeben:

1. **Hooks: Claude meldet sich.** In festen Momenten (Prompt abgeschickt, gleich wird
   geschrieben, wartet auf dich, Runde fertig) ruft Claude Code ein kleines Programm auf, das
   CodeDeck Bescheid gibt. Das ist der Live-Kanal.
2. **Logs: CodeDeck liest nach.** Claude Code schreibt jede Sitzung in eine Logdatei. Daraus holt
   CodeDeck Titel, Modell und geschriebene Dateien, auch für Sitzungen, die schon liefen, bevor
   CodeDeck offen war.
3. **Git: die Wahrheit über die Dateien.** Was wirklich geändert, committet und gepusht ist, sagt
   Git. Darauf beruhen Trail, Changes und Snapshots.
4. **Anhänge: CodeDeck gibt Claude etwas mit.** Den Prompt schreibst du in Claude; CodeDeck hängt
   angepinnte Dateien, Zeilenkommentare und Hinweise an deinen nächsten Prompt an.

Der Dateiwächter kommt als Hilfe dazu: Ändert sich eine Datei, schaut CodeDeck sofort neu nach,
egal ob Claude, du oder ein anderes Programm sie geändert hat.

## 2.2 Hooks: wie Claude CodeDeck Bescheid gibt

Claude Code kann in seiner Konfiguration (`settings.json`) für bestimmte Ereignisse einen Befehl
eintragen, einen „Hook“. **Connect** in CodeDeck (Statusleiste → *Claude*) trägt dort den Befehl
`codeck hook` ein; vorher wird die Datei als `settings.json.before-codedeck` gesichert,
**Disconnect** trägt ihn wieder aus.

Bei jedem Ereignis startet Claude Code `codeck hook` kurz und gibt ihm eine Beschreibung des
Ereignisses mit (welche Sitzung, welches Verzeichnis, welches Werkzeug, welche Datei, ohne
Dateiinhalte). `codeck hook` reicht das an jedes offene CodeDeck-Fenster weiter, und jedes
Fenster nimmt nur, was sein Projekt betrifft.

| Ereignis bei Claude Code | Was CodeDeck daraus macht | Was du siehst |
|---|---|---|
| Sitzung beginnt | Sitzung anlegen, Log lesen | Neue Zeile rechts |
| Prompt abgeschickt | Status *working*; wartende Übergabe ausliefern | Punkt pulsiert; Übergabe verschwindet aus „wartet“ |
| Gleich wird geschrieben (Edit, Write, Bash) | Beim ersten Mal in der Runde: Snapshot setzen | ⚓ auf dem Trail |
| Wurde geschrieben | Datei der Sitzung zuordnen, neu nachsehen | Punkt im Baum, Datei unter der Sitzung |
| Claude braucht dich | Status *waiting*, mit Grund | Orange, „waiting for you“ |
| Runde fertig | Status *turn done*, Log nachlesen (Titel); hat die Runde etwas geändert: Snapshot für ihr Ende, mit Claudes Abschlussnachricht | Grau, Titel aktualisiert, ⚑ auf dem Trail, „Turn n“ in Changes |
| Sitzung endet | Status *ended* | Zeile wird blass |

Zwei Dinge sind dabei wichtig:

- **Ohne CodeDeck passiert nichts.** Ist kein Fenster offen, beendet sich `codeck hook` sofort.
  Claude Code arbeitet dann wie immer.
- **CodeDeck bremst Claude nicht.** Der Hook antwortet sofort; nur beim Snapshot wartet Claude die
  Sekundenbruchteile, bis der Stand gesichert ist, denn darum geht es ja: *vor* dem Schreiben.

## 2.3 Eine Runde Schritt für Schritt

So läuft Szene 2 und 5 technisch ab:

```
 du             Claude Code           codeck hook          CodeDeck-Fenster        Git
 │ Prompt ───────▶│                        │                      │                   │
 │                │── Prompt abgeschickt ─▶│── weiterreichen ────▶│ working           │
 │                │◀─ (Übergabe, falls da) │◀─────────────────────│                   │
 │                │ denkt nach …           │                      │                   │
 │                │── gleich: Edit ───────▶│─────────────────────▶│ erste Änderung    │
 │                │                        │                      │ dieser Runde? ───▶│ Snapshot sichern
 │                │◀─────────────────────── OK ───────────────────│◀──────────────────│ (refs/codedeck/…)
 │                │ schreibt limit.rs      │                      │                   │
 │                │── geschrieben ────────▶│─────────────────────▶│ ● limit.rs        │
 │                │── gleich: Edit ───────▶│─────────────────────▶│ (schon gesichert) │
 │                │ schreibt main.rs       │                      │                   │
 │                │── fertig ─────────────▶│─────────────────────▶│ turn done,        │
 │                │                        │                      │ Log nachlesen     │
 │ prüft in CodeDeck, klickt ⚓, „Go back“ ─────────────────────────▶│ Stand sichern (↶) │
 │                │                        │                      │ Dateien zurück ──▶│ wie im Snapshot
```

## 2.4 Der Rückweg: warum „mit dem nächsten Prompt“

CodeDeck kann nicht in Claudes Terminal tippen, und das soll es auch nicht: Du sollst immer wissen,
was Claude gesagt bekommt. Claude Code erlaubt aber eines: Beim Ereignis „Prompt abgeschickt“ darf
der Hook Text anhängen, den Claude zusammen mit deinem Prompt liest. Genau das nutzt CodeDeck.

Hängst du etwas an (**Attach**, Büroklammer, Zeilenkommentar), legt CodeDeck den Text bereit. Schickst du den nächsten Prompt ab,
holt `codeck hook` ihn ab und gibt ihn mit. Zu deinem Prompt „Mach weiter.“ bekommt Claude dann
diesen Text (so baut CodeDeck ihn heute):

```
Work in these comments that I left for you in files of this project (lines beginning with `@ai`, or with a comment that begins with it).
Change the text around each one as it asks, then remove the comment. Leave a comment in place if you are unsure, and tell me why.

- docs/api.md:42: Hier ein kurzes Beispiel mit curl ergänzen

For my next request, focus on these parts of the project; read them as far as you need:

- docs/api.md
- src/http/ (folder)
```

- Mehrere Anhänge (Dateien, Änderungen, Zeilenkommentare, Hinweise) können gleichzeitig warten; alle gehen mit demselben Prompt raus.
- Auch eine **Änderung** lässt sich anhängen (Büroklammer an einer Runde, einem Commit, einem Snapshot, einem
  Vergleich oder an einer Datei darin). Angehängt wird nicht der Diff, sondern der Git-Befehl, der ihn zeigt,
  z. B. „Turn 2: `git diff 3f2a… 9c1b…`“; Claude liest selbst, was es braucht. Eine neue Datei, die Git noch
  nicht kennt, steht nicht in `git diff`; sie wird deshalb als Pfad angehängt.
- Was angehängt ist, sieht man an drei Stellen: in „Next prompt“ (rechts und im Reiter), am Ursprung (Büroklammer
  im Dateibaum und an der Änderung, „attached“ an Zeile und Hinweis) und danach je Sitzung unter „Got from
  CodeDeck“.
- Einheitliche Begriffe (D20, D21): Es gibt einen Vorgang, **anhängen** („Attach“), und einen Ort, **Next prompt**
  (Reiter ausführlich, rechte Spalte kurz). Anpinnen ist anhängen, es gibt keine Sammelliste davor. Was jede
  Sitzung beim Start bekommt (Startregeln), ist kein Anhang und steht getrennt.
- Übergeben werden **Pfade, keine Inhalte**: Claude liest selbst, was es braucht. Das hält den
  Prompt klein und Claude auf dem aktuellen Stand.
- Bis zur Abholung siehst du die wartende Übergabe und kannst sie zurücknehmen.
- Wer sie bekommt, wählst du: „any session“ (die Sitzung im Projekt, die zuerst einen Prompt schickt) oder
  eine bestimmte. Kommentierst du eine Zeile in einer Runde, ist deren Sitzung vorgewählt. Endet die
  gewählte Sitzung, geht die Übergabe an jede, und CodeDeck sagt es.
- Als Hinweis zählt eine Zeile, die mit `@ai` beginnt (Leerraum davor zählt nicht), oder mit einem
  Kommentar, der mit `@ai` beginnt: nach `<!--`, `//`, `/*`, `*`, `#`, `--`, `;` oder `%`. Nach `@ai` folgt
  Leerraum, ein Doppelpunkt oder nichts (`@ai.tool` ist kein Hinweis). Steht davor
  anderer Text, ist es kein Hinweis; so werden Texte *über* die Schreibweise (Code, Doku) nicht
  mitgezählt, und Beispiele in Markdown-Codeblöcken auch nicht.
- „Erledigt“ ist ein Kommentar, den CodeDeck seit dem letzten Commit offen gesehen hat und der dann aus der Datei
  verschwunden ist (die KI löscht ihn, Startregel) oder abgehakt wurde (`@ai#erledigt`, Marq und Hyqe). Gezählt wird
  `@ai offen/alle` an Datei, Ordner und Steckbrief, „@ai 3 erledigt“ an der Sitzung, die ihn gelöscht hat; der
  nächste Commit lässt die erledigten gehen (E6).
- Seit E6 schreibt CodeDeck Kommentare selbst als `@ai` in die Datei, in der Kommentarform der Sprache über die
  Zeile (JSON als `/* @ai: … */`; in Markdown an der Stelle, die das Rendering nicht ändert, wie Marq): am Diff, aus
  Dirq und mit „Nachfragen“ bei „Schau dir das an“. „Referenz mit Kommentaren“ (Datei, Ordner) nennt die offenen
  Kommentare mit ihren Zeilen und was damit zu tun ist.

## 2.5 Snapshots: sichern, ohne Git durcheinanderzubringen

Ein Snapshot ist eine vollständige Kopie des Arbeitsverzeichnisses eines Repos, auch mit
neuen, noch nicht hinzugefügten Dateien. Damit dein echter Stand unberührt bleibt, geht CodeDeck so
vor:

```
 echter Index ──kopieren──▶ Kopie ──(alle Dateien hinzu)──▶ Baum ──▶ Commit ──▶ refs/codedeck/snapshots/<zeit>
      │                                                                              │
      └── bleibt unverändert; Branch, Staging, Push: alles wie vorher                 └── nur CodeDeck schaut hier hin
```

- Die Snapshots hängen an keinem Branch, werden nie gepusht und tauchen nur in `git log --all` auf.
- Es gibt nur ein Wort dafür, drei Arten, an ihrem Zeichen und ihrer Rolle zu erkennen: ⚓ vor der Runde (in
  der Zeitleiste ▲), ⚑ am Ende der Runde, ↶ vor dem Zurückgehen. (Früher hieß der ⚓ „Anker“; das Wort ist
  weggefallen, weil es neben „Snapshot“ dasselbe Ding zweimal benannte.)
- Es gibt sie nur, wo es etwas zu sichern gibt: je Runde und Repo ein Snapshot vor der ersten
  Änderung (⚓) und, wenn die Runde etwas geändert hat, einer an ihrem Ende (⚑). Die beiden grenzen
  die Runde ab: Was dazwischen liegt, hat sie geändert. Der Snapshot am Ende trägt Claudes
  Abschlussnachricht. Gleiche Stände werden zusammengelegt (die nächste Runde beginnt dann am Ende
  der vorigen); 50 je Repo bleiben 14 Tage.
- **Go back** sichert zuerst den aktuellen Stand als eigenen Snapshot (↶) und stellt dann die Dateien
  her. Zurückgehen ist also selbst wieder rückgängig zu machen.

## 2.6 Mehrere Fenster, Sitzungen und Konfigurationen

- **Jedes CodeDeck-Fenster** hat eine eigene Empfangsstelle (einen Socket). `codeck hook` meldet
  an alle, jedes Fenster filtert nach seinem Projekt. Zwei Projekte nebeneinander stören sich nicht.
- **Mehrere Sitzungen im selben Projekt** erscheinen nebeneinander rechts, jede mit ihren Dateien.
  Der Filter *only this session* zeigt auf dem Trail nur die Snapshots einer Sitzung.
  Jede Sitzung trägt eine eigene Farbe und einen Kurznamen (A, B, C …), überall gleich: als Schild in
  der Liste, am Snapshot auf dem Trail, im Kopf eines Sicherungspunkts, am Punkt im Dateibaum. Fährst du
  über eine Sitzung in der Liste, treten ihre Snapshots und Dateien hervor, der Rest tritt zurück. Die
  Liste steht in der Reihenfolge, in der die Sitzungen kamen (neueste oben), und springt nicht. Über
  den Stift gibst du einer Sitzung einen eigenen Titel und Kurznamen; beides bleibt je Projekt erhalten.
- **Mehrere Claude-Konfigurationen** (z. B. `~/.claude` und ein privates `~/.claude-private`):
  Eine Sitzung meldet sich nur über die Konfiguration, mit der sie läuft. Deshalb listet *Connect*
  jede Konfiguration einzeln.

## 2.7 Und andere KI-Werkzeuge?

Der Kern von CodeDeck hängt nicht an Claude: Trail, Changes, Snapshots beim Zurückgehen, Docs-Hinweise
zum Kopieren funktionieren mit jedem Werkzeug, das Dateien schreibt. Was sich ändert, ist nur der
Live-Kanal. Damit ein anderes Werkzeug genauso eingebunden ist, braucht es:

| Was CodeDeck braucht | Wofür | Ohne das |
|---|---|---|
| Ereignis „gleich wird geschrieben“, auf das das Werkzeug wartet | Snapshot *vor* der Änderung | Snapshot nur von Hand oder beim nächsten Ereignis, also zu spät |
| Ereignisse „arbeitet / wartet / fertig“ | Status je Sitzung | Kein Live-Status, nur Änderungen über den Dateiwächter |
| Text an den nächsten Prompt anhängen | Übergabe | „Copy task“ und selbst einfügen |
| Logs mit Titel und Dateien | Sitzungen von vorher | Nur Sitzungen ab dem Verbinden |

Die Ereignisse, die CodeDeck intern verarbeitet, sind schon unabhängig von Claude formuliert. Für
ein weiteres Werkzeug käme nur ein Übersetzer dazu, der dessen Hooks in diese Ereignisse übersetzt
(im Plan: „Kapselung der KI-Anbindung“, Schritt 1.2 und „Später“). Wie das genau geht, steht in 2.8.

## 2.8 So kommt ein Werkzeug dazu

Für Entwicklerinnen und Entwickler. Ein Werkzeug ist ein **Adapter**: eine Datei `src-tauri/src/harness/<id>.rs`
mit einer Struktur, die den Trait `Harness` (`harness/mod.rs`) erfüllt. Adapter werden mitkompiliert, es gibt keine
Plugins. Alles Werkzeugspezifische steht nur dort: Namen von Ereignissen und Feldern, Konfigurationsdateien,
Logformat, Programmname. Der Rest von CodeDeck kennt nur neutrale Ereignisse und Fähigkeiten.

**Der Weg der Ereignisse.** Das Werkzeug ruft bei jedem Schritt `codedeck hook --harness <id>` auf und gibt seine
Rohmeldung als JSON auf stdin. Der Adapter übersetzt sie (`translate`) in ein `Event`; der Socket verteilt es an
alle Fenster. Was stdout des Hooks bekommt (Übergabe, Startregeln), baut `reply`. Kennt das Werkzeug keine Hooks,
sondern Plugins oder einen Server, ruft ein kleines Plugin des Werkzeugs `codedeck hook --harness <id>` auf. Der Weg
bleibt derselbe.

**Rohbau in fünf Schritten:**

1. `harness/<id>.rs` anlegen, `mod <id>;` in `harness/mod.rs`, den Adapter in `all()` eintragen. Als Vorlage dient
   `harness/fake.rs` (`Fake`: nur das Nötigste, `Starter`: mit Startbefehl).
2. **Pflicht:** `id` (für `--harness`), `name` und `short_name` (Texte, Knöpfe), `declared` (Fähigkeiten, siehe
   unten), `connections`/`connect` (Hooks je Konto ein- und austragen), `translate`, `reply`, `past_sessions`,
   `read_log`. Wer nichts davon kann, gibt leer zurück; `connect` sagt dann in Worten, warum nicht.
3. **Nach Bedarf**, alle mit leerem Rückfall: `cut_short`, `account_kind`, `is_own_file`, `instruction_files`,
   `page_hosts`, `hook_review` (wo der Nutzer neue Hooks freigibt; dann meldet `connections` je Konto in
   `Connection::review`, wie viele freigegeben sind), `connect_also` (ein Satz, was „Verbinden“ außer den Hooks
   ändert), `remote_link`. Läuft der Hook nicht im Prozess
   der Sitzung (ein gemeinsamer Server des Werkzeugs), sagt `own_process` das, und `locate` findet die Sitzung auf
   anderem Weg (Codex: Sitzungs-ID im Titel des tmux-Panes).
   **Optionale Teile**, je ein eigener Trait, den der Adapter über eine Methode herausgibt: `launcher()` →
   `Launcher` (Starten und Fortsetzen, tmux übernimmt der Kern; `Launched::keeps_id` sagt, ob das Werkzeug
   CodeDecks Sitzungs-ID übernimmt; `running`; `waits_for_prompt` für ein Werkzeug, das sich erst mit dem ersten
   Prompt meldet), `desktop()` → `Desktop` (Sitzung in der Desktop-App, Profile),
   `background()` → `BackgroundJobs` (Sitzungen im Hintergrund, `attach`), `allowance()` → `Allowance`
   (Verbrauch über eine Statuszeile oder mit den Hooks).
4. `samples()` (nur in Tests) mit Rohmeldungen, wie das Werkzeug sie schickt, mindestens eine je Ereignisart.
5. `cargo test`: Der Konformitätstest in `harness/mod.rs` prüft jeden Adapter.

**Fähigkeiten.** Die Oberfläche bietet nur an, was in `Capabilities` steht; ein fehlendes Angebot fällt leise weg.

| Fähigkeit | Woher | Ohne sie |
|---|---|---|
| `live_status` | erklärt: meldet Start, Prompt, Warten, Rundenende, Ende | Sitzungen nur aus dem Log, unter „Früher“ |
| `before_write` | erklärt: meldet vor dem Schreiben und wartet | keine Snapshots vor der Runde |
| `attach` | erklärt: `WithNextPrompt`, `Clipboard` oder `None` | Kopieren statt Anhängen |
| `start_rules` | erklärt | keine Startregeln |
| `past_sessions` | erklärt | nur Sitzungen ab dem Verbinden |
| `usage` | **aus dem Teil** `allowance()` | kein Verbrauch |
| `desktop_profiles` | **aus dem Teil** `desktop()`, wenn es `new_profile` kann | keine Profile in den Einstellungen |
| `desktop` | **aus dem Teil** `desktop()` | kein Knopf „Desktop“ |
| `launch` | **aus dem Teil** `launcher()` | kein ▶, ＋, „Fortsetzen“, „Neu starten“ |
| `background` | **aus dem Teil** `background()` | keine Terminal-Tür für Hintergrund-Sitzungen |

Fähigkeiten aus einem Teil trägt der Adapter nicht ein: `capabilities()` fragt, ob er den Teil hat; so können Fähigkeit und Methode nicht auseinanderlaufen. Was eine Sitzung konkret
anbietet (Türen, Aktionen), entscheidet `doors::ways` aus Werkzeug, Rechner (`platform.rs`), Ort und Eigentum.

**Konten.** Ein Konto ist bei Claude Code und Codex ein Konfigurationsordner (`connections`). Ein Werkzeug ohne Konten liefert
keine; seine Sitzungen starten dann ohne Konto, mit der Standardkonfiguration des Werkzeugs. Gestartet wird mit dem
Werkzeug des zuletzt gewählten Kontos des Projekts, sonst mit dem ersten installierten startfähigen (`projects::start_with`);
danach richten sich auch Namen und Angebote im Fenster (`AssistantState.harness`). Das Konto einer Session kommt aus ihrer
Meldung, für eine nur aus dem Protokoll bekannte aus dem Ordner ihres Protokolls (`SessionInfo.account`).

**Regeln.**

- Außerhalb des Adapters kommen weder der Name des Werkzeugs noch Feldnamen seiner Meldungen vor. Texte nehmen
  `name`/`short_name`.
- Der Adapter beobachtet und übersetzt nur. Er tippt nie in eine Sitzung, und er startet nichts selbst.
- Der Hook gibt außer `reply` nichts aus und endet immer mit Exit-Code 0.
- In der Browser-Vorschau zeigt `?tool=minimal` ein Werkzeug mit wenigen Fähigkeiten. So ist zu sehen, dass nichts
  angeboten wird, was es nicht kann.

---

# Teil 3: Wo es die beiden Grundsätze schon erfüllt, und wo nicht

Ehrliche Bestandsaufnahme der heutigen App vom 2026-11-15. Wo das Zielbild die Lücke schließt, steht
unter den Tabellen.

## Sehen

| Erfüllt | Lücke |
|---|---|
| Status je Sitzung, live, mit Grund beim Warten | Sitzungen, die nur aus den Logs bekannt sind (ohne Hook), zeigen immer *turn done*, auch wenn sie gerade arbeiten |
| Geänderte Dateien im Baum und je Sitzung | Nicht zu sehen, *was Claude gerade vorhat* (welcher Befehl als Nächstes läuft); das steht nur im Terminal |
| Trail mit drei Zonen, Snapshots vor und nach jeder Runde | Innerhalb einer Runde gibt es keine Zwischenstände. Arbeiten zwei Sitzungen gleichzeitig oder änderst du während einer Runde selbst etwas, steht das im selben Diff |
| Wartende Übergabe ist sichtbar | Keine Bestätigung, dass sie angekommen ist; sie verschwindet nur aus „wartet“ |
| Jeder Git-Befehl im Protokoll | Verbrauch und Limits von Claude unbekannt (Schritt 2.4 im Plan, Datenquelle offen) |

## Einfach bedienen

| Erfüllt | Lücke |
|---|---|
| Ein Klick auf eine Datei, wo immer sie steht, zeigt ihren Diff | *Connect* muss je Konfiguration gemacht werden, und laufende Sitzungen merken es erst nach einem Neustart; das sagt die Oberfläche nicht deutlich |
| Hinweise im eigenen Editor, Focus per Ziehen | Die Schreibweise `<!-- @ai: … -->` muss man kennen; es gibt keinen Weg, einen Hinweis aus CodeDeck heraus zu setzen |
| „Go back“ mit Rückfrage und Rückweg | Vergleichen zweier Punkte geht nur mit Strg+Klick, was man nicht entdeckt |
| Git-Befehl wird vor dem Ausführen gezeigt | Dass die Übergabe erst mit dem *nächsten Prompt* rausgeht, steht nur im Tooltip |

So schließt das Zielbild diese Lücken (Schritte aus `docs/UMSETZUNG.md`, MVP-Phasen):

| Lücke | Schritt |
|---|---|
| Was Claude gerade tut und vorhat | 1.4 Sitzungszeile mit aktuellem Schritt und Plan |
| Keine Bestätigung der Übergabe; „mit dem nächsten Prompt“ nur im Tooltip | 1.4 „Next prompt“ mit Vorschau und Empfangsbestätigung, 1.6 Handover |
| `@ai`-Schreibweise muss man kennen | 1.5 Zeile im Diff kommentieren |
| Vergleichen nur per Strg+Klick | 1.5 Auswahl „Turn n / All uncommitted“ |
| Verbrauch unbekannt | 2.4 |
| *Connect* je Konfiguration, Neustart nötig | 3.2 Konten, 3.3 Neustart aus CodeDeck, 4.1 Ersteinrichtung |
| Sitzungen aus Logs zeigen immer *turn done* | 3.1 und 3.3: von CodeDeck gestartete oder neu gestartete Sitzungen melden live |
| Keine Zwischenstände innerhalb einer Runde | nicht eingeplant |

---

# Teil 4: Das Zielbild

Abgestimmt am 2026-11-15, sichtbar im Click-Dummy (`design/click-dummy/`). Der Dummy ist die Vorlage;
bei der Umsetzung wird jeder Schritt noch einmal gegen die Technik, die bestehenden Funktionen und
die Gestaltungsregeln aus 4.7 geprüft.

## 4.1 Die Werkstatt ist nicht mehr das Terminal daneben

So wird tatsächlich gearbeitet: Je Projektordner läuft eine Claude-Code-Sitzung in tmux, mit Remote
Control, dauerhaft im Hintergrund. Manche laufen mit dem Arbeits-Konto, manche mit dem privaten.
Bedient wird Claude fast nur über Claude Desktop oder Claude Web; wer will, hängt sich per tmux an
und hat das volle Terminal. Alles läuft auf der Arbeitsstation, auf der auch CodeDeck läuft. Für
Server gibt es lokal einen Ordner mit dem Wissen über den Server; die KI arbeitet von dort per ssh.

Daraus folgt:

- **CodeDeck startet und überwacht die Sitzungen** und ersetzt damit das Start-Script. Das
  widerspricht nicht „CodeDeck führt die KI nicht aus“: Die KI läuft weiter in tmux und bleibt für
  Desktop, Web und Terminal offen. CodeDeck tut nur, was man sonst von Hand täte.
- **CodeDeck ist kein weiterer Gesprächsweg.** Mit tmux-Sitzungen spricht es nur, um nötige
  Informationen zu lesen und für bewusste Steuerungen, die hier einfacher sind als anderswo: starten,
  stoppen, neu starten, neue Aufgabe beginnen. Prompts kommen immer von dir. Offen ist, ob das
  Beantworten einer Erlaubnisfrage dazugehört (D13 im Plan); der Click-Dummy zeigt es als Idee.
- **Unterwegs schaut niemand auf CodeDeck.** Wer Claude von außen bedient, sieht CodeDeck nicht;
  dafür muss CodeDeck nichts leisten.
- **Was per ssh auf einem Server geschieht, decken die Snapshots nicht ab.** CodeDeck sagt das an der
  Sitzung, statt Sicherheit vorzutäuschen.

## 4.2 Startseite: alle Projekte auf einmal

Stand seit E8: Im Projektfenster steht links die **Projektleiste** mit den angehefteten Projekten (Zeichen, kurzer
Name; eine Zahl: dort fragt eine Sitzung, ein Punkt: fertig). Darunter stehen vorübergehend nicht angeheftete Projekte,
die sich melden, bis du sie angesehen hast, und das gezeigte Projekt. Ein Rechtsklick auf eine freie Stelle der Leiste
zeigt alle Projekte in ihren Gruppen (suchen, öffnen, anheften), das Logo klappt die ganze Liste aus (Gruppen,
Reihenfolge, Menü je Projekt, Heute-Liste, hinzufügen). Ohne Projektfenster zeigt die Startseite dieselbe Liste mit
„Wartet auf dich“ und „Projekt öffnen …“. Was folgt, ist das ältere Zielbild.

Über der Projektansicht liegt eine Startseite. Sie zeigt je Sitzung eine Kachel: Zustand der Sitzung,
Konto, Branch mit Stand, Zustand der tmux-Sitzung, dazu die Sprungziele *Open* (Projektansicht),
*Desktop* und *tmux*. Darüber steht, was über alle Projekte hinweg auf dich wartet.

- **Profile** legen fest, welche Projekte mit welchem Konto laufen. Zwei sind vorgesehen:
  *Arbeitszeit* und *Freizeit*. Ein Profil ist die Liste, die bisher im Start-Script stand.
- **Warnungen stehen in der Kachel**, mit einem Knopf zum Beheben, wo es einen gibt: Kontext fast
  voll (*New task*), falsches Konto für das Profil (*Restart with …*), tmux-Sitzung beendet
  (*Start again*).
- **Konten** verwaltet eine schwebende Seitenleiste am rechten Rand. Ein Konto ist ein Name für die
  Art, wie ein Werkzeug gestartet wird (bei Claude der Konfigurationsordner). CodeDeck findet die
  vorhandenen Konfigurationen und fragt nur nach Name und Farbe. Angemeldet wird im Werkzeug selbst;
  CodeDeck speichert keine Passwörter oder Schlüssel.

## 4.3 Projektansicht: vier Reiter für vier Fragen

Das Deck in der Mitte hat vier Reiter. Jeder beantwortet eine Frage, die sich bei der Arbeit mit der
KI stellt, und die Frage steht in der Reiterleiste.

| Reiter | Frage | Inhalt |
|---|---|---|
| **Activity** | Was haben die Sessions getan, und was hat es gekostet? | Rückblick auf 24 Std, 48 Std oder 7 Tage: Verbrauch und was übrig ist, alle Anfragen aller Sessions mit Bericht, Dauer, Dateien und Wartezeit (darüber die Zeitleiste), wie man mit der KI gearbeitet hat |
| **Changes** | Was hat Claude geändert? | Auswahl je Runde, Kurzbericht, Testergebnis, Diff; Zeile kommentieren, Datei abhaken, zurückgehen, committen |
| **Workbench** | Was ist sonst entstanden, das noch nicht zum Projekt gehört? | siehe 4.4 |
| **Next prompt** | Was hänge ich an meinen nächsten Prompt? | Anhänge, der genaue Text, was man anhängen kann, `@ai`-Hinweise; getrennt davon die Startregeln |

Ein Projekt öffnet in Changes (D14 im Plan; wird geprüft, sobald Activity mehr zeigt). Die vier Reiter
gibt es seit Schritt 1.3; Activity blickt seit U11 zurück (Werkbank nach vorn: was steht an, was ist neu): Verbrauch, „Deine Anfragen“ mit der Zeitleiste der Sessions, „Wie du mit der KI gearbeitet hast“; alles aus dem Journal. Die Sicherheit der Arbeit (nicht gepusht, Snapshots) steht im Kopf jedes Repositorys unter Changes, geschriebene Dokumente stehen an ihrer Anfrage und, solange ungesehen, unter Neu in der Werkbank. Die Glocke in der Reiterleiste öffnet „Notices and tips“.

**Changes je Runde** (seit Schritt 1.5): Über den Diffs steht die Auswahl „Turn 1 · Turn 2 · All
uncommitted“ mit den Runden seit dem letzten Commit. Eine Runde zeigt, was du gefragt hast, Claudes
Abschlussnachricht (die ersten drei Zeilen im Wortlaut, das Ganze formatiert über „Read in Marq“;
CodeDeck fasst nichts selbst zusammen) und den Diff zwischen ihren
beiden Snapshots; das ist dasselbe wie Strg+Klick auf zwei Punkte im Trail. In „All uncommitted“ trägt
jede Datei das Schild der Sitzung, deren Runde sie zuletzt geändert hat, sonst „You“. Jede Datei
lässt sich abhaken („looked at“); der Haken verschwindet, sobald sich die Datei wieder ändert. An
jeder Zeile eines Diffs lässt sich ein Kommentar schreiben, der mit Datei, Zeile und Zeilentext
an „Next prompt“ angehängt wird.

**Schau dir das an** (U10, 2026-11-27): Über den Diffs jeder Auswahl (nicht Committetes über alle
Repositories, Runde, Commit, Snapshot, Vergleich) steht eine Karte mit dem, was an den Änderungen
riskant oder überraschend ist, in drei Gruppen: *Bitte prüfen* (Schlüsselverdacht, Tests ab- oder
ausgeschaltet, Prüfungen unterdrückt, Gelöschtes, Abschnitt entfernt, Entscheidung oder Zahl geändert,
als erledigt markiert, in die Ideen oder die Anweisungen geschrieben, neu geschrieben, groß), *Wirkt
über die Datei hinaus* (Abhängigkeit, Build und CI, ausführbar, Abschnitt umbenannt, Link ins Leere)
und *Vor dem Commit aufräumen* (Debug-Ausgabe, TODO, Platzhalter, auskommentierter Code, unterdrückte
Warnung). CodeDeck versteht keinen Code: Es prüft den Diff nach festen Regeln (`src/flags/`, Aufbau in `docs/PRUEFREGELN.md`), ohne
Sprachkenntnis für jede Datei, mit kleinen Tabellen für Markdown, Rust, JS/TS, Java und Kotlin; für
andere Sprachen sagt die Fußzeile der Karte ehrlich, dass nur die allgemeinen Prüfungen liefen; „Was wird geprüft?“ klappt alle Regeln in der Karte auf. Je Eintrag: Stelle
zeigen, bei der KI nachfragen (ein Zeilenkommentar mit vorgeschlagener Frage, auf Englisch, für den
nächsten Prompt), „Passt so“ (ausgeblendet). Angesehene und nachgefragte bleiben blass stehen.

Darunter die Änderungen als Karten (U10.3, 2026-11-28): Ein Repository im Hauptordner steht direkt da
(„Änderungen“, ohne Namen, nichts zum Zuklappen), mehrere als zuklappbare Karten. Der Kopf sagt, was man
vor dem Commit wissen will: welche Sessions geschrieben haben, wie viele Hinweise offen sind, wie viele
Zeilen, wie viel angesehen ist, oder „bereit“. Darunter die Sicherheit (nicht gepusht, Snapshots), die
Zähler je Art als Filter in einer Zeile, der Baum mit einem Punkt an Dateien mit Hinweis und einem
Haken für Angesehenes, am Ende der Commit mit dem, was noch offen ist. Repositories ohne Änderungen
stehen in einer Zeile darunter.

Tests sind kein eigener Ort: Das Ergebnis gehört zur Runde und steht in Changes. Die frühere
Docs-Ansicht geht auf: Hinweise sind etwas, das man anhängt (Next prompt), geschriebene Dokumente sind
Ergebnisse ihrer Anfrage (Activity) und, solange ungesehen, neu (Workbench).

Die Spalten von links nach rechts (Entscheidung 2026-11-19, vorher Dateien links, Sitzungen rechts):
Projekte, Sitzungen, Deck, Trail, Dateien. Sie lesen sich vom Allgemeinen zum Einzelnen: welches
Projekt, welche Sitzung, was sie getan hat, die Dateien zum Nachschlagen; alles, was auf dich wartet,
steht links an einem Ort. Die Projektliste (300 px) zeigt oben das Projekt dieses Fensters in seiner
Farbe mit den Menüs, darunter drei Teile, jeder in der Form seiner Aufgabe (2026-11-28): „Wartet auf dich“
(KI-Sessions anderer Projekte) als gerahmte Karten wie in der Sessionspalte, die einzigen Rahmen der Spalte;
„Zuletzt“ als Reihe von Kacheln (Zeichen und Kurzname) mit den zuletzt gezeigten Projekten auf festen Plätzen,
`Strg+Tab` springt zum vorigen zurück; „Alle Projekte“ als schlichte Liste ohne Flächen, Gruppen nur als leise
Zwischenzeile, nicht eingerückt (ein Ordner, keine Ebene). Das gezeigte Projekt ist markiert wie der gewählte
Reiter (Fläche und Strich in Orange). Ein Klick zeigt ein Projekt hier, Strg+Klick in einem neuen Fenster; ein Klick auf das Projektzeichen klappt
sie auf eine Leiste mit den Zeichen zu (siehe `docs/UMSETZUNG.md` „Projektliste im Fenster statt Übersicht“).
Ohne offenes Projektfenster zeigt CodeDeck nur die Liste, als Startseite am linken Bildschirmrand; ein
Projekt öffnet von dort maximiert. Eine eigene Übersicht aller Projekte gibt es nicht mehr: Tray-Symbol und
`Strg+Alt+L` holen das zuletzt benutzte Projektfenster nach vorn (oder weg, wenn es vorn ist). Der Trail gehört zu den
Dateien und steht links neben ihnen; der Dateibaum ist anfangs zugeklappt. Unter der Kopfleiste der
Sitzungsspalte steht in einer Zeile *Neue Session*; der Verbrauch der KI steht mittig in der Fußleiste der Spalte, kurz je Konto (Farbe, Name, das vollste Limit in der Farbe seines Stands), ein Klick öffnet Activity. Die Dateiliste hat dieselben zwei Leisten: in der Werkzeugleiste links Neu, mittig Git als eine gerahmte Gruppe (Branch mit seinen Zahlen öffnet die Git-Aktionen, daneben das Protokoll aller Git-Befehle, das über die ganze Breite von oben herabklappt), rechts alles auf-/zuklappen; in der Fußleiste Schnelleinstellungen, Suche, Dateimanager und Terminal für den Hauptordner. Ein Klick auf *Neue Session* startet sofort mit dem
angezeigten Konto (dem zuletzt gewählten; ist es zu 90 % verbraucht, schlägt der Knopf ein anderes vor); ▾ öffnet das
Startfeld mit Konto (Verbrauch, nicht verbunden, aufgebraucht bis …), erstem Prompt (vorbereitet oder frei) und
„nur lesend“, wo das Werkzeug es kann. Das gewählte Konto merkt sich das Projekt. Ein Hauptkonto je Projekt gibt es nicht: Sessions
verschiedener Konten laufen nebeneinander, jede Karte nennt ihr Konto und ihr Modell (U13.0). Die Sitzungsspalte hat drei Bereiche:

- **Needs you:** alles, was auf dich wartet, mit der Handlung direkt daran. Farbig nur, wenn etwas
  wartet. Eine Sitzung steht dort, wenn sie etwas fragt oder ihre Runde beendet hat; eine beendete
  Runde lässt sich weglegen und verschwindet nach einer halben Stunde von selbst.
- **Sessions:** je Sitzung zwei Zeilen: Titel mit Zustand, darunter das eine, was gerade zählt (beim
  Arbeiten der aktuelle Schritt, beim Warten die Frage, danach das Ergebnis); darunter eine leise Zeile mit
  Konto und Modell („⬢ Work · Opus 5.5“). Das Modell ist das der letzten Antwort laut Protokoll; gewechselt wird
  in der Session (`/model`), CodeDeck zeigt es nach der nächsten Antwort. Plan, Dateien, Kontext
  und Steuerung klappen auf. Beendete, nur aus dem Log bekannte und seit Stunden untätige Sitzungen
  liegen eingeklappt unter *Earlier*; *Remove from list* nimmt eine Sitzung heraus, bis sie sich
  wieder meldet. *Tidy up* in der Leiste *Earlier* tut das für alle, die nachweislich nicht mehr
  laufen (beendet, Prozess weg oder nur aus dem Log bekannt und vom Werkzeug nicht als laufend
  genannt, dieselbe Einschätzung wie bei *Continue*) und keine tmux-Pane mehr haben (oder deren Prozess und Pane
  inzwischen einer neueren Unterhaltung gehören, nach `/clear`); was läuft oder sich nicht
  feststellen lässt, bleibt. Gelöscht wird nichts.
- **Paare** (U13.2, `docs/ARBEITSMODI.md` 4): *Partner …* im Menü einer Karte macht aus ihr und einer zweiten
  Session ein Paar (heute der Modus Prüfen; die Arbeitsweise des Modus liest und bestätigt man beim ersten Mal).
  Der Partner ist ein neuer Prüfer in einem gewählten Konto, nach einer fertigen Runde gleich mit dem ersten
  Prüfauftrag, oder eine laufende Session. Das Paar steht als ein gerahmter, in der KI-Farbe getönter Block in der
  Liste. Oben der Kopf: Name (die Aufgabe, änderbar), der Modus in Worten („Vier Augen: einer baut, einer prüft“); die Schritte *Bauen › Prüfen › Befunde › Abarbeiten*
  mit dem aktuellen hervorgehoben und der Runde (R1, R2 …); ein Satz, wer dran ist („Der Prüfer prüft“ leise,
  „Du bist dran: Befunde ansehen und an den Coder geben“ orange) mit dem **einen** Knopf (*Prüfen lassen*, *Befunde ansehen*,
  *Erneut prüfen lassen*). Darunter Coder und Prüfer, beide mit Rollenschild; aufgeklappt ist nur die Session,
  die gerade arbeitet oder deren Ergebnis auf dich wartet, die andere ist dieselbe Karte zugeklappt (außer sie fragt etwas);
  zwischen beiden, was zuletzt in welche Richtung ging („↓ Prüfauftrag an den Prüfer · angekommen“). Übergaben im
  Paar fragen nicht nach dem Ziel. Was an eine laufende Session geht,
  fügt man selbst ein: Dialog und Kopf sagen es jedes Mal, bis es geschehen ist. *Paar auflösen* im Menü des Kopfs;
  ohne Paar bleibt alles wie zuvor.
- **Bereit zum Start** (2026-12-03): vorbereitete Prompts sind Sessions, die noch nicht laufen. Die Spalte liest
  sich als Zeitachse: was läuft, darunter was als Nächstes kommt, zugeklappt *Earlier*. Jeder Prompt aus
  `.scratch/prompts/` ist eine gestrichelte Karte wie „Wird gestartet…“: Name, der Anfang des Textes, wer ihn
  schrieb (du hier, oder eine Session, die ihn nach den Startregeln dort ablegte, mit ihrem Schild) und „neu“, bis
  man ihn ansieht. Drei Wege: *Starten* (neue Session mit dem Prompt, ▾ für Konto und „nur lesend“), auf eine
  laufende Session ziehen (der Text geht in die Zwischenablage, ihr Terminal bzw. die Desktop-App geht auf: CodeDeck
  tippt nichts in einen Chat) oder kopieren. Was an eine Session ging, steht danach unter *Earlier* („gestartet als
  …“) und lässt sich wieder bereitstellen; vermerkt in `.scratch/prompts/.started.json`. Prompts laufen ab wie
  Entwürfe im Scratch-Ordner, ein gestarteter gezählt vom Start. Solange eine Session fragt, klappen die Karten zu
  einer Zeile zusammen. Ein Prompt öffnet sich zum Bearbeiten an Ort und Stelle.
- **Bedienung einer Karte** (Nutzer, 2026-11-30, gilt auch für „Wartet auf dich“ und die Sessions der Startseite):
  ein Ort, eine Wirkung. Das Zeichen der Session geht zu ihr (Desktop-App, sonst Terminal; Mittelklick: Terminal),
  der Titel benennt sie direkt an Ort und Stelle um, der Pfeil klappt auf; sonst tut ein Klick nichts, Text lässt sich markieren. Alles
  Anklickbare zeigt es beim Überfahren. Eine beendete Session setzt nur der Knopf *Fortsetzen* fort. Einen
  Doppelklick gibt es nicht mehr. In der Projektliste zeigt das Projektzeichen bzw. die Zeile das Projekt.
- **Next prompt:** die Kurzform des gleichnamigen Reiters, immer sichtbar: alle Anhänge, für wen, Empfangsbestätigung.

Ein schwebendes Panel **Notices and tips** (Glocke in der Reiterleiste) sammelt, was sonst Fläche
kosten würde: die letzten Ereignisse, zwei Tipps passend zur offenen Ansicht, und zum Nachschlagen,
was jedes KI-Werkzeug mit CodeDeck kann.

## 4.4 Workbench: was noch nicht zum Projekt gehört

Sitzungen legen Entwürfe, Mock-ups, Hilfsscripts und Messdaten gern außerhalb des Projekts ab: in
temporären Ordnern oder als Seite auf claude.ai. Das blieb bisher unbemerkt.

Der Reiter **Werkbank** sammelt das (D23). Seit E5 hat er zwei Karten: Was ist geplant, was wurde entworfen?

- **Plan** oben über die ganze Breite: die laufende Etappe der `ROADMAP.md` mit ihren Aufgaben als Zeilen
  (Kennung, Titel; „als Nächstes“ als einziger Chip, „in Arbeit“ und „erledigt“ als Wort), höchstens 40 % der
  Höhe. Ziehen und „Als Nächstes“ ordnen die Aufgabenzeilen der Etappe in der Roadmap um, sonst ändert CodeDeck
  nichts daran. Darunter aufklappbar die offenen Punkte, Aufgaben und Ideen der `TODO.md`. Die Details der Aufgaben
  stehen in `TODO.md` (Kennung `T13`, eingerückt darunter); Roadmaps ohne Kennungen liest CodeDeck weiterhin. Unter
  den Reitern des Decks steht in jeder Ansicht **Als Nächstes**: Etappe (n/m) › Aufgabe; Kennungen zeigen nur der
  Tooltip und die kopierte Referenz.
- **Entwürfe** darunter: Ein Ordner direkt unter `.scratch/` mit etwas zum Ansehen oben ist ein Entwurf, ein Eintrag
  mit Vorschau, Titel aus dem Inhalt, der Sitzung und der Anfrage, aus der er kam, und seinen Einstiegen mit dem
  Betrachter, in dem jeder aufgeht (ein Klick auf die Vorschau öffnet den ersten). Angeheftete Entwürfe stehen oben
  und laufen nie ab; „Ins Projekt verschieben …“ übernimmt einen Entwurf als Ordner (Vorschlag `docs/` oder
  `design/`), Ziehen auf einen Ordner im Dateibaum ebenso. Eine veröffentlichte Seite steht bei ihrem Entwurf
  derselben Sitzung, sonst als „nur veröffentlicht“. Unten leise, zugeklappt: Übergaben und Prüfungen, **lose
  Dateien** (Skripte, Daten, Ausgaben) mit „Aufräumen…“ in den Papierkorb, und Dateien **außerhalb des Projekts**
  (Holen in den Scratch-Ordner als Kopie, das Original bleibt).

Git ignoriert den Scratch-Ordner lokal: CodeDeck trägt ihn beim Öffnen eines Projekts in `.git/info/exclude` ein (nie
in `.gitignore`), sichtbar im Git-Protokoll. Seit U8.5 laufen alte Dateien nach Tagen je Art ab (einstellbar,
abschaltbar; ein Entwurf als Ganzes) und kommen in den Papierkorb, die Glocke meldet es. Es bleibt, was du anheftest,
noch nicht gesehen hast, was eine laufende Sitzung schrieb und was eine Leitdatei nennt. Im Dateibaum steht der Ordner
gedimmt. Snapshots enthalten ihn nicht, „Go back“ lässt ihn stehen.

Was die Werkbank früher zeigte, steht seit E5 am Ort: `@ai`-Kommentare an den Dateien (`@ai 1/3`: offen und alle seit
dem Commit), Übergaben an der Sitzungskarte, neue Dateien mit „neu“ am Entwurf.

## 4.5 Regeln, die jede Sitzung beim Start bekommt

CodeDeck gibt jeder verbundenen Sitzung beim Start wenige kurze, feste Regeln mit: Temporäres gehört
nach `.scratch/` (seit Schritt 2.1) und wird dort gelöscht, sobald es nicht mehr gebraucht wird (seit U8.5), und eine veröffentlichte Seite wird mit Link genannt (seit 1.6). Technisch gibt der Hook „Sitzung
beginnt“ den Text aus, sofern ein CodeDeck-Fenster das Projekt offen hat; eine fortgesetzte Sitzung
(`resume`) bekommt ihn nicht erneut, eine geleerte oder verdichtete (`clear`, `compact`) schon. Die Regeln sind immer an, es gibt
keinen Schalter, und sie stehen wörtlich im Reiter Next prompt, getrennt von den Anhängen. Damit bleibt der Grundsatz gewahrt: Claude bekommt nichts, was du nicht siehst.
`CLAUDE.md` wird dafür nicht angefasst, sie gehört dem Projekt.

## 4.6 Andere KI-Werkzeuge

Unterstützt wird heute nur Claude Code, aber alles Claude-Spezifische liegt hinter einer Schnittstelle
(Architektur in `docs/KI-ANBINDUNG.md`). Ein Konto ist deshalb allgemein „Werkzeug +
Startweise“, und die Oberfläche fragt nach Fähigkeiten statt nach dem Werkzeug: Kann es vor dem
Schreiben Bescheid geben? Nimmt es Text zum nächsten Prompt an? Vorgemerkt zum späteren Einbinden und
Testen sind **Codex CLI** (ähnlich gebaut, prüft den Schnitt) und **opencode** (Konto ist ein Anbieter
mit Schlüssel, Einbindung über Erweiterungen statt Hooks). Aider passt als Beobachtungsfall schlecht,
weil man ihm die Dateien einzeln nennt und es selbst committet.

## 4.7 Gestaltungsregeln

1. **Die Seitenleisten sind das Radar, das Deck ist die Bühne.** Die Seitenleisten (Projekte, KI-Sessions)
   rufen: Dort stehen gerahmte Karten, Farbflächen und der warme Ton „wartet auf dich“. Das Deck ist
   ruhig und trennt nur durch Ton, Abstand und Schrift: keine farbigen Kästen, keine Schatten, kein
   Rahmen in Zustandsfarbe. Eine Deck-Karte hat einen eigenen Ton zwischen Bühne und Seitenleiste
   (`--color-card`, `deck-card` in `index.css`), nie den Ton der Seitenleisten, damit beides nicht
   verschwimmt. Die Farbe bedeutet überall dasselbe: Grau ist das Projekt, Indigo die KI, Orange dein
   Handeln, Amber „wartet auf dich“ bzw. „bitte prüfen“, Grün neu oder erledigt, Rot verloren oder
   Fehler.
2. **Eine Karte, eine Frage** (Nutzer, 2026-11-28; ersetzt die fünf Erscheinungsformen als Grundregel).
   Ein Reiter stellt eine Frage, jede Karte darin eine Teilfrage, die man für sich lesen kann („Was ist
   riskant?“, „Was ist neu?“). Was keine eigene Frage hat, ist keine Karte, sondern eine
   Zwischenüberschrift.

   | Regel | Was sie heißt |
   |---|---|
   | Drei Ebenen, höchstens zwei Rahmen | Bühne, Karte, Inhalt. In einer Karte kein weiterer Rahmen. Ausnahmen: der **Gegenstand** (offener Diff, Vorschaubild; Zeitleiste und Erklärungen vertieft ohne Rahmen, `deck-well`) und die **Entscheidung** als Band am Kartenende (Commit) |
   | Innen gliedern nur drei Mittel | Zwischenüberschrift in Kapitälchen, Haarlinie zwischen Zeilen, Abstand. Spalten durch Abstand, nie durch Kästchen. Hervorheben durch Strich links und Schriftgröße („Weiter“ im Plan), nicht durch einen Kasten |
   | Der Kopf ist immer gleich | Symbol, Titel, Zahl (neutral, Zahl der Einträge), Notiz, Aktionen rechts, „?“; darunter ein Satz. Die Kopfzeile trennt eine Haarlinie, kein Farbband (`ZoneHead`) |
   | Farbe sagt was, nicht wo | Nur Zeichen und kurzer Text tragen Farbe. Das Kopfsymbol zeigt, wovon die Karte handelt (Plan orange, KI indigo, neu grün, prüfen amber, Zahlen und Regeln grau). Etiketten sind farbige Wörter oder Punkt und Wort, keine Farbkästen. Zahlen an Reitern und in Köpfen sind neutral; eine farbige Fläche gibt es höchstens einmal je Bildschirm: die Entscheidung |
   | Reihenfolge | Oben, was dich braucht, dann die Nachlese; unten die Ablagen als zugeklappte Zeilen ohne Karte (Außerhalb, Scratch-Ordner) |
   | Länge | Jede Karte zeigt die ersten Einträge und „n weitere“, damit die nächste im ersten Bildschirm anfängt; ausgenommen der Gegenstand (Dateibaum). Eine leere Karte bleibt mit Kopf und einer Zeile stehen |
   | Breite und Abstand | Karten untereinander, volle Breite, 20 px Abstand (mehr als jeder Abstand innen, damit das Auge die Karten als Einheiten fasst). Nebeneinander nur Gleichartiges innerhalb einer Karte (Konten, Kennzahlen) |

   Eine `Section` (`blocks.tsx`) in einer Karte wird von selbst zur Zwischenüberschrift, `Rows` darin
   ziehen nur Linien zwischen den Zeilen. Außerhalb von Karten gelten die Formen weiter: Werkzeugleiste
   oben bündig (Auswahl und Auslösen), Zeilen mit Haarlinie, Entscheidung hell mit Schatten nur bei Bedarf.
   Kacheln nebeneinander sind richtig, wo gleichartige Dinge jedes für sich zählen: die Sitzungen auf der
   Startseite.
3. **Auf einen Blick, dann auf Wunsch.** Jede Zeile zeigt das eine, was zählt, in fester Länge.
   Einzelheiten klappen auf, stehen im Tooltip oder im schwebenden Panel. Lange Texte dürfen keine
   Übersicht sprengen.
4. **Größen gehören dem Benutzer.** Dateiliste und Sitzungsspalte lassen sich in der Breite ziehen
   (Doppelklick: zurück zur Standardbreite). Zuklappen lässt sich keine der beiden Spalten mehr
   (2026-12-03, ersetzt die Entscheidung vom 2026-11-19): Die Projektleiste ist schmal genug, und die
   Dateiliste trägt Git und die Suche. Alle Spalten haben dieselben Leisten in derselben Höhe: oben den
   Kopf (h-11), darunter eine Werkzeugleiste, unten eine Fußleiste (beide `BAR_HEIGHT`).
   Die Sitzungsspalte ist das Radar, und wer fragt, soll immer zu sehen sein. Die
   Trennlinien bleiben haarfein und zeigen sich erst beim Überfahren, damit sie keine Unruhe ins Bild
   bringen. Der Trail öffnet sich nach links über das Deck (reicht der Platz links
   nicht, ragt er nach rechts). Der Inhalt passt sich fließend an; Aufteilung und Zugeklapptes werden je
   Projekt gemerkt, beim Aufklappen kommt die zuletzt gezogene Breite zurück.
5. **Schwebend statt eingebaut**, wenn etwas selten gebraucht wird: Konten, Hinweise und Tipps
   liegen in Seitenleisten, die ein kleiner Knopf öffnet.

## 4.8 Ersteinrichtung und Tutorial

Beides ist schlank: eine Seite zum Einrichten, fünf Schritte zum Verstehen, alles überspringbar und
später aus *Notices and tips* wieder aufrufbar.

**Ersteinrichtung.** CodeDeck sieht selbst nach und zeigt das Ergebnis, statt zu fragen:

> **Stand 2026-11-20:** Der erste Teil steht als Willkommensfenster (`welcome.rs`): Programme mit Status,
> Dringlichkeit und Erläuterung, „Erneut prüfen“, Installationsbefehl zum Kopieren, Wayland-Warnkasten,
> „Erzähl mir mehr“ führt vorerst auf die Webseite. Konten, Verknüpfen der Viewer und Projekte fehlen noch.

| Block | Was CodeDeck tut |
|---|---|
| **Nötig** | Sucht `git`, `tmux` und Claude Code. Was fehlt, wird gemeldet, mit dem Installationsbefehl zum Kopieren. Ohne tmux gibt es keine Sitzungsverwaltung, alles andere läuft. |
| **Konten** | Listet die gefundenen Claude-Konfigurationen, fragt nach Name und Farbe und verbindet die Hooks für alle mit einem Klick. |
| **Hilfreich** | Sucht die Qiew-Werkzeuge (jayq, xaq, hyqe, marq, dirq) und verknüpft die gefundenen innerhalb von CodeDeck mit ihren Dateitypen. Fehlende werden empfohlen, mit Weg zur Installation. |
| **Projekte** | Schlägt die zuletzt benutzten Ordner vor; daraus entsteht das erste Profil. |

**Tutorial.** Es läuft auf der echten Oberfläche mit einem Beispielprojekt, hebt je Schritt einen
Bereich hervor und sagt einen Satz dazu. Es erklärt nicht die Technik, sondern das Bild im Kopf:

1. **Was CodeDeck ist und was nicht:** der Leitstand neben der Werkstatt. Kein Chat, kein Editor;
   mit Claude sprichst du, wo du es gewohnt bist.
2. **Sehen:** rechts die Sitzungen und was auf dich wartet.
3. **Prüfen:** der Trail mit den Snapshots, Changes je Runde, und der Weg zurück.
4. **Mitgeben:** eine Zeile kommentieren, eine Datei anheften; es geht mit deinem nächsten Prompt
   raus, und nur das.
5. **Aufräumen und sichern:** die Workbench und die drei Farben der Trail-Linie.

Die Szenenleiste des Click-Dummys ist das Muster dafür.
