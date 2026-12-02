// Auswahl der Windows-Fenster, die als Gelände zählen. Ohne Systemaufrufe, damit sie sich
// auch unter Linux prüfen lässt; die rohen Daten sammelt win32.mjs.

/**
 * Fensterklassen der Windows-Oberfläche, die sichtbar sind, aber kein Programmfenster:
 * Schreibtisch (Progman, WorkerW) und Taskleisten.
 */
const SHELL_CLASSES = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd']);

/**
 * @param {Array<{hwnd:string, visible:boolean, iconic:boolean, cloaked:boolean, toolWindow:boolean,
 *   transparent:boolean,
 *   titleLength:number, className:string, pid:number,
 *   frame:{left:number, top:number, right:number, bottom:number}|null}>} raw
 *   Fenster in der Reihenfolge von EnumWindows (vorn zuerst); `frame` ist der sichtbare
 *   Rahmen in Bildschirmpixeln, null wenn das Fenster inzwischen geschlossen ist;
 *   `transparent`: klickdurchlässig (WS_EX_TRANSPARENT), etwa Overlays anderer Programme
 * @param {object} options  ownPid: Fenster dieses Prozesses auslassen;
 *   toDip: Rechteck in Electrons Maß umrechnen (ohne Angabe unverändert)
 * @returns {Array<{id:string, x:number, y:number, width:number, height:number}>} hinten → vorn
 */
export function selectWindows(raw, { ownPid, toDip = (rect) => rect } = {}) {
  const chosen = [];
  for (const win of raw) {
    if (!win.visible || win.iconic || win.cloaked || win.toolWindow || win.transparent || win.titleLength === 0) continue;
    if (win.pid === ownPid || SHELL_CLASSES.has(win.className) || !win.frame) continue;
    const { left, top, right, bottom } = win.frame;
    if (right <= left || bottom <= top) continue;
    chosen.push({ id: win.hwnd, ...toDip({ x: left, y: top, width: right - left, height: bottom - top }) });
  }
  return chosen.reverse();
}
