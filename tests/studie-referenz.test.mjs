// Hält die Bewegung der Studie fest: Dieselbe Folge von Zeigerbefehlen muss das Tier an
// dieselben Stellen führen wie beim Festschreiben der Referenz. So fällt auf, wenn eine
// Änderung für die Schreibtischfassung die Bewegung im Testraum verschiebt.
//
// Referenz neu schreiben (nur nach einer gewollten Änderung der Bewegung):
//   REFERENZ_SCHREIBEN=1 node --test tests/studie-referenz.test.mjs

import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';

const FILE = fileURLToPath(new URL('./studie-referenz.json', import.meta.url));
const STEP = 1 / 240;
/** Lauf, Sprint und Stopp, Pfosten hinauf und kopfvoran hinab, Podeste, Nuss, Wende. */
const SCRIPT = [
  [0.15, [0.78, 0.02]], [0.8, [1.33, 0.02]], [2.7, [1.37, 0.5]], [4.6, [1.37, 0.17]], [6.5, [1.46, 0.8]],
  [9.2, [2.03, 0.31]], [14, [2.7, 0.46]], [16.5, [1.7, 0.02]], [20, [0.4, 0.02]], [24, 'nut'], [27, [1.3, 0.02]], [29, [0.3, 0.02]],
];
const DURATION = 32;
/** Abstand der Stützstellen [s] und zulässige Abweichung [m]. */
const SAMPLE_EVERY = 0.25;
const TOLERANCE = 1e-6;

function record() {
  const simulation = new SquirrelSimulation();
  const samples = [];
  let next = 0;
  const steps = Math.round(DURATION / STEP);
  const every = Math.round(SAMPLE_EVERY / STEP);
  for (let i = 0; i < steps; i++) {
    while (next < SCRIPT.length && SCRIPT[next][0] <= i * STEP + 1e-9) {
      const command = SCRIPT[next++][1];
      if (command === 'nut') simulation.requestNut();
      else simulation.setPointer(command);
    }
    simulation.step(STEP);
    if ((i + 1) % every === 0) {
      const round = (value) => Math.round(value * 1e7) / 1e7;
      samples.push([
        simulation.locomotion.trackId,
        ...simulation.pose.pelvis.origin.slice(0, 2).map(round),
        ...simulation.pose.head.noseTip.slice(0, 2).map(round),
      ]);
    }
  }
  return samples;
}

test('Die Bewegung im Testraum entspricht der festgeschriebenen Referenz', () => {
  const samples = record();
  if (process.env.REFERENZ_SCHREIBEN === '1' || !existsSync(FILE)) {
    writeFileSync(FILE, JSON.stringify(samples) + '\n');
    return;
  }
  const reference = JSON.parse(readFileSync(FILE, 'utf8'));
  assert.equal(samples.length, reference.length);
  samples.forEach((sample, i) => {
    const time = ((i + 1) * SAMPLE_EVERY).toFixed(2);
    assert.equal(sample[0], reference[i][0], `Bahn bei t = ${time} s`);
    for (let k = 1; k < sample.length; k++) {
      assert.ok(Math.abs(sample[k] - reference[i][k]) <= TOLERANCE, `Lage bei t = ${time} s weicht um ${Math.abs(sample[k] - reference[i][k]).toExponential(2)} m ab`);
    }
  });
});
