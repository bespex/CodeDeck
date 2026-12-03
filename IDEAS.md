# IDEAS

<!-- Entwürfe. Nicht ohne ausdrückliche Freigabe umsetzen. Sortiert nach Kosten/Nutzen, das günstigste zuerst (2026-11-30). -->

## Kennnummer je Kommentar
Ein `@ai`-Kommentar bekommt eine kurze Kennung (z. B. `@ai[3]:`), damit man sich im Chat auf einen einzelnen beziehen kann. Nutzer (2026-12-03): erst bauen, wenn er sie vermisst; heute genügt die Referenz auf die ganze Datei.

## Einstellungsseite für Zeiten
Wunsch des Nutzers (2026-11-15): einstellbar, wie lange eine fertige Runde als wartend gilt und ab wann Sitzungen unter „Früher“ einklappen.
Einschätzung (2026-11-30): Nutzen klein bis mittel, Aufwand klein (zwei Rechner-Einstellungen statt fester Werte in `SessionsPanel.tsx` und `attention.ts`).

## Vorbereitete Prompts übergeben
Einen vorbereiteten Prompt einer wartenden Session als Anhang des nächsten Prompts geben (das Starten einer neuen Session mit einem vorbereiteten Prompt gibt es seit U13.0 im Startfeld). Berührt D20 und D21.
Einschätzung (2026-11-30): Nutzen mittel, Aufwand klein (ein weiterer Anhangsteil über `createPart`, der Editor gibt es schon).

## Anhänge an einen Entwurf
Büroklammer-Menü mit „nächster Prompt“ oder „Entwurf …“, damit sich Anhänge an einem vorbereiteten Prompt sammeln.
Einschätzung (2026-11-30): Nutzen klein bis mittel, Aufwand mittel; am besten zusammen mit „Vorbereitete Prompts übergeben“, sonst entbehrlich.

## Externe Dateien anhängen
Idee des Nutzers (2026-11-15, bei 2.1 zurückgestellt): eine Datei von außerhalb des Projekts als Kopie nach `.scratch/attached/` holen und ihren Pfad anhängen, per Ziehen aus dem Dateimanager auf den Nächsten Prompt oder Knopf „Attach a file from elsewhere…“. Nur der Pfad ginge auch, dann fragt Claude meist um Erlaubnis. Siehe auch `docs/DATEISPALTE.md` B7.
Einschätzung (2026-11-30): Nutzen mittel, Aufwand mittel (Ziehen aus dem Dateimanager ins Fenster, Kopie in `.scratch/`, Ablauf nach U8.5).

## Dirq meldet „angesehen“ zurück
Dirq teilt CodeDeck je Datei mit, was dort tatsächlich angesehen oder abgehakt wurde (über den Hub, wie heute die Zeilenkommentare). Dann zählt „angesehen“ auch für Dateien, die über den Knopf „Dirq“ für alle Dateien gelesen wurden; heute markiert nur der Doppelklick auf eine einzelne Datei sie als angesehen. Braucht eine Erweiterung in Dirq.
Einschätzung (2026-11-30): Nutzen mittel, Aufwand mittel, braucht zusätzlich eine Änderung in Dirq.

## Entwürfe aus vorhandenen Quellen
Einen Entwurf aus „Noch offen“ im Schlussbericht, aus `@ai`-Hinweisen oder aus Dirq-Kommentaren anlegen; Bezug auf eine Runde; Vorlagen; „frische Session mit Zusammenfassung“ (siehe Roadmap U13.4, „Erneuern“).
Einschätzung (2026-11-30): Nutzen klein, Aufwand mittel bis groß; vieles ist inzwischen anders gelöst (Werkbank „Zu tun“ hängt `@ai`-Hinweise und Kommentare direkt an, „Erneuern“ kommt mit U13.4). Kandidat zum Streichen.

## Woran habe ich am Tag X gearbeitet?
Idee des Nutzers (2026-11-15): CodeDeck weiß mehr als Git allein (Sitzungen mit Titel, Prompts, Zeiten, geschriebene Dateien, Sicherungspunkte, Commits je Projekt). Ein MCP-Server-Teil könnte das einer KI bereitstellen, um Arbeitszeiten und -themen zu erkennen. Braucht ein dauerhaftes Ereignisprotokoll je Projekt und eine Antwort darauf, was das Gerät verlassen darf.
Einschätzung (2026-11-30): Nutzen mittel, Aufwand groß (MCP-Server, Fragen zum Datenschutz); die Aktivität mit Journal (7 Tage) beantwortet die Frage heute schon in der Oberfläche.
