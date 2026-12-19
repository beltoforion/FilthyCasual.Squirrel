// Prüft Eigenschaften der Simulation, die unabhängig von der Darstellung gelten müssen.
//   node --test tests/

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { deg, rad } from '../src/core/math.js';
import { SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
import { solveTwoBone } from '../src/simulation/skeleton/limbSolver.js';
import { JOINT_LIMITS_RAD, SEGMENT_LENGTH_M } from '../src/simulation/skeleton/skeletonDefinition.js';
import { solveSpine, spineBendForChord, spineChordLength } from '../src/simulation/skeleton/spineSolver.js';
import { TAIL_PHYSICS } from '../src/simulation/tail/tailPhysics.js';
import { Terrain } from '../src/world/terrain.js';
import { HAZELNUT, NUT_HOME, POST } from '../src/world/testRoom.js';

const STEP = 1 / 240;
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] ?? 0) - (b[2] ?? 0));

/** Simulation laufen lassen und nach jedem Schritt `inspect` aufrufen. */
function run(simulation, seconds, inspect = () => {}) {
  for (let t = 0; t < seconds; t += STEP) {
    simulation.step(STEP);
    inspect(simulation);
  }
}

test('Zweigelenk-Kette trifft ihr Ziel und hält die Knochenlängen', () => {
  const start = [0, 0.07, 0];
  const end = [0.03, 0.005, 0.01];
  const { mid } = solveTwoBone(start, end, 0.047, 0.0535, [1, 0, 0]);
  assert.ok(Math.abs(distance(start, mid) - 0.047) < 1e-9);
  assert.ok(Math.abs(distance(mid, end) - 0.0535) < 1e-9);
});

test('Wirbelsäule behält ihre Länge und überbrückt den Gürtelabstand', () => {
  for (const bend of [-1.2, -0.4, 0, 0.6, 1.5]) {
    const chord = spineChordLength(bend);
    const spine = solveSpine([0.2, 0.07], [0.2 + chord, 0.07], bend, 1);
    let length = 0;
    for (let i = 1; i < spine.nodes.length; i++) length += distance(spine.nodes[i - 1], spine.nodes[i]);
    assert.ok(Math.abs(length - SEGMENT_LENGTH_M.spine) < 1e-9);
    assert.ok(distance(spine.nodes.at(-1), [0.2 + chord, 0.07]) < 1e-9);
    assert.ok(Math.abs(spineBendForChord(chord, bend >= 0) - bend) < 1e-3 || bend === 0);
  }
});

test('Zeiger in der Luft ergibt einen erreichbaren Halt', () => {
  const terrain = new Terrain();
  const high = terrain.resolveHold([1.0, 0.6]);
  assert.ok(high.distance > 0.2);
  assert.ok(['ground', 'podestA', 'podestB'].includes(high.trackId));
  const onPost = terrain.resolveHold([POST.xLeft - 0.03, 0.4]);
  assert.equal(onPost.trackId, 'ground');
  assert.ok(Math.abs(onPost.point[0] - POST.xLeft) < 1e-6 && Math.abs(onPost.point[1] - 0.4) < 1e-6);
});

test('Belastete Pfoten behalten im Sprint und am Pfosten ihren Griffpunkt', () => {
  const simulation = new SquirrelSimulation();
  simulation.setPointer([POST.xLeft - 0.03, 0.5]);
  const anchors = new Map();
  let worst = 0;
  run(simulation, 2.2, (sim) => {
    for (const foot of sim.feet) {
      if (foot.mode !== 'stance') {
        anchors.delete(foot.name);
        continue;
      }
      const key = `${foot.contact.trackId}:${foot.contact.s}:${foot.contact.z}`;
      const anchor = anchors.get(foot.name);
      if (anchor?.key === key) worst = Math.max(worst, distance(anchor.point, foot.surfacePoint));
      else anchors.set(foot.name, { key, point: foot.surfacePoint.slice() });
    }
  });
  assert.equal(worst, 0);
  assert.ok(simulation.locomotion.surface.trunk > 0.9, 'das Tier hängt am Pfosten');
  assert.ok(simulation.feet.every((foot) => foot.planted), 'im Hang tragen alle vier Pfoten');
});

test('Kopfabwärts am Pfosten sind die Hinterfüße umgedreht', () => {
  const simulation = new SquirrelSimulation();
  simulation.setPointer([POST.xLeft - 0.03, 0.55]);
  run(simulation, 2.2);
  simulation.setPointer([POST.xLeft - 0.03, 0.2]);
  run(simulation, 2.0);
  assert.equal(simulation.body.heading, -1);
  for (const foot of simulation.feet.filter((f) => f.pair === 'hind')) {
    assert.equal(foot.contact.toeSign, -1);
    assert.ok(foot.surfacePoint[1] > simulation.pose.pelvis.origin[1], 'Hinterfuß hängt oberhalb des Beckens');
  }
});

/** Abstand eines Punkts von der linken Pfostenwand [m] und Winkel am mittleren von drei Punkten [rad]. */
const offPost = (point) => POST.xLeft - point[0];
function angleAt(a, joint, b) {
  const u = [0, 1, 2].map((k) => a[k] - joint[k]);
  const v = [0, 1, 2].map((k) => b[k] - joint[k]);
  return Math.acos((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v)));
}
/** Winkel des Mittelfußes zur Pfostenwand [rad]: 0 = Sohle liegt an. */
const heelLift = (limb) => Math.asin((offPost(limb.ankle) - offPost(limb.ball)) / SEGMENT_LENGTH_M.metatarsus);
const hindLimbs = (sim) => [sim.pose.limbs.hindLeft, sim.pose.limbs.hindRight];

test('Am Pfosten hockt das Tier: Knie vorn an der Flanke, Sohle an der Rinde', () => {
  const simulation = new SquirrelSimulation();
  simulation.setPointer([POST.xLeft - 0.03, 0.5]);
  let climbed = 0;
  run(simulation, 2.2, (sim) => {
    if (sim.maneuver || sim.locomotion.surface.trunkHind < 0.99) return;
    climbed++;
    const back = offPost(sim.pose.pelvis.origin);
    for (const limb of hindLimbs(sim)) {
      assert.ok(!limb.stretched, 'Hinterlauf ist nicht überstreckt');
      assert.ok(Math.abs(distance(limb.hip, limb.knee) - SEGMENT_LENGTH_M.femur) < 1e-6);
      assert.ok(Math.abs(distance(limb.knee, limb.ankle) - SEGMENT_LENGTH_M.tibia) < 1e-6);
      assert.ok(offPost(limb.knee) < back, 'Knie bleibt unter der Rückenlinie');
      assert.ok(offPost(limb.knee) > 0.01, 'Knie taucht nicht in den Pfosten');
      // Erst im Abdruck weit hinter der Hüfte richtet sich der Fuß auf.
      const pushingOff = limb.ball[1] < limb.hip[1] - 0.03;
      if (limb.planted && !pushingOff) assert.ok(heelLift(limb) < rad(45), 'Fuß steht nicht auf den Zehenspitzen');
    }
  });
  assert.ok(climbed > 100, 'das Tier ist am Pfosten geklettert');
  assert.equal(simulation.activity, 'stand');
  for (const limb of hindLimbs(simulation)) {
    assert.ok(limb.planted);
    assert.ok(heelLift(limb) < rad(12), 'im Halt liegt die Sohle an');
    assert.ok(limb.knee[1] > limb.hip[1] + 0.015, 'Knie zeigt kopfwärts');
    assert.ok(limb.toeTip[1] > limb.ball[1], 'Zehen zeigen nach oben');
    assert.ok(Math.abs(limb.ball[1] - limb.hip[1]) < 0.03, 'Fuß sitzt auf Höhe der Hüfte');
    const knee = angleAt(limb.hip, limb.knee, limb.ankle);
    assert.ok(knee > rad(40) && knee < rad(80), `Knie ist angewinkelt (${Math.round(deg(knee))}°)`);
  }
});

test('Kopfabwärts hängen die Hinterläufe gestreckt an umgedrehten Füßen', () => {
  const simulation = new SquirrelSimulation();
  simulation.setPointer([POST.xLeft - 0.03, 0.55]);
  run(simulation, 2.2);
  simulation.setPointer([POST.xLeft - 0.03, 0.3]);
  run(simulation, 3.0, (sim) => {
    for (const limb of hindLimbs(sim)) assert.ok(!limb.stretched, 'Hinterlauf ist nicht überstreckt, auch nicht in der Wende');
  });
  assert.equal(simulation.body.heading, -1);
  assert.equal(simulation.activity, 'stand');
  for (const limb of hindLimbs(simulation)) {
    assert.ok(limb.planted);
    assert.ok(heelLift(limb) < rad(20), 'Sohle liegt an der Rinde');
    assert.ok(limb.toeTip[1] > limb.ball[1], 'Zehen zeigen nach oben');
    assert.ok(limb.ball[1] > limb.hip[1] + 0.08, 'Fuß hält weit oberhalb der Hüfte');
    const knee = angleAt(limb.hip, limb.knee, limb.ankle);
    assert.ok(knee > rad(100), `Lauf ist gestreckt (${Math.round(deg(knee))}°)`);
    assert.ok(offPost(limb.knee) < offPost(simulation.pose.pelvis.origin), 'Knie bleibt unter der Rückenlinie');
  }
});

test('Schwanz: Biegegrenze je Gelenk und Abklingen nach abruptem Stopp', () => {
  const simulation = new SquirrelSimulation();
  simulation.setPointer([1.3, 0]);
  let maxBend = 0;
  run(simulation, 2.6, (sim) => (maxBend = Math.max(maxBend, sim.tail.maxBend())));
  assert.ok(maxBend <= TAIL_PHYSICS.maxBendPerJoint + 1e-6);
  assert.ok(Math.abs(simulation.locomotion.speed) < 1e-3);
  assert.ok(simulation.tail.tipSpeed() < 0.05, `Schwanzspitze ruht (${simulation.tail.tipSpeed().toFixed(3)} m/s)`);
});

test('Die Nuss hebt erst ab, wenn der Kiefer sie gefasst hat, und kehrt beim Rücksprung zurück', () => {
  const simulation = new SquirrelSimulation();
  simulation.requestNut();
  const restHeight = HAZELNUT.diameter / 2;
  let liftedBeforeGrip = false;
  run(simulation, 2.2, (sim) => {
    if (!sim.nut.held && Math.abs(sim.nut.position[1] - restHeight) > 1e-9) liftedBeforeGrip = true;
  });
  assert.equal(liftedBeforeGrip, false);
  assert.equal(simulation.nut.held, true);
  assert.ok(simulation.lastGripError < 0.002, `Greiffehler ${simulation.lastGripError}`);
  // Tragen: Die Nuss bleibt am Greifpunkt der Schneidezähne.
  simulation.setPointer([0.25, 0]);
  let worstGap = 0;
  run(simulation, 2.0, (sim) => (worstGap = Math.max(worstGap, distance(sim.nut.position, sim.pose.head.incisors))));
  assert.ok(worstGap < 0.007);
  simulation.reset();
  assert.equal(simulation.nut.held, false);
  assert.ok(Math.abs(simulation.nut.position[0] - NUT_HOME.x) < 1e-9);
});

test('Sprung über die Lücke: Flug auf einer Wurfparabel, Vorderpfoten landen zuerst', () => {
  const simulation = new SquirrelSimulation();
  simulation.placeAt('podestA', 0.07, 1);
  simulation.setPointer([2.74, 0.48]);
  let foreLanding = null;
  let hindLanding = null;
  let time = 0;
  run(simulation, 2.0, (sim) => {
    time += STEP;
    if (sim.maneuver?.kind !== 'jump' || sim.maneuver.phase !== 'landing') return;
    const fore = sim.feet.filter((f) => f.pair === 'fore').every((f) => f.planted);
    const hind = sim.feet.filter((f) => f.pair === 'hind').every((f) => f.planted);
    if (fore && foreLanding === null) foreLanding = time;
    if (hind && hindLanding === null) hindLanding = time;
  });
  assert.equal(simulation.locomotion.trackId, 'podestB');
  assert.ok(foreLanding !== null && hindLanding !== null);
  const delay = hindLanding - foreLanding;
  assert.ok(delay > 0.04 && delay < 0.14, `Hinterpfoten folgen nach ${delay.toFixed(3)} s`);
});

test('Gelenkgrenzen der Wirbelsäule werden auf dem ganzen Rundweg eingehalten', () => {
  const simulation = new SquirrelSimulation();
  const targets = [
    [2.03, 0.31],
    [2.7, 0.46],
    [1.7, 0.02],
    [0.4, 0.02],
  ];
  for (const target of targets) {
    simulation.setPointer(target);
    run(simulation, 4.5, (sim) => {
      assert.ok(sim.pose.bend <= JOINT_LIMITS_RAD.spineFlexionMax + 1e-9);
      assert.ok(sim.pose.bend >= -JOINT_LIMITS_RAD.spineExtensionMax - 1e-9);
      assert.ok(Number.isFinite(sim.pose.head.noseTip[0]));
    });
  }
  assert.equal(simulation.locomotion.trackId, 'ground');
  assert.ok(simulation.pose.pelvis.origin[0] < POST.xLeft, 'zurück auf der Laufstrecke');
});
