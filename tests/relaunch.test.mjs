// Prüft, wann und womit sich das installierte Paket für die Nvidia-Einstellung neu startet.
//   node --test tests/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relaunchTarget } from '../desktop/relaunch.mjs';

const deb = { platform: 'linux', isPackaged: true, env: {}, execPath: '/opt/FilthyCasual Squirrel/filthycasual-squirrel', exists: () => true };

test('startet ein installiertes Linux-Paket ohne Einstellung über sich selbst neu', () => {
  assert.equal(relaunchTarget(deb), deb.execPath);
});

test('kein Neustart unter Windows, beim Entwickeln oder wenn die Einstellung schon steht', () => {
  assert.equal(relaunchTarget({ ...deb, platform: 'win32' }), null);
  assert.equal(relaunchTarget({ ...deb, isPackaged: false }), null);
  assert.equal(relaunchTarget({ ...deb, env: { __GL_YIELD: 'USLEEP' } }), null);
});

test('eine AppImage startet über ihre eigene Datei neu', () => {
  const env = { APPIMAGE: '/home/ina/Squirrel.AppImage', APPDIR: '/tmp/.mount_SquirrABC' };
  assert.equal(relaunchTarget({ ...deb, env, execPath: '/tmp/.mount_SquirrABC/filthycasual-squirrel' }), env.APPIMAGE);
});

test('eine von einem anderen AppImage-Programm geerbte Angabe wird nicht verwendet', () => {
  // Gestartet aus dem Terminal eines AppImage-Editors: APPIMAGE gehört dem Editor.
  const env = { APPIMAGE: '/home/ina/Editor.AppImage', APPDIR: '/tmp/.mount_EditorXYZ' };
  assert.equal(relaunchTarget({ ...deb, env }), deb.execPath);
});

test('fehlt die Programmdatei, wird nicht neu gestartet', () => {
  assert.equal(relaunchTarget({ ...deb, exists: () => false }), null);
});
