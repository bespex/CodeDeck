# Werkzeuge einer Zeile: fester Ort, nichts verdeckt

Konzept, Stand 2026-12-05, aus Testlauf 5 (`docs/praxistest-entschlacken-5.md`, Abschnitte 3 und 4). Freigegeben
am 2026-12-05 für alle Listen, wie in Abschnitt 2 beschrieben (Fragen in Abschnitt 4 mit Ja beantwortet).

## 1. Das Problem

Beim Überfahren einer Zeile erscheinen ihre Werkzeuge (`HoverTools` in `src/components/RowTools.tsx`). Heute gibt
es zwei Arten, sie unterzubringen:

| Art | Wo | Folge |
|---|---|---|
| **Darüber gelegt**, an fester Stelle rechts (`absolute … right-7`) | Dateibaum und „Angeheftet“ (`FilesPanel.tsx`), Dateizeile in Änderungen (`ChangeRow.tsx`), Commit- und Sessionzeilen im Weg (`Way.tsx`), Plan (`PlanTile.tsx`), Entwürfe (`DraftsZone.tsx`), Session-Karte (`SessionsPanel.tsx`, auf der oberen Kante) | Fester Ort, gut für die Maus. Verdeckt aber genau die Zeichen, die man an der Zeile braucht: Nadel (Lösen), ⚑ (Schau dir das an), `@ai n`, Befunde, Sessions; ihre Tooltips und Klicks sind nicht erreichbar. |
| **Im Fluss**, links vor dem Dauerhaften, nimmt dem Namen Platz | Projektverwaltung, „Als Nächstes“, Bereit zum Start, Aktivität, „Schau dir das an“-Liste | Verdeckt nichts. Aber der Ort wandert mit der Breite der Zeichen: in jeder Zeile woanders. |

Der Kommentar in `RowTools.tsx` beschreibt noch die zweite Art; die Dateilisten sind am 2026-12-03 auf Wunsch zur
ersten gewechselt (fester Ort). Beide Wünsche gelten: **fester Ort** und **nichts Wichtiges verdeckt**.

## 2. Vorschlag: feste Spalten, Werkzeuge über dem Namen

Jede Liste bekommt rechts einen **Zeichenbereich mit festen Plätzen**, links davon liegen die Werkzeuge **über dem
Ende des Namens**, nie über einem Zeichen.

```
 Ruhe:      ▸ src/components/FilesPanel.tsx          ⚑  @ai 1   ●S1   M  ○  📌
 Überfahren:▸ src/components/Fil[ ✎ ⧉ ↗ │ ⋯ ]       ⚑  @ai 1   ●S1   M  ○  📌
                                 └ Werkzeuge         └ Zeichenbereich: bleibt sichtbar und klickbar
```

1. **Zeichen haben feste Plätze.** Jede Art von Zeichen hat in der Liste ihre eigene Spalte, von rechts nach links:
   was immer da ist ganz rechts (angesehen, Nadel in „Angeheftet“), dann was meist da ist (Git-Zustand, Sessions),
   dann was nur manchmal da ist (⚑, Befunde, `@ai n`). Ein fehlendes Zeichen lässt seinen Platz leer. So steht
   dasselbe Zeichen in jeder Zeile an derselben Stelle: das Bild wird ruhiger, das Auge findet ⚑ ohne Suchen
   (die Regel vom Testlauf 5, Abschnitt 3, gilt dann für jede Liste).
2. **Die Breite des Zeichenbereichs gilt für die ganze Liste**: die Summe der Plätze, die in der Liste überhaupt
   vorkommen (eine Liste ohne Befunde hat keinen Platz dafür). Damit ist seine linke Kante überall gleich.
3. **Die Werkzeuge stehen an dieser Kante**, über dem Ende des Namens, mit undurchsichtigem Grund und weichem
   Übergang nach links. Fester Ort je Liste, kein Zeichen verdeckt. Der verdeckte Teil des Namens steht im
   Tooltip und im Steckbrief; beim Überfahren hat man die Zeile ja schon gefunden.
4. **Zu schmal?** Bleiben dem Namen weniger als etwa 6 Zeichen, zeigt die Leiste nur die ersten Werkzeuge (die
   häufigsten stehen vorn); der Rest bleibt im Kontextmenü, wie heute schon alles.
5. **Karten** (Session, Entwurf) behalten ihre Leiste auf der oberen Kante: dort liegt kein Inhalt. Prüfen, ob sie
   den Titel verdeckt; wenn ja, gleiche Regel: Kante des Zeichenbereichs.
6. **Ein Baustein für alle**: `RowTools.tsx` bekommt die Zeile mit Zeichenbereich (etwa `SignColumns` mit
   benannten Plätzen und `ToolsAtEdge`), die Listen setzen nur noch ihre Zeichen und Werkzeuge ein. Die
   „im Fluss“-Listen wechseln dabei mit, damit es überall gleich aussieht.

## 2a. Umgesetzt (2026-12-05)

Anders als oben geplant behalten die Zeichen ihre eigene Breite; nur die Werkzeuge richten sich nach der breitesten
Zeile der Liste (`--signs-w`, `useAlignedSigns`). Mit fester Breite für alle Zeichen verloren die Namen im schmalen
Dateibaum schon in Ruhe Platz. Zeilen anderer Art (Ordner eines Repositorys mit Branch, Kopf einer Gruppe) zählen
nicht mit und stellen die Werkzeuge links neben ihre eigenen Zeichen. Kein weicher Übergang: er hob sich auf
überfahrenen Zeilen als Streifen ab.

Feste Plätze je Zeichenart (2026-12-13): `SignPlace` mit einer Art (`PLACES` in `RowTools.tsx`) gibt jedem Zeichen
die Breite des breitesten seiner Art in der Liste, ⚑ steht also unter ⚑ (Änderungen, Commits, lose Dateien der
Entwürfe, Dateibaum). Frei gehalten wird ein Platz nur rechts von einem vorhandenen Zeichen und nur in Listen ab
440 px Breite (`ROOMY`): im schmalen Dateibaum rückten sonst die Werkzeuge 36 px weiter über die Namen. Zieht man die
Spalte breiter, bekommt auch er die Plätze.

## 3. Andere Wege (verworfen)

- **Werkzeuge über den Zeichen, Zeichen rücken nach links** (Zeile verschiebt sich): fester Ort, aber was man
  gerade anklicken wollte, springt weg.
- **Eine Werkzeugleiste je Liste oben** für die gewählte Zeile: nie verdeckt, aber weite Wege und erst wählen,
  dann handeln.
- **Leiste unter der Zeile als Popover**: verdeckt die nächste Zeile.
- **Kleinere Leiste, nur „⋯“**: am 2026-12-03 verworfen, das Kontextmenü leistet dasselbe.

## 4. Offene Fragen an den Nutzer

1. Werkzeuge über dem Ende des Namens: in Ordnung?
2. Feste Plätze für die Zeichen in allen Listen (leere Plätze bleiben frei), auch wenn dadurch rechts etwas mehr
   Raum gebraucht wird?
3. Gleich alle Listen (auch die heute „im Fluss“), oder erst Dateibaum und Änderungen?

## 5. Umfang

Baustein in `RowTools.tsx`; Zeilen in `FilesPanel.tsx`, `ChangeRow.tsx`, `Way.tsx`, `PlanTile.tsx`, `DraftsZone.tsx`,
danach die übrigen Nutzer von `HoverTools`. Prüfen mit der Vorschau (`tools/shot.mjs`, Zustand „überfahren“) in
schmaler und breiter Spalte.

## 6. Aussehen der Leiste (2026-12-09)

Die Leiste ist eine schwebende Fläche wie ein Menü (Ton `overlay`, Rand, kleiner Schatten), damit sie als Ort zum
Handeln erkennbar ist. Drei Arten von Werkzeugen haben eine eigene Farbe, schon in Ruhe: was an eine KI geht (`ai`,
z. B. „Referenz kopieren“, „Zweite Meinung“), „Im Baum zeigen“ (`find`, im Ton `moved`) und was zerstört oder
beendet (`danger`, rot; Papierkorb, Beenden). Zerstörendes steht immer zuletzt, hinter einem `ToolGap`
(`FileTools` hat dafür `last`).

Einheitlich (2026-12-09): „Referenz kopieren“ ist überall `ReferenceTool` (Anführungszeichen in KI-Farbe, Haken nach
dem Kopieren), Anheften überall `PinTool` (angeheftet: Akzent, bietet Lösen an), das Zeichen für Angeheftetes überall
`PinMark` rechts in der Zeile. Reihenfolge: eigene Werkzeuge der Liste | Ansehen, Bearbeiten, Im Baum zeigen |
Anheften | Referenz | Zerstörendes. „Auf diesen Stand …“ zählt als zerstörend. Jede Datei- und Ordnerzeile hat
„Referenz kopieren“ (Dateibaum, Änderungen, Entwürfe), Dateien und Ordner im Baum auch Anheften.

Überdeckt wird nur, wo der Platz knapp ist (Dateibaum, Änderungen). In den Dateien der Entwürfe und den Aufgaben
des Plans stehen die Werkzeuge links neben Größe bzw. Chip (`SignsWithTools`, Liste mit `AlignedSigns as="ul"`).

Seit 2026-12-13 gilt das auch für die Anfragen in der Aktivität, „Schau dir das an“, die gestarteten Prompts unter
„Früher“ und die Sessions in der Projektverwaltung: ihr Zustand (Zeit, „angesehen“, „fragt“) bleibt beim Überfahren
stehen. Die Leiste der Session-Karte steht so hoch auf der Oberkante, dass der Zustand darunter sichtbar bleibt. Ein
`ToolGap` am Rand der Leiste und eine Leiste ohne Werkzeuge verschwinden von selbst. Im Fluss bleiben „Als Nächstes“
(Werkzeuge gleich hinter der Aufgabe), die Köpfe der Stationen und der Entwürfe und „Bereit zum Start“: dort steht
links davon nichts, was wandert oder verdeckt wird.
