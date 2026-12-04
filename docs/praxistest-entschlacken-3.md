# Praxistest „CodeDeck entschlacken“, Testlauf 3 (E5, E6, E8, E10 und Feinschliff vom 2026-12-03)

Geprüft wird in der echten App (`/shared/cargo-target/debug/codedeck`) mit echten Sessions im Terminal, in einem
Testprojekt mit zwei Sessions (gern zwei Konten, z. B. Claude und Codex) und einer `ROADMAP.md`/`TODO.md` im neuen
Format. Jeden Punkt abhaken (`[x]`); wenn etwas nicht stimmt, unter **Befund** aufschreiben, was passiert ist, mit
Uhrzeit, dazu `⋯` → **Diagnose kopieren**.

Kommentare schreiben in Dateien, der Ablauf der Entwürfe verschiebt in den Papierkorb: nur im Testprojekt prüfen.


## 1. Aufbau, Leisten, Farben

- [x] Von links: Projektleiste, Sitzungen, Dateien, Deck. Zwischen allen Spalten eine haarfeine Linie, auch zwischen
      Dateien und Deck
- [x] Alle Köpfe oben sind gleich hoch; darunter je eine Werkzeugleiste gleicher Höhe (App-Menü, „Neue Session“,
      Dateien, „Als Nächstes“); unten je eine Fußleiste gleicher Höhe (Schnelleinstellungen, Verbrauch, Suche)
- [x] Knöpfe, gerahmte Gruppen und Suchfeld sind gleich hoch; gerahmt sind nur Gruppen (Neue Session ▾, Git,
      Referenz | Plan, Starten ▾)
- [x] Die Dateiliste lässt sich nicht mehr zuklappen; Strg+B tut nichts mehr
- [x] Einstellungen → Darstellung, Farbstil „getönt“ oder „farbig“: Sitzungen getönt, Dateiliste schlicht,
      Projektleiste und Fußleisten im Ton des Rahmens; in einem hellen und einem dunklen Thema ansehen

Befund:


## 2. Projektleiste und Startseite (E8)

- [x] Links die angehefteten Projekte mit Zeichen und kurzem Namen; beim ersten Start die letzten drei
- [x] Ein nicht angeheftetes Projekt, das fragt oder fertig ist, steht vorübergehend unter dem Strich, ebenso das
      gezeigte
- [x] Rechtsklick auf eine freie Stelle der Leiste oder auf die Fußleiste: alle Projekte gruppiert, Suche mit
      Pfeiltasten, Nadel vor der Zahl der Sessions; Esc schließt
- [x] Die Buchstaben-Marken in einer Gruppe nehmen den Namen ohne Vorsilbe der Gruppe („tsobss-fms“ → F), in
      Leiste, Projektliste, Kopfleiste und Fenster-Icon gleich
- [x] Arbeitet eine Session in einem Projekt unterhalb eines anderen (CodeDeck unter bespex), zeigt nur das Projekt
      „arbeitet“, in dem sie läuft


## 2b. Projekte verwalten (E10)

- [x] Logo, Strg+Umschalt+L und „Projekte verwalten…“ öffnen den Dialog mit Gruppenkarten; Esc schließt (erst Suche,
      dann Auswahl, dann den Dialog)
- [x] Alle Projektfenster schließen: die Startseite zeigt dasselbe als Fenster, mittig auf dem Bildschirm
- [x] Die Karten verteilen sich gleichmäßig auf die Spalten, alle beginnen oben auf einer Höhe; die Farbe einer
      Gruppe ist die häufigste ihrer Projekte
- [x] Rechts steht immer eine Spalte: ohne Auswahl der Überblick (Zahlen, Wartet auf dich, KI-Sessions, Pläne),
      ein Klick auf ein Projekt zeigt seine Details, das × führt zurück
- [x] Doppelklick öffnet ein Projekt; Strg+Klick/Umschalt+Klick wählt mehrere (Leiste unten: anheften, Marke,
      von der Liste nehmen)
- [x] Ein Projekt anheften und wieder lösen; es erscheint und verschwindet links in der Leiste
- [x] Eine Gruppe zuklappen; nach einem Neustart bleibt sie zu
- [x] Ein Projekt in seiner Gruppe ziehen; die Reihenfolge bleibt
- [x] „Nach Namen sortieren“ fragt erst nach; Abbrechen und Esc ändern nichts (und schließen nicht den Dialog)
- [x] Lange Listen zeigen ihren Scrollbalken, auch ohne die Maus darauf

Befund: alles in Ordnung. Frage, warum Strg+Umschalt+L: jetzt Strg+Umschalt+P (2026-12-04). Wunsch: Menü der Startseite als Hamburger neben das Logo (2026-12-04 umgesetzt).


## 3. Dateiliste

- [x] Werkzeugleiste: links Neue Datei/Neuer Ordner, Mitte Git (Branch mit Zahlen ▾ öffnet die Git-Aktionen,
      Strg+G; daneben „Protokoll“), rechts alles auf-/zuklappen
- [x] „Protokoll“ (oder Strg+Umschalt+G) klappt das Git-Protokoll über die ganze Breite von oben herab; Esc schließt
- [x] Fußleiste: Schnelleinstellungen der Liste (öffnen nach oben, ohne Weg zu den Einstellungen), Suche mit Filter
      (öffnet nach oben, gewählte Filter als Chips darüber), Dateimanager und Terminal für den Hauptordner
- [x] Projekt ohne Git: in der Mitte der Werkzeugleiste „Repository anlegen“

Befund:


## 4. Werkbank (E5)

- [x] Reiterfolge: Änderungen (beim Öffnen), Werkbank, Aktivität
- [x] Oben der Plan: aktuelle Etappe mit ihren Aufgaben als Zeilen; Ziehen ordnet sie in der `ROADMAP.md` um,
      „Als Nächstes“ setzt eine Aufgabe nach vorn; TODO und Ideen aufklappbar
- [x] „Als Nächstes“ unter den Reitern: Etappe mit Segmenten (erledigt grün, nächste in der Akzentfarbe) und n/m,
      Aufgabe hervorgehoben; „Referenz“ kopiert, „Plan“ springt in die Werkbank
- [x] Eine Session legt einen Ordner mit `index.html` unter `.scratch/` an: er steht als ein Entwurf mit Titel aus
      dem Inhalt, die Einstiege öffnen im Betrachter
- [x] Entwurf anheften: steht oben; „Ins Projekt verschieben …“ schlägt einen Ordner vor und verschiebt ihn
- [x] Fußzeile: lose Dateien mit „Aufräumen…“ (Kann weg / Erst ansehen / Bleibt), Dateien außerhalb des Projekts
- [x] Alte Marken „Behalten“ und „Wichtig“ aus der Zeit vor E5 sind übernommen (angeheftet)

Befund: alles in Ordnung. Wunsch: einen Entwurf nur an seiner Vorschau ziehen, der Tooltip nennt es; die ganze Karte nicht (2026-12-04 umgesetzt).

## 5. Kommentare (E6)

- [x] Im Diff einer Änderung (ohne Dirq) einen Zeilenkommentar schreiben: er steht als `@ai`-Kommentar in der
      Kommentarform der Sprache in der Datei (Rust `//`, Markdown `<!-- -->` an Marqs Stelle)
- [x] Denselben Kommentar zurückziehen: er ist wieder aus der Datei
- [x] In Dirq einen Kommentar schreiben: er landet ebenso in der Datei
- [x] „Nachfragen“ an einem ⚑-Hinweis schreibt einen Kommentar
- [x] Die Session erledigt einen Kommentar (löscht ihn oder schreibt `@ai#erledigt`): Datei und Ordner zeigen
      `@ai offen/alle`, die Session „@ai n erledigt“
- [x] „Referenz mit Kommentaren“ an Datei und Ordner nennt die offenen Kommentare


Befund: in Änderungen:
1. Der Diff der in der Dateiliste gewählten Datei war aufgeklappt, obwohl Dirq installiert ist: direkt nach dem Start war Dirq noch nicht erkannt (2026-12-04 behoben).
2. Tooltip einer Datei nennt in einer zweiten Zeile den Rechtsklick mit weiteren Aktionen (2026-12-04 umgesetzt).
3. Letzter Punkt im Kontextmenü nannte den Dateinamen und war abgeschnitten: heißt jetzt „Änderungen verwerfen“ (2026-12-04 umgesetzt).
4. Die Nachfrage „Setzt die Datei auf den Stand … zurück“ mit „Verwerfen“/„Behalten“ war unklar und ohne eigene Tooltips: steht jetzt als eigene Zeile unter der Datei, Knöpfe „Änderungen verwerfen“ und „Abbrechen“ mit Tooltips (2026-12-04 umgesetzt).


## 6. Sitzungsspalte

- [x] Die Fußleiste zeigt den Verbrauch je Konto kurz (Farbe, Name, vollstes Limit in der Farbe seines Stands); der
      Tooltip nennt jedes Limit; ein Klick öffnet Aktivität
- [x] „Bereit zum Start“: jeder vorbereitete Prompt ist eine gestrichelte Karte mit Name, Anfang des Textes und
      wer ihn schrieb
- [x] Eine Session soll einen Folgeauftrag „für später“ schreiben: er erscheint als Karte mit ihrem Schild und „neu“
- [x] „Starten“ startet eine neue Session mit dem Prompt; ▾ öffnet das Startfeld mit dem Text (nach oben)
- [x] Eine Karte auf eine laufende Session ziehen: die Session leuchtet beim Darüberziehen, der Text ist in der
      Zwischenablage, ihr Terminal geht auf, die Karte sagt, wo man einfügt
- [x] Gestartete und gegebene Prompts stehen unter „Früher“ („gestartet als …“); „Wieder bereit zum Start“ holt sie
      zurück
- [x] Fragt eine Session, klappen die Karten zu einer Zeile zusammen; ein Klick zeigt sie

Befund:


## 7. Reaktionszeit

- [x] Klicks und Neuzeichnen fühlen sich flinker an als vorher, auch während eine Session arbeitet
- [ ] Am Ende des Testlaufs `⋯` → **Diagnose kopieren** und die letzten drei Zeilen (Hänger, langsame Befehle,
      Ereignisse je Minute) hier einfügen

Befund: deutlich flinker. Die Messzeilen aus „Diagnose kopieren“ fehlen noch.
