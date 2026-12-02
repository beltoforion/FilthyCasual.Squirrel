# Windows-Fassung und Installationspakete – Umsetzungsplan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Das Schreibtisch-Eichhörnchen klettert auch unter Windows an Fenstern und lässt sich unter Windows (Installer) und Linux (`.deb`, AppImage) ohne Node installieren; GitHub baut die Pakete.

**Architecture:** Eine zweite Fensterquelle `desktop/windows/win32.mjs` sammelt über koffi rohe Fensterdaten aus user32/dwmapi; eine reine, unter Linux testbare Funktion wählt und ordnet sie. Beide Fensterquellen melden Rechtecke bereits in Electrons Maß, `desktop/main.mjs` rechnet nicht mehr um. electron-builder erzeugt die Pakete, ein GitHub-Workflow baut auf `ubuntu-latest` und `windows-latest` und legt die Dateien in ein Release.

**Tech Stack:** Electron 45, koffi, electron-builder, GitHub Actions, `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-02-installationspakete-design.md`

## Global Constraints

- Produktname `FilthyCasual Squirrel`, Programmname `filthycasual-squirrel`, App-ID `de.beltoforion.filthycasual.squirrel`, Version aus `package.json`.
- Windows: NSIS, ein Klick, nur für den aktuellen Benutzer (`oneClick: true`, `perMachine: false`), keine Signatur.
- Linux: Ziele `deb` und `AppImage`. Maintainer-Angabe ohne private E-Mail: `beltoforion <beltoforion@users.noreply.github.com>`.
- Eine Fensterquelle liefert Fenster **von hinten nach vorn** als `{ id: string, x, y, width, height }` in **Electron-Bildschirmkoordinaten (DIP)** und ruft `onWindows` nur bei Änderung.
- Windows-Fensterquelle fragt alle **100 ms** ab.
- Die Studie im Browser (`npm start`) und ihre Bewegung bleiben unverändert: `tests/studie-referenz.test.mjs` muss weiter bestehen.
- Kommentare und Texte auf Deutsch, wie im übrigen Projekt.

## Review Focus

- Windows-Schreibtisch und Taskleiste (`Progman`, `WorkerW`, `Shell_TrayWnd`, `Shell_SecondaryTrayWnd`) sind sichtbare Fenster in voller Breite; sie dürfen nicht als Gelände zählen (Test in Task 2).
- Ein Fenster, das zwischen Aufzählen und Abfragen schließt, liefert kein Rechteck; es wird übersprungen statt die Abfrage abzubrechen (Test in Task 2).
- Skalierung 125 %/150 % und Bildschirme mit verschiedener Skalierung: Rechtecke werden je Fenster mit `screen.screenToDipRect(null, rect)` umgerechnet (Test der Umrechnungsreihenfolge in Task 2, echte Prüfung nur auf Windows).
- Im Paket fehlt der Starter: Die Nvidia-Einstellung `__GL_YIELD` muss trotzdem im Grafikprozess ankommen, sonst belegt er einen ganzen Kern (Task 3, Prüfung über die Meldung im Debug-Modus).
- Im Paket liegen die Dateien in `app.asar`; der eingebaute Webserver muss sie von dort ausliefern (Prüfung durch Start des gebauten Pakets in Task 4).

---

### Task 1: Fensterquellen melden Rechtecke in Electrons Maß

**Files:**
- Modify: `desktop/windows/index.mjs`, `desktop/windows/x11.mjs`, `desktop/main.mjs:60-80`

**Interfaces:**
- Produces: `createWindowSource({ onWindows, ownPid, toDip })` – `toDip(rect) → rect` rechnet ein Rechteck in Bildschirmpixeln in Electron-DIP um; die Quelle wendet es auf jedes gemeldete Fenster an.
- `main.mjs` übergibt unter Linux `toDip = (r) => skaliert mit 1 / screen.getPrimaryDisplay().scaleFactor` (bisheriges Verhalten), unter Windows `toDip = (r) => screen.screenToDipRect(null, r)`; `publishDesk` zieht nur noch `area.x/y` ab.

- [ ] **Step 1:** `toDip` in `index.mjs` dokumentieren und an die Quellen durchreichen; `x11.mjs` wendet es vor `onWindows` an (Standard: unverändert).
- [ ] **Step 2:** In `main.mjs` die Umrechnung aus `publishDesk` entfernen und `toDip` je Plattform übergeben.
- [ ] **Step 3:** Prüfen: `npm test` (alle bestehen); `timeout 10 node desktop/windows/x11.mjs 600` meldet dieselben Rechtecke wie vorher (Skalierung hier 1).
- [ ] **Step 4:** Commit `Fensterquellen rechnen selbst in Electrons Maß um`.

### Task 2: Windows-Fensterquelle

**Files:**
- Create: `desktop/windows/win32Select.mjs` (rein, ohne Systemaufrufe), `desktop/windows/win32.mjs` (koffi), `tests/win32-select.test.mjs`
- Modify: `desktop/windows/index.mjs` (Zweig `win32`), `package.json` (`koffi` in `dependencies`)

**Interfaces:**
- Produces: `selectWindows(raw, { ownPid, toDip }) → Array<{id,x,y,width,height}>` in `win32Select.mjs`.
  `raw` ist die Liste in **EnumWindows-Reihenfolge (vorn → hinten)** mit Einträgen
  `{ hwnd: string, visible: boolean, iconic: boolean, cloaked: boolean, toolWindow: boolean, titleLength: number, className: string, pid: number, frame: {left, top, right, bottom} | null }`.
  Ausgewählt wird: sichtbar, nicht minimiert, nicht cloaked, kein Werkzeugfenster, Titel nicht leer, `pid !== ownPid`, `frame` vorhanden mit Breite und Höhe > 0, Klasse nicht in `['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd']`. Ergebnis umgedreht (hinten → vorn), `id = hwnd`, Rechteck aus `frame` und durch `toDip`.
- Produces: `createWin32WindowSource({ onWindows, ownPid, toDip }) → Promise<{ refresh, close }>` in `win32.mjs`. Sammelt `raw` mit `EnumWindows`, `IsWindowVisible`, `IsIconic`, `GetWindowLongPtrW(GWL_EXSTYLE)` (`WS_EX_TOOLWINDOW = 0x80`), `GetWindowTextLengthW`, `GetClassNameW`, `GetWindowThreadProcessId`, `DwmGetWindowAttribute` mit `DWMWA_EXTENDED_FRAME_BOUNDS = 9` (Rechteck) und `DWMWA_CLOAKED = 14`; fragt alle 100 ms ab und meldet nur Änderungen (Vergleich der JSON-Darstellung wie in `x11.mjs`). Bei Fehlschlag von `DwmGetWindowAttribute` ist `frame = null`.

- [ ] **Step 1: Failing tests in `tests/win32-select.test.mjs`** (laufen unter Linux):
  - `wählt sichtbare Fenster und ordnet sie von hinten nach vorn`: raw `[B (vorn), A]` → Ergebnis-IDs `['A', 'B']`.
  - `lässt Schreibtisch, Taskleiste, Werkzeugfenster, cloaked, minimierte, titellose und eigene Fenster aus`: je ein Eintrag mit `className: 'Progman'`, `'WorkerW'`, `'Shell_TrayWnd'`, `toolWindow: true`, `cloaked: true`, `iconic: true`, `titleLength: 0`, `pid: ownPid`, plus ein gültiges → nur das gültige bleibt.
  - `überspringt Fenster ohne Rechteck oder mit Größe 0`: `frame: null` und `frame` mit `right === left` → ausgelassen, die übrigen bleiben.
  - `rechnet jedes Rechteck mit toDip um`: `toDip = (r) => ({ x: r.x / 1.5, y: r.y / 1.5, width: r.width / 1.5, height: r.height / 1.5 })`, frame `{left: 150, top: 300, right: 750, bottom: 900}` → `{ x: 100, y: 200, width: 400, height: 400 }`.
- [ ] **Step 2:** `node --test tests/win32-select.test.mjs` – FAIL (Modul fehlt).
- [ ] **Step 3:** `selectWindows` implementieren.
- [ ] **Step 4:** `node --test tests/win32-select.test.mjs` – PASS.
- [ ] **Step 5:** `koffi` hinzufügen (`npm install koffi`), `win32.mjs` schreiben; `index.mjs` lädt es nur unter `win32` per dynamischem Import. Unter Linux: `node -e "import('./desktop/windows/win32Select.mjs')"` lädt, `npm test` besteht.
- [ ] **Step 6:** Commit `Fensterquelle für Windows`.

### Task 3: Prüfprogramm für Fensterquellen und Nvidia-Einstellung ohne Starter

**Files:**
- Create: `tools/window-source-check.mjs` (läuft unter Electron)
- Modify: `desktop/main.mjs` (Selbst-Neustart), `package.json` (`"main": "desktop/main.mjs"`, Skript `desktop` → `electron desktop/main.mjs`)
- Delete: `desktop/start.mjs`; README-Stellen, die ihn nennen

**Interfaces:**
- Produces: `electron tools/window-source-check.mjs` – öffnet ein rahmenloses Fenster bei `(120, 140, 420, 300)` und darüber ein gerahmtes bei `(320, 240, 420, 300)`, wartet 1,5 s, startet `createWindowSource` mit dem `toDip` der Plattform und prüft: beide gefunden; gerahmtes nach dem rahmenlosen (weiter vorn); rahmenloses Rechteck = `getBounds()` ± 2 px; gerahmtes Rechteck liegt innerhalb von `getBounds()` und ist höchstens 16 px schmaler. Gibt `OK` oder die Abweichungen aus, Exit-Code 0/1.

- [ ] **Step 1:** Prüfprogramm schreiben und unter Linux laufen lassen: `./node_modules/.bin/electron tools/window-source-check.mjs` → `OK` (prüft das Programm selbst gegen die X11-Quelle; braucht funktionierende Grafik – solange der Treiber nach dem Update nicht passt, mit `--disable-gpu`).
- [ ] **Step 2:** Selbst-Neustart am Anfang von `main.mjs`, vor der Einzelinstanz-Sperre: unter Linux, wenn `process.env.__GL_YIELD` fehlt, `process.env.__GL_YIELD = 'USLEEP'`, `app.relaunch()`, `app.exit(0)`. Unter Windows nichts.
- [ ] **Step 3:** `desktop/start.mjs` entfernen, Skript `desktop` auf `electron desktop/main.mjs` umstellen.
- [ ] **Step 4:** Prüfen: `SQUIRREL_DEBUG=1 SQUIRREL_QUIT_AFTER=6 npm run desktop` meldet `Umgebung des Grafiktreibers: __GL_YIELD=USLEEP` und genau einmal `Eichhörnchen läuft` (braucht passenden Treiber; vorher mit `--disable-gpu` nur den Neustart prüfen).
- [ ] **Step 5:** Commit `Prüfprogramm für Fensterquellen; Treibereinstellung ohne Starter`.

### Task 4: Pakete mit electron-builder

**Files:**
- Create: `tools/render-icon.mjs`, `build/icon.png` (512 × 512)
- Modify: `package.json` (`build`-Abschnitt, Skripte `dist`, `dist:linux`, `dist:win`, `electron-builder` in `devDependencies`), `.gitignore` (`dist/`)

**Interfaces:**
- Produces: `npm run dist:linux` → `dist/filthycasual-squirrel_<version>_amd64.deb` und `dist/FilthyCasual-Squirrel-<version>.AppImage`; `npm run dist:win` (auf Windows) → `dist/FilthyCasual-Squirrel-Setup-<version>.exe`.
- `build.files`: `desktop/**`, `src/**`, `assets/**`, `tools/serve.mjs`, `package.json`; nicht `tests`, `docs`, `tools/*capture*`, `index.html`, `styles`.
- `build.artifactName`: Windows `${productName}-Setup-${version}.${ext}` mit Leerzeichen durch Bindestrich ersetzt, wie oben.

- [ ] **Step 1:** `tools/render-icon.mjs` aus dem bisherigen Ablauf (Overlay im Browser, `scale=1500`, durchsichtiger Grund, Tier steht) als dauerhaftes Werkzeug; erzeugt `build/icon.png` in 512 × 512. Bild ansehen.
- [ ] **Step 2:** `build`-Abschnitt und Skripte ergänzen, `electron-builder` installieren, `dist/` ignorieren.
- [ ] **Step 3:** `npm run dist:linux` → beide Dateien entstehen.
- [ ] **Step 4:** `.deb` entpacken (`dpkg-deb -c`) und prüfen: enthält `app.asar`, Menüeintrag, Symbol. AppImage mit `--appimage-extract` prüfen, dass `resources/app.asar` `desktop/overlay.html` enthält (`npx asar list`).
- [ ] **Step 5:** Gebautes Paket starten (`dist/linux-unpacked/filthycasual-squirrel`, `SQUIRREL_DEBUG=1 SQUIRREL_QUIT_AFTER=6`): meldet `Eichhörnchen läuft`; braucht passenden Treiber, sonst `--disable-gpu` nur zum Prüfen, dass die Seite aus `app.asar` lädt (keine Meldung `konnte nicht gestartet werden` außer WebGL).
- [ ] **Step 6:** Commit `Pakete für Linux und Windows mit electron-builder`.

### Task 5: Bau auf GitHub und Anleitung

**Files:**
- Create: `.github/workflows/pakete.yml`
- Modify: `README.md` (Abschnitt „Installieren“ für Freunde; „Starten“ der Schreibtischfassung)

**Interfaces:**
- Workflow löst aus bei `push` von Marken `v*` und per `workflow_dispatch`.
  - Job `tests` (`ubuntu-latest`, Node 22): `npm ci`, `npm test`.
  - Job `pakete` (braucht `tests`), Matrix `ubuntu-latest`/`windows-latest`: `npm ci`; nur Windows: `npx electron tools/window-source-check.mjs` (schlägt es fehl, weil der Rechner keine Arbeitsoberfläche hat, wird dieser Schritt mit `continue-on-error: true` markiert und das im Bericht genannt); `npx electron-builder --publish never` mit `--linux deb AppImage` bzw. `--win nsis`; Dateien aus `dist/*.{deb,AppImage,exe}` als Artefakt hochladen.
  - Job `release` (braucht `pakete`, nur bei Marke): Artefakte laden, `gh release create "$GITHUB_REF_NAME" <dateien> --title "FilthyCasual Squirrel $GITHUB_REF_NAME" --notes-file` mit kurzem Installationshinweis; `permissions: contents: write`.
- README „Installieren“: Windows (Installer starten, bei SmartScreen „Weitere Informationen“ → „Trotzdem ausführen“), Mint/Ubuntu (`.deb` doppelklicken), andere Linux (AppImage ausführbar machen; unter Ubuntu 24.04/Mint 22 vorher `sudo apt install libfuse2`), Beenden über das Leistensymbol; neue Version bauen: Version in `package.json` erhöhen, `git tag vX.Y.Z && git push --tags`.

- [ ] **Step 1:** Workflow schreiben, pushen, `gh workflow run pakete.yml`, `gh run watch` → alle Jobs grün außer gegebenenfalls dem Windows-Prüfschritt; Artefakte enthalten `.deb`, `.AppImage`, `.exe`.
- [ ] **Step 2:** Ausgabe des Windows-Prüfschritts lesen: `OK`, Abweichungen (dann Task 2 korrigieren) oder keine Arbeitsoberfläche.
- [ ] **Step 3:** README ergänzen, Version `0.1.0` in `package.json`, committen, Marke `v0.1.0` pushen; `gh release view v0.1.0` listet die drei Dateien.
- [ ] **Step 4:** Commit `Bau auf GitHub und Installationsanleitung` (vor der Marke).
