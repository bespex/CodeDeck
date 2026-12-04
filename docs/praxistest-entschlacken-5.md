# Praxistest „CodeDeck entschlacken“, Testlauf 5 (E9: im Alltag)

Kein Ablauf zum Abhaken, sondern ein Sammelbogen für ein paar Tage echte Arbeit mit dem Dev-Build
(`/shared/cargo-target/debug/codedeck`) in mehreren Projekten, mit Claude und Codex. Was auffällt, sofort unter dem
passenden Abschnitt notieren, mit Uhrzeit; bei Fehlern `⋯` → **Diagnose kopieren**. Danach gehen wir den Bogen
gemeinsam durch (T39) und machen daraus die Liste der Feinarbeiten (T47).

Zu jedem Bereich drei Fragen: **Was fehlt?** **Was ist zu viel?** **Was stört** (Begriff, Abstand, Farbe, Reaktion)?
Orange steht nur für „du bist dran“; wo es anders auftaucht, notieren.


## 1. Projektleiste und Projektverwaltung

- Angeheftete Projekte, meldende unter dem Strich, Wechsel mit Klick und Strg+Tab
- Projektverwaltung (Logo, Strg+Umschalt+P) und Startseite

Befund:


## 2. Sessions

- Starten, „Starting…“, Karten (fragt, fertig, arbeitet), „Früher“, Fortsetzen
- „Bereit zum Start“ (vorbereitete Prompts), Verbrauch in der Fußleiste
- Nach einem Commit: Fängt man von selbst eine neue Session an, oder fehlt ein Anstoß?

Befund:


## 3. Dateien

- Baum, Angeheftet, Filter hinter dem Trichter, Suche, Steckbrief
- Zeichen an der Datei: Sessions, Kreis für angesehen, `@ai n`, ⚑

Befund:


## 4. Änderungen (der Weg)

- Nicht committet je Session, Commit, Push, Frühere Stände, Vergleich, Zurückgehen
- Diff mit Zeilenkommentar, Dirq, „Schau dir das an“

Befund:


## 5. Werkbank

- Plan (Etappe, als Nächstes, Ziehen), „Als Nächstes“ unter den Reitern
- Entwürfe, Anheften, ins Projekt verschieben, Fußzeile (Übergaben, lose Dateien, Aufräumen)

Befund:


## 6. Kommentare und Referenzen

- `@ai` aus Diff, Dirq und „Nachfragen“ in der Datei; Zählung offen/alle; „Referenz kopieren“ und „Referenz mit
  Kommentaren“ im Chat einfügen

Befund:


## 7. Zweite Meinung und Ablösen

- Bericht im Hintergrund, Gespräch, Befunde an den Dateien, Weitergeben
- „Ablösen“ bei knappem Konto

Befund:


## 8. Aktivität, Glocke, Meldungen

- Rückblick, Zeitleiste, Glocke (Ereignisse, Tipps)
- Desktop-Meldungen, Markierung im Icon, Nicht stören

Befund:


## 9. Tempo

- Wo wartet man spürbar (Projektwechsel, Reiterwechsel, große Diffs)? Zeiten stehen in der Diagnose.

Befund:


## 10. Ort der Sitzung (T2, zum Abhaken)

Wo eine Session läuft und wie man hineinkommt. Je Punkt `[x]`; was nicht stimmt, unter **Befund**.

- [ ] `tmux new -s cd-test -c <projekt>`, darin `claude --remote-control "CD Test"`, einen Prompt schicken: Die Karte
      zeigt das Kästchen „tmux“ und das blaue Funk-Zeichen (erreichbar von überall)
- [ ] Tooltip auf „tmux“ nennt `tmux attach -t cd-test`; Klick auf das Funk-Zeichen öffnet die Session im Browser
- [ ] `/remote-control` in der Session ausschalten, dann ein Prompt: das Funk-Zeichen verschwindet, „tmux“ bleibt
- [ ] Session in einem normalen Terminal ohne tmux: weder „tmux“ noch Funk-Zeichen
- [ ] Klick auf das Zeichen der Session (tmux): das Terminal mit der Session kommt nach vorn bzw. öffnet sich mit
      `tmux attach`; Mittelklick öffnet immer das Terminal
- [ ] Klick auf das Zeichen einer Session ohne tmux: ihr Terminalfenster kommt nach vorn, oder die Karte sagt, warum
      das nicht geht
- [ ] Mit „Neue Session“ gestartet (läuft in tmux): „Antworten“ bei einer Frage führt in die Session; Neu starten und
      Beenden an der Karte, die Unterhaltung bleibt beim Neustart erhalten
- [ ] Desktop-App (wenn vorhanden): Session in der Desktop-App öffnen
- [ ] Spürbare Verzögerung beim Prompt durch den Hook? (erwartet: nein)

Befund:
