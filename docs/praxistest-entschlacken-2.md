# Praxistest „CodeDeck entschlacken“, Testlauf 2 (E4)

Geprüft wird in der echten App (`/shared/cargo-target/debug/codedeck`) mit echten Sessions im Terminal, in einem
Testprojekt mit zwei Sessions und einem Remote (ein lokales `git init --bare` als `origin` genügt). Für den Punkt
„zwei Repositories“ ein zweites Repository in einem Unterordner. Jeden Punkt abhaken (`[x]`); wenn etwas nicht stimmt,
unter **Befund** aufschreiben, was passiert ist, mit Uhrzeit, dazu `⋯` → **Diagnose kopieren**.

Commit, Push und Zurücksetzen verändern das Repository: nur im Testprojekt prüfen.

## 1. Der Weg

- [ ] Rechts am Deck ist keine Trail-Spalte mehr; Änderungen zeigt drei Stationen, verbunden durch eine Linie links:
      Nicht committet, Committet, nicht gepusht (nur wenn es etwas zu pushen gibt), der Remote
- [ ] Unter „Nicht committet“ steht je Session eine Zeile mit ihren Dateien seit dem Commit; eine Datei, die beide
      Sessions geändert haben, steht bei beiden; Dateien ohne Session stehen unter „ohne Session“
- [ ] Jede Datei: rechts der Kreis, davor ±, links davon ⚑ und `@ai n`, wenn vorhanden. Beim Überfahren erscheinen
      die Werkzeuge immer an derselben Stelle über ± und Zeichen; der Kreis bleibt
- [ ] Mit Dirq: Doppelklick öffnet nur diese Datei in Dirq und setzt den Kreis auf angesehen. Ohne Dirq (oder
      deinstalliert): Klick klappt den Diff auf
- [ ] Session überfahren: „Bericht in Marq“ zeigt Fragen und Schlussworte ihrer Runden seit dem Commit; „Ihre Dateien
      in Dirq“ öffnet genau ihre Dateien; „Referenz kopieren“ nennt Session und Dateien
- [ ] Chip ⚑ an der Session: zeigt die offenen Hinweise aus „Schau dir das an“; ein Klick klappt die Liste auf
      (Ansehen, Nachfragen, Passt so, „Was wird geprüft?“); erledigte zählen nicht mehr

Befund:

## 2. Commit und Push

- [ ] „Commit …“ im Kopf von „Nicht committet“ klappt die Zeile für die Nachricht auf; darunter stehen die Befehle
      (`git add -A`, `git commit -m …`); Esc schließt
- [ ] Vorher eine Datei von Hand vormerken (`git add <datei>`): die Commit-Zeile sagt in Klartext, dass sie schon im
      Index liegt und der Commit trotzdem alle nimmt. Nach dem Commit ist nichts mehr offen
- [ ] Der neue Commit steht unter „Committet, nicht gepusht“; „Push“ im Kopf schickt ihn, die Station verschwindet,
      der Remote sagt „aktuell“
- [ ] Ein neuer Branch ohne Upstream: die Station heißt „Noch nicht veröffentlicht“, der Knopf „Veröffentlichen“
- [ ] Commit anklicken: er klappt im Weg auf (Nachricht, Dateien, Dirq); „Nachricht ändern“ beim Überfahren eines
      ungepushten Commits ändert sie
- [ ] Remote überfahren: Fetch läuft und zeigt seine Ausgabe; Pull ist nur aktiv, wenn dort etwas neu ist und von dir
      nichts ungepusht

Befund:

## 3. Frühere Stände, Vergleich, Zurückgehen

- [ ] „Frühere Stände: Commits und n Snapshots“ unter dem Remote klappt auf: Commits und Snapshots nach Tagen, drei
      und mehr Snapshots hintereinander als Stapel, ein Klick öffnet den Stapel
- [ ] Mit Snapshots beider Sessions: „Snapshots von“ filtert auf eine Session
- [ ] Einen Snapshot anklicken: er klappt auf und zeigt, was sich seitdem geändert hat; „Auf diesen Stand …“ fragt und
      setzt die Dateien zurück; der Stand davor ist als neuer Snapshot da
- [ ] Strg+Klick auf zwei Punkte (oder „Vergleichen“ beim Überfahren): der Vergleich steht oben über dem Weg, ✕
      schließt ihn
- [ ] An der Session-Karte „Runde“: eine beendete Runde öffnet sich als Vergleich ihrer zwei Snapshots, eine laufende
      hebt die Session in Änderungen hervor
- [ ] **Prüfung der Etappe:** mit zwei Repositories hat jedes seinen eigenen Weg unter seinem Namen; eines ohne
      Änderungen steht in der Zeile „Ohne Änderungen“

Befund:

- 2026-12-03, Nutzer: nicht alle Punkte geprüft; was sichtbar war, passt. Nachgereicht: Änderungen eines Commits in Dirq (Werkzeug beim Überfahren, Doppelklick auf den Hash).
