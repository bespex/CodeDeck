# CodeDeck Android App

Konzept und Ausbauplan für die dedizierte Android-App unter `android/` (`net.spex.codedeck`).
Ergänzt den bestehenden Webzugriff (`docs/WEBZUGRIFF.md`) im lokalen Netz – ersetzt ihn nicht.

## 1. Warum eine eigene Android-App?

Die Web-Oberfläche (`src/web/App.tsx`) bietet bereits den vollen Funktionsumfang für Deck-Sessions.
Im mobilen Browser bleiben jedoch vier Reibungspunkte:

1. **Versehentliches Schließen & Navigation:** Im Browser-Tab landet man mit der Android-Zurück-Geste schnell auf dem Homescreen oder schließt CodeDeck mit anderen Tabs.
2. **Zertifikat-Hürde:** Chrome verlangt den manuellen Import von CodeDecks eigener CA tief in den Android-Systemeinstellungen (inkl. System-Warnung „Netzwerk wird möglicherweise überwacht“).
3. **Wechselnde LAN-IPs:** Bekommt der Rechner im WLAN eine neue IP, stimmt das Lesezeichen nicht mehr.
4. **Benachrichtigungen im Hintergrund:** Im Browser schläft der Tab bei gesperrtem Bildschirm ein; eine wartende Rückfrage fällt erst beim Öffnen auf.

## 2. Architektur: Schlanke Kotlin-App rund um `web.html`

Die App zeigt dieselbe Oberfläche (`https://<rechner>:<port>/`) in einer Vollbild-WebView und ergänzt genau die nativen Android-Fähigkeiten, die ein Browser nicht bietet. Dadurch gibt es **keine doppelte UI-Pflege**: Jede Erweiterung in `src/web/` steht automatisch auch in der App zur Verfügung.

### Sicherheit & Koppeln ohne System-CA

1. In CodeDeck am Rechner: *Einstellungen → Webzugriff → Gerät koppeln* (QR-Code oder Adresse + 8-stelliger Code).
2. Die Android-App scannt den QR-Code (`http://<host>:<plainPort>/?code=XXXX-XXXX` bzw. `https://<host>:<httpsPort>/pair?code=XXXX-XXXX`).
3. Sie lädt einmalig `GET http://<host>:<plainPort>/codedeck-ca.crt` herunter und speichert das CA-Zertifikat im privaten App-Speicher (`ServerStore`).
4. Sie koppelt sich per `POST https://<host>:<httpsPort>/api/pair` gegen das gepinnte CA-Zertifikat (`CertPinning`) und übernimmt das `codedeck_device`-Cookie in den `CookieManager` der WebView.
5. In `WebViewClient.onReceivedSslError` prüft `CertPinning` das Serverzertifikat kryptografisch gegen die gespeicherte CodeDeck-CA – fremde oder ungültige Zertifikate werden weiterhin abgelehnt.

### Navigation & Bedienung

- **Vollbild ohne Browser-Chrome**, dunkle Systemleisten passend zu CodeDeck.
- **Zurück-Geste (`OnBackPressedCallback`):** Geht zuerst in der WebView-Historie zurück; am Anfang schützt ein „Nochmal zurück zum Beenden“-Hinweis (2 s) vor versehentlichem Schließen.
- **Verbindungsfehler-Ansicht:** Wenn CodeDeck am Rechner gerade nicht läuft oder das WLAN gewechselt hat, bietet die App direkt „Erneut versuchen“ und „Neu koppeln“.

## 3. Ausbaustufen

- **Stufe 1 (Grundgerüst in `android/`):**
  - Gradle/Kotlin-Projekt (`net.spex.codedeck`, `minSdk 26`, `targetSdk 36`).
  - Koppeln per QR-Code (ZXing) oder manueller Eingabe (`PairActivity`, `PairingClient`).
  - CA-Pinning ohne System-Zertifikat (`CertPinning`, `ServerStore`).
  - Vollbild-WebView mit doppelter Zurück-Geste und Verbindungsfehler-Overlay (`MainActivity`).
- **Stufe 2 (Web-Navigation):**
  - `src/web/App.tsx` nutzt `history.pushState` / `popstate` für Session-Ansicht, Ergebnisse und Vorschau, sodass die Android-Zurück-Geste sauber von der Session zur Liste zurückspringt.
- **Stufe 3 (mDNS / NSD im LAN):**
  - CodeDeck kündigt seinen Webzugriff per mDNS (`_codedeck._tcp`) an; die Android-App findet ihn über `NsdManager` automatisch, auch bei neuer IP.
- **Stufe 4 (Hintergrund-Benachrichtigungen):**
  - Optionaler Foreground-Service im WLAN auf `/api/events` (SSE) mit nativen Android-Benachrichtigungen bei Rückfragen und Rundenenden inkl. Direkt-Sprung in die Session.

## 4. Bauen & Installieren

Voraussetzungen: JDK 21, Android SDK (`ANDROID_HOME=~/Android/Sdk`), `adb`.

```bash
cd android
./gradlew assembleDebug
adb install -r app/build/outputs/apk/debug/app-debug.apk
```
