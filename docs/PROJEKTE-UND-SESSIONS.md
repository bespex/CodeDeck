# Leitstand: Projekte und Sessions

Name seit 2026-12-28 (Nutzer): „Leitstand“, englisch „Control room“, mit dem Untertitel „PROJEKTE UND SESSIONS“ in der
Überschrift; vorher „Alle Projekte“. Ältere Texte und der Code (`OverviewApp`, Fenster `overview`) nennen ihn Übersicht.

Konzept, abgestimmt mit dem Nutzer am 2026-12-27 (D38). Click-Dummy der ersten
Fassung mit Spalten: `design/click-dummy/uebersicht.html`.
Die Ansicht ersetzt die Projektverwaltung mit Gruppenkarten (T44), als Startseite und als Dialog.

## 1. Warum

Wer an mehreren Projekten zugleich arbeitet, will Sessions beantworten, ohne jedes Mal das ganze Fenster auf ein
anderes Projekt umzuschalten. Beurteilt wird das Ergebnis weiter im Projekt: Dateibaum, Änderungen, Werkbank und
Aktivität gibt es nur dort.

## 2. Die Grenze: antworten ja, beurteilen nein

Der Leitstand hält Sessions am Laufen. Er darf nicht zur Hauptumgebung werden; jeder Wunsch nach mehr wird an dieser
Tabelle gemessen.

| Im Leitstand | Nur im Projekt |
|---|---|
| Sessions aller Projekte, Wartendes oben | Dateibaum, Änderungen, Werkbank, Aktivität |
| Letzte Runde: Prompt, Antwort, offene Frage | Ganzer Verlauf, Suche |
| Erlauben, Rückfrage und Plan beantworten, kurzer Prompt, Einreihen, Stopp | Modell, Modus, Übergabe, Zweite Meinung, Abschließen |
| „4 Dateien geändert, nicht angesehen“ als Zahl | Diffs, Entwürfe, Commit |
| Projekte öffnen, anheften, ordnen, hinzufügen, entfernen | Neue Session starten |

## 3. Aufbau

Eine Tafel, bewusst anders als die Spalten des Projektfensters: Man soll auf den ersten Blick sehen, welches von beiden
man vor sich hat (Nutzer, 2026-12-27; bis T148 waren es auch hier drei Spalten).

1. **Vier Bahnen, geordnet danach, was Aufmerksamkeit braucht** (Nutzer, 2026-12-27), jede mit
   Zeichen und Zahl, ohne eigene Fläche und Farbe (Nutzer, 2026-12-28: neben Projekten und Zuständen war es zu bunt;
   Entwurf „Bühne“). Farbe tragen nur die Zeichen der Projekte und die Zustände, der Verbrauch unten erst, wenn es knapp wird. Liegt etwas
   darin, bewegt sich das Zeichen (die Hand winkt, der Haken pulsiert, der Hammer schlägt), mit Pausen:
   - „Wartet auf dich“: nur, wer etwas fragt; am längsten Wartendes zuerst. Erlaubnisse lassen sich an der Karte beantworten.
   - „Kürzlich fertig“: ungelesene Runden zuerst (kräftig, mit grünem Haken), bis zu sechs Stunden lang; darunter gelesene
     der letzten 60 Minuten.
   - „Arbeitet“ und „Ruhig“ sind blasser; Ruhiges steht als eine Zeile.

   „Wartet auf dich“ und darunter „Kürzlich fertig“ stehen immer in der ersten Spalte (Nutzer, 2026-12-27), „Arbeitet“ in
   der Mitte, „Ruhig“ rechts. Ist eine Session geöffnet oder die Tafel selbst schmaler als 900 px, teilen sich
   „Arbeitet“ und „Ruhig“ eine Spalte.

   Den Kopf jeder Karte bildet ihr Projekt (Zeichen in seiner Farbe, Name größer als der Titel der Session): Danach sucht man
   zuerst. Wechselt eine Session die Bahn, gleitet ihre Karte dorthin. Pfeiltasten gehen von Karte zu Karte, Enter öffnet
   zum Antworten.
2. **Letzte Runde:** Ein Klick auf eine Karte öffnet sie in der Mitte, darunter das Eingabefeld (Nutzer, 2026-12-28): links
   davon „Wartet auf dich“ und „Kürzlich fertig“, rechts „Arbeitet“ und „Ruhig“, die entfallen, wenn die Tafel schmaler als
   900 px ist. Ein zarter Schein in der KI-Farbe liegt um das Gespräch, die Bahnen daneben treten zurück, bis die Maus oder der Fokus dort ist;
   „Wartet auf dich“ nie, damit keine neue Frage untergeht, und auch die Bahn mit der gewählten Karte nicht. „Im Projekt
   öffnen“ ist die hervorgehobene Aktion (gefüllt), „Senden“ hat nur einen Rahmen. Sessions im Terminal haben statt des Felds „Terminal nach vorn“.
   Esc, ✕ oder ein späterer zweiter Klick auf die Karte schließt sie. Ein Doppelklick auf die Karte öffnet die Session gleich in ihrem
   Projekt; es zählt die Karte des ersten Klicks, denn die Karten rücken dabei um.
3. **Projekte mit Sessions** als Leiste oben, mit der Zahl der fragenden Sessions und einem Punkt für ungelesene
   Runden: Klick zeigt nur dessen Sessions, Doppelklick öffnet es, Rechtsklick zeigt sein Menü. Das ersetzt den Umschalter „Dringend / Projekt“.
4. **Die Liste aller Projekte** steht links (Nutzer, 2026-12-27: hinter einem Knopf fiel sie nicht auf; Suche `Strg+F`).
   Unter 1200 px Fensterbreite öffnet „Alle Projekte …“ sie über den Bahnen. Angeheftetes oben (nicht noch einmal in seiner
   Gruppe), darunter die Gruppen, zuklappbar. Ein Klick öffnet das Projekt. Pflege im Kontextmenü, Ziehen und
   Mehrfachauswahl mit Strg/Umschalt. Läuft keine Session, steht die Liste fest da.

**Gelesen ist nicht geprüft:** Wer von einer fertigen Session weitergeht oder sie schließt (nach mindestens zwei Sekunden),
hat sie gesehen, sie wartet nicht mehr. Die Zahl
ihrer nicht angesehenen Dateien bleibt stehen, bis sie im Projekt angesehen sind.

## 4. Wechsel und Fenster

| | Über dem Projekt (Standard) | In eigenem Fenster |
|---|---|---|
| Projekt öffnen | wechselt im selben Fenster; hat es schon ein eigenes, kommt dieses nach vorn | sein Fenster kommt nach vorn, sonst öffnet sich ein neues (`windows::open`) |
| Der Leitstand danach | macht dem Projekt Platz | bleibt stehen |
| `Strg+L` oder die Kachel „Leitstand“ im Projekt | legt ihn darüber, noch einmal oder Esc zurück | holt sein Fenster nach vorn |
| ⧉ | löst ihn heraus | schließt sein Fenster, er liegt wieder über dem Projekt |

- Über dem Projekt lässt er einen Rand, an dem das Projekt abgedunkelt zu sehen ist; das Projekt bleibt dahinter geladen, wie es verlassen wurde.
- Ein Rahmen aus Licht in der Akzentfarbe kennzeichnet ihn als den Ort, an dem alle Projekte zusammenlaufen (Nutzer,
  2026-12-28). Der Rahmen folgt der Stilachse „Effekte“: ohne Effekte eine Lichtkante, oben am hellsten; dezent und reich eine Aura
  rundum. Über dem Projekt strahlt er nach außen, im eigenen Fenster nach innen; leuchtet dort der Fensterrand, weil etwas
  wartet, tritt er zurück (`board-lit`, `--cd-board-*` in `src/index.css`).
- Es gibt höchstens ein Fenster des Leitstands. Ob es offen war, merkt sich CodeDeck für den nächsten Start.
- Ohne Projektfenster ist der Leitstand die Startseite; öffnet man ein Projekt, tritt er zurück und dessen Fenster erscheint
  (steht er in eigenem Fenster, bleibt er).
- Wer sein eigenes Fenster schließt, während Projektfenster offen sind, hat ihn wieder über dem Projekt.
- Der Knopf oben in der Projektleiste zeigt, wie viele Sessions über alle Projekte warten.
- Unten steht der Verbrauch aller verbundenen KI-Konten (Nutzer, 2026-12-28): je Konto jedes Limit mit Balken und Prozent, ein
  aufgebrauchtes mit der Zeit bis zum Neubeginn; ein Klick klappt die Einzelheiten auf.
- `Strg+.` geht zur nächsten wartenden Session, der Cursor steht dann in ihrem Eingabefeld: im Leitstand weiter in der
  Bahn, im Projektfenster zur Session in ihrem Projekt. Fragende zuerst, jede einmal, dann von vorn; eine unbeantwortete
  Frage hält die übrigen nicht auf (`nextWaiting` in `src/overviewModel.ts`).
- Wayland: Ein vorhandenes Fenster kommt womöglich nicht nach vorn, sondern meldet sich nur in der Taskleiste.

## 5. Technik

- **Bauteile des Gesprächs wiederverwenden** (`Turns.tsx`, `RequestBand.tsx`, `QuickAnswer.tsx`, `Composer.tsx`), nicht
  nachbauen: nur die letzte Runde, Eingabefeld ohne Modell- und Moduswahl. Stellen, die ein offenes Projekt erwarten
  (`goToPath`, `useSessionMarks`), öffnen hier das Projekt oder bekommen ihre Angaben von außen (`glance.ts`).
- **Ein Entwurf je Session:** Das Feld des Leitstands und das des Projekts zeigen denselben angefangenen Text, auch in zwei
  Fenstern (`onDraftChanged`).
- **Sessions aller Projekte:** kommen aus `overview_state` (`useOverview`), Deck und Terminal zusammen, jede in dem
  Projekt, in dem sie läuft.
- **Ereignisse:** `talks.rs` `tell` schickt Gesagtes an die Fenster, die das Projekt zeigen, und an jedes, das das Gespräch
  gelesen hat (`talk_heard`): so hört es auch der Leitstand, in eigenem Fenster und über einem anderen Projekt. `talk_heard` und `talk_say` hängen an keinem Projekt.
- **Zahl der nicht angesehenen Dateien:** Das Backend liest Status, Diff und Snapshots eines Projekts auch ohne Fenster
  (`project_work`); gezählt wird mit derselben Regel wie im Projekt (`src/unviewed.ts`, `writersOf`, `reviewed.ts`), nur für
  die gewählte Session. Gelöschte Dateien zählen nicht: Sie haben in Änderungen keinen Kreis.
- **Ankommen bei der Session:** „Im Projekt öffnen“ führt in ihr Gespräch (außerhalb des Decks: zu ihren Änderungen), die Zahl
  zu ihren Änderungen (`src/arrival.ts`); ein neues Fenster holt sich das Ziel ab, sobald seine Seite da ist.