// Fensterquelle für X11: liest Lage, Größe und Reihenfolge der sichtbaren Fenster über die
// EWMH-Eigenschaften des Fenstermanagers (_NET_CLIENT_LIST_STACKING usw.).
//
// Gemeldet wird je Fenster das sichtbare Rechteck samt Rahmen in Bildschirmpixeln:
//   – Zeichnet der Fenstermanager den Rahmen, kommt er über _NET_FRAME_EXTENTS hinzu.
//   – Zeichnet das Programm ihn selbst (GTK), ist sein Fenster um einen unsichtbaren
//     Schattenrand größer; _GTK_FRAME_EXTENTS nennt diesen Rand, er wird abgezogen.
// Minimierte Fenster, Fenster anderer Arbeitsflächen, Schreibtisch und Leisten fehlen.

import x11 from 'x11';

const ATOM_NAMES = [
  '_NET_CLIENT_LIST_STACKING',
  '_NET_CURRENT_DESKTOP',
  '_NET_WM_DESKTOP',
  '_NET_WM_STATE',
  '_NET_WM_STATE_HIDDEN',
  '_NET_WM_WINDOW_TYPE',
  '_NET_WM_WINDOW_TYPE_DESKTOP',
  '_NET_WM_WINDOW_TYPE_DOCK',
  '_NET_WM_PID',
  '_NET_FRAME_EXTENTS',
  '_GTK_FRAME_EXTENTS',
];
/** Wert von _NET_WM_DESKTOP für Fenster, die auf allen Arbeitsflächen liegen. */
const ALL_DESKTOPS = 0xffffffff;
/** Ohne Ereignis wird spätestens nach dieser Zeit neu gelesen [ms]. */
const FALLBACK_POLL_MS = 1000;

const cardinals = (prop) => {
  const values = [];
  if (prop?.data) for (let i = 0; i + 4 <= prop.data.length; i += 4) values.push(prop.data.readUInt32LE(i));
  return values;
};

/**
 * @param {object} options
 * @param {(windows:Array<{id:string,x:number,y:number,width:number,height:number}>) => void} options.onWindows
 *        wird mit den Fenstern von hinten nach vorn aufgerufen, sobald sich etwas ändert
 * @param {number} [options.ownPid]  Fenster dieses Prozesses (die eigene Ebene) auslassen
 * @param {(rect:object) => object} [options.toDip]  rechnet ein Rechteck { x, y, width, height }
 *        aus Bildschirmpixeln in Electrons Maß um; ohne Angabe bleibt es unverändert
 * @returns {Promise<{refresh:() => void, close:() => void}>}
 */
export function createX11WindowSource({ onWindows, ownPid, toDip = (rect) => rect }) {
  return new Promise((resolveSource, rejectSource) => {
    const client = x11.createClient((error, display) => {
      if (error) return rejectSource(error);
      const X = display.client;
      const root = display.screen[0].root;
      const call = (name, ...args) =>
        new Promise((resolve) => X[name](...args, (err, result) => resolve(err ? null : result)));
      const property = (wid, atom) => call('GetProperty', 0, wid, atom, 0, 0, 64);
      let atoms = {};
      let reading = false;
      let again = false;
      let last = '';
      let closed = false;

      async function readWindow(wid, currentDesktop) {
        const [type, state, desktop, pid, frame, gtk, geometry, origin] = await Promise.all([
          property(wid, atoms._NET_WM_WINDOW_TYPE),
          property(wid, atoms._NET_WM_STATE),
          property(wid, atoms._NET_WM_DESKTOP),
          property(wid, atoms._NET_WM_PID),
          property(wid, atoms._NET_FRAME_EXTENTS),
          property(wid, atoms._GTK_FRAME_EXTENTS),
          call('GetGeometry', wid),
          call('TranslateCoordinates', wid, root, 0, 0),
        ]);
        if (!geometry || !origin) return null; // Fenster ist inzwischen verschwunden
        const types = cardinals(type);
        if (types.includes(atoms._NET_WM_WINDOW_TYPE_DESKTOP) || types.includes(atoms._NET_WM_WINDOW_TYPE_DOCK)) return null;
        if (cardinals(state).includes(atoms._NET_WM_STATE_HIDDEN)) return null;
        const [onDesktop] = cardinals(desktop);
        if (onDesktop !== undefined && onDesktop !== ALL_DESKTOPS && onDesktop !== currentDesktop) return null;
        if (ownPid && cardinals(pid)[0] === ownPid) return null;
        const [fl = 0, fr = 0, ft = 0, fb = 0] = cardinals(frame);
        const [gl = 0, gr = 0, gt = 0, gb = 0] = cardinals(gtk);
        return {
          id: wid.toString(16),
          x: origin.destX - fl + gl,
          y: origin.destY - ft + gt,
          width: geometry.width + fl + fr - gl - gr,
          height: geometry.height + ft + fb - gt - gb,
        };
      }

      async function read() {
        if (closed) return;
        if (reading) {
          again = true;
          return;
        }
        reading = true;
        try {
          const [stacking, desktop] = await Promise.all([
            call('GetProperty', 0, root, atoms._NET_CLIENT_LIST_STACKING, 0, 0, 4096),
            property(root, atoms._NET_CURRENT_DESKTOP),
          ]);
          const [currentDesktop] = cardinals(desktop);
          const windows = (await Promise.all(cardinals(stacking).map((wid) => readWindow(wid, currentDesktop))))
            .filter((win) => win && win.width > 0 && win.height > 0)
            .map(({ id, ...rect }) => ({ id, ...toDip(rect) }));
          const key = JSON.stringify(windows);
          if (key !== last) {
            last = key;
            onWindows(windows);
          }
        } finally {
          reading = false;
          if (again) {
            again = false;
            read();
          }
        }
      }

      // Verschieben, Öffnen, Schließen und Umsortieren melden sich als Ereignisse am Wurzelfenster.
      X.on('event', (event) => {
        if (['ConfigureNotify', 'MapNotify', 'UnmapNotify', 'DestroyNotify', 'PropertyNotify', 'ReparentNotify'].includes(event.name)) read();
      });
      X.on('error', () => {}); // z. B. BadWindow, wenn ein Fenster während des Lesens schließt
      const timer = setInterval(read, FALLBACK_POLL_MS);

      Promise.all(ATOM_NAMES.map((name) => call('InternAtom', false, name))).then((ids) => {
        atoms = Object.fromEntries(ATOM_NAMES.map((name, i) => [name, ids[i]]));
        X.ChangeWindowAttributes(root, { eventMask: x11.eventMask.SubstructureNotify | x11.eventMask.PropertyChange });
        read();
        resolveSource({
          refresh: read,
          close() {
            closed = true;
            clearInterval(timer);
            X.terminate?.();
            client.close?.();
          },
        });
      });
    });
    client.on?.('error', rejectSource);
  });
}

// Direkter Aufruf zum Prüfen: node desktop/windows/x11.mjs
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop()) && process.argv[1].includes('x11')) {
  const source = await createX11WindowSource({
    onWindows: (windows) => console.log(`${windows.length} Fenster (hinten → vorn):`, JSON.stringify(windows)),
  });
  setTimeout(() => {
    source.close();
    process.exit(0);
  }, Number(process.argv[2] ?? 800));
}
