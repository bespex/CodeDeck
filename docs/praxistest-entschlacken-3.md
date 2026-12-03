# Praxistest „CodeDeck entschlacken“, Testlauf 3 (E5, E6, E8 und Feinschliff vom 2026-12-03)

Geprüft wird in der echten App (`/shared/cargo-target/debug/codedeck`) mit echten Sessions im Terminal, in einem
Testprojekt mit zwei Sessions (gern zwei Konten, z. B. Claude und Codex) und einer `ROADMAP.md`/`TODO.md` im neuen
Format. Jeden Punkt abhaken (`[x]`); wenn etwas nicht stimmt, unter **Befund** aufschreiben, was passiert ist, mit
Uhrzeit, dazu `⋯` → **Diagnose kopieren**.

Kommentare schreiben in Dateien, der Ablauf der Entwürfe verschiebt in den Papierkorb: nur im Testprojekt prüfen.

## 1. Aufbau, Leisten, Farben

- [ ] Von links: Projektleiste, Sitzungen, Dateien, Deck. Zwischen allen Spalten eine haarfeine Linie, auch zwischen
      Dateien und Deck
- [ ] Alle Köpfe oben sind gleich hoch; darunter je eine Werkzeugleiste gleicher Höhe (App-Menü, „Neue Session“,
      Dateien, „Als Nächstes“); unten je eine Fußleiste gleicher Höhe (Schnelleinstellungen, Verbrauch, Suche)
- [ ] Knöpfe, gerahmte Gruppen und Suchfeld sind gleich hoch; gerahmt sind nur Gruppen (Neue Session ▾, Git,
      Referenz | Plan, Starten ▾)
- [ ] Die Dateiliste lässt sich nicht mehr zuklappen; Strg+B tut nichts mehr
- [ ] Einstellungen → Darstellung, Farbstil „getönt“ oder „farbig“: Sitzungen getönt, Dateiliste schlicht,
      Projektleiste und Fußleisten im Ton des Rahmens; in einem hellen und einem dunklen Thema ansehen

Befund:

## 2. Projektleiste und Startseite (E8)

- [ ] Links die angehefteten Projekte mit Zeichen und kurzem Namen; beim ersten Start die letzten drei
- [ ] Ein nicht angeheftetes Projekt, das fragt oder fertig ist, steht vorübergehend unter dem Strich, ebenso das
      gezeigte
- [ ] Rechtsklick auf eine freie Stelle der Leiste oder auf die Fußleiste: alle Projekte gruppiert, Suche mit
      Pfeiltasten, Nadel vor der Zahl der Sessions; Esc schließt
- [ ] Das Logo klappt die ganze Projektliste über das Fenster aus (auch Strg+Umschalt+L); Esc schließt
- [ ] Alle Projektfenster schließen: die Startseite ist schmal und sieht aus wie diese Liste, mit „Projekt öffnen …“

Befund:

## 3. Dateiliste

- [ ] Werkzeugleiste: links Neue Datei/Neuer Ordner, Mitte Git (Branch mit Zahlen ▾ öffnet die Git-Aktionen,
      Strg+G; daneben „Protokoll“), rechts alles auf-/zuklappen
- [ ] „Protokoll“ (oder Strg+Umschalt+G) klappt das Git-Protokoll über die ganze Breite von oben herab; Esc schließt
- [ ] Fußleiste: Schnelleinstellungen der Liste (öffnen nach oben, ohne Weg zu den Einstellungen), Suche mit Filter
      (öffnet nach oben, gewählte Filter als Chips darüber), Dateimanager und Terminal für den Hauptordner
- [ ] Projekt ohne Git: in der Mitte der Werkzeugleiste „Repository anlegen“

Befund:

## 4. Werkbank (E5)

- [ ] Reiterfolge: Änderungen (beim Öffnen), Werkbank, Aktivität
- [ ] Oben der Plan: aktuelle Etappe mit ihren Aufgaben als Zeilen; Ziehen ordnet sie in der `ROADMAP.md` um,
      „Als Nächstes“ setzt eine Aufgabe nach vorn; TODO und Ideen aufklappbar
- [ ] „Als Nächstes“ unter den Reitern: Etappe mit Segmenten (erledigt grün, nächste in der Akzentfarbe) und n/m,
      Aufgabe hervorgehoben; „Referenz“ kopiert, „Plan“ springt in die Werkbank
- [ ] Eine Session legt einen Ordner mit `index.html` unter `.scratch/` an: er steht als ein Entwurf mit Titel aus
      dem Inhalt, die Einstiege öffnen im Betrachter
- [ ] Entwurf anheften: steht oben; „Ins Projekt verschieben …“ schlägt einen Ordner vor und verschiebt ihn
- [ ] Fußzeile: lose Dateien mit „Aufräumen…“ (Kann weg / Erst ansehen / Bleibt), Dateien außerhalb des Projekts
- [ ] Alte Marken „Behalten“ und „Wichtig“ aus der Zeit vor E5 sind übernommen (angeheftet)

Befund:

## 5. Kommentare (E6)

- [ ] Im Diff einer Änderung (ohne Dirq) einen Zeilenkommentar schreiben: er steht als `@ai`-Kommentar in der
      Kommentarform der Sprache in der Datei (Rust `//`, Markdown `<!-- -->` an Marqs Stelle)
- [ ] Denselben Kommentar zurückziehen: er ist wieder aus der Datei
- [ ] In Dirq einen Kommentar schreiben: er landet ebenso in der Datei
- [ ] „Nachfragen“ an einem ⚑-Hinweis schreibt einen Kommentar
- [ ] Die Session erledigt einen Kommentar (löscht ihn oder schreibt `@ai#erledigt`): Datei und Ordner zeigen
      `@ai offen/alle`, die Session „@ai n erledigt“
- [ ] „Referenz mit Kommentaren“ an Datei und Ordner nennt die offenen Kommentare

Befund:

## 6. Sitzungsspalte

- [ ] Die Fußleiste zeigt den Verbrauch je Konto kurz (Farbe, Name, vollstes Limit in der Farbe seines Stands); der
      Tooltip nennt jedes Limit; ein Klick öffnet Aktivität
- [ ] „Bereit zum Start“: jeder vorbereitete Prompt ist eine gestrichelte Karte mit Name, Anfang des Textes und
      wer ihn schrieb
- [ ] Eine Session soll einen Folgeauftrag „für später“ schreiben: er erscheint als Karte mit ihrem Schild und „neu“
- [ ] „Starten“ startet eine neue Session mit dem Prompt; ▾ öffnet das Startfeld mit dem Text (nach oben)
- [ ] Eine Karte auf eine laufende Session ziehen: die Session leuchtet beim Darüberziehen, der Text ist in der
      Zwischenablage, ihr Terminal geht auf, die Karte sagt, wo man einfügt
- [ ] Gestartete und gegebene Prompts stehen unter „Früher“ („gestartet als …“); „Wieder bereit zum Start“ holt sie
      zurück
- [ ] Fragt eine Session, klappen die Karten zu einer Zeile zusammen; ein Klick zeigt sie

Befund:
