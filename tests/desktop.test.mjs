// Prüft die Schreibtischfassung ohne Bildschirm: Gelände aus Fenstern, selbständiges
// Springen und Klettern, Mitfahren auf einem verschobenen Fenster und den Fall.
//   node --test tests/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DESKTOP_GAIT, SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
import { JOINT_LIMITS_RAD } from '../src/simulation/skeleton/skeletonDefinition.js';
import { DESKTOP, buildDesktopLayout, deskFromPixels } from '../src/world/desktopTerrain.js';
import { Terrain } from '../src/world/terrain.js';

const STEP = 1 / 240;
/** Arbeitsfläche eines Bildschirms mit 1920 × 1080 Pixeln bei 600 Pixeln je Meter. */
const desk = (windows) => ({ width: 3.2, height: 1.8, windows });
const A = { id: 'A', left: 0.6, right: 1.5, bottom: 0.2, top: 0.9 };
const B = { id: 'B', left: 1.9, right: 2.7, bottom: 0.5, top: 1.3 };
const moved = (win, dx, dy = 0) => ({ ...win, left: win.left + dx, right: win.right + dx, bottom: win.bottom + dy, top: win.top + dy });

/** Simulation laufen lassen; jede Haltung muss endlich sein und die Gelenkgrenzen einhalten. */
function run(simulation, seconds, inspect = () => {}) {
  for (let t = 0; t < seconds; t += STEP) {
    simulation.step(STEP);
    const points = [simulation.pose.pelvis.origin, simulation.pose.head.noseTip, simulation.tail.nodes.at(-1)];
    for (const foot of simulation.feet) points.push(foot.position);
    assert.ok(points.every((point) => point.every(Number.isFinite)), `Haltung endlich bei t = ${simulation.time.toFixed(3)} s`);
    assert.ok(simulation.pose.bend <= JOINT_LIMITS_RAD.spineFlexionMax + 1e-9);
    assert.ok(simulation.pose.bend >= -JOINT_LIMITS_RAD.spineExtensionMax - 1e-9);
    inspect(simulation);
  }
}

const onDesk = (windows) => new SquirrelSimulation(new Terrain(buildDesktopLayout(desk(windows))), DESKTOP_GAIT);

test('Fenster werden zu Bahnen: Oberkante begehbar, Seitenkanten kletterbar', () => {
  const layout = buildDesktopLayout(desk([A]));
  const track = layout.tracks.find((t) => t.id === 'win:A:0');
  assert.deepEqual(track.segments.map((s) => s.kind), ['trunk', 'level', 'trunk']);
  assert.deepEqual(track.segments[1].a, [A.left, A.top]);
  assert.deepEqual(track.segments[1].b, [A.right, A.top]);
  // Vom Boden führt kein Sprung direkt auf die 0,9 m hohe Oberkante, wohl aber an die Seitenkanten.
  const fromGround = layout.jumpLinks.filter((link) => link.from === 'ground').map((link) => link.id);
  assert.ok(fromGround.some((id) => id.endsWith('seite-links')) && fromGround.some((id) => id.endsWith('seite-rechts')));
  assert.ok(layout.jumpLinks.some((link) => link.from === 'win:A:0' && link.to === 'ground'), 'von der Oberkante zurück zum Boden');
});

test('Verdeckte Kanten zählen nicht', () => {
  // Ein vorderes Fenster überdeckt die rechte Hälfte der Oberkante und die rechte Seite von A.
  const front = { id: 'F', left: 1.05, right: 1.9, bottom: 0.4, top: 1.2 };
  const layout = buildDesktopLayout(desk([A, front]));
  const track = layout.tracks.find((t) => t.id === 'win:A:0');
  assert.deepEqual(track.segments.map((s) => s.kind), ['trunk', 'level'], 'rechte Seitenkante ist verdeckt');
  assert.ok(Math.abs(track.segments[1].b[0] - front.left) < 1e-9, 'Oberkante endet am vorderen Fenster');
  // Eine Oberkante dicht unter dem oberen Bildschirmrand trägt nicht: Das Tier hätte keinen Platz.
  // Die Seitenkanten bleiben kletterbar.
  const high = { id: 'H', left: 0.3, right: 1.4, bottom: 0.5, top: 1.8 - DESKTOP.headroom / 2 };
  const kinds = buildDesktopLayout(desk([high])).tracks.filter((t) => t.id !== 'ground').map((t) => t.segments.map((seg) => seg.kind).join());
  assert.deepEqual(kinds, ['trunk', 'trunk']);
});

test('Eine Seitenkante zählt auch ohne begehbare Oberkante, und das Tier lässt sich von ihr fallen', () => {
  // Ein Fenster, das bis an den oberen Bildschirmrand reicht: Die Oberkante trägt nicht.
  const tall = { id: 'T', left: 1.2, right: 2.4, bottom: 0.08, top: 1.8 };
  const layout = buildDesktopLayout(desk([tall]));
  assert.deepEqual(layout.tracks.map((t) => t.id), ['ground', 'win:T:L0', 'win:T:R0']);
  assert.ok(layout.jumpLinks.some((link) => link.from === 'win:T:L0' && link.to === 'ground' && link.drop));

  const simulation = new SquirrelSimulation(new Terrain(layout), DESKTOP_GAIT);
  simulation.setPointer([1.0, 1.3]);
  run(simulation, 7);
  assert.equal(simulation.locomotion.trackId, 'win:T:L0');
  assert.ok(simulation.locomotion.surface.trunk > 0.9 && Math.abs(simulation.pose.head.noseTip[1] - 1.3) < 0.08, 'hängt auf Höhe des Zeigers an der Kante');
  assert.ok(simulation.pose.head.noseTip[1] < 1.8, 'der Kopf bleibt im Bild');

  simulation.setPointer([0.4, 0.05]);
  let dropped = false;
  let lowestGrip = Infinity;
  run(simulation, 7, (sim) => {
    if (sim.locomotion.trackId === 'win:T:L0' && !sim.maneuver) lowestGrip = Math.min(lowestGrip, sim.pose.pelvis.origin[1]);
    if (sim.maneuver?.kind === 'jump' && sim.maneuver.falling) dropped = true;
  });
  assert.ok(dropped, 'lässt sich fallen');
  assert.ok(lowestGrip < 0.6, `steigt vorher kopfvoran ab (bis ${lowestGrip.toFixed(2)} m)`);
  assert.equal(simulation.locomotion.trackId, 'ground');
  assert.ok(Math.abs(simulation.pose.head.noseTip[0] - 0.4) < 0.06, 'läuft danach zum Zeiger');
});

test('Pixelrechtecke werden in Meter über dem Boden umgerechnet', () => {
  const converted = deskFromPixels([{ id: 'p', x: 300, y: 480, width: 600, height: 300 }], { x: 0, y: 0, width: 1920, height: 1080 }, 600);
  assert.equal(converted.width, 3.2);
  assert.deepEqual(converted.windows[0], { id: 'p', left: 0.5, right: 1.5, bottom: 0.5, top: 1.0 });
});

test('Das Tier erreicht den Zeiger selbständig: Klammersprung, Klettern, Sprung von Fenster zu Fenster', () => {
  const simulation = onDesk([A, B]);
  const seen = new Set();
  const note = (sim) => seen.add(`${sim.activity.split(':')[0]}@${sim.locomotion.trackId}`);

  simulation.setPointer([1.1, 1.0]);
  run(simulation, 6, note);
  assert.equal(simulation.locomotion.trackId, 'win:A:0');
  assert.ok(seen.has('jump@ground'), 'springt vom Boden ab');
  // Welches Fenster es zuerst erklimmt, hängt vom kürzesten Weg ab.
  assert.ok([...seen].some((entry) => entry.startsWith('climb-up@win:')), 'klettert an einer Seitenkante hoch');
  assert.ok(Math.abs(simulation.locomotion.speed) < 1e-3 && simulation.locomotion.surface.trunk < 0.05, 'steht auf der Oberkante');
  assert.ok(Math.abs(simulation.pose.head.noseTip[0] - 1.1) < 0.06, 'Nase am Halt unter dem Zeiger');

  simulation.setPointer([2.3, 1.45]);
  run(simulation, 6);
  assert.equal(simulation.locomotion.trackId, 'win:B:0');

  simulation.setPointer([0.4, 0.05]);
  run(simulation, 8);
  assert.equal(simulation.locomotion.trackId, 'ground');
  assert.ok(simulation.pose.pelvis.origin[1] < 0.1 && Math.abs(simulation.locomotion.speed) < 1e-3, 'steht wieder am Boden');
});

test('Unter dem Fenster stehend findet das Tier einen Anlauf, ohne sich im Kreis zu drehen', () => {
  // Start in der Bildschirmmitte unter dem Fenster; beide Seitenkanten sind gleich weit weg.
  const wide = { id: 'W', left: 0.9, right: 2.3, bottom: 0.3, top: 1.1 };
  const simulation = onDesk([wide]);
  simulation.setPointer([1.6, 1.3]);
  let turns = 0;
  let previous = null;
  run(simulation, 7, (sim) => {
    if (sim.activity === 'turn' && previous !== 'turn') turns++;
    previous = sim.activity;
  });
  assert.equal(simulation.locomotion.trackId, 'win:W:0');
  assert.ok(turns <= 3, `${turns} Wenden`);
});

test('Auf einem verschobenen Fenster fährt das Tier mit; die Pfoten behalten ihren Griff', () => {
  const simulation = onDesk([A]);
  simulation.setPointer([1.1, 1.0]);
  run(simulation, 5);
  const pelvis = simulation.pose.pelvis.origin.slice();
  const grips = simulation.feet.map((foot) => foot.surfacePoint[0] - A.left);
  // Zeiger wegnehmen, damit das Tier nicht nachläuft; dann das Fenster in 30 Schritten um 0,4 m ziehen.
  simulation.pointer = null;
  for (let k = 1; k <= 30; k++) {
    simulation.applyTerrain(buildDesktopLayout(desk([moved(A, (0.4 * k) / 30)])));
    run(simulation, 4 * STEP);
  }
  assert.equal(simulation.locomotion.trackId, 'win:A:0');
  assert.ok(Math.abs(simulation.pose.pelvis.origin[0] - pelvis[0] - 0.4) < 1e-6, 'Becken ist mitgefahren');
  simulation.feet.forEach((foot, i) => {
    assert.ok(Math.abs(foot.surfacePoint[0] - (A.left + 0.4) - grips[i]) < 1e-6, `${foot.name} steht noch an derselben Stelle der Kante`);
  });
});

test('Schließt das Fenster unter dem Tier, fällt es und fängt sich am Boden', () => {
  const simulation = onDesk([A]);
  simulation.setPointer([1.1, 1.0]);
  run(simulation, 5);
  simulation.pointer = null;
  simulation.applyTerrain(buildDesktopLayout(desk([])));
  assert.equal(simulation.maneuver?.kind, 'jump', 'der Fall beginnt sofort');
  let lowest = Infinity;
  let foreFirst = null;
  run(simulation, 1.5, (sim) => {
    lowest = Math.min(lowest, sim.pose.pelvis.origin[1]);
    if (foreFirst === null && sim.feet.some((foot) => foot.planted)) foreFirst = sim.feet.filter((foot) => foot.planted).every((foot) => foot.pair === 'fore');
  });
  assert.equal(simulation.locomotion.trackId, 'ground');
  assert.equal(simulation.maneuver, null);
  assert.ok(foreFirst, 'die Vorderpfoten setzen zuerst auf');
  assert.ok(lowest > 0.02, `der Rumpf taucht nicht in den Boden (${lowest.toFixed(3)} m)`);
  assert.ok(simulation.feet.every((foot) => foot.planted) && Math.abs(simulation.pose.pelvis.origin[1] - 0.064) < 0.02, 'steht am Boden');
});

test('Wird das Zielfenster im Flug weggezogen, fällt das Tier statt in der Luft zu landen', () => {
  const simulation = onDesk([A, B]);
  simulation.setPointer([1.1, 1.0]);
  run(simulation, 5);
  simulation.setPointer([2.3, 1.45]);
  let pulled = false;
  run(simulation, 4, (sim) => {
    if (!pulled && sim.maneuver?.kind === 'jump' && sim.maneuver.phase === 'flight' && sim.maneuver.link.to === 'win:B:0') {
      pulled = true;
      sim.pointer = null;
      sim.applyTerrain(buildDesktopLayout(desk([A, moved(B, 0.45)])));
    }
  });
  assert.ok(pulled, 'der Sprung von A nach B hat stattgefunden');
  assert.notEqual(simulation.locomotion.trackId, 'win:B:0');
  assert.ok(simulation.feet.every((foot) => foot.planted), 'steht nach dem Fall');
});

/** Größter Abstand einer Vorderpfote von ihrer Schulter [m]; der Arm ist etwa 0,10 m lang. */
const armStretch = (simulation) =>
  Math.max(
    ...simulation.feet
      .filter((foot) => foot.pair === 'fore')
      .map((foot) => {
        const pivot = simulation.pose.limbs[foot.name].pivot;
        return Math.hypot(foot.position[0] - pivot[0], foot.position[1] - pivot[1], foot.position[2] - pivot[2]);
      }),
  );
const forePawsLifted = (simulation) => simulation.feet.filter((foot) => foot.pair === 'fore').every((foot) => foot.mode === 'air');

test('Bricht ein Geländewechsel einen Sprung ab, setzen die schon gelösten Vorderpfoten wieder auf', () => {
  const simulation = onDesk([A]);
  simulation.setPointer([1.1, 1.0]);
  let aborted = false;
  let worst = 0;
  run(simulation, 9, (sim) => {
    if (!aborted && sim.maneuver?.kind === 'jump' && sim.maneuver.phase === 'push' && forePawsLifted(sim)) {
      aborted = true;
      // Das Zielfenster rückt weg, während das Tier sich abdrückt; danach läuft es woandershin.
      sim.applyTerrain(buildDesktopLayout(desk([moved(A, 0.3)])));
      sim.setPointer([0.4, 0.05]);
    } else if (aborted) {
      worst = Math.max(worst, armStretch(sim));
    }
  });
  assert.ok(aborted, 'der Sprung wurde im Abdruck abgebrochen');
  assert.ok(worst < 0.13, `die Vorderpfoten bleiben am Tier (größter Abstand zur Schulter ${worst.toFixed(2)} m)`);
  assert.ok(simulation.feet.every((foot) => foot.planted), 'am Ende stehen alle vier Pfoten');
});

test('Bricht ein Geländewechsel eine Wende ab, setzen die schwebenden Vorderpfoten wieder auf', () => {
  const simulation = onDesk([A]);
  simulation.setPointer([1.1, 1.0]);
  run(simulation, 5);
  simulation.setPointer([1.45, 1.0]); // umdrehen: Die Vorhand schwenkt über die Hinterfüße
  let cancelled = false;
  let worst = 0;
  run(simulation, 6, (sim) => {
    if (!cancelled && sim.maneuver?.kind === 'turn' && forePawsLifted(sim)) {
      cancelled = true;
      // Ein Fenster schiebt sich vor das linke Ende der Oberkante: Die Form der Bahn ändert sich.
      sim.applyTerrain(buildDesktopLayout(desk([A, { id: 'C', left: 0.5, right: 0.75, bottom: 0.5, top: 1.2 }])));
    } else if (cancelled) {
      worst = Math.max(worst, armStretch(sim));
    }
  });
  assert.ok(cancelled, 'die Wende wurde mit schwebender Vorhand abgebrochen');
  assert.ok(worst < 0.13, `die Vorderpfoten bleiben am Tier (größter Abstand zur Schulter ${worst.toFixed(2)} m)`);
  assert.ok(simulation.feet.every((foot) => foot.planted), 'am Ende stehen alle vier Pfoten');
});
