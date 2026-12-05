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

- 2026-12-05: in Ordnung.


## 2. Sessions

- Starten, „Starting…“, Karten (fragt, fertig, arbeitet), „Früher“, Fortsetzen
- „Bereit zum Start“ (vorbereitete Prompts), Verbrauch in der Fußleiste
- Nach einem Commit: Fängt man von selbst eine neue Session an, oder fehlt ein Anstoß?

Befund:

- 2026-12-05: Wer arbeitet und wer fragt, ist noch etwas undeutlich. Prüfer fertig, Befunde an den Coder gegeben:
  der fertige Prüfer ist hervorgehoben (erhabene Karte, weil die Runde noch nicht angesehen ist), der arbeitende
  Coder hat nur den schwach pulsierenden Punkt. → F1


## 3. Dateien

- Baum, Angeheftet, Filter hinter dem Trichter, Suche, Steckbrief
- Zeichen an der Datei: Sessions, Kreis für angesehen, `@ai n`, ⚑

Befund:

- 2026-12-05: In „Angeheftet“ gehört die Nadel ganz nach rechts. Regel: Was in einer Liste immer da ist, steht
  weiter rechts als das, was nur manchmal erscheint; das hält das Bild ruhig. → F2 (umgesetzt)
- 2026-12-05: F2 im Dateibrowser sollte umbenennen. → F3 (umgesetzt)
- 2026-12-05: Im Baum verdecken die Werkzeuge beim Überfahren die Nadel; Lösen geht so nicht. Anklickbare Zeichen
  müssen sichtbar und klickbar bleiben. → F4


## 4. Änderungen (der Weg)

- Nicht committet je Session, Commit, Push, Frühere Stände, Vergleich, Zurückgehen
- Diff mit Zeilenkommentar, Dirq, „Schau dir das an“

Befund:

- 2026-12-05: Die Zeile oben meinte drei getrennte Dinge (Diff mit Zeilenkommentar, Dirq, Chip ⚑). In Dirq sieht
  eine Datei mit ⚑ tatsächlich aus wie jede andere: Dirq kennt die Funde nicht. Erklärt, kein Fehler; Dirq
  bräuchte dafür eine Erweiterung (wie I6). → F8 (Idee?)
- 2026-12-05: Ein Kreis „alle angesehen“ neben der Anzahl der Dateien: wer alles auf einmal (in Dirq) angesehen hat,
  hakt alle ab. → F5
- 2026-12-05: Auch hier verdecken die Werkzeuge wichtige Zeichen (⚑) und deren Tooltips. Gebraucht wird ein
  allgemeiner Ansatz: fester Ort und nichts Wichtiges verdeckt. → F4, Konzept `docs/ZEILENWERKZEUGE.md`


## 5. Werkbank

- Plan (Etappe, als Nächstes, Ziehen), „Als Nächstes“ unter den Reitern
- Entwürfe, Anheften, ins Projekt verschieben, Fußzeile (Übergaben, lose Dateien, Aufräumen)

Befund:

- 2026-12-05: Plan und „Als Nächstes“ grundsätzlich gut. In einem Projekt nur mit `TODO.md` (alte Form, ohne
  Kennungen, keine `ROADMAP.md`) zeigt die Werkbank den Plan, „Als Nächstes“ aber fehlt: die Zeile braucht eine
  Etappe aus der Roadmap (`NextLine.tsx`). → F6
- 2026-12-05: In tsobss-fms-prepare hat Claude `.scratch/prompts/unabhaengige-bewertung-nachrichtenempfang.md`
  angelegt (rund 25 KB). Sie erscheint nicht unter den Entwürfen und war so schwer zu finden. Nachjustieren?
  Umgesetzt (2026-12-05): Hinweis in der Werkbank zwischen Plan und Entwürfen („n Prompts bereit zum Start“ mit
  Namen; Klick klappt „Bereit zum Start“ auf und lässt es aufleuchten); „Ansehen“ beim Überfahren der Karte.
  Geprüft (2026-12-05): gut gelöst.


## 6. Kommentare und Referenzen

- `@ai` aus Diff, Dirq und „Nachfragen“ in der Datei; Zählung offen/alle; „Referenz kopieren“ und „Referenz mit
  Kommentaren“ im Chat einfügen

Befund:


## 7. Zweite Meinung und Ablösen

- Bericht im Hintergrund, Gespräch, Befunde an den Dateien, Weitergeben
- „Ablösen“ bei knappem Konto

Befund:

- 2026-12-05: Sonst in Ordnung. „Ablösen“ war nicht testbar (kein Konto knapp); bleibt offen.
- 2026-12-05: „Bericht im Hintergrund“ war unklar. Gemeint ist im Dialog „Als: Bericht“ (statt Gespräch): der
  Prüfer läuft ohne Fenster, an der Karte „Mitlesen“, das Ergebnis kommt als Bericht. Nicht entfernt; das Wort im
  Bogen war schlecht gewählt.


## 8. Aktivität, Glocke, Meldungen

- Rückblick, Zeitleiste, Glocke (Ereignisse, Tipps)
- Desktop-Meldungen, Markierung im Icon, Nicht stören

Befund:

- 2026-12-05: sieht gut aus.


## 9. Tempo

- Wo wartet man spürbar (Projektwechsel, Reiterwechsel, große Diffs)? Zeiten stehen in der Diagnose.

Befund:

- 2026-12-05: spürbar schneller.


## 10. Ort der Sitzung (T2, zum Abhaken)

Wo eine Session läuft und wie man hineinkommt. Je Punkt `[x]`; was nicht stimmt, unter **Befund**.

- [ ] `tmux new -s cd-test -c <projekt>`, darin `claude --remote-control "CD Test"`, einen Prompt schicken: Die Karte
      zeigt das Kästchen „tmux“ und das blaue Funk-Zeichen (erreichbar von überall)
- [ ] Tooltip auf „tmux“ nennt `tmux attach -t cd-test`; das Funk-Zeichen ist nur ein Zeichen (seit 2026-12-05 ohne Klick)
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

- 2026-12-05: Bis auf das Funk-Zeichen alles gut. Klick darauf öffnet im Browser die Anmeldung von Claude Code
  statt der Session; warum nicht dasselbe wie ein Klick auf das Zeichen der Session? Erklärung: Das Funk-Zeichen
  öffnet die Adresse der Fernsteuerung (claude.ai/code/…), über die man dieselbe Session von einem anderen Gerät
  oder im Browser bedient; ohne Anmeldung im Browser landet man auf der Anmeldung. Das Zeichen der Session öffnet
  den Weg auf diesem Rechner (Terminal, Desktop). → F7


## Liste der Feinarbeiten (T47)

Vorschläge aus den Befunden oben, vom Nutzer freizugeben.

- F1 Arbeitende Session deutlicher: Rand in der KI-Farbe links an der Karte, der Chip „arbeitet“ atmet kräftiger;
  der fertige, ungesehene Prüfer bleibt erhaben. Freigegeben und umgesetzt 2026-12-05.
- F2 Nadel in „Angeheftet“ ganz rechts, die Werkzeuge lassen sie frei. Umgesetzt 2026-12-05.
- F3 F2 benennt die gewählte Datei im Baum um (auch im Kontextmenü genannt). Umgesetzt 2026-12-05.
- F4 Werkzeuge einer Zeile an festem Ort, ohne etwas zu verdecken: Konzept `docs/ZEILENWERKZEUGE.md`. Freigegeben
  2026-12-05 für alle Listen. Umgesetzt 2026-12-05 in Dateibaum, „Angeheftet“ und Änderungen (Dateien, Gruppen,
  Commits, Snapshots, Vergleich); offen: Plan, Entwürfe, Session-Karte.
- F5 Kreis „alle angesehen“ je Session-Gruppe rechts neben der Anzahl der Dateien, über den Kreisen der Dateien, mit
  zweitem Ring (gestrichelt, wenn ein Teil angesehen ist); der Chip ⚑ steht links von der Anzahl (Nutzer,
  2026-12-05). Umgesetzt 2026-12-05.
- F6 Ohne Roadmap zeigt die Zeile die erste begonnene, sonst die erste offene Aufgabe aus `TODO.md`, aber nicht als
  „Als Nächstes“: leiser, als „Gemerkt“ mit „eine von n offenen Aufgaben, ohne Reihenfolge“, denn die Roadmap ist
  eine Reihenfolge, die TODO nur ein Vorrat (Nutzer, 2026-12-05). Umgesetzt 2026-12-05.
- F7 Funk-Zeichen nur als Anzeige „Fernsteuerung an“, ohne Klick (Nutzer, 2026-12-05). Umgesetzt 2026-12-05.
- F8 ⚑ in Dirq zeigen: als Idee I10 in der TODO.

Abgeschlossen 2026-12-05 (Nutzer: zufrieden, Kleinigkeiten nicht zu Ende getestet). Reste: T60, T61 (F4), T62
(„Ablösen“, Abschnitt 10).
