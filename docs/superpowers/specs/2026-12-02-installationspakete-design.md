# Installationspakete für Linux und Windows

## Wozu

Das Schreibtisch-Eichhörnchen soll sich ohne Node, Terminal und `npm` installieren lassen –
für den Entwickler selbst und für Freunde. Ein schlichtes Paket je System genügt; keine
Signatur, keine automatischen Updates, keine öffentliche Download-Seite.

## Ziele

- Windows: ein Installer (`.exe`), der per Doppelklick ohne Adminrechte installiert, einen
  Startmenü-Eintrag anlegt und sich über „Apps“ wieder entfernen lässt.
- Linux: eine `.deb` (Doppelklick unter Mint/Ubuntu, Menüeintrag) und eine AppImage
  (eine Datei für andere Distributionen).
- Gebaut wird beides automatisch auf GitHub, sobald eine Versionsmarke `v*` gepusht wird;
  die Dateien liegen danach unter „Releases“.
- Vor dem Bauen laufen die Tests; schlagen sie fehl, entsteht kein Paket.
- Eine kurze Installationsanleitung für Freunde in der README.

## Keine Ziele (vorerst)

- Codesignatur (Windows zeigt deshalb beim ersten Start eine SmartScreen-Warnung).
- Automatische Updates, Autostart beim Anmelden.
- Klettern an Windows-Fenstern: Die Windows-Fassung läuft zunächst nur am Bildschirmrand.
  Die Windows-Fensterquelle ist der nächste, eigene Schritt.
- macOS.

## Entschieden

- Weg A: **electron-builder**, Bau mit **GitHub Actions** auf je einem Linux- und einem
  Windows-Rechner (Entscheidung des Entwicklers). Verworfen: Electron Forge (stummer
  Windows-Installer, keine AppImage), lokaler Bau mit Wine (Windows-Paket ungeprüft).
- Pakete nur für den Entwickler und Freunde (Entscheidung des Entwicklers).

## Vom Bauenden festgelegt (Vorschläge, korrigierbar)

- Produktname „FilthyCasual Squirrel“, Programmname `filthycasual-squirrel`,
  App-ID `de.beltoforion.filthycasual.squirrel`. Version aus `package.json`.
- Windows: NSIS-Installer „ein Klick, nur für diesen Benutzer“.
- Linux: `.deb` als Hauptweg für Mint. Die AppImage braucht auf neueren Ubuntu-Systemen
  (auch Mint 22) das Paket `libfuse2`; die Anleitung sagt das.
- Symbol: das stehende Tier, neu in 512 × 512 Pixeln gerendert.
- Die Treibereinstellung für Nvidia (`__GL_YIELD=USLEEP`) setzt heute `desktop/start.mjs`
  vor dem Start von Electron. Im Paket gibt es diesen Starter nicht; die Anwendung startet
  sich deshalb unter Linux einmal selbst neu, wenn die Einstellung fehlt. Ob das wirkt,
  wird an der Last des Grafikprozesses gemessen.
- Die Seite wird im Paket wie bisher über den eingebauten kleinen Webserver geladen.
- Die Studie im Browser (`npm start`) bleibt unverändert; sie ist nicht Teil der Pakete.
- Die Releases liegen im privaten Repository. Freunde ohne Zugang bekommen die Dateien
  vom Entwickler direkt, oder er macht das Repository öffentlich.

## Prüfung

- Lokal: `.deb` und AppImage bauen, installieren und starten (das Starten braucht einen
  passenden Grafiktreiber; nach dem Treiber-Update erst nach einem Neustart des Rechners).
- GitHub: Ein Probelauf mit einer Testmarke muss beide Pakete erzeugen. Den
  Windows-Installer kann hier niemand starten; ob er auf Windows läuft, zeigt erst ein
  Freund oder ein Windows-Rechner.

## Für den Bauenden offen

- Aufbau der Workflow-Datei, Hochladen der Release-Dateien, Zwischenspeicher für Electron.
- Wie der Selbst-Neustart für die Treibereinstellung genau umgesetzt wird.
