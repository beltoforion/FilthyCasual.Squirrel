// Prüft die Auswahl der Windows-Fenster ohne Windows: Die Fensterquelle sammelt rohe
// Fensterdaten, selectWindows entscheidet, welche als Gelände zählen und in welcher Reihenfolge.
//   node --test tests/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { selectWindows } from '../desktop/windows/win32Select.mjs';

const OWN_PID = 4242;
/** Ein gewöhnliches, sichtbares Programmfenster; einzelne Felder lassen sich überschreiben. */
const raw = (hwnd, overrides = {}) => ({
  hwnd,
  visible: true,
  iconic: false,
  cloaked: false,
  toolWindow: false,
  transparent: false,
  titleLength: 12,
  className: 'Notepad',
  pid: 100,
  frame: { left: 100, top: 100, right: 500, bottom: 400 },
  ...overrides,
});
const ids = (list) => list.map((win) => win.id);

test('wählt sichtbare Fenster und ordnet sie von hinten nach vorn', () => {
  // EnumWindows liefert vorn zuerst.
  const result = selectWindows([raw('B'), raw('A')], { ownPid: OWN_PID });
  assert.deepEqual(ids(result), ['A', 'B']);
  assert.deepEqual(result[1], { id: 'B', x: 100, y: 100, width: 400, height: 300 });
});

test('lässt Schreibtisch, Taskleiste, Werkzeugfenster, cloaked, minimierte, titellose und eigene Fenster aus', () => {
  const result = selectWindows(
    [
      raw('desk', { className: 'Progman' }),
      raw('wall', { className: 'WorkerW' }),
      raw('bar', { className: 'Shell_TrayWnd' }),
      raw('bar2', { className: 'Shell_SecondaryTrayWnd' }),
      raw('tool', { toolWindow: true }),
      raw('cloak', { cloaked: true }),
      raw('min', { iconic: true }),
      raw('hidden', { visible: false }),
      raw('untitled', { titleLength: 0 }),
      raw('mine', { pid: OWN_PID }),
      raw('ok'),
    ],
    { ownPid: OWN_PID },
  );
  assert.deepEqual(ids(result), ['ok']);
});

test('überspringt Fenster ohne Rechteck oder mit Größe 0', () => {
  const result = selectWindows(
    [raw('gone', { frame: null }), raw('flat', { frame: { left: 10, top: 10, right: 10, bottom: 80 } }), raw('ok')],
    { ownPid: OWN_PID },
  );
  assert.deepEqual(ids(result), ['ok']);
});

test('rechnet jedes Rechteck mit toDip um', () => {
  const toDip = (r) => ({ x: r.x / 1.5, y: r.y / 1.5, width: r.width / 1.5, height: r.height / 1.5 });
  const result = selectWindows([raw('w', { frame: { left: 150, top: 300, right: 750, bottom: 900 } })], { ownPid: OWN_PID, toDip });
  assert.deepEqual(result, [{ id: 'w', x: 100, y: 200, width: 400, height: 400 }]);
});

test('lässt unsichtbare, klickdurchlässige Ebenen anderer Programme aus', () => {
  // Etwa Overlays von Grafiktreibern oder Aufnahmeprogrammen: sichtbar, mit Titel, über den
  // ganzen Bildschirm – sie würden alle Fensterkanten dahinter verdecken.
  const overlay = raw('overlay', { transparent: true, frame: { left: 0, top: 0, right: 1920, bottom: 1080 } });
  assert.deepEqual(ids(selectWindows([overlay, raw('ok')], { ownPid: OWN_PID })), ['ok']);
});
