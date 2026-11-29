# ROADMAP: CodeDeck ersetzt das Start-Script und wird für andere benutzbar

<!-- Status: [ ] offen, [~] in Arbeit, [x] erledigt. Etappen in Reihenfolge der Umsetzung. -->

Ziel: Der Tag beginnt in CodeDeck (MVP 3), und andere können es ohne Vorwissen einrichten und nutzen (MVP 4); Maßstab sind die Grundsätze „Sehen“ und „Einfach bedienen“ aus `docs/KONZEPT.md`.
Stand: 2026-11-28

Einzelheiten je Schritt (Ziel, Dummy, Dateien, Abnahme) stehen in `docs/UMSETZUNG.md` unter derselben Nummer bzw. demselben Titel; Arbeitsweise in `CLAUDE.md`, Entscheidungen in `docs/ENTSCHEIDUNGEN.md`. „Praxistest offen“ heißt: gebaut, die Abnahme durch den Nutzer in der echten App steht aus.

## MVP 1: Der Leitstand im Projekt
Status: erledigt
Ergebnis: Ein Projekt mit von Hand gestarteten Sitzungen lässt sich im neuen Aufbau beobachten, prüfen und lenken (Schritte 1.1–1.7, Praxistests bestanden).

## MVP 2: Nichts bleibt unbemerkt
Status: erledigt
Ergebnis: Auch was außerhalb des Projekts entsteht und was über den Tag geschah, ist sichtbar (Schritte 2.1–2.5 mit Werkbank, Aufmerksamkeit, Kopf- und Seitenleiste, Fundstücken, Activity, Verbrauch, Größen; Praxistests bestanden).

## MVP 3: CodeDeck ersetzt das Start-Script
Status: in Arbeit
Ziel: Der Tag beginnt in CodeDeck; das eigene Start-Script wird nicht mehr gebraucht.
Voraussetzung: MVP 2. Reihenfolge laut Nutzer (2026-11-17): 3.0, 3.0b, 3.1, 3.3, 3.4, 3.2, dann 3.3b und 3.5.

- [x] 3.0 Ein Prozess (D25), Praxistest bestanden.
- [~] 3.0b Übersicht (in Arbeit: Praxistest der älteren Teile: Position am rechten Rand, Farben, Regel „nur lebendige Sitzungen“, Terminal-Tür für eine Hand-Sitzung).
- [x] 3.1 tmux sehen (erledigt durch Ort der Sitzung, Türen und Konten).
- [~] 3.3 Steuern: Start, Stop, Restart, New task über tmux mit sichtbarem Befehl (in Arbeit: Praxistest offen).
- [ ] 3.4 Tagesliste und Startseite (`docs/SITZUNGEN.md` A12, A13, B12): eine Sitzung je Projekt, ▶ setzt fort, „▶ All“, „at start“; ohne Projekt ist das Fenster die Startseite; Projekt schließen und letztes Fenster schließen → Startseite statt Beenden.
- [~] 3.2 Konten (in Arbeit: Praxistest offen).
- [ ] 3.3b (`docs/SITZUNGEN.md` B9; Teil 3 von `docs/praxistest-3-vorarbeit.md`).
- [~] 3.5 Bei der Anmeldung: Start im Tray über XDG-Autostart (in Arbeit: Praxistest offen).

Prüfung: CodeDeck starten, die Tagesliste läuft an, ohne dass ein Projekt aufgeht; eine wartende Sitzung ist mit Doppelklick erreichbar; alle Praxistests aus MVP 3 bestanden (`docs/praxistest-3-vorarbeit.md` Teil 1–3).

## U1: Linke Spalte zu- und aufklappen
Status: in Arbeit
Ziel: Die Dateispalte klappt auf eine 44-px-Leiste zu (`Ctrl+B`, Klick aufs Projektzeichen), je Projekt gemerkt.
Voraussetzung: keine

- [x] Gebaut 2026-11-19 (`FilesRail.tsx`, `layout.ts`), `docs/KONZEPT.md` 4.7 Regel 4 angepasst.
- [ ] Praxistest: zuklappen per Kürzel und Projektzeichen, Trail bei zugeklappter Liste, Leiste zeigt Projekt, Branch und Menüs, Neustart behält den Zustand je Projekt.

Prüfung: Praxistest bestanden.

## U2: Projektliste im Fenster statt Übersicht
Status: in Arbeit
Ziel: Links im Projektfenster eine Projektliste; ein Klick wechselt das Projekt im selben Fenster; die Übersicht als eigenes Fenster entfällt.
Voraussetzung: keine

- [x] Spalten neu geordnet; Bauschritte (a) Zustand je Projekt, (b) Projektliste im Fenster, (c) Startseite ohne Projekt, (d) Übersicht als Fenster entfernt, dazu „Zuletzt“ (2026-11-19).
- [ ] Praxistest der Spaltenordnung und der Schritte (c) und (d).

Prüfung: Praxistest bestanden. Reserve, falls der Wechsel zu träge wird: eine Webview je Projekt (Spike „Weg 2“ in `docs/UMSETZUNG.md`).

## U3: Sitzungsliste überarbeitet
Status: in Arbeit
Ziel: Rückfragen, fertige Runden und Wiederaufnehmen sind in der Sitzungsliste auf einen Blick erreichbar (D27 geändert).
Voraussetzung: keine

- [x] Gebaut 2026-11-20: eine Liste in Startreihenfolge mit „Früher“, Rückfrage mit Befehl, Schlussworte fertiger Runden, „fertig“ bis angesehen, „Fortsetzen ▶“, Knopfzeile.
- [ ] Praxistest: Rückfrage mit Bash zeigt den Befehl; fertige Runde zeigt Schlussworte und verschwindet aus der Zahl nach Hineingehen bzw. „Runde ansehen“; beendete Sitzung lässt sich fortsetzen.

Prüfung: Praxistest bestanden.

## U4: Sitzungen im Hintergrund
Status: in Arbeit
Ziel: Sitzungen nach `/background` bleiben auffindbar und erreichbar (`claude attach`).
Voraussetzung: keine

- [x] Gebaut 2026-11-20: `Place.background`, `Harness::parked`, `Harness::attach`, Schild „im Hintergrund“, Verweise zwischen Ursprungs- und Hintergrund-Sitzung.
- [ ] Praxistest: `/background` in einer Sitzung; alte als beendet mit Verweis, neue „im Hintergrund“; „Terminal“ öffnet `claude attach`; Frage am Rundenende erscheint als „fragt“; nach Neustart von CodeDeck wieder da.

Prüfung: Praxistest bestanden.

## U5: Sitzungen: Prüfung und Überarbeitung
Status: in Arbeit
Ziel: Betriebswege, Kapselung je KI-Werkzeug und Fallbacks der Sitzungen sind geprüft und überarbeitet (Befunde, Konzept K1–K8, Schritte S1–S9 und Entscheidungen in `docs/SITZUNGEN-PRUEFUNG.md`).
Voraussetzung: U3, U4

- [~] S1: Beenden/Neu starten nur für Sitzungen in CodeDecks eigenen tmux-Sitzungen, Terminal-Tür wählt Fenster und Pane (in Arbeit: Praxistest offen).
- [ ] Gruppen G1–G4 nach der Tabelle in `docs/SITZUNGEN-PRUEFUNG.md`, eine Sitzung je Gruppe, Praxistest am Ende jeder Gruppe (darin S7: Hinweisdialog unter Wayland mit „Weiterhin anzeigen“).

Prüfung: Praxistests aller Gruppen bestanden.

## U6: Prompts vorbereiten
Status: in Arbeit
Ziel: Prompts über längere Zeit vorformulieren und daran feilen, ohne Gefahr, sie vorzeitig abzuschicken.
Voraussetzung: keine

- [x] Erster Wurf 2026-11-22: benannte Prompts als Markdown in `.scratch/prompts/`, Bereich „Vorbereitet“ im Nächsten Prompt, Editor CodeMirror 6 ohne Schreibhilfen.
- [ ] Praxistest des ersten Wurfs.

Prüfung: Praxistest bestanden. Weiteres (Übergeben, Anhänge an Entwürfe, Entwürfe aus Schlussbericht) steht in `IDEAS.md`.

## U7: Token sparen
Status: offen
Ziel: CodeDeck macht sichtbar, wo Tokens bleiben, und gibt dem Nutzer Mittel, weniger in den Kontext zu geben (vorgesehen, Nutzer 2026-11-22).
Voraussetzung: 2.4 (Nutzung aus der Statuszeile); vorher klären, welche Zahlen die Protokolle je Nachricht und Werkzeugaufruf liefern, woher die Kontextgröße kommt und wie `permissions.deny` mit vorhandenen Einstellungen zusammenspielt

- [ ] Tokens je Runde sichtbar, im Kurzbericht der Runde.
- [ ] Kontextgröße je Sitzung auf der Karte; bei vollem Kontext eine frische Sitzung mit Zusammenfassung anbieten.
- [ ] Teure Lesezugriffe sperren (Lock-Dateien, `dist/`, Generiertes) über die Berechtigungen des Werkzeugs, vorbelegt mit Dirqs Mustertabelle.
- [ ] Warnung bei großen Anhängen.
- [ ] Kosten der Startregeln und der `CLAUDE.md` je Sitzung zeigen.
- [ ] Modellwahl beim Start einer Sitzung, Kosten je Runde daneben.

Prüfung: Je Runde und Sitzung ist der Verbrauch sichtbar; eine gesperrte Datei wird nicht mehr gelesen. Einzelheiten in `docs/UMSETZUNG.md`, „Token sparen“.

## U8: Werkbank neu: Plan, Neues, Scratch mit Ablauf
Status: in Arbeit
Ziel: Die Werkbank zeigt auf einen Blick, was ansteht (Plan aus den Leitdateien), was zu tun ist und was neu entstanden ist; der Scratch-Ordner räumt sich nach festen Regeln selbst auf (Nutzer, 2026-11-27).
Voraussetzung: keine (vom Nutzer vorgezogen)

- [x] U8.1 Skizze abgenommen (2026-11-27); die Skizze ist mit U8.4 entfernt.
- [~] U8.2 Leitdateien erkennen: gebaut 2026-11-27 (`guides.rs`, `src/guides.ts`, Dateiliste, Einstellungen → Dateien und Verzeichnisse, Menü einer Datei „Leitdatei“) (in Arbeit: Praxistest offen).
- [~] U8.3 Leitdateien auslesen: gebaut 2026-11-27 (`guides.rs` liest ROADMAP, TODO, IDEAS; Zone „Plan“ oben in der Werkbank, `PlanTile.tsx`; Anhangsteil „Aus dem Plan“, `src/plan.ts`; Zeile unter dem Namen in der Projektliste) (in Arbeit: Praxistest offen).
- [~] U8.4 Werkbank in Zonen: gebaut 2026-11-27 (Plan, Zu tun, Neu nach KI-Session mit Vorschaubildern, Ablagen Außerhalb und Scratch zugeklappt; `TodoZone.tsx`, `NewZone.tsx`, `zones.tsx`, `scratch_thumbnail`) (in Arbeit: Praxistest offen; Filtern der Dateiliste nach Art kommt mit U8.5).
- [~] U8.5 Scratch-Ablauf: gebaut 2026-11-27 (Behalten je Datei und Ordner, Papierkorb nach Tagen je Art, Vorgabe Entwürfe 30, Andere 14, sonst 7, abschaltbar; Schutz für Behaltenes, Angehängtes, Ungesehenes, Dateien laufender KI-Sessions und in Leitdateien Genanntes; Meldung in der Glocke; Arten filtern die Dateiliste; Startregel ergänzt; Sicherungsordner wie `*.git` als eine Einheit) (in Arbeit: Praxistest offen).
- [ ] U8.7 Art und Einheit einer Scratch-Datei liefert das Backend mit jeder Datei (`WorkFile`), statt sie in `scratch.rs` und `src/scratch.ts` doppelt zu bestimmen.
- [ ] U8.8 Prüfung „jeder `invoke` des Frontends hat einen registrierten Befehl“ als Skript neben `cargo test` und `tsc` (heute nur einmal von Hand; Rust-Seite prüft `registration::every_command_is_registered`).

Prüfung: Praxistest: im Projekt CodeDeck zeigt die Werkbank Etappe und nächsten Schritt, die Runde von eben unter „Neu entstanden“, und eine alte, unbenutzte Scratch-Datei landet nach Ablauf im Papierkorb.

## U9: Leitdateien pflegen
Status: offen
Ziel: Aufträge zu den Leitdateien gehen mit einem Klick an die KI, und was eine Runde an ihnen geändert hat, ist ohne Diff verständlich (Nutzer, 2026-11-27).
Voraussetzung: U8.2, U8.3. Reihenfolge (2026-11-27): U9.6, U9.1, U9.3, U9.5, U9.4, U9.2.

- [ ] U9.6 Die Konvention als abschaltbare Startregel für Nutzer ohne eigene Regeln (MVP 4), mit den eingestellten Namen der Leitdateien (z. B. „die Roadmap dieses Projekts ist docs/PLAN.md“).
- [ ] U9.1 Aufträge im Nächsten Prompt: Chips je Leitdatei (neu lesen bei geänderter Anweisungsdatei, Regel ergänzen, nächster Schritt, Einträge, Stand nachziehen, Idee freigeben oder aufnehmen, README nachziehen); vorher mit `claude-code-guide` klären, wann Claude Code die Anweisungsdatei von selbst neu liest.
- [ ] U9.3 Änderungen an Leitdateien als Zusammenfassung im Kurzbericht der Runde und in Activity.
- [ ] U9.5 Schnell festhalten (Idee oder Aufgabe notieren von Startseite, Tray, Kürzel) und fehlende Leitdateien mit Vorlage anlegen (Plan ohne Leitdateien: „TODO.md anlegen?“).
- [ ] U9.4 Prüfungen: sensible Inhalte in Leitdateien vor dem Commit, Formatpflege mit „Aufräumen lassen“.
- [ ] U9.2 „Was die KI beim Start liest“: Kette der Anweisungsdateien mit Token-Zahl (zusammen mit U7).

Prüfung: Praxistest: „Nächster Schritt“ startet eine Runde am richtigen Schritt, deren Kurzbericht „ROADMAP: … erledigt“ zeigt; eine IP in TODO.md wird vor dem Commit gemeldet.

## U10: Änderungen: Schau dir das an
Status: in Arbeit
Ziel: Der Reiter Änderungen zeigt zuerst, was an den Änderungen riskant oder überraschend ist, mit Grund, Stelle und Rückfrage an die KI; darunter die Änderungen je Repository ruhig und vollständig (Nutzer, 2026-11-27).
Voraussetzung: keine (vom Nutzer vorgezogen); Skizze abgenommen 2026-11-27, entfernt mit U10.3.

- [~] U10.1 Gebaut 2026-11-27 (in Arbeit: Praxistest offen): Prüfregeln im Frontend (`src/flags/`) aus dem Diff: Schicht 1 ohne Sprachkenntnis (Gelöschtes, neu geschrieben, ausführbar, große Datei, Leitdateien mit Plan und Ideen, Build und CI, Abhängigkeiten, Schlüsselverdacht), Schicht 2 je Dateiart für Markdown, Rust, JS/TS, Java und Kotlin (Tests ab- oder ausgeschaltet, Prüfung unterdrückt, Debug-Ausgabe, TODO, Platzhalter, auskommentierter Code; in Markdown Abschnitt entfernt oder umbenannt, Zahl geändert, Link auf Gelöschtes, Entscheidung geändert); Prüfskript `tools/flags-test.mjs`; als erweiterbare Architektur (Katalog, Sprachpakete, Regeln mit Id; `docs/PRUEFREGELN.md`).
- [~] U10.2 Gebaut 2026-11-27 (in Arbeit: Praxistest offen): Karte „Schau dir das an“ oben im Reiter (`LookCard.tsx`), für nicht Committetes über alle Repositories, für Runde, Commit, Snapshot und Vergleich: drei Gruppen nach Gewicht, Ansehen, Nachfragen (Zeilenkommentar mit vorgeschlagener Frage), Passt so; „Was wird geprüft?“ nennt, wofür es keine Sprachregeln gibt.
- [~] U10.3 Gebaut 2026-11-28 (in Arbeit: Praxistest offen): Änderungen als Karten: ein Repository im Hauptordner direkt („Änderungen“, nichts zum Zuklappen), mehrere als zuklappbare Karten mit Kopf (Sessions, offene Hinweise, +/−, angesehen oder „bereit“); Zähler je Art als eine Zeile von Filtern, Punkt am Dateinamen für Hinweise aus „Schau dir das an“, Haken statt Knopf „Angesehen“, Commit mit „Noch offen“ am Ende der Karte; Repositories ohne Änderungen als eine Zeile.
- [ ] U10.4 Gruppieren nach Session (quer durch die Repositories); eine Runde, die in mehreren Repositories schrieb, ist ein Eintrag.

Prüfung: Praxistest: Eine Runde, die einen Test mit `#[ignore]` abschaltet und einen Abschnitt aus einer Markdown-Datei löscht, zeigt beides unter „Bitte prüfen“; „Nachfragen“ legt den Kommentar für den nächsten Prompt an.

## U11: Werkbank und Aktivität: nach vorn und zurück
Status: in Arbeit
Ziel: Die Werkbank beantwortet „Was steht an, was ist neu?“, die Aktivität „Was haben die Sessions getan, was hat es gekostet?“, beide als ruhige Karten; die Aktivität zeigt für 24 Std, 48 Std oder 7 Tage alle Anfragen aller Sessions, wie man mit der KI gearbeitet hat, und den Verbrauch mit Ausblick (Nutzer, 2026-11-28).
Voraussetzung: Skizze abgenommen 2026-11-28 (Sicherheit nach Änderungen, Geschriebene Dokumente entfallen, Tokens zuletzt); die Skizze ist entfernt.

- [x] U11.1 Journal: das Ende einer Runde trägt den Anfang des Berichts, eine Frage den Schritt, um dessen Erlaubnis sie bittet (`journal::Line::with`, `about`).
- [~] U11.2 Gebaut 2026-11-28 (in Arbeit: Praxistest offen): Werkbank: Zu tun und Neu untereinander statt nebeneinander; Neu nach der Runde gruppiert, mit ihrem Prompt und dem Weg zur Anfrage in Aktivität; „Ohne KI-Session“ statt „Keine Session bekannt“.
- [~] U11.3 Gebaut 2026-11-28 (in Arbeit: Praxistest offen): Aktivität als Karten (`ActivityView.tsx`, Auswertung `src/activity.ts`, Tests `tools/activity-test.mjs`): Zeitraum oben (24 Std / 48 Std / 7 Tage); Verbrauch wie heute als Karte; „Deine Anfragen“ mit der Zeitleiste oben und allen Prompts darunter (Bericht, Dauer, Dateien, Warten, Dokumente; Klick öffnet die Runde); „Wie du mit der KI gearbeitet hast“ (Runden, Arbeitszeit, Dauer, parallel, Wartezeit, Balken je Stunde, häufigste Erlaubnisse).
- [~] U11.4 Gebaut 2026-11-28 (in Arbeit: Praxistest offen): „Wie sicher ist deine Arbeit“ wandert in den Kopf des Repositorys unter Änderungen; die Liste „Geschriebene Dokumente“ entfällt.
- [ ] U11.5 Tokens je Runde aus dem Gesprächsprotokoll (vorher klären, was es je Antwort liefert; teilt sich das mit U7), Anteil am Kontingent als „ca.“, „Wofür“ im Verbrauch.

Prüfung: Praxistest nach einem Tag mit mehreren Sessions: Die Anfragen stehen vollständig in Reihenfolge mit Bericht, die Wartezeit nennt den Befehl, ein Klick führt zur Runde; die Werkbank zeigt Neues bei seiner Runde.

## U12: Arbeitsmodi mit zwei KIs
Status: offen
Ziel: Zwei oder drei KIs arbeiten in einem Projekt in Rollen zusammen (Coder und Prüfer, Staffel, Planer und Umsetzer, Planer, Coder, Prüfer), je Rolle mit Konto und auf Wunsch Modell; CodeDeck startet in einer Rolle, gibt Arbeit mit einem Klick weiter und schlägt den nächsten Schritt vor, ohne etwas zu erzwingen (Nutzer, 2026-11-28; Konzept `docs/ARBEITSMODI.md`).
Voraussetzung: Konzept freigegeben 2026-11-28; vor U12.1 der Praxistest der offenen Etappen.

- [ ] U12.1 „Prüfen lassen“ ohne Modus, mit Claude allein: an der Karte einer fertigen Runde, Konto frei wählbar, nur lesend (Planmodus), Rollenauftrag über die Startregeln (`CODEDECK_ROLE`); Anhangsart „Bericht“; Befunde mit Datei und Zeile aus dem Bericht als Zeilenkommentare; „Befunde an …“ zurück.
- [ ] U12.2 Codex-Adapter: Probe (Hooks, Konten, Verbrauch, nur lesend, Vertrauen der Hooks), Ergebnis als Tabelle in `docs/ARBEITSMODI.md` 8, dann Adapter `harness/codex.rs`.
- [ ] U12.3 Modus „Coder und Prüfer“: Dialog „Arbeitsmodus …“ je Projekt und Gruppe mit Konto und Modell je Rolle (`Harness::models`, Startparameter), Rollenzeile oben in der Sessionspalte, Rolle an der Karte, `+` mit Rollen, „Prüfen lassen“ als Vorschlag, Prüfstand im Kopf der Runde, Verweis `AGENTS.md` auf Wunsch.
- [ ] U12.4 Modus „Staffel“: Verbrauch beider Konten, „Ablösen“ und „Zurückgeben“ mit Übergabe; auch innerhalb eines Kontos mit anderem Modell (Opus → Sonnet).
- [ ] U12.5 opencode-Adapter über ein Plugin (kostenlose Modelle über Zen zum Testen).
- [ ] U12.6 Modi „Planer und Umsetzer“ und „Planer, Coder, Prüfer“: „Umsetzen lassen“ am Plan-Schritt, „Etappe abnehmen“.

Prüfung: Im Modus Coder und Prüfer eine Runde von Claude mit zwei Klicks von Codex nur lesend prüfen lassen; die Befunde stehen im Diff und gehen mit einem Klick zurück; eine KI-Session ohne Rolle lässt sich jederzeit starten; im Modus Allein ist kein Unterschied zu heute zu sehen.

## MVP 4: Für andere benutzbar
Status: in Arbeit
Ziel: Ein neuer Nutzer kommt ohne Vorwissen bis zur ersten Sitzung und findet ein Handbuch.
Voraussetzung: MVP 3 (4.3 darf vorgezogen werden)

- [ ] 4.1 Ersteinrichtung nach `KONZEPT.md` 4.8 (löst P8 ab).
- [ ] 4.2 Tutorial: fünf Schritte auf der echten Oberfläche mit Beispielprojekt.
- [ ] 4.3 Tests je Runde: Testbefehl je Projekt, Ergebnis in Changes, roter Test in den nächsten Prompt (zum Vorziehen empfohlen).
- [ ] 4.4 Qiew-Rückkanal (P7).
- [ ] 4.5 Worktrees (P6, soweit nach MVP 3 noch offen).
- [~] 4.6 Handbuch auf der Webseite (in Arbeit: Einleitung de fertig, englische Struktur angelegt; weiter nach der Reihenfolge in `docs/UMSETZUNG.md`, 4.6).

Prüfung: Auf einem frischen Benutzerkonto führt eine Seite bis zur ersten Sitzung; alle Handbuchseiten ohne `draft: true`, vom Nutzer abgenommen.

## Später
- U10: eigene Prüfregeln (Muster und Grund in den Einstellungen); weitere Sprachen (Python, Go, Shell); die KI nennt im Schlussbericht, was sie gelöscht, abgeschaltet oder an Zahlen geändert hat (Startregel).
- Karte / Blast Radius (P9), zurückgestellt.
