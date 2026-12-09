# Ein kleines Programm für Hook und Statuszeile (T100)

Stand: 2026-12-09. Offene Entscheidung, noch nichts gebaut.

## Das Problem

Die Coding-Agents rufen bei fast jedem Schritt `codedeck hook [--harness <id>]` auf: vor und nach jedem
Werkzeugaufruf (Bash, Edit, Write), bei jedem Prompt, am Rundenende. Die KI wartet, bis der Aufruf
zurückkommt, weil CodeDeck vor dem ersten Schreiben einen Snapshot anlegt (`hook.rs`, Antwort der Fenster).
`codedeck statusline` läuft noch öfter: bei jeder Aktualisierung der Statuszeile.

Beide sind dasselbe Programm wie die App. Beim Start lädt der Linker deshalb die ganze Oberfläche nach:
14 direkt verlangte Bibliotheken (WebKit, GTK, JavaScriptCore, Cairo, libsoup, D-Bus …), mit deren
Abhängigkeiten 129 (`ldd`). Der Hook benutzt davon nichts.

Gemessen:

- `docs/ANALYSE.md` 3.3: 38 ms je Aufruf (Debug-Build).
- 2026-12-09, Release-Build, leere Meldung (`codedeck hook --harness none < {}`): 20–30 ms je Aufruf.
- Ein Bash-Befehl der KI = zwei Hooks ≈ 50 ms; eine Runde mit 40 Werkzeugaufrufen ≈ 2 s Wartezeit.

## Was dafür spricht, dass es einfach geht

Der Hook-Pfad (`hook.rs`, `place.rs`, `harness/`) benutzt weder Tauri noch GTK noch WebKit; er hängt an
`serde_json` und eigenen Modulen (`harness`, `place`, `platform`, `usage`). Der Linker trägt nur
Bibliotheken ein, deren Symbole benutzt werden (`--as-needed`). Ein Programm nur mit dem Hook-Pfad sollte
mit libc auskommen und in 1–3 ms fertig sein. Das ist zu messen, nicht anzunehmen.

## Drei Wege

1. **Zweites Programm im selben Paket** (`src-tauri/src/bin/codedeck-hook.rs`, nutzt `codedeck_lib`).
   Wenig Aufwand, kein Umbau. Offen: ob der Linker die GUI-Bibliotheken wirklich weglässt, wenn die
   Bibliothek Tauri enthält. Das Paket liefert zwei Programme aus; der Hook-Befehl ändert sich.
2. **Eigenes Crate** (`codedeck-core`: Adapter, `Event`, `place`; darauf das kleine Programm und die App).
   Garantiert schlank, aber größerer Umbau: `harness/` ist mit `usage` und `platform` verwoben. Der
   Hook-Befehl ändert sich.
3. **Kleiner Starter unter dem alten Namen:** `/usr/bin/codedeck` wird das kleine Programm; es erledigt
   `hook` und `statusline` selbst und startet für alles andere die eigentliche App (z. B. `codedeck-app`).
   Der Hook-Befehl in den Einstellungen der Werkzeuge bleibt gleich: kein Übergang, keine neue Freigabe.
   Dafür ändern sich Verpackung (deb, AppImage), Desktop-Datei (`codedeck.desktop`), Autostart
   (`autostart.rs`, `current_exe`), die Instanz-Erkennung über den Programmpfad (`hub.rs`) und die
   Diagnose (`lib.rs`, „Program:“).

## Übergang bei Weg 1 und 2

- In den Einstellungen der Werkzeuge steht `<programm> hook --harness <id>` bzw. `<programm> statusline …`
  (`hook::command_for`, `statusline_command`). CodeDeck erkennt eigene Einträge daran (`common::program_in`,
  `codex.rs` `program_of`, `claude.rs` Statuszeile) und zieht sie heute schon auf den aktuellen Programmpfad
  nach (`Harness::follow_program`). Die Erkennung muss beide Formen kennen, das Nachziehen schreibt die neue.
- Codex verlangt nach jeder Änderung an `hooks.json` eine neue Freigabe unter `/hooks` (`hook_review`):
  jedes verbundene Codex-Konto einmal neu freigeben. Das ist der lästige Teil; Weg 3 vermeidet ihn.
- `codedeck hook` bleibt als Rückfall funktionsfähig, solange alte Einträge stehen.

## Zu prüfen

- AppImage: `current_exe` zeigt in den Mount-Ordner, der je Start wechselt. Wo liegt das kleine Programm
  so, dass der Hook-Befehl stabil bleibt? Wie macht es CodeDeck heute (`follow_program`)?
- Tests: Registrierungs- und Konformitätstests (`lib.rs`, `harness/mod.rs`) für das neue Programm; nie das
  echte `~/.claude/settings.json`, `CLAUDE_CONFIG_DIR` auf ein Temp-Verzeichnis.

## Vorschlag

1. Messprobe: Weg 1 bauen, ohne Einstellungen zu ändern; `ldd` und Zeit je Aufruf vergleichen.
2. Ist der Gewinn klar: Weg 3 (kein Übergang, `statusline` profitiert mit), Verpackung beim nächsten Release
   prüfen. Lohnen ~25 ms je Hook den Aufwand nicht: liegen lassen.
