# Praxistest „CodeDeck entschlacken“, Testlauf 1 (E1–E3)

Geprüft wird in der echten App (`/shared/cargo-target/debug/codedeck`) mit echten Sessions im Terminal, am besten in
einem Testprojekt mit zwei Sessions. Jeden Punkt abhaken (`[x]`); wenn etwas nicht stimmt, unter **Befund**
aufschreiben, was passiert ist, mit Uhrzeit, dazu `⋯` → **Diagnose kopieren**.

## 1. Weglassen (E1)

- [ ] Kein Reiter „Nächster Prompt“, keine Büroklammern, keine Paare, kein „Funktion planen lassen …“
- [ ] „Referenz kopieren“ an einer Datei (Menü, Steckbrief), an einer Session (Menü der Karte) und an einem Schritt
      des Plans: der kopierte Text lässt sich in den Chat einfügen und die Session versteht ihn
- [ ] Einstellungen → Coding-Agents zeigt wörtlich, was jede Session beim Start bekommt
- [ ] „Früher (n)“ ist eine zugeklappte Zeile und bleibt nach einem Neustart zu

Befund:

## 2. Leitdateien (E2)

- [ ] Die Werkbank zeigt die laufende Etappe aus `ROADMAP.md` mit ihren Aufgaben (Titel aus `TODO.md`)
- [ ] „Als Nächstes“ steht über jedem Reiter und nennt Etappe (n/m) › Aufgabe; die Kennung steht nur im Tooltip
      und in der kopierten Referenz

Befund:

## 3. Aufbau und Dateibrowser (E3)

- [ ] Spalten von links: Projekte, Sessions, Dateien, Deck; der Trail steht am rechten Rand. Die Dateiliste ist
      in einem Projekt ohne gespeicherte Breite offen; Strg+B klappt sie zur Leiste zwischen Sessions und Deck
- [ ] Eine Datei, die eine Session geändert hat, trägt im Baum das Zeichen der Session (bei zwei Sessions beide),
      den Buchstaben (M, N, …) und rechts einen Kreis; Klick auf den Kreis: angesehen; ändert die Session die Datei
      danach, ist er wieder leer
- [ ] Eine Datei mit `@ai`-Kommentar trägt `@ai n`; eine mit Hinweis aus „Schau dir das an“ trägt ⚑ (Grund im Tooltip)
- [ ] Beim Überfahren einer Zeile: Ansehen, Bearbeiten, (bei HTML) Browser, Dateimanager, Terminal, ⋯; Doppelklick
      öffnet zum Ansehen, Mittelklick zum Bearbeiten; der Kreis bleibt an seinem Platz
- [ ] Der Trichter in der Suche öffnet die Filter (Was, Von, Markiert, Auch); nur die gewählten stehen als Chips
      darunter; Esc und Klick daneben schließen das Fenster; „Von: <Session>“ zeigt genau deren Dateien
- [ ] Anheften (Menü oder Leertaste) für eine Datei und einen Ordner: beide stehen oben unter „Angeheftet“, ein Klick
      wählt sie im Baum (Ordner öffnen sich auf dem Weg), die Nadel löst sie. Ab sechs Einträgen „+ n weitere“
- [ ] Was vorher „Wichtig“ war, ist jetzt angeheftet
- [ ] `src`, `docs`, `Cargo.toml`, `package.json` und Ähnliches im Hauptordner stehen hell und halbfett
- [ ] Steckbrief ohne Auswahl (oder nach Esc im Baum): Überblick mit Geändert, Von, Angesehen, @ai, ⚑, Angeheftet
- [ ] **Prüfung der Etappe:** Steckbrief einer geänderten Datei sagt, wer sie wann geändert hat (Verlauf mit den
      Runden seit dem Commit und den letzten Commits); „Stand davor“ an einer Runde → „Zurücksetzen“ setzt die Datei
      auf den Stand vor dieser Runde, andere Dateien bleiben, im Trail steht ein Sicherungspunkt davor
- [ ] „Diff in Dirq“ im Steckbrief öffnet genau diese Datei in Dirq und setzt den Kreis auf angesehen
- [ ] Ein Bild wählen, Reiter „Vorschau“: das Bild erscheint; bei der nächsten Datei mit Vorschau bleibt der Reiter,
      bei einer ohne Vorschau steht der Steckbrief
- [ ] Bestand: Kontextmenü mit „Öffnen mit“, Umbenennen, Neu, Papierkorb, Ziehen in einen Ordner,
      Mehrfachauswahl (Strg/Umschalt), Pfeiltasten, Suche über das Projekt, Ausblenden, Git-Ignoriertes gedimmt

Befund:
