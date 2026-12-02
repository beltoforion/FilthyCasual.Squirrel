// Electron-Ebene der Schreibtischfassung: ein durchsichtiges Fenster über allen
// Bildschirmen, das immer oben liegt und Mausklicks durchlässt. Es zeigt nur das Tier.
//
// Dieser Prozess kennt den Schreibtisch und sonst nichts von der Studie: Er meldet der
// Seite die Arbeitsfläche, die sichtbaren Fenster und den Mauszeiger.
//
// Beim Entwickeln wird über desktop/start.mjs gestartet, das die Umgebung für den
// Grafiktreiber setzt; das installierte Paket startet main.mjs direkt (siehe relaunchForDriver):
//   npm run desktop
//   SQUIRREL_SCALE=700 npm run desktop     Bildschirmpixel je Meter (Größe des Tiers)

import { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage, powerMonitor, screen } from 'electron';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../tools/serve.mjs';
import { relaunchTarget } from './relaunch.mjs';
import { DEFAULT_SETTINGS, MAX_SQUIRRELS, readSettings } from './settings.mjs';
import { createWindowSource } from './windows/index.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

// Beim Entwickeln heißt die Anwendung sonst "Electron" und legt ihre Daten woanders ab als
// das installierte Paket – die gemerkten Einstellungen lägen dann in zwei Dateien. Der Name
// muss stehen, bevor zum ersten Mal nach einem Pfad gefragt wird.
app.setName('FilthyCasual Squirrel');

// Notbetrieb ohne Grafikbeschleunigung (etwa wenn Treiber und Kernmodul nach einem Update
// nicht zusammenpassen): SQUIRREL_SOFTWARE=1 zeichnet mit SwiftShader auf dem Prozessor.
if (process.env.SQUIRREL_SOFTWARE === '1') {
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
}
/** Bildschirmpixel je Meter: 600 zeigt das Tier etwa 130 Pixel lang (ohne Schwanz). */
const PIXELS_PER_METER = Number(process.env.SQUIRREL_SCALE ?? 600);
/** So oft wird der Mauszeiger abgefragt [ms]. */
const CURSOR_POLL_MS = 16;
/** Zum Prüfen: beendet sich nach dieser Zeit von selbst [s]; mit SQUIRREL_DEBUG=1 meldet die Seite ihren Stand. */
const QUIT_AFTER_S = Number(process.env.SQUIRREL_QUIT_AFTER ?? 0);
const DEBUG = process.env.SQUIRREL_DEBUG === '1';
/**
 * Zum Messen der Auslastung: SQUIRREL_AUTOPILOT=1 führt den Zeiger selbsttätig am Boden hin
 * und her (das Tier rennt dann ununterbrochen), SQUIRREL_AREA="x,y,breite,höhe" beschränkt
 * die Ebene auf einen Ausschnitt.
 */
const AUTOPILOT = process.env.SQUIRREL_AUTOPILOT === '1';
const AREA_OVERRIDE = process.env.SQUIRREL_AREA?.split(',').map(Number);
/**
 * Im Untätigkeits-Modus erscheinen die Tiere erst nach so vielen Sekunden ohne Eingabe
 * und verschwinden bei der nächsten wieder. So oft wird nachgesehen.
 */
const IDLE_APPEAR_S = Number(process.env.SQUIRREL_IDLE_AFTER ?? 180);
const IDLE_POLL_MS = 1000;

let overlay = null;
let tray = null;
let windowSource = null;
let area = null;
let windows = [];
let showTerrain = process.env.SQUIRREL_TERRAIN === '1';
let pageReady = false;
/** Im Untätigkeits-Modus: ob die Ebene gerade zu sehen ist. */
let onStage = true;

/**
 * Gemerkte Einstellungen neben den übrigen Daten des Programms. Nur was im Leistenmenü
 * steht; alles andere kommt über die Umgebung und gilt nur für den Lauf.
 */
const settings = { ...DEFAULT_SETTINGS };
const settingsFile = () => join(app.getPath('userData'), 'einstellungen.json');

function loadSettings() {
  let stored = null;
  try {
    stored = readFileSync(settingsFile(), 'utf8');
  } catch {
    // Beim ersten Start gibt es die Datei noch nicht; dann gelten die Vorgaben.
  }
  Object.assign(settings, readSettings(stored, process.env));
  if (DEBUG) console.log(`Einstellungen aus ${settingsFile()}: ${stored ? JSON.stringify(stored) : '(keine Datei)'} → ${JSON.stringify(settings)}`);
}

function saveSettings() {
  try {
    writeFileSync(settingsFile(), `${JSON.stringify(settings, null, 2)}\n`);
  } catch (error) {
    console.warn(`Einstellung konnte nicht gemerkt werden: ${error.message}`);
  }
}

/** Umfassendes Rechteck der Arbeitsflächen aller Bildschirme. */
function workArea() {
  if (AREA_OVERRIDE?.length === 4) {
    const [x, y, width, height] = AREA_OVERRIDE;
    return { x, y, width, height };
  }
  const areas = screen.getAllDisplays().map((display) => display.workArea);
  const left = Math.min(...areas.map((a) => a.x));
  const top = Math.min(...areas.map((a) => a.y));
  const right = Math.max(...areas.map((a) => a.x + a.width));
  const bottom = Math.max(...areas.map((a) => a.y + a.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Bildschirmpixel → Electrons Maß (DIP). Windows skaliert je Bildschirm verschieden und
 * rechnet selbst um; unter X11 gilt ein Faktor für alle Bildschirme.
 */
function toDip(rect) {
  if (process.platform === 'win32') return screen.screenToDipRect(null, rect);
  const unit = 1 / screen.getPrimaryDisplay().scaleFactor;
  return { x: rect.x * unit, y: rect.y * unit, width: rect.width * unit, height: rect.height * unit };
}

/** Stand an die Seite melden; Koordinaten relativ zur Ebene. */
function publishDesk() {
  if (!overlay || !pageReady) return;
  overlay.webContents.send('desk', {
    area: { x: 0, y: 0, width: area.width, height: area.height },
    windows: windows.map((win) => ({ ...win, x: win.x - area.x, y: win.y - area.y })),
    pixelsPerMeter: PIXELS_PER_METER,
    showTerrain,
    squirrels: settings.squirrels,
    debug: DEBUG,
  });
}

/**
 * Ebene zeigen oder verbergen (Untätigkeits-Modus). Beim Erscheinen beginnen die Tiere von
 * vorn, damit sie vom Bildschirmrand hereinkommen und nicht mitten im Bild auftauchen.
 */
function setOnStage(visible) {
  if (visible === onStage || !overlay || overlay.isDestroyed()) return;
  onStage = visible;
  if (DEBUG) console.log(`Ebene ${visible ? 'erscheint' : 'verschwindet'} (Untätigkeit ${powerMonitor.getSystemIdleTime()} s)`);
  if (visible) {
    overlay.showInactive();
    overlay.setAlwaysOnTop(true, 'screen-saver');
    if (pageReady) overlay.webContents.send('restart');
  } else {
    overlay.hide();
  }
}

function fitToScreens() {
  area = workArea();
  overlay?.setBounds(area);
  publishDesk();
}

function buildMenu() {
  const minutes = Math.round(IDLE_APPEAR_S / 60);
  return Menu.buildFromTemplate([
      {
        label: 'Ein Eichhörnchen',
        type: 'radio',
        checked: settings.squirrels === 1,
        click: () => setSquirrels(1),
      },
      {
        label: 'Zwei Eichhörnchen, die sich jagen',
        type: 'radio',
        checked: settings.squirrels === 2,
        click: () => setSquirrels(2),
      },
      { type: 'separator' },
      {
        label: `Erst nach ${minutes} Minuten Untätigkeit`,
        type: 'checkbox',
        checked: settings.idleOnly,
        click: (item) => setIdleOnly(item.checked),
      },
      {
        label: 'Gelände anzeigen',
        type: 'checkbox',
        checked: showTerrain,
        click: (item) => {
          showTerrain = item.checked;
          publishDesk();
        },
      },
    { type: 'separator' },
    { label: 'Beenden', click: () => app.quit() },
  ]);
}

/** Menü neu aufbauen, wenn sich eine Einstellung nicht über das Menü selbst geändert hat. */
function refreshMenu() {
  tray?.setContextMenu(buildMenu());
}

function createTray() {
  tray = new Tray(nativeImage.createFromPath(join(HERE, 'icon.png')));
  tray.setToolTip('Eichhörnchen');
  tray.setContextMenu(buildMenu());
}

/** Anzahl der Tiere ändern, merken und der Seite melden. */
function setSquirrels(count) {
  if (settings.squirrels === count) return;
  settings.squirrels = count;
  saveSettings();
  publishDesk();
}

/** Untätigkeits-Modus ein- oder ausschalten. Beim Ausschalten kommen die Tiere sofort. */
function setIdleOnly(enabled) {
  settings.idleOnly = enabled;
  saveSettings();
  if (!enabled) setOnStage(true);
  else setOnStage(powerMonitor.getSystemIdleTime() >= IDLE_APPEAR_S);
}

/**
 * Untätigkeit beobachten. getSystemIdleTime zählt Sekunden ohne Tastatur und Maus; unter
 * Linux braucht es dafür X11 (unter Wayland bleibt der Wert 0 und die Tiere kämen nie).
 */
function watchIdle() {
  setInterval(() => {
    if (!settings.idleOnly) return;
    let idle = 0;
    try {
      idle = powerMonitor.getSystemIdleTime();
    } catch (error) {
      console.warn(`Untätigkeit ist nicht ablesbar: ${error.message} Die Tiere bleiben sichtbar.`);
      settings.idleOnly = false;
      setOnStage(true);
      refreshMenu();
      return;
    }
    setOnStage(idle >= IDLE_APPEAR_S);
  }, IDLE_POLL_MS);
}

async function start() {
  loadSettings();
  area = workArea();
  overlay = new BrowserWindow({
    ...area,
    transparent: true,
    backgroundColor: '#00000000',
    frame: false,
    hasShadow: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    resizable: false,
    movable: false,
    fullscreenable: false,
    show: false,
    webPreferences: { preload: join(HERE, 'preload.cjs'), backgroundThrottling: false },
  });
  overlay.setIgnoreMouseEvents(true);
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.on('closed', () => app.quit());
  overlay.webContents.on('render-process-gone', () => app.quit());

  ipcMain.on('overlay-ready', () => {
    pageReady = true;
    publishDesk();
  });
  ipcMain.on('overlay-report', (_event, info) => {
    if (info.error) {
      console.error(`Das Eichhörnchen konnte nicht gestartet werden: ${info.error}`);
      app.exit(1);
    } else if (info.status) {
      console.log(JSON.stringify(info.status));
    } else if (info.ready) {
      // Windows 11 steckt ein neues Leistensymbol erst in den Überlauf, wo es niemand sucht.
      const trayHint = process.platform === 'win32' ? 'das Symbol in der Leiste (zunächst im Überlauf hinter dem Pfeil)' : 'das Symbol in der Leiste';
      console.log(`Eichhörnchen läuft (${area.width}×${area.height} Pixel, ${windows.length} Fenster). Beenden über ${trayHint} oder Strg+C.`);
      if (DEBUG) console.log(`Umgebung des Grafiktreibers: __GL_YIELD=${process.env.__GL_YIELD ?? '(nicht gesetzt)'}`);
    }
  });

  // Die Seite wird wie die Studie über den kleinen lokalen Webserver geladen.
  const { server, port } = await startServer(0);
  app.on('quit', () => server.close());
  await overlay.loadURL(`http://127.0.0.1:${port}/desktop/overlay.html`);
  overlay.showInactive();
  // Manche Fenstermanager verkleinern ein neues Fenster auf einen Bildschirm; die Größe erneut setzen.
  overlay.setBounds(area);
  // Im Untätigkeits-Modus bleibt die Ebene verborgen, bis lange genug nichts geschah.
  if (settings.idleOnly) setOnStage(false);

  try {
    windowSource = await createWindowSource({
      ownPid: process.pid,
      toDip,
      onWindows: (list) => {
        windows = list;
        publishDesk();
      },
    });
  } catch (error) {
    console.warn(`Fenster werden nicht erkannt: ${error.message} Das Tier läuft nur am Bildschirmrand.`);
  }

  let lastCursor = '';
  setInterval(() => {
    // Verborgen braucht die Seite den Zeiger nicht; sie fällt dann von selbst in die Ruhe.
    if (!pageReady || !onStage || overlay.isDestroyed()) return;
    const sweep = 0.5 + 0.45 * Math.sin(Date.now() / 900);
    const point = AUTOPILOT
      ? { x: Math.round(area.x + area.width * sweep), y: area.y + area.height - 10 }
      : screen.getCursorScreenPoint();
    const key = `${point.x},${point.y}`;
    if (key === lastCursor) return;
    lastCursor = key;
    overlay.webContents.send('cursor', [point.x - area.x, point.y - area.y]);
  }, CURSOR_POLL_MS);

  for (const event of ['display-added', 'display-removed', 'display-metrics-changed']) screen.on(event, fitToScreens);
  try {
    createTray();
  } catch (error) {
    console.warn(`Kein Symbol in der Leiste: ${error.message} Beenden mit Strg+C.`);
  }
  watchIdle();
  if (QUIT_AFTER_S > 0) setTimeout(() => app.quit(), QUIT_AFTER_S * 1000);
}

/**
 * Der Nvidia-Treiber wartet auf das nächste Bild sonst in einer Schleife, die einen ganzen
 * Prozessorkern belegt; mit __GL_YIELD=USLEEP legt er sich schlafen. Die Einstellung muss
 * stehen, bevor Electron seinen Grafikprozess startet. Beim Entwickeln setzt sie
 * desktop/start.mjs; im installierten Paket gibt es diesen Starter nicht, dort startet sich
 * die Anwendung einmal selbst neu (wann und womit: relaunch.mjs). app.relaunch() gibt eine
 * erst hier gesetzte Variable nicht weiter; der neue Prozess wird deshalb selbst gestartet.
 */
function relaunchForDriver() {
  if (DEBUG) console.log(`Start ${process.pid}: __GL_YIELD=${process.env.__GL_YIELD ?? '(fehlt)'}, Paket=${app.isPackaged}, APPIMAGE=${process.env.APPIMAGE ?? '-'}`);
  const executable = relaunchTarget({
    platform: process.platform,
    isPackaged: app.isPackaged,
    env: process.env,
    execPath: process.execPath,
    exists: existsSync,
  });
  if (!executable) return false;
  spawn(executable, process.argv.slice(1), {
    env: { ...process.env, __GL_YIELD: 'USLEEP' },
    detached: true,
    stdio: 'inherit',
  }).unref();
  app.exit(0);
  return true;
}

if (relaunchForDriver()) {
  // Die neu gestartete Anwendung übernimmt.
} else if (!app.requestSingleInstanceLock()) {
  console.log('Das Eichhörnchen läuft bereits.');
  app.quit();
} else {
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', () => windowSource?.close());
  app.whenReady().then(start).catch((error) => {
    console.error(error);
    app.exit(1);
  });
}
