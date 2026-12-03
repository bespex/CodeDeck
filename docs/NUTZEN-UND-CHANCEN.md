# CodeDeck: Nutzen und Chancen

Review vom 2026-12-02 (Stand nach U13.2). Anlass (Nutzer): „CodeDeck bietet gefühlt nicht so viel mehr als die
Desktop-Apps von Claude oder Codex, könnte aber viel mehr sein: nicht durch mehr Funktionen, sondern durch die Art,
wie es den Nutzer führt, Überblick gibt und den Einsatz der KI planen lässt.“

Grundlage: `KONZEPT.md`, `ARBEITSMODI.md`, `ROADMAP.md`, `TODO.md`, `IDEAS.md`, der Code (Adapter, Journal, Bridge,
Frontend) und die Vorschau mit Beispieldaten (Startseite, alle vier Reiter, 1800 px). Das Dokument ist ein Vorschlag,
keine Entscheidung. Was davon umgesetzt wird, geht nach Freigabe in `ROADMAP.md` oder `IDEAS.md`.

---

## Kurzfassung

1. **CodeDeck kann heute schon vieles, was keine Desktop-App kann**: über Werkzeuge, Konten und Projekte hinweg
   sehen; jede Runde absichern und zurückgehen; Risiken im Diff zeigen; zwei KIs miteinander arbeiten lassen; den
   Verbrauch mehrerer Konten vorhersagen. Der Nutzen ist da.
2. **Er wird aber kaum spürbar**, weil CodeDeck vor allem **Daten zeigt** und wenig **Lage beurteilt**. Jede Karte
   beantwortet ihre Teilfrage gut. Die eine Frage, die man sich beim Hinschauen stellt („Wo stehe ich, und was
   ist jetzt dran?“), beantwortet nur der Kopf eines Sessionpaars. Ohne Paar setzt der Nutzer das Bild selbst aus
   fünf Spalten und vier Reitern zusammen.
3. **Es fehlt die Einheit, in der der Nutzer denkt**: das Vorhaben (ein Schritt der Roadmap, ein Bugfix). CodeDeck
   kennt Sessions, Runden, Snapshots, Übergaben, Commits und Plan-Schritte, verbindet sie aber nicht. Deshalb gibt
   es keinen Überblick „was ist aus meinem Vorhaben geworden“, und Planung bleibt Kopfarbeit.
4. **Technisch liegt viel brach**: der Plan des Agenten (seine Aufgabenliste), Subagenten, Verdichtung, die Ergebnisse
   von Testbefehlen, Tokens je Runde, die Modellempfehlungen, die schon in der Roadmap stehen. Das Journal hält nur
   7 Tage, eine Sicht über alle Projekte gibt es nur für „Wartet auf dich“.
5. **Was zu tun ist**, in einem Satz: das Muster des Paar-Kopfs („Stand, wer dran ist, der eine nächste Schritt“) auf
   jedes Projekt und jedes Vorhaben übertragen, Vorhaben als leichtes Bindeglied einführen, die Startseite zum
   Tagesbild über alle Projekte machen, und die Oberfläche entschlacken, damit diese Führung nicht in der Fülle
   untergeht. Einzelheiten und Reihenfolge in Teil 6.

---

## Teil 1: Wofür CodeDeck da ist, neben den Desktop-Apps

Die Desktop-Apps (Claude, Codex) werden immer besser darin, **ein Gespräch mit einer KI** zu führen: Diff je
Antwort, parallele Aufgaben, Worktrees, eingebaute Prüfung, Verlauf. Wer CodeDeck an diesen Stärken misst, verliert,
und das soll es auch: Nachbauen ist ausdrücklich nicht das Ziel.

CodeDeck optimiert etwas anderes: **die Arbeit eines Menschen mit mehreren KIs, über Projekte und über die Zeit.**
Daraus folgen vier Dinge, die eine App eines Herstellers aus Prinzip nicht leisten kann oder will:

| Was nur ein Leitstand daneben kann | Warum die App es nicht tut | Heute in CodeDeck |
|---|---|---|
| **Über Werkzeuge und Konten hinweg** sehen, planen, übergeben | Jede App kennt nur ihr Werkzeug und ihr Konto | Konten, Verbrauch aller Konten, Übergaben Claude ↔ Codex, Paare |
| **Über Projekte hinweg** Aufmerksamkeit lenken | Apps denken in Gesprächen, nicht in Projekten | „Wartet auf dich“, Projektliste mit Plan-Zeile |
| **Über die Zeit** erinnern: was geschah, was daraus wurde | Der Verlauf ist ein Chat, keine Projektgeschichte | Journal (7 Tage), Aktivität, Trail, Snapshots |
| **Unabhängig urteilen**: die KI nicht ihre eigene Arbeit bewerten lassen | Die App ist Partei | „Schau dir das an“ nach festen Regeln, Prüfer aus einem anderen Werkzeug |

Dazu kommt, was CodeDeck aus seiner Rolle als Beobachter mitbringt: **Git als Wahrheit** (was ist gesichert, was
nicht), **Snapshots je Runde**, und die **Leitdateien** des Projekts (Roadmap, TODO, Ideen) als Plan.

**Die These dieses Reviews:** Diese vier Felder sind der Kern. CodeDeck wird spürbar wertvoller, wenn es in jedem
davon nicht nur zeigt, sondern **beurteilt und den nächsten Schritt vorschlägt**, ohne die KI zu ersetzen und ohne
etwas zu erzwingen („Freiheit vor Ablauf“ aus `ARBEITSMODI.md` bleibt).

---

## Teil 2: Bestandsaufnahme nach den vier Feldern

Je Feld: was heute hilft, was zu stärken ist, wo Schwächen liegen.

### 2.1 Führung: weiß der Nutzer, was jetzt dran ist?

**Was heute hilft**

- **Wartet auf dich** über alle Projekte (Startseite, Projektliste) und als erhabene Karte in der Sessionspalte;
  Fenstertitel, Taskleiste, Desktop-Meldung, „Nicht stören“. Das ist der stärkste Teil der Führung und funktioniert.
- **Der Paar-Kopf** (U13.2): Schritte *Bauen › Prüfen › Befunde › Abarbeiten*, ein Satz, wer dran ist, **ein**
  Knopf. Das ist das beste Muster der ganzen App: Lage, Verantwortung, nächster Schritt in einer Zeile.
- **„Weiter“ im Plan** (Werkbank) mit „Für den nächsten Prompt“.
- **Commit mit „Noch offen“** am Ende der Repository-Karte: ungesehene Dateien, offene Hinweise.
- Willkommensfenster, Führung durch das Fenster (`WindowHelp`), Tipps in der Glocke, „?“ an jeder Karte.

**Was zu stärken ist**

- **Das Paar-Muster gilt nur im Paar.** Freie Arbeit, der Normalfall, hat keinen Kopf mit Lage und nächstem
  Schritt. Dabei liegen alle Zutaten vor: Runde fertig, Dateien ungesehen, Befunde aus „Schau dir das an“, ungeprüft,
  nicht committet, nicht gepusht, nächster Plan-Schritt. Daraus lässt sich nach festen Regeln (nicht per KI) ein
  Satz bilden: „Runde 7 fertig · 3 Dateien ungesehen, 1 Test abgeschaltet → *Ansehen*“, später „bereit zum Commit“,
  dann „2 Commits nicht gepusht“, dann „Weiter mit M2: Per-client limits“.
- **Führung durch die Arbeit statt durch die Oberfläche.** Die Hilfen erklären heute, *wo* etwas steht (Tour,
  Tipps, „?“). Was fehlt, ist die Begleitung eines Arbeitszyklus: Plan → Auftrag → Runde → Prüfen → Sichern → nächster
  Schritt. Die Tour „Eine Runde mit CodeDeck“ beschreibt genau diesen Zyklus, aber nur einmal und als Erklärung.
  Derselbe Zyklus sollte dauerhaft als Stand sichtbar sein.
- **Gute Praxis anbieten, wo sie sich aus den Daten ergibt.** Beispiele, die CodeDeck heute schon *weiß*, aber
  nicht anbietet:
  - „Am häufigsten auf Erlaubnis gewartet für: `cargo test`“ (Aktivität) → *Erlauben* (mit Rückfrage, in den
    Berechtigungen des Werkzeugs; berührt D5/D13, deshalb erst klären).
  - Kontext bei 70 % → *Erneuern* (geplant in U13.4, nur im Paar; sollte an jeder Karte gelten).
  - Konto bei 86 % „reicht nicht bis zum Reset“ → *nächste Session mit Work starten* (der Knopf „Neue Session“ schlägt
    das schon vor; im Verbrauch selbst fehlt die Handlung).
  - Fünf Runden ohne Commit, oder ein Paket neu im Projekt → *Prüfen lassen* als Vorschlag.
  - Leitdatei geändert, aber Sessions laufen mit altem Stand → „neu lesen lassen“ (U9.1).

**Schwächen**

- *Funktional:* Führung zerfällt in Einzelstellen (Karte, Plan, Commit-Band, Glocke). Keine Stelle sagt für das
  Projekt als Ganzes, wo es steht.
- *Funktional:* Der Reiter, in dem ein Projekt öffnet (Änderungen), beantwortet „Was hat Claude geändert?“, nicht
  „Was ist jetzt dran?“. Nach dem Ankommen am Morgen ist das die falsche erste Frage (D14 sah die Prüfung vor, sobald
  Aktivität mehr zeigt; das ist inzwischen der Fall).
- *Begriffe:* Runde, Snapshot, Anhang, Nächster Prompt, Übergabe, Paar, Partner, Leitdatei, Hinweis, Befund, Werkbank,
  Ablage, Scratch. Jeder Begriff ist für sich sauber definiert (D20, D21), zusammen sind es viele. Für MVP 4 („ohne
  Vorwissen“) ist das die größte Hürde, größer als die Einrichtung.

### 2.2 Überblick: über die bisherige Tätigkeit und den aktuellen Stand

**Was heute hilft**

- **Aktivität** ist stark: Verbrauch mit Prognose je Konto, alle Anfragen mit Bericht, Dauer, Dateien und Wartezeit,
  die Zeitleiste der Sessions, „Wie du mit der KI gearbeitet hast“. Kein Desktop-Werkzeug zeigt das.
- **Sessionspalte**: Zustand, Frage mit Befehl, Schlussworte, Konto und Modell an jeder Karte.
- **Sicherheit der Arbeit**: Trail mit drei Zonen, „n Commits nicht gepusht · 9 Snapshots“ im Kopf des Repositorys.
- **Werkbank „Neu“**: was entstanden ist, nach der Runde, die es anlegte.
- **Projektliste**: Plan-Zeile („M2 Limits per client · 1 offener Punkt · 2 Aufgaben“), Zeichen für laufende
  Sessions.

**Was zu stärken ist**

- **Ergebnis statt Aufwand.** Aktivität misst, was die KI *getan* hat (4 Anfragen, 1 h 12 min, 18 min im Mittel),
  aber nicht, was dabei *herauskam*: Welche Plan-Schritte wurden erledigt? Was wurde committet, was verworfen (Go back),
  was blieb liegen? Die Zutaten sind da: Commits, „als erledigt markiert“ aus den Prüfregeln, Snapshots vom Typ ↶,
  Übergaben mit Urteil. Eine Zeile je Vorhaben („M2 Limits per client: 3 Runden, 1 Prüfung, committet, 2 von 4
  Schritten erledigt“) sagt mehr als zehn Anfragen.
- **Über alle Projekte.** Aktivität gibt es nur je Projekt. Die Frage „Was habe ich heute/diese Woche gemacht?“
  (Idee „Woran habe ich am Tag X gearbeitet?“) beantwortet CodeDeck nur, wenn man jedes Projekt einzeln öffnet. Die
  Startseite zeigt heute nur Wartendes und die Projektliste.
- **Länger als 7 Tage.** Das Journal hält 7 Tage. Für einen Wochenrückblick reicht das knapp, für Trends (wird die
  Wartezeit kürzer? welches Konto trägt die Last?) nicht. Ein verdichteter Tagesauszug je Projekt (eine Zeile je
  Runde, ohne Inhalte) für 90 Tage kostet wenig Platz.
- **Ankommen.** „Seit deinem letzten Blick“ gibt es für Dateien (Werkbank, Neu), nicht für das Projekt: was die
  Sessions seit gestern Abend getan haben, was fertig ist, was fragt. Szene 1 aus `KONZEPT.md` („in zwei Sekunden
  wissen, wo du gestern aufgehört hast“) ist heute über drei Reiter verteilt.

**Schwächen**

- *Funktional:* Der aktuelle Stand des Projekts steht an vier Orten (Sessionspalte, Kopf des Repositorys,
  Plan-Kachel, Trail), keiner fasst ihn zusammen.
- *Funktional:* Die Werte in „Wie du mit der KI gearbeitet hast“ stehen ohne Maßstab da. „18 min dauert eine Anfrage
  im Mittel“: gut oder schlecht? Ein Vergleich zur Vorwoche oder zum eigenen Mittel macht aus Zahlen Einsicht.
- *Technisch:* Was der Agent *vorhat* (seine Aufgabenliste) liest CodeDeck nicht, obwohl `KONZEPT.md` 3 das als Lücke
  nennt und Schritt 1.4 es vorsah. Die Karte zeigt nur den letzten Werkzeugschritt („Edit tests/rate_limit.rs“).

### 2.3 Planung: den Einsatz von KI planen, auch über mehrere Werkzeuge

**Was heute hilft**

- **Verbrauch aller Konten mit Prognose** („86 % · reicht nicht bis zum Reset“), auch Codex mit eigenem Zeitfenster.
- **Start mit Konto**, „nur lesend“, erster Prompt aus vorbereiteten Prompts; „Neue Session“ schlägt bei 90 % ein
  anderes Konto vor.
- **Rollen und Übergaben**: Planer, Umsetzer, Prüfer, Ablösung, mit Rollenauftrag; Prüfer vorzugsweise aus einem
  anderen Werkzeug; Staffel bei knappem Konto (U12.4, als Paar U13.5).
- **Plan aus den Leitdateien** in Werkbank und Projektliste.
- **Vorbereitete Prompts** in `.scratch/prompts/`.

**Was zu stärken ist**

- **Planung geschieht heute im Moment des Starts**, nicht davor. Der Nutzer entscheidet beim Klick auf „Neue
  Session“, mit welchem Konto, und beim Prompt, mit welchem Modell. Eine Sicht „was steht an, und womit mache ich es“
  fehlt. Dabei steht es oft schon da: Die Roadmap dieses Projekts nennt hinter jedem Schritt das empfohlene Modell
  („Opus 5.5: der Kern …“, „Sonnet 5.5: viele kleine Teile …“). CodeDeck liest die Roadmap, aber nicht diese Angabe.
- **Ein Wochenbild der Kontingente.** Heute: je Konto ein Balken mit Reset. Planen braucht: Wann wird welches Konto
  wieder frei (Zeitachse der Resets), wie viel Arbeit passt noch hinein, gemessen an *eigenen* Runden („eine Runde
  mit Opus kostet bei dir etwa 4 % des 5-Stunden-Fensters“). Die Zahlen dazu kommen mit U11.5 (Tokens je Runde).
- **Erfahrung je Werkzeug und Modell.** CodeDeck sieht, welche Runden zurückgenommen wurden, welche Prüfungen wie
  viele Muss-Befunde fanden, wie oft eine Session fragte. Daraus lässt sich ohne KI ablesen, was sich bewährt („Prüfungen
  mit Codex: im Mittel 2 Muss-Befunde, 1 übernommen“). Das macht die Wahl des Partners zu einer begründeten.
- **Aufträge vormerken.** Ein vorbereiteter Prompt mit Konto und Rolle, der startet, sobald das Konto wieder Luft hat
  oder die laufende Runde fertig ist („Start, wenn frei“). Das passt zur Staffel-Regel und tippt nie in eine Session:
  CodeDeck startet eine neue mit erstem Prompt, wie heute.
- **Vom Plan-Schritt zur Session in einem Zug.** „Für den nächsten Prompt“ hängt den Schritt an. Ein „Starten …“ am
  Schritt (Konto vorbelegt aus der Empfehlung, Rolle, erster Prompt aus dem Schritt und `docs/UMSETZUNG.md`) macht den
  Plan zum Ausgangspunkt der Arbeit, und die Session weiß, zu welchem Schritt sie gehört (siehe Vorhaben, Teil 5).

**Schwächen**

- *Funktional:* Die Arbeitsmodi sind mächtig, aber jeder Modus ist ein eigener Ablauf mit eigenen Knöpfen,
  Dialogen und Vorlagen (Prüfen, Plan prüfen, Umsetzen, Abnehmen, Ablösen, Zurückgeben, Erneut prüfen). Die Etappe U13
  plant noch sechs Schritte darauf. Das Risiko: Die Planung der KI-Arbeit wird zur Bedienung von Abläufen. Der Paar-Kopf
  mit einem Knopf ist die richtige Antwort darauf; er sollte die *einzige* Stelle bleiben, an der ein Modus sichtbar
  wird.
- *Technisch:* Übergaben an laufende Sessions gehen über die Zwischenablage (Entscheidung 13), mit Ansage „noch nicht
  eingefügt“. Das ist ehrlich, aber jede Übergabe kostet einen Wechsel ins andere Fenster. Für Rollen, die nur lesen
  (Prüfer, Plan prüfen, Abnehmen), braucht es kein Gespräch: eine **Prüfung ohne Terminal** (`claude -p` bzw.
  `codex exec`, nur lesend, Ergebnis in die Datei der Übergabe) würde die meisten Wechsel sparen und bliebe im
  Grundsatz „CodeDeck tippt nie in eine Session“: Es startet einen eigenen Lauf mit erstem Prompt, wie heute.
  Nachteil: Der Prüfer ist danach kein Gesprächspartner. Als Wahl im Dialog („Gespräch“ / „Einmalige Prüfung“) prüfen.

### 2.4 Und mehr: Qualität, Lernen, Rituale

Was der Nutzer nicht genannt hat, aber zum selben Kern gehört:

- **Vertrauen kalibrieren.** „Schau dir das an“ ist ein Alleinstellungsmerkmal: CodeDeck urteilt unabhängig von
  der KI. Ausbaufähig: Tests je Runde (MVP 4.3, „zum Vorziehen empfohlen“, steht seit Wochen) **ohne Konfiguration**,
  aus den Testbefehlen, die die Session ohnehin ausführt (`cargo test`, `npm test` mit Ausgang). Dann steht an jeder
  Runde „Tests: grün, von der Session selbst ausgeführt um 15:47“ oder „keine Tests gelaufen“. Das ist eine der
  wertvollsten Aussagen vor einem Commit und kostet keinen neuen Bedienschritt.
- **Aus Fehlern Regeln machen.** Wiederkehrende Befunde (Prüfer, Prüfregeln) oder wiederholtes Zurückgehen sind
  Hinweise auf eine fehlende Regel in `AGENTS.md`. „Regel ergänzen“ (U9.1) bekäme so einen Anlass: „Dreimal diese Woche
  `#[ignore]` gesetzt → Regel ‚Tests nie abschalten‘ an die KI geben?“
- **Rituale für Anfang und Ende.** Ankommen („seit gestern: 2 Runden fertig, 1 Frage, M2 als Nächstes“) und Feierabend
  („nicht gepusht in 2 Projekten, 1 Session fragt, 3 Dateien in `.scratch/` ungesehen“). Beides sind Sichten auf
  vorhandene Daten, kein neuer Mechanismus.
- **Kosten der Grundausstattung.** Was jede Session beim Start liest (Anweisungsdateien, Startregeln) und was das an
  Kontext kostet (U9.2, U7). Wer mehrere Werkzeuge nutzt, zahlt das je Session; sichtbar gemacht, lohnt sich Kürzen.

---

## Teil 3: Die Benutzeroberfläche im Fokus

Beobachtungen aus der Vorschau (1800 × 1000, Deutsch, Beispielprojekt `orbit-api`).

### 3.1 Was gelungen ist

- **Die Frage je Reiter** oben rechts („Was hat Claude geändert?“) ist ein starkes Prinzip: Die Oberfläche sagt,
  wofür sie da ist.
- **Ruhige Deck-Karten** mit festem Kopf (Zeichen, Titel, Zahl, Satz). „Schau dir das an“ liest sich wie ein
  Prüfbericht: Befund, Stelle, ein Satz warum.
- **Sessionkarten** sagen in Worten, was ist („Claude needs your permission to use Bash“ mit Befehl), nicht nur in
  Farbe.
- **Aktivität** ist die überzeugendste Ansicht: Zeitleiste, Anfragen mit Ergebnis, Wartezeit mit Befehl.

### 3.2 Was die Führung verdeckt

1. **Fünf Spalten, kein Schwerpunkt.** Projekte, Sessions, Deck, Trail, Dateien sind gleichzeitig offen. Jede hat
   eigene Zähler, Punkte und Farben. Das Auge findet zuerst die orangen Rahmen (zwei fragende Karten), dann acht
   weitere orange Stellen. Es gibt keinen Ort, an dem man *anfängt* zu lesen.
2. **Orange bedeutet zu vieles.** Laut 4.7 heißt Orange „dein Handeln“. In der Vorschau ist Orange aber auch die
   *Auswahl* (gewähltes Projekt in Liste und „Zuletzt“, gewählter Reiter), ein Zustand („fragt“), ein Punkt für
   Ungesehenes (Werkbank), die Plan-Hervorhebung („Weiter“), der Knopf „Antworten“ und die Warnung im Verbrauch.
   Vorschlag: Auswahl neutral (heller Ton, Strich in Projektfarbe), Orange nur für „du bist dran“. Dann *bedeutet*
   eine orange Stelle wieder etwas, und die Führung aus 2.1 hat eine Farbe.
3. **Zwei Listen „Wartet auf dich“.** Links in der Projektliste (andere Projekte) und in der Sessionspalte
   (dieses Projekt) mit unterschiedlicher Form. Sinnvoll begründet, aber beim Hinsehen doppelt. Eine Zahl im Kopf der
   Projektliste („2 andere Projekte warten“) und aufklappbar genügt, solange man im Projekt arbeitet.
4. **Die Werkbank beantwortet ihre Frage nicht mehr.** Ihre Frage lautet „Was ist sonst entstanden, das noch nicht
   zum Projekt gehört?“, sie zeigt aber zuerst *Plan*, *Übergaben* und *Zu tun*: was ansteht. „Neu“ und die
   Ablagen, die zur Frage passen, stehen unten. Seit U8/U11 ist die Werkbank faktisch „Was steht an?“; Frage und Name
   sind stehengeblieben. Vorschlag in Teil 5: Plan, Übergaben und Zu tun bilden den Reiter **„Als Nächstes“** (oder
   wandern in die Lage), „Neu“ und Ablagen bleiben Werkbank.
5. **Der Nächste Prompt steht doppelt.** Kurzform in der Sessionspalte, ausführlich im Reiter. Die Kurzform
   braucht in der Vorschau ein Viertel der Spaltenhöhe, auch wenn nichts angehängt ist (vorbereitete Prompts). Nach
   D20/D21 ist das gewollt; zu prüfen ist, ob die Kurzform nur erscheint, wenn etwas angehängt ist, und vorbereitete
   Prompts in den Reiter wandern.
6. **Der Trail ist eine Leiste aus Zeichen** ohne Beschriftung. Wer ihn nicht kennt, liest ihn nicht. Seine
   wichtigste Aussage (wie sicher ist die Arbeit) steht inzwischen im Kopf des Repositorys. Der Trail ist damit ein
   Werkzeug zum Zurückgehen, kein Überblick mehr; er darf so leise sein, sollte aber beim Überfahren sagen, was er ist.
7. **Text ohne Gewicht in der Sessionspalte.** Eine fertige Karte zeigt bis zu vier Zeilen Schlussworte auf Englisch,
   dazu Ort, Konto, Modell, Zeit und Knöpfe. Bei drei bis fünf Sessions füllt das die Spalte. Gestaltungsregel 3
   („Auf einen Blick, dann auf Wunsch“) gilt für die Zeilen, aber nicht für die Karte als Ganzes: Eine angesehene,
   fertige Session dürfte auf zwei Zeilen schrumpfen.
8. **Die Startseite ist dünn.** Sie zeigt Wartendes und die Projektliste. Sie ist das, was man morgens zuerst und
   zwischendurch am häufigsten sieht, und sie könnte das Tagesbild sein (Teil 5.3).

### 3.3 Leitlinien für die Oberfläche (Ergänzung zu `KONZEPT.md` 4.7)

- **Ein Anfang je Fenster.** Jedes Fenster hat genau eine Stelle, an der man zu lesen beginnt: die Lage (Projekt),
  das Tagesbild (Startseite). Alles andere ist Nachschlagen.
- **Orange = du bist dran.** Keine Auswahl, keine Dekoration in Orange.
- **Erledigtes schrumpft.** Was angesehen, committet oder weitergegeben ist, wird kleiner, nicht nur blasser.
- **Neue Begriffe nur mit Ort.** Ein Begriff, den die Oberfläche einführt, hat einen Ort, an dem er erklärt ist
  (Glossar hinter dem „?“ der Lage), und kommt in keinem anderen Wort vor.

---

## Teil 4: Technische Möglichkeiten, die brach liegen

CodeDeck übersetzt heute sieben Ereignisarten (`EventKind`: Start, Prompt, vor/nach dem Schreiben, Warten,
Rundenende, Ende) und liest Protokolle für Titel, Modell, Kontext und Verbrauch. Was die Werkzeuge darüber hinaus
liefern und was es brächte (vor jedem Bau gegen die Dokumentation des Werkzeugs prüfen, bei Claude Code mit
`claude-code-guide`):

| Quelle | Was sie liefert | Heute | Chance |
|---|---|---|---|
| Aufgabenliste des Agenten (Claude Code: sein Plan-Werkzeug über Pre/PostToolUse oder das Protokoll; Codex: `update_plan` im Protokoll) | Was der Agent vorhat, Schritt für Schritt, mit Stand | nicht gelesen | „Schritt 3 von 5: Tests ergänzen“ an der Karte; Fortschritt einer Runde; schließt die Lücke aus `KONZEPT.md` 3 |
| Testbefehle (PostToolUse für Shell-Befehle, Protokoll) | Befehl, Ausgang, letzte Zeile der Ausgabe | nicht gelesen | Tests je Runde ohne Einrichtung (MVP 4.3); nur Befehl und Ergebnis speichern, keine Inhalte |
| Subagenten (SubagentStart/Stop) | Wann ein Teilauftrag läuft und endet | nicht gelesen | „arbeitet mit 3 Helfern“; erklärt lange Runden und hohen Verbrauch |
| Verdichtung (PreCompact, `source: compact`) | Wann der Kontext verdichtet wurde | nur beim Start ausgewertet | Ereignis in der Aktivität; Anlass für „Erneuern“ |
| Tokens je Antwort (Protokoll beider Werkzeuge) | Ein- und Ausgabe, Cache | nur Kontextgröße | Kosten je Runde, je Vorhaben, je Modell (U11.5, U7); Grundlage der Planung |
| Art der Benachrichtigung (Claude: Erlaubnis vs. wartet auf Eingabe) | Warum eine Session wartet | als ein „Warten“ zusammengefasst | genauer führen: „fragt um Erlaubnis“ vs. „ist fertig und wartet“ |
| Modellangaben in `ROADMAP.md` | Empfehlung je Schritt | nicht gelesen | Vorbelegung von Konto beim Start eines Schritts |
| Einmaliger Lauf ohne Terminal (`claude -p`, `codex exec`) | Ergebnis eines nur lesenden Auftrags | nicht genutzt | Prüfung, Plan prüfen, Abnehmen ohne Wechsel ins Terminal |
| Commits | Nachricht, Zeit, Dateien | im Trail, nicht verknüpft | Runde ↔ Commit ↔ Plan-Schritt: was wurde aus einer Runde |
| Journal | 7 Tage, je Projekt | Aktivität je Projekt | verdichtet 90 Tage; Sicht über alle Projekte |

Und im Code selbst:

- **Große Dateien** im Kern der Bedienung (`bridge.rs` 2400 Zeilen, `lib.rs` 2100, `SessionsPanel.tsx`,
  `OverviewApp.tsx`, `FilesPanel.tsx`, `ChangesView.tsx` je 1200–1400). U13.8 plant den Umbau zuletzt. Vor einer
  neuen Lage-Logik (Teil 5) sollte zumindest die Ableitung von Zuständen aus `SessionsPanel.tsx` heraus in reine
  Funktionen mit Tests wandern, wie `pairState.ts` es vormacht. Das ist zugleich die Grundlage für die Lage.
- **Zustand wird mehrfach abgeleitet.** „Wartet“, „fertig bis angesehen“, „bereit zum Commit“, „ungeprüft“ entstehen in
  verschiedenen Komponenten. Eine gemeinsame, getestete Ableitung („Lage des Projekts“ aus Sessions, Git, Flags,
  Übergaben, Plan) verhindert, dass Projektliste, Startseite und Fenster Verschiedenes sagen.

---

## Teil 5: Die Leitidee: vom Radar zum Leitstand

Drei Bausteine, die aus vorhandenen Daten Führung machen. Keiner braucht eine KI, die zusammenfasst; alle folgen
festen Regeln, und jeder Satz lässt sich auf seine Quelle zurückführen (Grundsatz „Sehen“).

### 5.1 Die Lage: Stand und nächster Schritt je Projekt

Das Muster des Paar-Kopfs für das ganze Projekt, als eine Zeile oben im Deck (oder oben in der Sessionspalte):

```
┌─────────────────────────────────────────────────────────────────────────────────────┐
│ orbit-api · M2 Limits per client                                                    │
│ Planen › Auftrag › Runde › Prüfen › Sichern          Runde 7 fertig · 3 ungesehen,  │
│                    ━━━━━                             1 Test abgeschaltet  [Ansehen] │
└─────────────────────────────────────────────────────────────────────────────────────┘
```

- **Schritte des Zyklus**, der aktuelle hervorgehoben; ein Satz, was gerade gilt; **ein** Knopf, der in die richtige
  Ansicht führt (Änderungen mit „Schau dir das an“, Commit, Plan-Schritt, die fragende Session).
- **Regeln, nicht Raten**, in fester Reihenfolge: Session fragt → Runde fertig, ungesehen → Befunde offen → ungeprüft
  (wenn ein Paar oder eine Prüfung im Spiel ist) → nicht committet → nicht gepusht → nächster Plan-Schritt.
- **Ein Paar ersetzt die Lage nicht, es füllt sie.** Mit Paar zeigt die Lage den Paar-Stand; ohne Paar den
  Projektstand. Beides ist dieselbe Form; der Nutzer lernt sie einmal.
- **Dieselbe Lage als Zeile** in Projektliste und Startseite (statt heute nur der Plan-Zeile).

### 5.2 Das Vorhaben: der rote Faden

Ein **Vorhaben** ist, woran der Nutzer arbeitet: ein Schritt der Roadmap, eine Aufgabe aus TODO, oder frei benannt.
Es ist kein neues Ding zum Pflegen, sondern ein **Etikett**, das CodeDeck vergibt, wo es sich ergibt:

- Session aus einem Plan-Schritt gestartet („Starten …“ am Schritt) oder mit „Für den nächsten Prompt“ beauftragt
  → gehört zum Schritt.
- Ein Paar hat einen Namen → ist ein Vorhaben (heute schon fast).
- Ein Commit nach Runden eines Vorhabens, ein Haken in der Roadmap („als erledigt markiert“) → schließt es.
- Alles andere bleibt „frei“ und sieht aus wie heute.

Was es bringt: **Überblick** („M2: 3 Sessions, 7 Runden, 2 Prüfungen, 1 Go back, committet, ≈ 18 % des Wochen-
kontingents von Work“), **Planung** (Vorhaben mit Empfehlung und Konto vormerken), und **Rückblick** (Aktivität
gruppiert nach Vorhaben statt nach Prompts). Technisch reicht ein Feld je Session und Übergabe im Backend plus eine
Ableitung; die Daten liegen vor.

Abgrenzung: Kein Ticket-System, keine Zustände zum Weiterschalten, keine Pflichtfelder. Ein Vorhaben ohne Etikett ist
der Normalfall.

### 5.3 Das Tagesbild: die Startseite über alle Projekte

Die Startseite wird zum Ort, an dem der Tag beginnt und aufhört (passt zum Ziel von MVP 3):

```
┌ Heute ──────────────────────────────────────────┐
│ Wartet auf dich      2   Limiter docs fragt …   │
│ Konten   Work 38 % ▸ frei für ~6 Runden          │
│          Private 86 % ▸ Reset 19:07              │
│          Codex 12 % (Monat)                      │
├ Projekte ───────────────────────────────────────┤
│ orbit-api   M2 · Runde fertig, ungesehen  [→]   │
│ billing-ui  bereit zum Commit             [→]   │
│ heimnetz    2 Commits nicht gepusht       [→]   │
├ Seit gestern ───────────────────────────────────┤
│ 9 Runden in 3 Projekten · 2 Schritte erledigt    │
│ Vorgemerkt: „Tests für scratch.rs“ (Work, frei)  │
└─────────────────────────────────────────────────┘
```

- **Wartet auf dich** wie heute.
- **Konten als Planungsgröße**: nicht nur Prozent, sondern was noch hineinpasst (aus Tokens je Runde, sobald U11.5
  steht; vorher nur Prozent und Reset).
- **Lage je Projekt** (5.1) statt der reinen Plan-Zeile.
- **Seit gestern / diese Woche** über alle Projekte, aus den Journalen; ein Klick öffnet die Aktivität des Projekts.
- **Vorgemerkte Aufträge** (2.3) mit Konto und Bedingung.
- **Feierabend** als eigener Blick (Knopf oder abends von selbst): was nicht gesichert ist, was noch fragt.

---

## Teil 6: Was wir tun müssen

Sortiert nach Wirkung auf die drei Ziele (Führung, Überblick, Planung) im Verhältnis zum Aufwand. Die Stufen bauen
aufeinander auf; innerhalb einer Stufe ist die Reihenfolge frei.

### Stufe 1: Klarheit herstellen (klein, sofort spürbar)

| # | Was | Warum | Aufwand |
|---|---|---|---|
| 1.1 | **Orange nur für „du bist dran“**: Auswahl (Projekt, Reiter, „Zuletzt“) neutral | Die Farbe der Führung muss frei sein | klein |
| 1.2 | **Werkbank-Frage ehrlich machen**: entweder Frage und Name auf „Was steht an, was ist neu?“ oder Plan/Übergaben/Zu tun in einen eigenen Reiter „Als Nächstes“ | Reiter und Frage passen seit U11 nicht mehr zusammen | klein bis mittel |
| 1.3 | **Fertige, angesehene Sessions schrumpfen** auf zwei Zeilen; Kurzform „Nächster Prompt“ nur bei Anhängen | Die Sessionspalte zeigt, was zählt | klein |
| 1.4 | **Begriffe zählen und kürzen**: Glossar hinter „?“, doppelte Wörter streichen (Hinweis/Befund/Flag, Anhang/Nächster Prompt) | Voraussetzung für MVP 4 | klein |
| 1.5 | **Tests je Runde aus den Befehlen der Session** (MVP 4.3 ohne Einrichtung) | Die wichtigste Aussage vor dem Commit; seit Wochen „zum Vorziehen empfohlen“ | mittel |

### Stufe 2: Lage und Führung (der Kern dieses Reviews)

| # | Was | Warum | Aufwand |
|---|---|---|---|
| 2.1 | **Ableitung der Lage** als reine, getestete Funktion (`projectState`, nach dem Muster `pairState`), aus Sessions, Git, Flags, Übergaben, Plan | Eine Wahrheit für Fenster, Projektliste, Startseite | mittel |
| 2.2 | **Lage-Zeile** oben im Projekt: Zyklus, Satz, ein Knopf; im Paar der Paar-Stand | Die Frage „was ist jetzt dran?“ hat einen Ort | mittel |
| 2.3 | **Lage in Projektliste und Startseite** statt nur Plan-Zeile | Überblick über alle Projekte in einer Zeile je Projekt | klein (nach 2.1) |
| 2.4 | **Vorschläge aus Daten** an der Stelle, wo die Zahl steht: Erlaubnis freigeben (nach D13/D5), Erneuern ab 70 % an jeder Karte, anderes Konto bei Knappheit, „Prüfen lassen“ nach vielen Runden | Gute Praxis anbieten statt erklären | je klein |
| 2.5 | **Öffnen in der Lage** statt in Änderungen (D14 neu entscheiden) | Ankommen beginnt mit dem Stand | klein |
| 2.6 | **Plan des Agenten lesen** (Aufgabenliste, Codex `update_plan`) und an der Karte zeigen | Was die KI vorhat, war die erste Lücke in `KONZEPT.md` 3 | mittel |

### Stufe 3: Vorhaben und Planung

| # | Was | Warum | Aufwand |
|---|---|---|---|
| 3.1 | **Vorhaben als Etikett** an Session, Übergabe, Paar; gesetzt beim Start aus einem Plan-Schritt | Der rote Faden für Überblick und Planung | mittel |
| 3.2 | **„Starten …“ am Plan-Schritt** mit Konto aus der Modellempfehlung der Roadmap, Rolle, erstem Prompt | Planung wird zum Ausgangspunkt, nicht zum Nachgedanken | mittel |
| 3.3 | **Tokens je Runde** (U11.5) und daraus Kosten je Vorhaben und je Modell | Grundlage jeder Planung | mittel |
| 3.4 | **Erfahrung je Werkzeug/Modell**: Go back, Befunde, Fragen je Konto über 30 Tage | Begründete Wahl des Partners | mittel |
| 3.5 | **Aufträge vormerken**: vorbereiteter Prompt mit Konto und Bedingung („wenn frei“, „nach dieser Runde“) | Planung über Kontingente hinweg ohne Warten | mittel |
| 3.6 | **Prüfung ohne Terminal** als Wahl für nur lesende Rollen (`-p`/`exec`) | Spart die meisten Fensterwechsel der Übergaben | mittel; vorher Probe |

### Stufe 4: Tagesbild und Gedächtnis

| # | Was | Warum | Aufwand |
|---|---|---|---|
| 4.1 | **Journal verdichtet auf 90 Tage** (eine Zeile je Runde, ohne Inhalte) | Wochenrückblick, Trends | klein bis mittel |
| 4.2 | **Startseite als Tagesbild** (5.3): Wartendes, Konten als Planungsgröße, Lage je Projekt, seit gestern, Vorgemerktes | Der Tag beginnt und endet hier | mittel bis groß |
| 4.3 | **Aktivität mit Ergebnis**: gruppiert nach Vorhaben, Commits und erledigte Schritte, Vergleich zur Vorwoche | Ergebnis statt Aufwand | mittel |
| 4.4 | **Ankommen und Feierabend** als Blick auf vorhandene Daten | Rituale, die Fehler vermeiden (nicht gepusht, vergessene Frage) | klein (nach 4.2) |
| 4.5 | **Regeln aus Befunden vorschlagen** (wiederkehrende Befunde → „Regel ergänzen“, U9.1) | Die KI wird mit der Zeit besser, nicht nur kontrolliert | mittel |

### Verhältnis zur laufenden Roadmap

- **U13.2 und U13.3 abschließen**: Das Paar ist das Muster, an dem sich die Lage ausrichtet.
- **U13.4 aufteilen**: Kontextbalken und Erneuern an *jeder* Karte (nicht nur im Paar) gehören zu Stufe 2;
  Paar-spezifische Reparaturen bleiben in U13.
- **U13.5–U13.7 zurückstellen, bis Stufe 2 steht**: Staffel als Paar, Codex in der Desktop-App und Remote-Sitzungen
  vertiefen die Abläufe, ohne die Führung im Normalfall zu verbessern. Erst Erfahrung mit Paar und Lage im Alltag.
- **U13.8 (Umbau der Dateien) vorziehen, soweit 2.1 es braucht**: Zustände aus `SessionsPanel.tsx` in reine Funktionen.
- **MVP 4.3 (Tests je Runde) in Stufe 1 ziehen**, in der Form ohne Einrichtung.
- **U9 und U7** passen in Stufe 3 und 4 (Regeln vorschlagen, Kosten je Runde) und sollten von dort ihren Anlass
  bekommen.

### Was wir bewusst nicht tun

- **Kein Chat, kein Editor, keine KI-Zusammenfassung in CodeDeck.** Die Lage folgt festen Regeln; jede Aussage hat
  eine Quelle, die man anklicken kann.
- **Keine Pflicht.** Vorhaben, Modi, Vorschläge sind Angebote; ohne sie sieht CodeDeck aus wie heute, nur ruhiger.
- **Nicht in Sessions tippen.** Auch die Prüfung ohne Terminal und vorgemerkte Aufträge starten neue Läufe mit erstem
  Prompt, wie heute.
- **Nicht nachbauen, was die Apps gut können** (Diff einer Antwort, Gesprächsverlauf, Modellwahl im Gespräch).

### Woran man merkt, dass es gelungen ist

- Wer morgens CodeDeck öffnet, weiß nach einem Blick auf die Startseite, wo er weitermacht, ohne ein Projekt zu
  öffnen.
- In jedem Projekt sagt eine Zeile, was dran ist; ein Klick führt hin. Das gilt mit und ohne Paar.
- Vor einem Commit steht da, ob die Tests liefen, was riskant ist und ob jemand geprüft hat.
- Am Freitag beantwortet CodeDeck „Was habe ich diese Woche mit welcher KI geschafft, und was hat es gekostet?“
  in einer Ansicht.
- Bei der Wahl eines Kontos oder Partners nennt CodeDeck einen Grund aus der eigenen Erfahrung, nicht nur Prozent.
