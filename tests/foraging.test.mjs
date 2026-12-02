// Prüft das Eigenleben auf dem Schreibtisch: Nuss fällt, Tier holt sie, trägt sie weg,
// setzt sich und frisst; eine Bewegung des Zeigers unterbricht das.
//   node --test tests/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FORAGING, Forager } from '../src/simulation/behaviour/foraging.js';
import { EATING } from '../src/simulation/nut/eatManeuver.js';
import { JOINT_LIMITS_RAD } from '../src/simulation/skeleton/skeletonDefinition.js';
import { SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
import { buildDesktopLayout } from '../src/world/desktopTerrain.js';
import { Terrain } from '../src/world/terrain.js';
import { HAZELNUT } from '../src/world/testRoom.js';

const STEP = 1 / 240;
const desk = (windows) => ({ width: 3.2, height: 1.8, windows });
const A = { id: 'A', left: 0.6, right: 1.5, bottom: 0.2, top: 0.9 };
const onDesk = (windows) => new SquirrelSimulation(new Terrain(buildDesktopLayout(desk(windows))));
/** Wiederholbare Zufallsfolge. */
const sequence = (...values) => {
  let i = 0;
  return () => values[i++ % values.length];
};

function run(simulation, forager, pointer, seconds, inspect = () => {}) {
  for (let t = 0; t < seconds; t += STEP) {
    forager?.update(STEP, typeof pointer === 'function' ? pointer(t) : pointer);
    simulation.step(STEP);
    assert.ok(simulation.pose.pelvis.origin.every(Number.isFinite), `Haltung endlich bei t = ${simulation.time.toFixed(2)} s`);
    assert.ok(simulation.pose.bend <= JOINT_LIMITS_RAD.spineFlexionMax + 1e-9);
    inspect(simulation);
  }
}

test('Eine fallende Nuss springt auf und bleibt auf der Fensterkante liegen', () => {
  const simulation = onDesk([A]);
  simulation.dropNut([1.0, 1.7]);
  let bounces = 0;
  let rising = false;
  run(simulation, null, null, 3, (sim) => {
    if (sim.nut.velocity[1] > 0 && !rising) bounces++;
    rising = sim.nut.velocity[1] > 0;
  });
  assert.equal(simulation.nut.state, 'rest');
  assert.equal(simulation.nut.rest.trackId, 'win:A:0');
  assert.ok(Math.abs(simulation.nut.position[1] - (A.top + HAZELNUT.diameter / 2)) < 1e-9, 'liegt auf der Oberkante');
  assert.ok(bounces >= 1 && bounces <= 4, `${bounces} Aufsprünge`);
  // Wird das Fenster verschoben, fährt sie mit; wird es geschlossen, fällt sie auf den Boden.
  const x = simulation.nut.position[0];
  simulation.applyTerrain(buildDesktopLayout(desk([{ ...A, left: A.left + 0.5, right: A.right + 0.5 }])));
  assert.ok(Math.abs(simulation.nut.position[0] - x - 0.5) < 1e-9, 'fährt mit dem Fenster');
  simulation.applyTerrain(buildDesktopLayout(desk([])));
  run(simulation, null, null, 2);
  assert.equal(simulation.nut.rest.trackId, 'ground');
});

test('Ruht der Zeiger, holt das Tier die Nuss, trägt sie auf eine Fensterkante und frisst sie', () => {
  const simulation = onDesk([A]);
  // Zufall: Nuss fällt bei x ≈ 2,4 m auf den Boden, ohne Seitwärtsdrift.
  const forager = new Forager(simulation, { random: sequence(0.8, 0.5, 0.5) });
  const pointer = [1.9, 0.02];
  const modes = [];
  let satOn = null;
  let grasp = Infinity;
  let lowestPelvis = Infinity;
  run(simulation, forager, pointer, 40, (sim) => {
    if (modes.at(-1) !== forager.mode) modes.push(forager.mode);
    if (sim.maneuver?.kind === 'eat' && sim.maneuver.phase === 'eat') {
      satOn = sim.locomotion.trackId;
      lowestPelvis = Math.min(lowestPelvis, sim.pose.pelvis.origin[1] - A.top);
      for (const foot of sim.feet.filter((f) => f.pair === 'fore')) {
        grasp = Math.min(grasp, Math.hypot(...foot.position.map((v, k) => v - sim.nut.position[k])));
      }
    }
  });
  assert.deepEqual(modes.slice(0, 5), ['follow', 'idle', 'fetch', 'carry', 'eat'], `Ablauf: ${modes.join(' → ')}`);
  assert.equal(satOn, 'win:A:0', 'frisst erhöht auf der Fensterkante');
  assert.ok(Math.abs(lowestPelvis - EATING.pelvisHeight) < 0.01, `sitzt tief (Becken ${lowestPelvis.toFixed(3)} m über der Kante)`);
  assert.ok(grasp < 0.03, `die Vorderpfoten halten die Nuss (Abstand ${grasp.toFixed(3)} m)`);
  assert.equal(simulation.nut.state, 'gone', 'die Nuss ist gefressen');
  assert.equal(simulation.maneuver, null);
  assert.ok(simulation.feet.every((foot) => foot.planted), 'steht danach wieder auf allen vieren');
});

test('Bewegt sich der Zeiger, hört das Tier auf zu fressen und kommt mit der Nuss im Maul', () => {
  const simulation = onDesk([A]);
  const forager = new Forager(simulation, { random: sequence(0.8, 0.5, 0.5) });
  // Zeiger ruht, bis das Tier eine Sekunde lang frisst.
  let eatingSince = null;
  for (let t = 0; t < 25 && (eatingSince === null || simulation.time < eatingSince + 1); t += 0.25) {
    run(simulation, forager, [1.9, 0.02], 0.25, (sim) => {
      if (eatingSince === null && sim.maneuver?.kind === 'eat' && sim.maneuver.phase === 'eat') eatingSince = sim.time;
    });
  }
  assert.ok(eatingSince !== null, 'hat angefangen zu fressen');

  // Der Zeiger springt nach links unten: aufstehen, hinlaufen, die Nuss bleibt im Maul.
  const away = [0.5, 0.02];
  run(simulation, forager, away, 0.6);
  assert.notEqual(simulation.maneuver?.kind, 'eat', 'steht nach gut einer halben Sekunde wieder');
  assert.equal(forager.mode, 'follow');
  run(simulation, forager, away, 1.8);
  assert.equal(simulation.nut.held, true, 'trägt die Nuss noch');
  assert.ok(simulation.nut.scale < 1 && simulation.nut.scale > EATING.finalScale, 'die Nuss ist angenagt');
  assert.equal(simulation.locomotion.trackId, 'ground', 'ist zum Zeiger hinuntergekommen');

  // Ruht der Zeiger wieder länger als FORAGING.restAfter, frisst es die Nuss zu Ende.
  run(simulation, forager, away, FORAGING.restAfter + 22);
  assert.equal(simulation.nut.state, 'gone', 'hat die Nuss danach aufgefressen');
});

test('Läuft das Tier beim Aufnehmen über den Fressplatz hinaus, setzt es sich trotzdem', () => {
  // Nachgestellt aus der Schreibtischfassung: Fenster 620 × 330 Pixel, Nuss fällt mitten darauf.
  const window = { id: 'a', left: 0.7, right: 1.733, bottom: 0.233, top: 0.783 };
  const simulation = onDesk([window]);
  const forager = new Forager(simulation, { random: sequence(0.36, 0.5, 0.5) });
  let ate = false;
  run(simulation, forager, [2.083, 0.033], 25, (sim) => {
    if (sim.maneuver?.kind === 'eat' && sim.maneuver.phase === 'eat') ate = true;
  });
  assert.ok(ate, `frisst (Modus am Ende: ${forager.mode})`);
});
