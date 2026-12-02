// Prüft die Fensterquelle des laufenden Systems an zwei Fenstern mit bekannter Lage.
//
//   electron tools/window-source-check.mjs        → "OK" (Exit 0) oder die Abweichungen (Exit 1)
//
// Geöffnet werden ein rahmenloses Fenster und darüber ein gerahmtes. Die Fensterquelle muss
// beide melden, das gerahmte weiter vorn; das rahmenlose genau an seiner Stelle. Beim
// gerahmten unterscheiden sich die Systeme: Unter Windows zählt Electrons Fenstergröße einen
// unsichtbaren Griffrand mit, den die Fensterquelle weglässt; unter Linux zeichnet der
// Fenstermanager Rahmen und Titelleiste außerhalb dieser Größe. Jede Kante darf deshalb um
// den Rand (16 Pixel) abweichen, die Oberkante um eine Titelleiste mehr (48 Pixel). Läuft unter Linux (X11) und Windows; auf dem Windows-Rechner von GitHub prüft
// es die Windows-Fensterquelle, die hier sonst niemand starten kann.

import { app, BrowserWindow, screen } from 'electron';
import { createWindowSource } from '../desktop/windows/index.mjs';

const BOUNDS = Object.freeze({
  plain: Object.freeze({ x: 120, y: 140, width: 420, height: 300 }),
  framed: Object.freeze({ x: 320, y: 240, width: 420, height: 300 }),
});
const TOLERANCE_PX = 2;
const FRAME_PX = 16;
const TITLE_BAR_PX = 48;

function toDip(rect) {
  if (process.platform === 'win32') return screen.screenToDipRect(null, rect);
  const unit = 1 / screen.getPrimaryDisplay().scaleFactor;
  return { x: rect.x * unit, y: rect.y * unit, width: rect.width * unit, height: rect.height * unit };
}

async function check() {
  const open = (bounds, frame, title) => {
    const win = new BrowserWindow({ ...bounds, frame, show: false, title, backgroundColor: '#557799' });
    win.loadURL(`data:text/html,<title>${title}</title><body style="background:%23557799">`);
    win.once('ready-to-show', () => win.show());
    return win;
  };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Auf langsamen Bau-Rechnern erscheinen Fenster erst nach Sekunden: warten, bis sie sichtbar sind.
  const shown = async (win) => {
    for (let i = 0; i < 100 && !win.isVisible(); i++) await wait(100);
  };
  const plain = open(BOUNDS.plain, false, 'Fensterprobe rahmenlos');
  await shown(plain);
  const framed = open(BOUNDS.framed, true, 'Fensterprobe gerahmt');
  await shown(framed);
  framed.focus();
  await wait(500);

  const expected = { plain: plain.getBounds(), framed: framed.getBounds() };
  let latest = null;
  const source = await createWindowSource({ onWindows: (list) => (latest = list), toDip });

  const problems = [];
  const near = (a, b) => Math.abs(a - b) <= TOLERANCE_PX;
  const findAt = (bounds, exact) =>
    (latest ?? []).findIndex((win) =>
      exact
        ? near(win.x, bounds.x) && near(win.y, bounds.y) && near(win.width, bounds.width) && near(win.height, bounds.height)
        : Math.abs(win.x - bounds.x) <= FRAME_PX &&
          Math.abs(win.x + win.width - (bounds.x + bounds.width)) <= FRAME_PX &&
          Math.abs(win.y + win.height - (bounds.y + bounds.height)) <= FRAME_PX &&
          Math.abs(win.y - bounds.y) <= TITLE_BAR_PX,
    );
  // Bis zu drei Sekunden lang nachlesen, bis beide Fenster gemeldet sind.
  for (let i = 0; i < 30 && (findAt(expected.plain, true) < 0 || findAt(expected.framed, false) < 0); i++) {
    await wait(100);
    source.refresh();
  }
  source.close();
  const plainAt = findAt(expected.plain, true);
  const framedAt = findAt(expected.framed, false);
  if (plainAt < 0) problems.push(`rahmenloses Fenster ${JSON.stringify(expected.plain)} nicht gemeldet`);
  if (framedAt < 0) problems.push(`gerahmtes Fenster ${JSON.stringify(expected.framed)} nicht gemeldet`);
  if (plainAt >= 0 && framedAt >= 0 && framedAt < plainAt) problems.push('Reihenfolge falsch: gerahmtes Fenster liegt vorn, wurde aber weiter hinten gemeldet');
  console.log(`System: ${process.platform}, Skalierung ${screen.getPrimaryDisplay().scaleFactor}`);
  console.log(`erwartet: ${JSON.stringify(expected)}`);
  console.log(`gemeldet (hinten → vorn): ${JSON.stringify(latest)}`);
  console.log(problems.length ? `FEHLER:\n  ${problems.join('\n  ')}` : 'OK');
  if (problems.length && process.platform === 'win32') {
    // Zur Fehlersuche: alle sichtbaren Fenster mit ihren Merkmalen, vor der Auswahl.
    const { readRawWindows } = await import('../desktop/windows/win32.mjs');
    for (const win of readRawWindows().filter((w) => w.visible)) console.log(`roh: ${JSON.stringify(win)}`);
  }
  return problems.length === 0;
}

app.whenReady().then(async () => {
  let ok = false;
  try {
    ok = await check();
  } catch (error) {
    console.log(`FEHLER: ${error.stack ?? error.message}`);
  }
  app.exit(ok ? 0 : 1);
});
