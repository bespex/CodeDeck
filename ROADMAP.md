# ROADMAP: CodeDeck ersetzt das Start-Script und wird für andere benutzbar

<!-- Status: [ ] offen, [~] in Arbeit, [x] erledigt. Etappen in Reihenfolge der Umsetzung. -->

Ziel: Der Tag beginnt in CodeDeck (MVP 3), und andere können es ohne Vorwissen einrichten und nutzen (MVP 4); Maßstab sind die Grundsätze „Sehen“ und „Einfach bedienen“ aus `docs/KONZEPT.md`.
Stand: 2026-11-29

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
Voraussetzung: MVP 2. Reihenfolge laut Nutzer (2026-11-17): 3.0, 3.0b, 3.1, 3.3, 3.4, 3.2, dann 3.3b und 3.5. 3.4 und 3.3b zurückgestellt (Nutzer, 2026-11-29: geringere Priorität), siehe „Später“.

- [x] 3.0 Ein Prozess (D25), Praxistest bestanden.
- [x] 3.0b Übersicht, heute Startseite und Projektliste; Praxistest bestanden (2026-11-29).
- [x] 3.1 tmux sehen (erledigt durch Ort der Sitzung, Türen und Konten).
- [x] 3.3 Steuern über tmux mit sichtbarem Befehl; Praxistest bestanden (2026-11-29).
- [x] 3.2 Konten (heute Einstellungen → Coding-Agents); Praxistest bestanden (2026-11-29).
- [~] 3.5 Bei der Anmeldung: Start im Tray über XDG-Autostart (in Arbeit: Praxistest offen, `docs/praxistest-3-vorarbeit.md` Teil 6 ohne die Tagesliste).
- [ ] Praxistest Ort der Sitzung: tmux-Name und „von überall erreichbar“ an der Karte, Remote Control aus, Sitzung ohne tmux (`docs/praxistest-3-vorarbeit.md` Teil 1).

Prüfung: Die offenen Praxistests oben bestanden; eine wartende Sitzung ist mit Doppelklick erreichbar. Tagesliste und Neustart (Teil 3) zählen nicht mehr dazu, siehe „Später“.

## U1: Linke Spalte zu- und aufklappen
Status: erledigt
Ergebnis: Die Dateispalte klappt auf eine Leiste zu (`Ctrl+B`, Projektzeichen), je Projekt gemerkt; Praxistest bestanden (2026-11-29).

## U2: Projektliste im Fenster statt Übersicht
Status: erledigt
Ergebnis: Links im Projektfenster die Projektliste, Wechsel im selben Fenster, ohne Projekt die Startseite; Praxistest bestanden (2026-11-29).

## U3: Sitzungsliste überarbeitet
Status: erledigt
Ergebnis: Rückfragen mit Befehl, Schlussworte fertiger Runden und „Früher“ in einer Liste; Praxistest bestanden (2026-11-29).

## U4: Sitzungen im Hintergrund
Status: in Arbeit
Ziel: Sitzungen nach `/background` bleiben auffindbar und erreichbar (`claude attach`).
Voraussetzung: keine

- [x] Gebaut 2026-11-20: `Place.background`, `Harness::parked`, `Harness::attach`, Schild „im Hintergrund“, Verweise zwischen Ursprungs- und Hintergrund-Sitzung.
- [ ] Praxistest (noch nicht im Alltag geprüft, Stand 2026-11-29): `/background` in einer Sitzung; alte als beendet mit Verweis, neue „im Hintergrund“; „Terminal“ öffnet `claude attach`; Frage am Rundenende erscheint als „fragt“; nach Neustart von CodeDeck wieder da.

Prüfung: Praxistest bestanden.

## U5: Sitzungen: Prüfung und Überarbeitung
Status: in Arbeit
Ziel: Betriebswege, Kapselung je KI-Werkzeug und Fallbacks der Sitzungen sind geprüft und überarbeitet (Befunde, Konzept K1–K8, Schritte S1–S9 und Entscheidungen in `docs/SITZUNGEN-PRUEFUNG.md`).
Voraussetzung: U3, U4

- [x] S1 bis S8 (Gruppen G1–G3) gebaut, Praxistest auf Mint bestanden (2026-11-29).
- [ ] Praxistest Wayland (G3, S7) auf einem Wayland-Rechner, als eigener Testplan, zuletzt.
- [ ] G4: Probe OpenCode (S9), geht in U12.5 auf.

Prüfung: Praxistests aller Gruppen bestanden.

## U6: Prompts vorbereiten
Status: erledigt
Ergebnis: Benannte Prompts als Markdown in `.scratch/prompts/`, Editor im Nächsten Prompt; Praxistest bestanden (2026-11-29). Weiteres steht in `IDEAS.md`.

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
- [x] U8.2 Leitdateien erkennen: gebaut 2026-11-27, Praxistest bestanden 2026-11-29 (`guides.rs`, `src/guides.ts`, Dateiliste, Einstellungen → Dateien und Verzeichnisse, Menü einer Datei „Leitdatei“).
- [x] U8.3 Leitdateien auslesen: gebaut 2026-11-27, Praxistest bestanden 2026-11-29 (`guides.rs` liest ROADMAP, TODO, IDEAS; Zone „Plan“ oben in der Werkbank, `PlanTile.tsx`; Anhangsteil „Aus dem Plan“, `src/plan.ts`; Zeile unter dem Namen in der Projektliste).
- [x] U8.4 Werkbank in Zonen: gebaut 2026-11-27, Praxistest bestanden 2026-11-29 (Plan, Zu tun, Neu nach KI-Session mit Vorschaubildern, Ablagen Außerhalb und Scratch zugeklappt; `TodoZone.tsx`, `NewZone.tsx`, `zones.tsx`, `scratch_thumbnail`).
- [~] U8.5 Scratch-Ablauf: gebaut 2026-11-27 (Behalten je Datei und Ordner, Papierkorb nach Tagen je Art, Vorgabe Entwürfe 30, Andere 14, sonst 7, abschaltbar; Schutz für Behaltenes, Angehängtes, Ungesehenes, Dateien laufender KI-Sessions und in Leitdateien Genanntes; Meldung in der Glocke; Arten filtern die Dateiliste; Startregel ergänzt; Sicherungsordner wie `*.git` als eine Einheit) (in Arbeit: erster Eindruck gut 2026-11-29, Erfahrung über längere Zeit steht aus).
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

- [x] U10.1 Gebaut 2026-11-27, Praxistest bestanden 2026-11-29: Prüfregeln im Frontend (`src/flags/`) aus dem Diff: Schicht 1 ohne Sprachkenntnis (Gelöschtes, neu geschrieben, ausführbar, große Datei, Leitdateien mit Plan und Ideen, Build und CI, Abhängigkeiten, Schlüsselverdacht), Schicht 2 je Dateiart für Markdown, Rust, JS/TS, Java und Kotlin (Tests ab- oder ausgeschaltet, Prüfung unterdrückt, Debug-Ausgabe, TODO, Platzhalter, auskommentierter Code; in Markdown Abschnitt entfernt oder umbenannt, Zahl geändert, Link auf Gelöschtes, Entscheidung geändert); Prüfskript `tools/flags-test.mjs`; als erweiterbare Architektur (Katalog, Sprachpakete, Regeln mit Id; `docs/PRUEFREGELN.md`).
- [x] U10.2 Gebaut 2026-11-27, Praxistest bestanden 2026-11-29: Karte „Schau dir das an“ oben im Reiter (`LookCard.tsx`), für nicht Committetes über alle Repositories, für Runde, Commit, Snapshot und Vergleich: drei Gruppen nach Gewicht, Ansehen, Nachfragen (Zeilenkommentar mit vorgeschlagener Frage), Passt so; „Was wird geprüft?“ nennt, wofür es keine Sprachregeln gibt.
- [x] U10.3 Gebaut 2026-11-28, Praxistest bestanden 2026-11-29: Änderungen als Karten: ein Repository im Hauptordner direkt („Änderungen“, nichts zum Zuklappen), mehrere als zuklappbare Karten mit Kopf (Sessions, offene Hinweise, +/−, angesehen oder „bereit“); Zähler je Art als eine Zeile von Filtern, Punkt am Dateinamen für Hinweise aus „Schau dir das an“, Haken statt Knopf „Angesehen“, Commit mit „Noch offen“ am Ende der Karte; Repositories ohne Änderungen als eine Zeile.
- [ ] U10.4 Gruppieren nach Session (quer durch die Repositories); eine Runde, die in mehreren Repositories schrieb, ist ein Eintrag.

Prüfung: Praxistest: Eine Runde, die einen Test mit `#[ignore]` abschaltet und einen Abschnitt aus einer Markdown-Datei löscht, zeigt beides unter „Bitte prüfen“; „Nachfragen“ legt den Kommentar für den nächsten Prompt an.

## U11: Werkbank und Aktivität: nach vorn und zurück
Status: in Arbeit
Ziel: Die Werkbank beantwortet „Was steht an, was ist neu?“, die Aktivität „Was haben die Sessions getan, was hat es gekostet?“, beide als ruhige Karten; die Aktivität zeigt für 24 Std, 48 Std oder 7 Tage alle Anfragen aller Sessions, wie man mit der KI gearbeitet hat, und den Verbrauch mit Ausblick (Nutzer, 2026-11-28).
Voraussetzung: Skizze abgenommen 2026-11-28 (Sicherheit nach Änderungen, Geschriebene Dokumente entfallen, Tokens zuletzt); die Skizze ist entfernt.

- [x] U11.1 Journal: das Ende einer Runde trägt den Anfang des Berichts, eine Frage den Schritt, um dessen Erlaubnis sie bittet (`journal::Line::with`, `about`).
- [x] U11.2 Gebaut 2026-11-28, Praxistest bestanden 2026-11-29: Werkbank: Zu tun und Neu untereinander statt nebeneinander; Neu nach der Runde gruppiert, mit ihrem Prompt und dem Weg zur Anfrage in Aktivität; „Ohne KI-Session“ statt „Keine Session bekannt“.
- [x] U11.3 Gebaut 2026-11-28, Praxistest bestanden 2026-11-29: Aktivität als Karten (`ActivityView.tsx`, Auswertung `src/activity.ts`, Tests `tools/activity-test.mjs`): Zeitraum oben (24 Std / 48 Std / 7 Tage); Verbrauch wie heute als Karte; „Deine Anfragen“ mit der Zeitleiste oben und allen Prompts darunter (Bericht, Dauer, Dateien, Warten, Dokumente; Klick öffnet die Runde); „Wie du mit der KI gearbeitet hast“ (Runden, Arbeitszeit, Dauer, parallel, Wartezeit, Balken je Stunde, häufigste Erlaubnisse).
- [x] U11.4 Gebaut 2026-11-28, Praxistest bestanden 2026-11-29: „Wie sicher ist deine Arbeit“ wandert in den Kopf des Repositorys unter Änderungen; die Liste „Geschriebene Dokumente“ entfällt.
- [ ] U11.5 Tokens je Runde aus dem Gesprächsprotokoll (vorher klären, was es je Antwort liefert; teilt sich das mit U7), Anteil am Kontingent als „ca.“, „Wofür“ im Verbrauch.

Prüfung: Praxistest nach einem Tag mit mehreren Sessions: Die Anfragen stehen vollständig in Reihenfolge mit Bericht, die Wartezeit nennt den Befehl, ein Klick führt zur Runde; die Werkbank zeigt Neues bei seiner Runde.

## U12: Arbeitsmodi mit zwei KIs
Status: in Arbeit
Ziel: Zwei oder drei KIs arbeiten in einem Projekt in Rollen zusammen (Prüfen, Planen und Umsetzen, Staffel), alles über einen Mechanismus, die Übergabe (freigegeben 2026-11-29), je Rolle mit Konto und auf Wunsch Modell; CodeDeck startet in einer Rolle, gibt Arbeit mit einem Klick weiter und schlägt den nächsten Schritt vor, ohne etwas zu erzwingen (Nutzer, 2026-11-28; Konzept `docs/ARBEITSMODI.md`).
Voraussetzung: Konzept freigegeben 2026-11-28; vorher der Praxistest der offenen Etappen. Vorrang (Nutzer, 2026-11-29): als Nächstes nach dem Praxistest, beginnend mit U12.2 (Codex), dann die Arbeitsmodi.

- [~] U12.1 „Prüfen lassen“ ohne Modus (Plan in `docs/UMSETZUNG.md` U12.1; Schritte 1–7 gebaut 2026-11-29, nach drei Praxistests umgebaut: Ergebnis ist ein bearbeitbarer Bericht, Anweisung an den Coder bearbeitbar; Dokumente und Ordner aus der Dateiliste prüfen 7a gebaut; in Arbeit: Praxistest, Abschluss 8), mit Claude allein: an der Karte einer fertigen Runde, Konto frei wählbar, nur lesend (Planmodus), Rollenauftrag über die Startregeln (`CODEDECK_ROLE`); Anhangsart „Bericht“; Befunde mit Datei und Zeile aus dem Bericht als Zeilenkommentare; „Befunde an …“ zurück.
- [~] U12.2 Codex-Adapter: Probe erledigt (Tabelle in `docs/ARBEITSMODI.md` 8.1), Adapter `harness/codex.rs` gebaut und im Praxistest 2026-11-29 bestanden (in Arbeit: Praxistest Remote Control über den Codex-Daemon offen).
- [~] U12.3 (gebaut 2026-11-29; in Arbeit: „Weitergeben …“ mit Pfeilmenü kommt mit den weiteren Arten in U12.6, Praxistest) Übergabe als ein Mechanismus (`docs/ARBEITSMODI.md` 3–5, freigegeben 2026-11-29): „Prüfen lassen“ und Prüfgespräch (gebaut 2026-11-29) umbauen zu „Weitergeben …“ mit Rolle, Ziel (neue oder laufende Session) und Vorlage; Ergebnis-Dialog für jede Antwort; Übergaben als Dateien in `.scratch/handovers/`, die Kette je Projekt im Backend statt im Browser-Speicher; Zone „Übergaben“ in der Werkbank; ein Knopf mit Vorschlag und eine Zeile Stand an der Karte; was eine Session tut, auch zu Beginn: Titel aus der Übergabe, Startkarte mit Rolle und Gegenstand, Zeile „Auftrag“ statt Prompt, Zustände gegeben → wartet auf Einfügen → arbeitet → Ergebnis da → übergeben/verworfen.
- [~] U12.6 (gebaut 2026-11-29; in Arbeit: Praxistest; die Spezifikation ist das Ergebnis der Planer-Übergabe in `.scratch/handovers/…-result.md`, nicht `.scratch/specs/`) Planen und Umsetzen: Rollen Planer (auch Abnehmer) und Umsetzer; „Funktion planen lassen“ (Spezifikation mit Abnahmekriterien in `.scratch/specs/`, kein Wie), „Plan prüfen lassen“ durch den Umsetzer („setze noch nichts um“), Freigabe durch den Nutzer, „Umsetzen lassen“, „Abnehmen lassen“ gegen die Kriterien.
- [~] U12.4 (gebaut 2026-11-29 ohne Modellwahl, die kommt mit U12.7; in Arbeit: Praxistest) Staffel: „Ablösen“ als Vorschlag ab 90 % oder beim Warten auf Reset (Prompts, Schlussworte, nicht Committetes, Plan gehen mit), „Zurückgeben“ nach dem Reset; auch innerhalb eines Kontos mit anderem Modell (Opus → Sonnet).
- [ ] U12.7 Sessionpaar (`docs/ARBEITSMODI.md` 4, Entscheidung 10.12; ersetzt die Modi je Projekt): Paar im Backend und optisch verbunden, Modus am Paar, Partner an der Karte zuschalten (sofort; Staffel nach Regel, nur nach dem Rundenende); Übergaben im Paar ohne Zielauswahl, der eine nächste Schritt im Paar-Kopf; gebrochene Partner mit Reparatur; Kontextgröße an jeder Karte (vorher prüfen, mit U11.5) und „Erneuern“; Staffel als Paar mit „am Zug“; Modell beim Zuschalten (`Harness::models`); Partner als kompakte Zeile. Danach, nach Erfahrung: Trio.
- [ ] U12.5 opencode-Adapter über ein Plugin (kostenlose Modelle über Zen zum Testen).

Prüfung: Ein Prüfgespräch und ein Durchlauf Planen → Plan prüfen → Umsetzen → Abnehmen gehen über „Weitergeben …“; jeder Schritt ist als Datei und in der Zone „Übergaben“ nachzulesen; Ablösen klappt beim Kontingent; ohne Modus und ohne Übergabe sieht CodeDeck aus wie heute.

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
- 3.4 Tagesliste und Startseite (`docs/SITZUNGEN.md` A12, A13, B12) und 3.3b Neustart überstehen (B9, B10; Teil 3 von `docs/praxistest-3-vorarbeit.md`), zurückgestellt 2026-11-29.
- U10: „Schau dir das an“ beim echten Programmieren auf Alltagstauglichkeit prüfen (Nutzer, 2026-11-29); eigene Prüfregeln (Muster und Grund in den Einstellungen); weitere Sprachen (Python, Go, Shell); die KI nennt im Schlussbericht, was sie gelöscht, abgeschaltet oder an Zahlen geändert hat (Startregel).
- Karte / Blast Radius (P9), zurückgestellt.
