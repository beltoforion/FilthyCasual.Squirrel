// Prüft die Jagd zu zweit ohne Bildschirm: Wer jagt, wer flieht, wann getauscht wird und
// dass der Mauszeiger die Jagd jederzeit unterbricht.
//   node --test tests/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHASE, Chase } from '../src/simulation/behaviour/chase.js';
import { Forager } from '../src/simulation/behaviour/foraging.js';
import { DESKTOP_GAIT, SECOND_DESKTOP_GAIT, SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
import { buildDesktopLayout } from '../src/world/desktopTerrain.js';
import { Terrain } from '../src/world/terrain.js';

const STEP = 1 / 240;
const desk = (windows) => ({ width: 3.2, height: 1.8, windows });
const A = { id: 'A', left: 0.6, right: 1.5, bottom: 0.2, top: 0.9 };

/**
 * Zwei Tiere auf demselben Schreibtisch. Jedes bekommt ein eigenes Terrain – applyTerrain
 * tauscht das Layout im Terrain aus, ein geteiltes würde das zweite Tier verwirren.
 * @param {object} [options]  forage: mit Eigenleben (Nüsse), sonst nur Jagd
 */
function pair(windows, { forage = false, random = () => 0.5 } = {}) {
  const squirrels = [DESKTOP_GAIT, SECOND_DESKTOP_GAIT].map(gait => {
    const simulation = new SquirrelSimulation(new Terrain(buildDesktopLayout(desk(windows))), gait);
    const forager = forage ? new Forager(simulation, { random }) : null;
    return { simulation, forager };
  });
  return { squirrels, chase: new Chase(squirrels, { random }) };
}

/** Beide Simulationen unter der Führung der Jagd laufen lassen. */
function run({ squirrels, chase }, seconds, pointer, inspect = () => {}) {
  for (let t = 0; t < seconds; t += STEP) {
    chase.update(STEP, pointer);
    for (const { simulation } of squirrels) simulation.step(STEP);
    inspect(chase, squirrels);
  }
}

const pelvis = (squirrel) => squirrel.simulation.pose.pelvis.origin;
const gap = (squirrels) => Math.hypot(pelvis(squirrels[0])[0] - pelvis(squirrels[1])[0], pelvis(squirrels[0])[1] - pelvis(squirrels[1])[1]);

test('Die Jagd braucht genau zwei Tiere', () => {
  const { squirrels } = pair([A]);
  assert.throws(() => new Chase([squirrels[0]]), /genau zwei/);
  assert.throws(() => new Chase([...squirrels, squirrels[0]]), /genau zwei/);
});

test('Solange der Zeiger bewegt wird, laufen beide zu ihm und jagen nicht', () => {
  const game = pair([A]);
  // Ein Zeiger, der sich langsam, aber stetig verschiebt, gilt nie als ruhend. Schneller
  // als das Tier darf er dabei nicht sein, sonst holt es ihn nie ein.
  const target = () => [0.4 + 0.06 * elapsed, 0.05];
  let elapsed = 0;
  const before = game.squirrels.map((squirrel) => Math.abs(pelvis(squirrel)[0] - target()[0]));
  for (; elapsed < 6; elapsed += STEP) {
    game.chase.update(STEP, target());
    for (const { simulation } of game.squirrels) simulation.step(STEP);
    assert.equal(game.chase.phase, 'follow');
  }
  game.squirrels.forEach((squirrel, i) => {
    const now = Math.abs(pelvis(squirrel)[0] - target()[0]);
    assert.ok(now < before[i], `Tier ${i} ist dem Zeiger näher gekommen (${before[i].toFixed(2)} → ${now.toFixed(2)} m)`);
    assert.ok(now < 0.4, `Tier ${i} ist beim Zeiger (${now.toFixed(2)} m)`);
  });
});

test('Ruht der Zeiger, beginnt die Jagd: einer jagt, der andere flieht', () => {
  const game = pair([A]);
  const pointer = [1.6, 0.05];
  run(game, CHASE.restAfter + 0.5, pointer);
  assert.equal(game.chase.phase, 'chase');
  assert.equal(game.chase.modeOf(game.chase.it), 'hunt');
  assert.equal(game.chase.modeOf(1 - game.chase.it), 'flee');

  // Der Jäger zielt auf den Flüchtenden, der Flüchtende auf einen Ort weiter weg. Die
  // Ziele stammen vom Schritt davor, deshalb wird nicht auf den Punkt genau verglichen.
  const hunter = game.squirrels[game.chase.it].simulation;
  const prey = game.squirrels[1 - game.chase.it].simulation;
  const hunterAt = pelvis(game.squirrels[game.chase.it]);
  const preyAt = pelvis(game.squirrels[1 - game.chase.it]);
  assert.ok(Math.hypot(hunter.pointer[0] - preyAt[0], hunter.pointer[1] - preyAt[1]) < 0.05, 'Jäger zielt auf die Beute');
  const toPrey = Math.hypot(preyAt[0] - hunterAt[0], preyAt[1] - hunterAt[1]);
  const toFlee = Math.hypot(prey.pointer[0] - hunterAt[0], prey.pointer[1] - hunterAt[1]);
  assert.ok(toFlee > toPrey, 'der Flüchtende zielt weiter weg vom Jäger als er steht');
});

test('Bei Berührung tauschen die Rollen, und zwar nicht mehrfach hintereinander', () => {
  const game = pair([A]);
  const first = game.chase.it;
  let swaps = 0;
  let previous = first;
  // Beide starten an derselben Stelle und verteilen sich zunächst um den Zeiger.
  run(game, CHASE.restAfter + 3, [1.6, 0.05], (chase) => {
    if (chase.phase === 'chase' && chase.it !== previous) {
      swaps++;
      previous = chase.it;
    }
  });
  assert.ok(swaps >= 1, `mindestens ein Rollentausch, waren ${swaps}`);
  // In 3 s Jagd sind bei swapPause = 1,2 s höchstens drei Wechsel möglich.
  assert.ok(swaps <= Math.ceil(3 / CHASE.swapPause), `kein Dauertausch, waren ${swaps}`);
});

test('Rot und Schwarzbraun bleiben beim Folgen, Fangen und Verschnaufen einzeln sichtbar', () => {
  const game = pair([], { forage: true });
  const second = game.squirrels[1].simulation;
  const start = second.terrain.start;
  second.placeAt(start.trackId, start.s + 0.9, start.heading);
  const pointer = [2.45, 0.05];
  let overlap = 0;
  for (let frame = 0; frame < 60 * 10; frame++) {
    game.chase.update(1 / 60, pointer);
    const centers = game.squirrels.map(({ simulation }) => {
      simulation.step(1 / 60);
      const { pelvis, thorax } = simulation.pose;
      return (pelvis.origin[0] + thorax.origin[0]) / 2;
    });
    const gap = Math.abs(centers[0] - centers[1]);
    overlap = gap < 0.1 ? overlap + 1 : 0;
    assert.ok(overlap < 15, `Überdeckung bei Bild ${frame}`);
    if (frame === 120 || frame === 590) assert.ok(gap > 0.25);
  }
  assert.equal(game.chase.tags, CHASE.tagsPerRound);
});

test('Nach genug Wechseln folgt eine Pause, in der beide wieder ihren Nüssen nachgehen', () => {
  const game = pair([A], { forage: true });
  // Eine Runde über drei Berührungen dauert gemessen rund 5 s; 12 s sind reichlich Luft.
  run(game, CHASE.restAfter + 12, [1.6, 0.05]);
  assert.equal(game.chase.phase, 'pause');
  assert.equal(game.chase.tags, CHASE.tagsPerRound);
  assert.ok(game.chase.pauseLeft > 0);
  // In der Pause führt wieder der Forager; bei ruhendem Zeiger sammelt er.
  const modes = [0, 1].map((i) => game.chase.modeOf(i));
  assert.ok(
    modes.every((mode) => ['idle', 'fetch', 'carry', 'eat'].includes(mode)),
    `beide sammeln, waren ${modes.join(', ')}`,
  );
});

test('Eine Bewegung des Zeigers bricht die Jagd ab; danach beginnt eine frische Runde', () => {
  const game = pair([A]);
  run(game, CHASE.restAfter + 2, [1.6, 0.05]);
  assert.equal(game.chase.phase, 'chase');

  // Zeiger springt weit: beide folgen wieder.
  run(game, 0.5, [0.3, 0.05]);
  assert.equal(game.chase.phase, 'follow');
  assert.equal(game.chase.tags, 0, 'die Runde ist zurückgesetzt');

  // Und bei erneuter Ruhe geht die Jagd von vorn los.
  run(game, CHASE.restAfter + 0.5, [0.3, 0.05]);
  assert.equal(game.chase.phase, 'chase');
});

test('Die Flucht führt über die Fenster, nicht nur am Boden entlang', () => {
  const B = { id: 'B', left: 1.9, right: 2.7, bottom: 0.5, top: 1.3 };
  const game = pair([A, B]);
  const tracks = new Set();
  const activities = new Set();
  run(game, CHASE.restAfter + 36, [1.6, 0.05], (chase, squirrels) => {
    if (chase.phase !== 'chase') return;
    for (const { simulation } of squirrels) {
      tracks.add(simulation.locomotion.trackId);
      activities.add(simulation.activity.split(':')[0]);
    }
  });
  assert.ok([...tracks].some((id) => id.startsWith('win:')), `die Jagd geht auf ein Fenster, gesehen: ${[...tracks].join(', ')}`);
  assert.ok(activities.has('jump'), 'dabei wird gesprungen');
});

test('Die Jagd hält die Tiere in Bewegung und lässt sie nicht auseinanderlaufen', () => {
  const game = pair([A]);
  let widest = 0;
  run(game, CHASE.restAfter + 8, [1.6, 0.05], (_chase, squirrels) => {
    widest = Math.max(widest, gap(squirrels));
    for (const squirrel of squirrels) {
      const points = [pelvis(squirrel), squirrel.simulation.pose.head.noseTip, squirrel.simulation.tail.nodes.at(-1)];
      assert.ok(points.every((point) => point.every(Number.isFinite)), 'Haltung bleibt endlich');
    }
  });
  // Der Schreibtisch ist 3,2 m breit; mehr als die halbe Breite dürfen sie nicht auseinanderkommen.
  assert.ok(widest < 1.6, `größter Abstand ${widest.toFixed(2)} m`);
});
