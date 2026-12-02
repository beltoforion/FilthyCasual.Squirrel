// Prüft, ob der eingebaute Webserver Dateien im Projektordner erkennt – auch mit
// Windows-Pfaden, die er im installierten Windows-Paket bekommt.
//   node --test tests/

import assert from 'node:assert/strict';
import { posix, win32 } from 'node:path';
import { test } from 'node:test';
import { isInsideRoot } from '../tools/serve.mjs';

test('erkennt Dateien unter dem Wurzelordner, auch mit Windows-Pfaden', () => {
  const root = 'C:\\Users\\Ina\\AppData\\Local\\Programs\\FilthyCasual Squirrel\\resources\\app.asar';
  assert.equal(isInsideRoot(root, `${root}\\desktop\\overlay.html`, win32), true);
  assert.equal(isInsideRoot(root, root, win32), true);
  assert.equal(isInsideRoot('/opt/app/app.asar', '/opt/app/app.asar/desktop/overlay.html', posix), true);
});

test('weist Pfade außerhalb des Wurzelordners ab', () => {
  const root = 'C:\\Programme\\app.asar';
  assert.equal(isInsideRoot(root, 'C:\\Programme\\app.asar.unpacked\\x.js', win32), false);
  assert.equal(isInsideRoot(root, 'C:\\Windows\\win.ini', win32), false);
  assert.equal(isInsideRoot(root, 'D:\\app.asar\\x', win32), false);
  assert.equal(isInsideRoot('/opt/app', '/opt/app-other/x', posix), false);
  assert.equal(isInsideRoot('/opt/app', '/etc/passwd', posix), false);
});
