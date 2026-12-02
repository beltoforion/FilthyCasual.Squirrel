# Windows-Fassung und Installationspakete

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
- **Unter Windows klettert das Tier an Fenstern wie unter Linux.** Ohne Fensterpositionen
  ist die Windows-Fassung sinnlos (Aussage des Entwicklers). Dazu kommt eine zweite
  Fensterquelle neben `desktop/windows/x11.mjs`, die dasselbe liefert: sichtbare Fenster
  von hinten nach vorn als Rechtecke in Bildschirmpixeln, mit Meldung bei Änderungen.

## Keine Ziele (vorerst)

- Codesignatur (Windows zeigt deshalb beim ersten Start eine SmartScreen-Warnung).
- Automatische Updates, Autostart beim Anmelden.
- macOS.

## Entschieden

- Weg A: **electron-builder**, Bau mit **GitHub Actions** auf je einem Linux- und einem
  Windows-Rechner (Entscheidung des Entwicklers). Verworfen: Electron Forge (stummer
  Windows-Installer, keine AppImage), lokaler Bau mit Wine (Windows-Paket ungeprüft).
- Pakete nur für den Entwickler und Freunde (Entscheidung des Entwicklers).

## Vom Bauenden festgelegt (Vorschläge, korrigierbar)

Windows-Fensterquelle (`desktop/windows/win32.mjs`):
- Zugriff auf die Fensterfunktionen von Windows über **koffi** (Aufruf von Systemfunktionen
  aus JavaScript, fertig übersetzt für Windows, kein Compiler nötig). Verworfen: eigenes
  C++-Modul (braucht Übersetzungswerkzeuge im Bau), PowerShell-Hilfsprozess (zu langsam
  für bewegte Fenster), fertige Fenster-Pakete aus npm (Pflege ungewiss).
- `EnumWindows` liefert die Fenster von vorn nach hinten; die Reihenfolge wird umgedreht.
- Gezählt werden nur sichtbare, nicht minimierte Fenster mit Titel; ausgelassen werden
  Werkzeugfenster, vom System versteckte („cloaked“) Fenster anderer Arbeitsflächen und
  die eigene Ebene.
- Das Rechteck kommt von `DwmGetWindowAttribute(DWMWA_EXTENDED_FRAME_BOUNDS)`, nicht von
  `GetWindowRect`: Windows 10/11 zählen sonst einen unsichtbaren Griffrand von etwa
  7 Pixeln mit, und das Tier liefe neben der Kante.
- Bildschirmskalierung (125 %, 150 %): Die Rechtecke kommen in Bildschirmpixeln und werden
  mit `screen.screenToDipRect` in Electrons Maß umgerechnet, je Bildschirm richtig.
- Änderungen werden durch Abfragen alle 100 ms erkannt; gemeldet wird nur, wenn sich etwas
  geändert hat.
- Die Bildschirmskalierung wird dafür aus `desktop/main.mjs` heraus in die Fensterquelle
  verlagert, weil X11 und Windows sie verschieden brauchen.

Pakete:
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
- GitHub: Ein Probelauf mit einer Testmarke muss beide Pakete erzeugen.
- Windows-Fensterquelle: Der Windows-Rechner von GitHub öffnet im Bau zwei Fenster an
  bekannten Stellen und prüft, dass die Fensterquelle sie mit den richtigen Rechtecken in
  der richtigen Reihenfolge meldet. Ob die Rechner von GitHub dafür eine Arbeitsoberfläche
  haben, ist noch zu klären; sonst entfällt dieser Teil.
- Ob das Tier unter Windows tatsächlich richtig an Fenstern klettert und wie es mit
  Skalierung und mehreren Bildschirmen aussieht, zeigt erst ein Start auf einem echten
  Windows-Rechner. Hier gibt es keinen.

## Für den Bauenden offen

- Aufbau der Workflow-Datei, Hochladen der Release-Dateien, Zwischenspeicher für Electron.
- Unterschiedlich hohe oder skalierte Bildschirme nebeneinander: Unter Linux gelten alle
  Bildschirme als eine Fläche mit gemeinsamem Boden; das bleibt unter Windows so.
- Wie der Selbst-Neustart für die Treibereinstellung genau umgesetzt wird.
