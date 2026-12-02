// Brücke zwischen der Electron-Ebene und der Seite: Die Seite erhält Arbeitsfläche,
// Fenster und Mauszeiger, sonst nichts.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopHost', {
  /** Arbeitsfläche, Fenster (hinten → vorn) und Maßstab; Pixel relativ zur Ebene. */
  onDesk: (listener) => ipcRenderer.on('desk', (_event, desk) => listener(desk)),
  /** Mauszeiger [x, y] in Pixeln relativ zur Ebene. */
  onCursor: (listener) => ipcRenderer.on('cursor', (_event, point) => listener(point)),
  /** Die Tiere sollen von vorn beginnen (im Untätigkeits-Modus, wenn die Ebene wieder erscheint). */
  onRestart: (listener) => ipcRenderer.on('restart', () => listener()),
  ready: () => ipcRenderer.send('overlay-ready'),
  report: (info) => ipcRenderer.send('overlay-report', info),
});
