# Praxistest „CodeDeck entschlacken“, Testlauf 4 (E7: Zweite Meinung)

Geprüft wird in der echten App (`/shared/cargo-target/debug/codedeck`) mit echten Sessions, in einem Testprojekt mit
einer Claude- und einer Codex-Konfiguration (beide unter Einstellungen → Coding-Agents verbunden). Jeden Punkt
abhaken (`[x]`); wenn etwas nicht stimmt, unter **Befund** aufschreiben, was passiert ist, mit Uhrzeit, dazu `⋯` →
**Diagnose kopieren**.

Vorbereitung: eine Claude-Session ändert zwei, drei Dateien und beendet ihre Runde (nicht committen).


## 1. Dialog „Zweite Meinung“

- [ ] An der Karte der fertigen Session, im Kopf des Repositorys (Änderungen) und im Kontextmenü einer Datei bzw.
      eines Ordners heißt der Eintrag „Zweite Meinung“
- [ ] Der Dialog zeigt: Was (Runde / nicht committet / nicht gepusht, wenn es mehr als eins gibt), Wer (Konten als
      Chips, ein anderes Werkzeug ist vorgewählt, nicht verbundene sind ausgegraut), Worauf achten (optional,
      Enter startet), Als: Bericht oder Gespräch
- [ ] Ein Werkzeug ohne Bericht-Form bietet nur „Gespräch“
- [ ] Beim zweiten Öffnen sind Konto und Art vom letzten Mal vorgewählt

Befund:


## 2. Bericht im Hintergrund (Codex prüft Claude)

- [ ] „Anfragen“ als Bericht: es öffnet sich kein Fenster; in der Sitzungsspalte erscheint eine Prüfer-Session
- [ ] „Mitlesen“ an ihrer Karte zeigt das tmux-Terminal; Codex schreibt seinen Fortschritt mit
- [ ] Am Ende schließt sich das Terminal; die Karte bleibt oben (nicht unter „Früher“), wartet als fertig und zeigt
      „n Befunde (k muss)“
- [ ] In `.scratch/handovers/` liegt der Auftrag; er nennt die Änderungen und zitiert die Prompts der Session
- [ ] Dasselbe mit Claude als Prüfer: Ausgabe erst am Ende, sonst gleich
- [ ] Der Prüfer hat nichts im Projekt geändert (`git status` wie vorher)

Befund:


## 3. Befunde an den Dateien

- [ ] In Änderungen steht an jeder genannten Datei ein Zeichen mit der Zahl der Befunde, rot bei „muss“; der Tooltip
      listet sie, ein Klick öffnet die Datei an der ersten Stelle
- [ ] Im Steckbrief der Datei (Dateiliste, Datei wählen) eine Zeile „Zweite Meinung“ mit den Befunden; ein Klick
      öffnet die Stelle
- [ ] Nach zwei Tagen oder wenn das Ergebnis verworfen ist, verschwinden die Zeichen

Befund:


## 4. „Befunde an …“

- [ ] Klick auf „n Befunde“ an der Prüfer-Karte: Dialog „Befunde von …“ mit Urteil, Befunden nach Gewicht, je ein Haken
- [ ] Die Anweisung folgt den Haken und lässt sich ändern; „Pfad zum ganzen Bericht anhängen“ fügt den Pfad an
- [ ] „Kopieren und <Session> öffnen“ legt die Anweisung in die Zwischenablage und öffnet die Session; nach dem Einfügen zeigt
      die Karte, dass sie die Befunde abarbeitet
- [ ] „Bericht speichern“ legt `…-result.md` neben den Auftrag; „Verwerfen“ nimmt die Befunde von den Dateien

Befund: Checkbox „Den ganzen Bericht nur als Hintergrund mitnennen“ unverständlich; Abschnitte „Befunde“ und
„Anweisung an …“ zu schwach; Knopf „Befunde an …“ verspricht eine direkte Übergabe, ohne Tooltip. Behoben
2026-12-04: Schritte 1 und 2 als Überschriften, Checkbox unter der Anweisung („Pfad zum ganzen Bericht anhängen, zum
Nachschlagen …“), Knopf „Kopieren und … öffnen“ mit Tooltip.


## 5. Gespräch und erneute Prüfung

- [ ] Dieselbe Prüfung als „Gespräch“: der Prüfer startet in einem eigenen Terminal, nur lesend; man kann nachfragen
- [ ] Hat die Claude-Session nach der Prüfung weitergearbeitet, bietet der Dialog „dieselbe wie zuvor“; der Auftrag
      geht zum Einfügen an den laufenden Prüfer

Befund:


## 6. „Weitergeben an …“

- [ ] Kontextmenü einer Datei (nicht eines Ordners) → „Weitergeben an …“: Dialog mit Konten und „was damit tun“
- [ ] „Starten“ öffnet eine neue Session, deren erster Prompt die Datei nennt; sie darf schreiben

Befund: Nebenfund: an der Session-Karte ließen „Runde“ und „Noch einmal prüfen“ dem Hover-Menü keinen Platz, es lief
rechts aus dem Fenster. Behoben 2026-12-04: das Menü sitzt beim Überfahren als kleine Leiste auf der oberen Kante der Karte (über dem
Zeilenende verdeckte es die Knöpfe links).
