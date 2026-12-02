// Prüft, welche Einstellungen des Leistenmenüs gelten: gemerkte Datei, Vorgaben, Umgebung.
//   node --test tests/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DEFAULT_SETTINGS, MAX_SQUIRRELS, readSettings } from '../desktop/settings.mjs';

test('Ohne Datei gelten die Vorgaben: ein Tier, immer sichtbar', () => {
  assert.deepEqual(readSettings(null), { squirrels: 1, idleOnly: false });
  assert.deepEqual(readSettings(null), { ...DEFAULT_SETTINGS });
});

test('Eine beschädigte oder leere Datei wirft nicht, sondern fällt auf die Vorgaben zurück', () => {
  for (const broken of ['', '{', 'null', '[]', 'keine json']) {
    assert.deepEqual(readSettings(broken), { ...DEFAULT_SETTINGS }, `bei ${JSON.stringify(broken)}`);
  }
});

test('Gemerkte Werte werden gelesen', () => {
  assert.deepEqual(readSettings('{"squirrels":2,"idleOnly":true}'), { squirrels: 2, idleOnly: true });
});

test('Die Anzahl bleibt im erlaubten Bereich', () => {
  assert.equal(readSettings('{"squirrels":0}').squirrels, 1);
  assert.equal(readSettings('{"squirrels":-5}').squirrels, 1);
  assert.equal(readSettings('{"squirrels":99}').squirrels, MAX_SQUIRRELS);
  assert.equal(readSettings('{"squirrels":1.6}').squirrels, 2, 'wird gerundet');
  assert.equal(readSettings('{"squirrels":"zwei"}').squirrels, 1, 'Unsinn zählt nicht');
});

test('Nur echtes true schaltet den Untätigkeits-Modus ein', () => {
  assert.equal(readSettings('{"idleOnly":true}').idleOnly, true);
  assert.equal(readSettings('{"idleOnly":"ja"}').idleOnly, false);
  assert.equal(readSettings('{"idleOnly":1}').idleOnly, false);
});

test('Die Umgebung sticht das Gemerkte', () => {
  const stored = '{"squirrels":1,"idleOnly":false}';
  assert.equal(readSettings(stored, { SQUIRREL_COUNT: '2' }).squirrels, 2);
  assert.equal(readSettings(stored, { SQUIRREL_IDLE_ONLY: '1' }).idleOnly, true);
  // Ausdrücklich abschalten geht auch, obwohl gemerkt an steht.
  assert.equal(readSettings('{"idleOnly":true}', { SQUIRREL_IDLE_ONLY: '0' }).idleOnly, false);
});

test('Eine unsinnige Umgebung lässt das Gemerkte stehen', () => {
  const stored = '{"squirrels":2,"idleOnly":true}';
  assert.equal(readSettings(stored, { SQUIRREL_COUNT: 'viele' }).squirrels, 2);
  assert.deepEqual(readSettings(stored, {}), { squirrels: 2, idleOnly: true });
});
