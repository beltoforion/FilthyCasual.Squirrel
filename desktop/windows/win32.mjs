// Fensterquelle für Windows: liest Lage, Größe und Reihenfolge der Programmfenster über
// die Fensterfunktionen von Windows (user32, dwmapi), aufgerufen mit koffi.
//
// Gemeldet wird je Fenster der sichtbare Rahmen. GetWindowRect zählt unter Windows 10/11
// einen unsichtbaren Griffrand von etwa 7 Pixeln mit; der Desktop Window Manager kennt den
// tatsächlich gezeichneten Rahmen (DWMWA_EXTENDED_FRAME_BOUNDS). Welche Fenster zählen,
// entscheidet win32Select.mjs.
//
// Windows meldet Fensteränderungen nur über eine Nachrichtenschleife; einfacher ist es,
// die Fenster alle 100 ms neu zu lesen. Das kostet bei üblicher Fensterzahl unter einer
// Millisekunde.

import koffi from 'koffi';
import { selectWindows } from './win32Select.mjs';

/** Abfrageabstand [ms]. */
const POLL_MS = 100;
const GWL_EXSTYLE = -20;
const WS_EX_TOOLWINDOW = 0x80;
/** Klickdurchlässig: Overlays anderer Programme (und die eigene Ebene) zählen nicht als Gelände. */
const WS_EX_TRANSPARENT = 0x20;
const DWMWA_EXTENDED_FRAME_BOUNDS = 9;
const DWMWA_CLOAKED = 14;

let api = null;

/** Systemfunktionen einmal binden. */
function bind() {
  if (api) return api;
  const user32 = koffi.load('user32.dll');
  const dwmapi = koffi.load('dwmapi.dll');
  const HWND = koffi.pointer('HWND', koffi.opaque());
  const RECT = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(HWND hwnd, intptr_t lParam)');
  api = {
    RECT,
    EnumWindows: user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)'),
    IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(HWND hWnd)'),
    IsIconic: user32.func('bool __stdcall IsIconic(HWND hWnd)'),
    GetWindowLongPtrW: user32.func('intptr_t __stdcall GetWindowLongPtrW(HWND hWnd, int nIndex)'),
    GetWindowTextLengthW: user32.func('int __stdcall GetWindowTextLengthW(HWND hWnd)'),
    GetClassNameW: user32.func('int __stdcall GetClassNameW(HWND hWnd, _Out_ uint16_t *lpClassName, int nMaxCount)'),
    GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(HWND hWnd, _Out_ uint32_t *lpdwProcessId)'),
    DwmGetRect: dwmapi.func('DwmGetWindowAttribute', 'int32', ['HWND', 'uint32', koffi.out(koffi.pointer(RECT)), 'uint32']),
    DwmGetInt: dwmapi.func('DwmGetWindowAttribute', 'int32', ['HWND', 'uint32', koffi.out(koffi.pointer('int32')), 'uint32']),
  };
  return api;
}

/** Rohe Daten eines Fensters für selectWindows. */
function describe(hwnd) {
  const a = api;
  const visible = a.IsWindowVisible(hwnd);
  const base = { hwnd: koffi.address(hwnd).toString(16), visible, iconic: false, cloaked: false, toolWindow: false, transparent: false, titleLength: 0, className: '', pid: 0, frame: null };
  if (!visible) return base; // Unsichtbare Fenster sind die meisten; sie brauchen keine weiteren Abfragen.
  const classBuffer = new Uint16Array(64);
  const classLength = a.GetClassNameW(hwnd, classBuffer, classBuffer.length);
  const pid = [0];
  a.GetWindowThreadProcessId(hwnd, pid);
  const cloaked = [0];
  const rect = {};
  const hasRect = a.DwmGetRect(hwnd, DWMWA_EXTENDED_FRAME_BOUNDS, rect, koffi.sizeof(a.RECT)) === 0;
  a.DwmGetInt(hwnd, DWMWA_CLOAKED, cloaked, 4);
  const exStyle = Number(a.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
  return {
    ...base,
    iconic: a.IsIconic(hwnd),
    cloaked: cloaked[0] !== 0,
    toolWindow: (exStyle & WS_EX_TOOLWINDOW) !== 0,
    transparent: (exStyle & WS_EX_TRANSPARENT) !== 0,
    titleLength: a.GetWindowTextLengthW(hwnd),
    className: String.fromCharCode(...classBuffer.subarray(0, Math.max(classLength, 0))),
    pid: pid[0],
    frame: hasRect ? { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom } : null,
  };
}

/** Alle Fenster der obersten Ebene in der Reihenfolge von EnumWindows (vorn zuerst). */
export function readRawWindows() {
  bind();
  const raw = [];
  api.EnumWindows((hwnd) => {
    raw.push(describe(hwnd));
    return true;
  }, 0);
  return raw;
}

/**
 * @param {object} options  onWindows(windows), ownPid, toDip – siehe index.mjs
 * @returns {Promise<{refresh:() => void, close:() => void}>}
 */
export async function createWin32WindowSource({ onWindows, ownPid, toDip }) {
  bind();
  let last = '';
  const read = () => {
    let windows;
    try {
      windows = selectWindows(readRawWindows(), { ownPid, toDip });
    } catch (error) {
      console.warn(`Fenster konnten nicht gelesen werden: ${error.message}`);
      return;
    }
    const key = JSON.stringify(windows);
    if (key !== last) {
      last = key;
      onWindows(windows);
    }
  };
  read();
  const timer = setInterval(read, POLL_MS);
  return { refresh: read, close: () => clearInterval(timer) };
}
