# CodeDeck und Claude: wie es zusammenspielt

Dieses Dokument erklärt, was CodeDeck für dich als Anwender tut (Teil 1) und wie CodeDeck und
Claude Code dafür zusammenarbeiten (Teil 2). Teil 3 nennt die Lücken des heutigen Stands, Teil 4
beschreibt das abgestimmte Zielbild. Wie es umgesetzt wird, steht in `ROADMAP.md` und `docs/UMSETZUNG.md`; das hier ist das Warum
und das Wie im Großen.

Teil 1 bis 3 beschreiben CodeDeck, wie es bis November 2026 gebaut war, mit Trail, Reiter „Next prompt“ und
Anhängen; sie bleiben als Herleitung stehen. Seit dem Umbau „entschlacken“ (Dezember 2026, `docs/ENTSCHLACKEN.md`)
gibt es den Trail und die Anhänge nicht mehr: Was heute gilt, beschreibt Teil 4 (vor allem 4.2 bis 4.6).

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

## 1.2 Die Aufteilung: Werkstatt und Radar

CodeDeck ersetzt Claude Code nicht und hat keinen eigenen Chat. Die Rollen sind klar getrennt:

```
┌────────────────────────────┐   ┌──────────────────────────────────────────────────────┐
│  Claude Code (Terminal)    │   │  CodeDeck                                            │
│  = die Werkstatt           │   │  = das Radar daneben                                 │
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

- **Keinen zweiten Chat für dieselbe Session.** Eine Session lebt an einem Ort: in ihrem Terminal
  (so wie immer) oder, auf Wunsch und inoffiziell, im Reiter Gespräch (D36, `docs/GESPRAECH.md`).
  In eine Session im Terminal tippt CodeDeck nie.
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
| Runde fertig, aber im Hintergrund läuft noch etwas (Build, Tests) | Kein „fertig“ und keine Meldung: das Werkzeug weckt die Session, wenn es endet. Geht es nach 10 Minuten nicht weiter (etwa ein Dev-Server), gilt die Runde als fertig; im Deck erst, wenn auch das Gespräch zu Ende ist | „läuft noch“, im Tooltip, was |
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
  Liste steht in der Reihenfolge, in der die Sitzungen kamen (neueste oben), und springt nicht. Einen
  eigenen Titel gibst du einer Sitzung mit einem Klick auf ihren Titel, Farbe und Kurznamen mit einem Rechtsklick
  auf ihr Schild, wo immer es steht („Zurücksetzen“ gibt ihr die eigenen zurück); alles bleibt je Projekt erhalten.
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
   Fehlen dem Werkzeug Ereignisse, die es nur anderswo zeigt (agy: Warten und Abbruch nur im Zustand für sein
   Titel-Kommando), setzt `connect` CodeDeck dort ein (`codedeck hook --harness <id> --title`): `translate` macht aus
   den Wechseln Ereignisse, `title` liefert den Titel, `quiet_reply` die Ausgabe eines Hooks ohne Antwort. Wer das
   Ende einer Sitzung nicht meldet, sagt es mit `says_when_it_ends`; dann gilt der Prozess.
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

**Konten.** Ein Konto ist bei Claude Code und Codex ein Konfigurationsordner, bei agy der eine Ordner `~/.gemini` (`connections`). Ein Werkzeug ohne Konten liefert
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
die sich melden, bis du sie angesehen hast, und das gezeigte Projekt. Die angehefteten ordnest du durch Ziehen oder mit
„Nach oben“/„Nach unten“ im Kontextmenü; die Leiste hat ihre eigene Reihenfolge, unabhängig von der Projektverwaltung, neu
Angeheftetes kommt ans Ende (seit 2026-12-13). „In einem neuen Fenster öffnen“ holt ein schon offenes Fenster des Projekts nach vorn,
auch bei `codedeck <ordner>`. Ein Projekt, dessen Ordner fehlt, ist durchgestrichen; ein Klick zeigt, was zu tun bleibt. Die Kachel oben in der Leiste öffnet
den **Leitstand** (`Strg+L`, bis 2026-12-28 „Alle Projekte“): eine Tafel mit den Sessions aller Projekte in den Bahnen „Wartet auf dich“,
„Kürzlich fertig“, „Arbeitet“ und „Ruhig“, oben die Projekte zum Filtern; ein Klick auf eine Karte öffnet in der Mitte ihre letzte Runde, mit Eingabefeld (nur bei Sessions im Deck) und „Im Projekt öffnen“, links steht die Projektliste. Eine Zahl an der Kachel sagt, wie viele Sessions warten; `Strg+.` geht von überall zur nächsten. Der Leitstand
hält Sessions am Laufen, beurteilt wird im Projekt; `Esc` führt dorthin zurück. Auf Wunsch steht er in einem eigenen Fenster
neben den Projekten, ohne Projektfenster ist er die Startseite (`docs/PROJEKTE-UND-SESSIONS.md`). Ein Rechtsklick auf die
Kachel oder auf eine freie Stelle der Leiste zeigt alle Projekte zum schnellen Wechseln (suchen, öffnen, anheften). Die
Überschrift über den Projekten („Angeheftet“ oder „Zuletzt“) wechselt, was die Leiste zeigt. Am Fuß öffnet das Zahnrad die
Schnelleinstellungen und alle Einstellungen. Das Logo ist das CodeDeck-Menü, darin auch die Begrüßung mit dem Rechner-Check
(ein roter Punkt am Logo: Essenzielles fehlt). Was folgt, ist das ältere
Zielbild.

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

## 4.3 Projektansicht: Spalten und vier Reiter

Stand nach dem Umbau „entschlacken“ (E1–E9, Konzept `docs/ENTSCHLACKEN.md`). Die Spalten von links: **Projektleiste**,
**Sessions**, **Dateien**, **Deck**. Sie lesen sich vom Allgemeinen zum Einzelnen; nichts klappt zu, die Breiten merkt
sich jedes Projekt. Leitsatz: CodeDeck zeigt, der Chat steuert; CodeDeck liefert Referenzen zum Einfügen, keine eigenen
Abläufe, und tippt nie in eine Session im Terminal. Die Ausnahme ist gewählt, nicht Vorgabe: Eine Session, die
„Im Deck · inoffiziell“ gestartet wurde, führt man im Reiter Gespräch (D36).

Das Deck hat vier Reiter in der Reihenfolge der Arbeit (vom Auftrag zum Ergebnis), die Frage des offenen steht in der
Reiterleiste:

| Reiter | Frage | Inhalt |
|---|---|---|
| **Gespräch** | Was sagst du der Session, was sagt sie dir? | das Gespräch der in der Sitzungsspalte gewählten Session, sofern sie im Deck geführt wird: je Runde ein Block (Prompt, Arbeit als eine Zeile, Antwort, Dateien der Runde), Anfragen der KI am laufenden Block, unten das Eingabefeld (Strg+Enter schickt, während einer Runde wird eingereiht); Wechsel über die Karte, `Alt+↓`/`Alt+↑` und `Alt+W` (nächste wartende), Stelle, Text und Aufgeklapptes bleiben je Session, Punkt am Reiter für ungelesene fertige Runden; `docs/GESPRAECH.md` |
| **Werkbank** | Was steht an, was ist entstanden? | Plan und Entwürfe, siehe 4.4 |
| **Änderungen** | Was ist seit dem letzten Push passiert? | je Repository ein Weg mit drei Stationen (unten) |
| **Aktivität** | Was haben die Sessions getan, und was hat es gekostet? | Rückblick auf 2 Std bis 7 Tage: Verbrauch, „Deine Anfragen“ mit der Zeitleiste, „Wie du mit der KI gearbeitet hast“; alles aus dem Journal |

Über den Reitern steht in jeder Ansicht **Als Nächstes**: die laufende Etappe der `ROADMAP.md` mit Fortschritt › die
nächste Aufgabe; ein Klick zeigt sie im Plan. Ohne Roadmap gibt es keine Reihenfolge: Dann heißt die Zeile
leiser **Gemerkt** und zeigt die erste begonnene, sonst die erste offene Aufgabe der `TODO.md` mit dem Zusatz „eine von
n offenen Aufgaben, ohne Reihenfolge“. Die Glocke in der Reiterleiste öffnet „Hinweise und Tipps“: die letzten
Ereignisse, Tipps zur offenen Ansicht und was jedes KI-Werkzeug mit CodeDeck kann. Ein Projekt öffnet in Änderungen.

**Änderungen als Weg:** je Repository drei Stationen, verbunden durch eine Linie links (sie ersetzt den früheren Trail).
*Nicht committet* gruppiert die Dateien nach der Session, die sie seit dem Commit schrieb (eine Datei zweier Sessions
steht bei beiden, ohne Session „ohne Session“), mit *Commit* im Kopf; liegt etwas im Git-Index, sagt die Commit-Zeile es
in Klartext, committet wird immer alles. *Committet, nicht gepusht* mit *Push* im Kopf; ein Commit klappt auf, seine
Nachricht lässt sich ändern, solange er nicht gepusht ist. Die Remote-Station mit Fetch und Pull hat darunter
*Frühere Stände*: Commits und Snapshots nach Tagen, ein Sitzungsfilter, ein Punkt öffnet sich im Weg, „Auf diesen Stand
…“ geht zurück; zwei Punkte (Strg+Klick oder „Vergleichen“) zeigen oben den Vergleich. Eine Datei klappt ihren Diff auf
(mit Dirq öffnet ein Doppelklick ihn dort und setzt angesehen); ein Kommentar an einer Zeile wird als `@ai`-Kommentar
über die Zeile in die Datei geschrieben. Der Kreis rechts an jeder Datei ist „angesehen“ und leert sich, sobald sich die
Datei wieder ändert. **Schau dir das an** (U10) prüft die Diffs nach festen Regeln (`src/flags/`, `docs/PRUEFREGELN.md`)
und zeigt das Ergebnis als Chip ⚑ an der Session und als ⚑ an der Datei; aufgeklappt mit Ansehen, Nachfragen (ein
`@ai`-Kommentar an der Stelle) und „Passt so“. Runden erscheinen nicht im Weg (zu kleinteilig); an der Session gibt es
„Bericht in Marq“ mit Fragen und Schlussworten ihrer Runden.

**Dateien:** der Baum mit der Gruppe *Angeheftet* oben, Suche über das ganze Projekt, Filter hinter dem Trichter (Was,
Von, Markiert, Auch) als flache Liste. Jede Zeile trägt die Zeichen der Sessions seit dem Commit, `@ai offen/alle`, ⚑
und ganz rechts den Kreis für angesehen; Werkzeuge erscheinen beim Überfahren. Unter dem Baum der **Steckbrief** der
gewählten Datei (Verlauf mit „Stand davor“, Befunde, Vorschau für Bilder, „Referenz kopieren“ bzw. „Referenz mit
Kommentaren“). Der Bereich ist immer gleich hoch, damit beim Anklicken nichts springt; seine Höhe zieht man an der
Trennlinie (Doppelklick: Standard). Oben die Werkzeugleiste mit dem Branch und seinen Git-Aktionen und dem Protokoll aller Git-Befehle.

**Sessions:** oben zweimal *Neue Session*, je Ort ein Knopf: im Deck und Remote (in tmux, erreichbar über Terminal,
Desktop-App und Browser). Ein Klick startet mit dem zuletzt dort gewählten Konto; ▾ öffnet das Panel des Orts: im Deck
Konto, Modus, Modell, erster Prompt und „nur lesend“, Remote Konto, was sich danach öffnet, erster Prompt und „nur
lesend“. Darunter die Sessions in Startreihenfolge: eine, die fragt oder fertig ist,
steht als erhabene Karte mit Frage bzw. Schlussworten und der Handlung daran; sonst zwei Zeilen (Titel mit Zustand, das
eine, was gerade zählt) und eine leise Zeile mit Ort (Deck, Remote, Außerhalb), Konto, Modell und Zeit. Sessions aus Ordnern über oder neben dem Projekt stehen darunter
zugeklappt unter „Aus anderen Ordnern“. Ein Hauptkonto je Projekt gibt es nicht. Das
Zeichen der Session geht zu ihr (Desktop-App, sonst Terminal; Mittelklick: Terminal), ein Rechtsklick darauf stellt
Farbe und Kurzname ein; der Titel benennt sie um; ein Doppelklick tut nichts. Beendete, nur aus dem Log bekannte und
seit Stunden untätige Sessions liegen zugeklappt unter *Früher* (Fortsetzen, Entfernen, Aufräumen). Darunter
**Bereit zum Start**: vorbereitete Prompts aus `.scratch/prompts/` als gestrichelte Karten (Starten, auf eine laufende
Session ziehen: der Text geht in die Zwischenablage und ihr Terminal auf, Kopieren). Der Verbrauch aller Konten steht
kurz in der Fußleiste, ein Klick öffnet Aktivität. Paare, Modi und der Nächste Prompt sind entfallen (2026-12-03).
Die Karte hat beim Überfahren auch „Ansehen“ (Betrachter, für lange Prompts). Weil man Dateien der KI in der Werkbank sucht, steht dort zwischen Plan und Entwürfen ein kurzer Hinweis, solange Prompts bereit sind: Anzahl, Namen und wo sie stehen; ein Klick klappt „Bereit zum Start“ auf und lässt es aufleuchten.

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

CodeDeck gibt jeder verbundenen Sitzung beim Start wenige kurze, feste Regeln mit (`src-tauri/src/rules.rs`):
Entwürfe und Wegwerfdateien gehören nach `.scratch/`, je Entwurf ein Ordner, und werden gelöscht, sobald sie nicht mehr
gebraucht werden; ein `@ai`-Kommentar ist eine Anweisung und wird nach dem Erledigen gelöscht; eine veröffentlichte
Seite wird mit Link genannt; Prompts für spätere Sessions kommen nach `.scratch/prompts/`; ist Shoqe installiert (der Präsentations-Viewer
von Qiew), schreibt die KI eine gewünschte Präsentation ohne genanntes Format als `<thema>.shoqe.md` für ihn, und
CodeDeck öffnet solche Dateien in Shoqe statt in Marq. Technisch gibt der Hook
„Sitzung beginnt“ den Text aus, sofern CodeDeck läuft; eine fortgesetzte Sitzung (`resume`) bekommt ihn nicht erneut,
eine geleerte oder verdichtete (`clear`, `compact`) schon. Die Regeln sind immer an und stehen wörtlich unter
Einstellungen → Coding-Agents („Was jede Session beim Start bekommt“); fehlt Shoqe, steht dort, dass die Regel
für Präsentationen erst mit ihm dazukommt. Damit bleibt der Grundsatz gewahrt: die KI
bekommt nichts, was du nicht siehst. `CLAUDE.md` und `AGENTS.md` werden dafür nicht angefasst, sie gehören dem Projekt.

## 4.6 Andere KI-Werkzeuge

Unterstützt werden Claude Code, Codex CLI und Antigravity CLI (`agy`); alles Werkzeugspezifische liegt hinter einer Schnittstelle (Trait
`Harness`, Architektur in `docs/KI-ANBINDUNG.md`, neuer Adapter: 2.8). Ein Konto ist deshalb allgemein „Werkzeug +
Startweise“, und die Oberfläche fragt nach Fähigkeiten statt nach dem Werkzeug (kann es vor dem Schreiben Bescheid
geben, einen Bericht ohne Fenster schreiben, im Hintergrund laufen?). Zwei Werkzeuge nebeneinander machen die
**Zweite Meinung** sinnvoll: ein Konto des anderen Werkzeugs prüft nur lesend, was eine Session geändert hat.
Wer eine Arbeit übernimmt, prüft oder weitergereicht bekommt (Zweite Meinung, Ablösen, Weitergeben), ist immer eine
neue Session, im Deck oder im Terminal. Nur die Rückwege gehen an eine laufende Session: Befunde an die Session,
deren Arbeit es war, erneute Prüfung an denselben Prüfer, Zurückgeben nach dem Ablösen. Läuft sie im Deck, geht der
Auftrag direkt in ihr Gespräch, sonst über die Zwischenablage.
Vorgemerkt ist **opencode** (Konto ist ein Anbieter mit Schlüssel, Einbindung über Erweiterungen statt Hooks). Aider
passt als Beobachtungsfall schlecht, weil man ihm die Dateien einzeln nennt und es selbst committet.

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
   | Der Kopf ist immer gleich | Symbol, Titel, Zahl (neutral, Zahl der Einträge), Notiz, Aktionen rechts, „?“; der Satz, was darin steht, kommt zuerst hinter dem „?“ (Nutzer, 2026-12-24: Titel ohne Erklärsätze). Die Kopfzeile trennt eine Haarlinie, kein Farbband (`ZoneHead`) |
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
   bringen. Der Inhalt passt sich fließend an; die Breiten werden je Projekt gemerkt.
5. **Schwebend statt eingebaut**, wenn etwas selten gebraucht wird: Konten, Hinweise und Tipps
   liegen in Seitenleisten, die ein kleiner Knopf öffnet.

## 4.8 Ersteinrichtung und Tutorial

Beides ist schlank: eine Seite zum Einrichten, eine Führung durch das Fenster, alles überspringbar und später
aus dem CodeDeck-Menü wieder aufrufbar. Stand Dezember 2026: Die Führung (`WindowHelp.tsx`) geht die Bereiche von
links nach rechts durch (Projektleiste, Sessions, Dateien, Als Nächstes, Änderungen, Werkbank, Aktivität, Menüs); das
ausführliche Tutorial steht im Handbuch auf der Webseite. Was folgt, ist die erste Planung.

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

1. **Was CodeDeck ist und was nicht:** das Radar neben der Werkstatt. Kein Chat, kein Editor;
   mit Claude sprichst du, wo du es gewohnt bist.
2. **Sehen:** rechts die Sitzungen und was auf dich wartet.
3. **Prüfen:** der Trail mit den Snapshots, Changes je Runde, und der Weg zurück.
4. **Mitgeben:** eine Zeile kommentieren, eine Datei anheften; es geht mit deinem nächsten Prompt
   raus, und nur das.
5. **Aufräumen und sichern:** die Workbench und die drei Farben der Trail-Linie.

Die Szenenleiste des Click-Dummys ist das Muster dafür.
