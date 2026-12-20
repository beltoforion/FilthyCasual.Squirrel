import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { decodeModel } from '../src/render/squirrel/blenderModel.js';
import { FRAME, MATERIAL } from '../src/render/squirrel/bodyShape.js';
import { DESKTOP_HEAD_M, DESKTOP_LENGTH_M as L } from '../src/simulation/skeleton/skeletonDefinition.js';
import { frameOrigin, writeSkeletonFrames } from '../src/render/squirrel/skeletonFrames.js';
import { DESKTOP_GAIT, SECOND_DESKTOP_GAIT, SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
import { TAIL_PHYSICS } from '../src/simulation/tail/tailPhysics.js';
import { buildDesktopLayout } from '../src/world/desktopTerrain.js';
import { Terrain } from '../src/world/terrain.js';

async function loadModel() {
  const file = await readFile(new URL('../assets/sciurus.bin', import.meta.url));
  const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength);
  return { buffer, ...decodeModel(buffer) };
}

test('Blender-Export passt zu den WebGL-Puffern und den Skelettrahmen', async () => {
  const { buffer, mesh, strands, black } = await loadModel();
  assert.equal(mesh.positions, black.mesh.positions);
  assert.equal(strands.frames, black.strands.frames);
  assert.notEqual(strands.colorRoot, black.strands.colorRoot);
  const coat = black.strands.colorRoot;
  let white = 0;
  let darkBrown = 0;
  for (let i = 0; i < strands.count; i++) {
    if (strands.frames[i * 3] > FRAME.neck) continue;
    const r = coat[3*i], g = coat[3*i+1], b = coat[3*i+2];
    if (r < 0.05 && r > 1.6 * g && g > 1.3 * b) darkBrown++;
    if (b > 0.32 && strands.normal[3*i+1] < 0) white++;
  }
  assert.ok(darkBrown > 5000 && white > 1500, 'Schwarzbraunes Fell und weißer Bauch');
  assert.throws(() => decodeModel(buffer.slice(0, -4)), /Blender-Modell/);
  const validFrame = (id) => Number.isInteger(id) && id >= 0 && id < FRAME.count;
  const vertices = mesh.positions.length / 3;
  assert.ok(vertices > 0 && strands.count > 0 && mesh.indices.length > 0);
  assert.ok(mesh.indices.every(i => i < vertices));
  assert.ok(mesh.frames.every((v, i) => i % 2 ? Object.values(MATERIAL).includes(v) : validFrame(v)));
  assert.ok(strands.frames.every((v, i) => i % 3 === 2 ? v >= 0 && v <= 1 : validFrame(v)));
  for (const array of [...Object.values(mesh), ...Object.values(strands), black.mesh.colors, coat, black.strands.colorTip]) {
    if (array instanceof Float32Array) assert.ok(array.every(Number.isFinite));
  }
  assert.ok(strands.params.every((v, i) => i % 4 >= 2 ? v >= 0 && v <= 1 : v > 0));
});

test('Die beiden Hornhäute sind spiegelbildlich und folgen dem Schädel bei der Wende', async () => {
  const { mesh } = await loadModel();
  const eyes = [[], []];
  for (let i = 0; i < mesh.frames.length / 2; i++) {
    if (mesh.frames[i * 2 + 1] !== MATERIAL.eye) continue;
    assert.equal(mesh.frames[i * 2], FRAME.head);
    const [x, y, z] = mesh.positions.subarray(i * 3, i * 3 + 3);
    // Auf Mikrometer runden, da die Ringe gegenläufig abgetastet sind.
    const point = [x, y, Math.abs(z)].map(v => Math.round(v * 1e6));
    eyes[z < 0 ? 0 : 1].push(point.join(','));
  }
  assert.ok(eyes[0].length > 0);
  assert.deepEqual(eyes[0].sort(), eyes[1].sort());
});

test('Nasenrücken, Augen und feines Kopffell passen zum Desktop-Modell', async () => {
  const { mesh, strands } = await loadModel();
  const eyeX = [];
  let bridge = -Infinity;
  for (let i = 0; i < mesh.frames.length / 2; i++) {
    if (mesh.frames[i * 2] !== FRAME.head) continue;
    const [x, y] = mesh.positions.subarray(i * 3, i * 3 + 2);
    if (mesh.frames[i * 2 + 1] === MATERIAL.eye) eyeX.push(x);
    if (Math.abs(x - 0.052) < 0.0003) bridge = Math.max(bridge, y);
  }
  // In der gewählten Seitenprojektion liegt das Nasenbein hier bei etwa +0,2 mm.
  assert.ok(bridge > 0.0012, 'Platz für die Weichteile über dem Nasenbein');
  const center = (Math.min(...eyeX) + Math.max(...eyeX)) / 2;
  assert.ok(Math.abs(center - DESKTOP_HEAD_M.eye.forward) < 1e-6);
  let fine = 0;
  for (let i = 0; i < strands.count; i++) {
    if (strands.frames[3*i] === FRAME.head && strands.params[4*i+1] < 0.00025) fine++;
  }
  assert.ok(fine > 20000, 'Dichte, feine Strähnen am Kopf');
});

test('Der Unterkiefer öffnet um die gemeinsame Gelenkachse beider Desktop-Tiere', () => {
  for (const gait of [DESKTOP_GAIT, SECOND_DESKTOP_GAIT]) {
    const sim = new SquirrelSimulation(undefined, gait);
    const { head } = sim.pose;
    const hinge = DESKTOP_HEAD_M.jawHinge;
    const expected = head.origin.map((v, i) => v + hinge.forward * head.forward[i] + hinge.dorsal * head.dorsal[i]);
    const frames = new Float32Array(FRAME.count * 16);
    for (const jawOpen of [0, Math.PI / 8]) {
      writeSkeletonFrames({ ...sim.pose, head: { ...head, jawOpen } }, sim.tail.frames, sim.nut, frames);
      const pivot = frameOrigin(frames, FRAME.jaw);
      for (let i = 0; i < 3; i++) {
        assert.ok(Math.abs(pivot[i] - expected[i]) < 1e-6);
        const axis = head.forward[i] * Math.cos(jawOpen) - head.dorsal[i] * Math.sin(jawOpen);
        assert.ok(Math.abs(frames[FRAME.jaw * 16 + i] - axis) < 1e-6);
      }
    }
  }
});

test('Schwanz schlägt im Stand kurz und individuell aus und bleibt dabei 19 cm lang', () => {
  const starts = [DESKTOP_GAIT, SECOND_DESKTOP_GAIT].map(gait => {
    const sim = new SquirrelSimulation(undefined, gait);
    let first = null;
    let resting = 0;
    let peak = 0;
    for (let frame = 0; frame < 60 * 6; frame++) {
      sim.step(1 / 60);
      const tail = sim.tail;
      if (tail.tipSpeed() > 0.22) first ??= frame;
      if (tail.tipSpeed() < 0.05) resting++;
      peak = Math.max(peak, tail.tipSpeed());
      assert.ok(tail.maxBend() <= TAIL_PHYSICS.maxBendPerJoint + 1e-6);
      const length = tail.nodes.slice(1).reduce((sum, p, i) =>
        sum + Math.hypot(...p.map((v, j) => v - tail.nodes[i][j])), 0);
      assert.ok(Math.abs(length - 0.19) < 1e-6);
    }
    assert.ok(first > 60 && first < 150);
    assert.ok(peak > 0.35 && resting > 235);
    return first;
  });
  assert.ok(Math.abs(starts[0] - starts[1]) > 25);
});

test('Sprunglauf aus der Blender-Sequenz hält Kontakt, Bodenfreiheit und Beinlängen', () => {
  const sim = new SquirrelSimulation(undefined, DESKTOP_GAIT);
  sim.placeAt('ground', 0.12, 1);
  const contact = new Map();
  const length = (a, b, expected) => {
    const measured = Math.hypot(...a.map((v, i) => v - b[i]));
    assert.ok(Math.abs(measured - expected) < 1e-6, `Länge ${measured} statt ${expected} bei ${sim.time} s`);
  };
  let flight = 0;
  let maxSpeed = 0;
  for (let frame = 1; frame <= 96; frame++) {
    if (frame === 12) sim.setPointer([1.27, 0.06]);
    if (frame === 60) sim.gaze = [1.54, 0.22];
    for (let step = 0; step < 4; step++) {
      sim.step(1 / 240);
      maxSpeed = Math.max(maxSpeed, sim.locomotion.speed);
      if (sim.feet.every(f => !f.planted)) flight++;
      for (const [name, leg] of Object.entries(sim.pose.limbs)) {
        const pad = leg.ball ?? leg.wrist;
        if (leg.planted) {
          if (contact.has(name)) assert.deepEqual(pad, contact.get(name));
          contact.set(name, pad.slice());
        } else contact.delete(name);
        assert.ok((leg.toeTip ?? leg.fingerTip)[1] > 0);
        if (leg.hip) {
          length(leg.hip, leg.knee, L.femur);
          length(leg.knee, leg.ankle, L.tibia);
          length(leg.ankle, leg.ball, L.metatarsus);
          assert.ok(leg.knee[1] < leg.hip[1] + 0.015, 'Knie schlägt nach oben um');
          assert.ok(Math.abs(leg.knee[2] - leg.hip[2]) < L.femur * 0.8, 'Knie kippt zur Seite');
        } else {
          length(leg.pivot, leg.shoulder, L.scapula);
          length(leg.shoulder, leg.elbow, L.humerus);
          length(leg.elbow, leg.wrist, L.forearm);
        }
      }
    }
  }
  assert.equal(maxSpeed, DESKTOP_GAIT.runLimit);
  assert.ok(flight > 0);
  assert.equal(sim.activity, 'stand');
});

test('Beim Fenstersprung bleiben die Zehen über der Kante und die Vorderpfoten landen zuerst', () => {
  const ledge = { id: 'a', left: 1.55, right: 2.5, bottom: 0.08, top: 0.34 };
  const terrain = new Terrain(buildDesktopLayout({
    width: 3, height: 1.2, startX: 0.62, windows: [ledge],
  }));
  const sim = new SquirrelSimulation(terrain, DESKTOP_GAIT);
  const contacts = new Map();
  for (let step = 0; step < 144 * 4; step++) {
    if (step === 12 * 4) sim.setPointer([1.96, ledge.top]);
    sim.step(1 / 240);
    assert.deepEqual(sim.snapshot().stretched, []);
    for (const [name, leg] of Object.entries(sim.pose.limbs)) {
      const [x, y] = leg.fingerTip ?? leg.toeTip;
      if (x < ledge.left || x > ledge.right) continue;
      assert.ok(y >= ledge.top, `${name} unter der Kante bei ${sim.time} s`);
      if (leg.planted && !contacts.has(name)) contacts.set(name, { step, front: !!leg.fingerTip });
    }
  }
  const feet = [...contacts.values()];
  assert.deepEqual(feet.map(f => f.front), [true, true, false, false]);
  assert.ok(feet[1].step < feet[2].step);
});

function checkTail(sim) {
  const { nodes, segmentLength } = sim.tail;
  assert.ok(sim.tail.maxBend() <= TAIL_PHYSICS.maxBendPerJoint + 1e-6);
  for (let i = 1; i < nodes.length; i++) {
    assert.ok(nodes[i][1] >= TAIL_PHYSICS.contactRadius - 1e-6, 'Schwanz berührt den Boden');
    const length = Math.hypot(...nodes[i].map((v, j) => v - nodes[i - 1][j]));
    assert.ok(Math.abs(length - segmentLength) < 1e-6);
  }
  return nodes.at(-1).map((v, j) => v - nodes[0][j]);
}

test('Beide Tiere balancieren im Sprunglauf, beim Bremsen und seitlich in der Wende', () => {
  for (const gait of [DESKTOP_GAIT, SECOND_DESKTOP_GAIT]) {
    const terrain = new Terrain(buildDesktopLayout({ width: 3, height: 1.2, startX: 0.6, windows: [] }));
    const sim = new SquirrelSimulation(terrain, gait);
    const running = [];
    let brake = 0;
    let sweep = 0;
    for (let step = 0; step < 140 * 4; step++) {
      if (step === 12 * 4) sim.setPointer([2.2, 0.06]);
      if (step === 100 * 4) sim.setPointer([0.72, 0.05]);
      sim.step(1 / 240);
      const [x, y, z] = checkTail(sim);
      const elevation = Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI;
      if (step >= 30 * 4 && step < 60 * 4 && sim.activity === 'bound') running.push(elevation);
      if (step >= 60 * 4 && step < 74 * 4) brake = Math.max(brake, elevation);
      if (sim.activity === 'turn') {
        sweep = Math.max(sweep, Math.abs(z));
        for (const limb of Object.values(sim.pose.limbs)) {
          assert.ok((limb.fingerTip ?? limb.toeTip)[1] > 0, 'Pfote unter dem Boden in der Wende');
        }
      }
    }
    assert.ok(Math.max(...running) - Math.min(...running) > 17);
    assert.ok(brake > Math.max(...running) + 8);
    assert.ok(sweep > 0.1);
  }
});

test('Beim Übergang zur Wand hat der Schwanz Bodenfreiheit und öffnet sich beim Umgreifen', () => {
  const terrain = new Terrain(buildDesktopLayout({ width: 3, height: 1.2, startX: 2.37, windows: [] }));
  const sim = new SquirrelSimulation(terrain, DESKTOP_GAIT);
  let sweep = 0;
  let clearance = 0;
  for (let step = 0; step < 240 * 4; step++) {
    if (step === 10 * 4) sim.setPointer([2.98, 0.65]);
    if (step === 130 * 4) sim.setPointer([2.99, 0.1]);
    sim.step(1 / 240);
    const [x, , z] = checkTail(sim);
    if (sim.maneuver?.onTrunk) {
      sweep = Math.max(sweep, Math.abs(z));
      clearance = Math.max(clearance, -x);
    }
  }
  assert.ok(sweep > 0.1);
  assert.ok(clearance > 0.05);
});

test('In der Sitzpose liegen die exportierten Fersen, Ballen und Zehen auf der Fensterkante', async () => {
  const { mesh } = await loadModel();
  const top = 0.34;
  const windows = [{ id: 'a', left: 1, right: 2.5, bottom: 0.08, top }];
  const terrain = new Terrain(buildDesktopLayout({ width: 3, height: 1.2, startX: 0.62, windows }));
  const sim = new SquirrelSimulation(terrain, DESKTOP_GAIT);
  sim.placeAt('win:a:0', 0.7, 1);
  sim.nut.held = true;
  sim.nut.follow(sim.pose.head);
  assert.ok(sim.startEating());
  for (let i = 0; i < 192; i++) sim.step(1 / 240);
  assert.equal(sim.maneuver.phase, 'eat');
  const frames = new Float32Array(FRAME.count * 16);
  writeSkeletonFrames(sim.pose, sim.tail.frames, sim.nut, frames);
  for (const side of [0, 1]) {
    const contact = { heel: Infinity, pad: Infinity, toes: Infinity };
    for (let i = 0; i < mesh.frames.length / 2; i++) {
      const frame = mesh.frames[2 * i];
      if (frame < FRAME.hind(side, 1) || frame > FRAME.hind(side, 3)) continue;
      const [x, y, z] = mesh.positions.subarray(3 * i, 3 * i + 3);
      const m = 16 * frame;
      const height = frames[m + 1] * x + frames[m + 5] * y + frames[m + 9] * z + frames[m + 13] - top;
      assert.ok(height > -0.0001, 'Hinterlauf durchdringt die Auflage');
      if (frame === FRAME.hind(side, 1)) continue;
      const part = frame === FRAME.hind(side, 3) ? 'toes' : x < 0.01 ? 'heel' : 'pad';
      contact[part] = Math.min(contact[part], height);
    }
    for (const [part, height] of Object.entries(contact)) assert.ok(height < 0.0001, part + ' schwebt');
  }
});

test('Beim Fressen bleiben Knie und Pfoten auf ihrer Seite und die Nuss im Griff', () => {
  const dist = (a, b) => Math.hypot(...a.map((v, j) => v - b[j]));
  for (const [heading, gait] of [[1, DESKTOP_GAIT], [-1, SECOND_DESKTOP_GAIT]]) {
    const sim = new SquirrelSimulation(undefined, gait);
    sim.placeAt('ground', 0.6, heading);
    sim.nut.held = true;
    sim.nut.follow(sim.pose.head);
    assert.ok(sim.startEating());
    const frames = new Float32Array(FRAME.count * 16);
    let smallest = 1;
    let last = sim.pose;
    for (let i = 0; i < 2400 && sim.maneuver; i++) {
      sim.step(1 / 240);
      const { pose, nut } = sim;
      for (const [name, leg] of Object.entries(pose.limbs)) {
        const joint = leg.knee ? 'knee' : 'fingerTip';
        assert.ok(dist(leg[joint], last.limbs[name][joint]) < 0.006, name + ' springt');
        assert.ok(leg[joint][1] > 0, name + ' unter dem Boden');
        assert.ok(!leg.stretched, name + ' überstreckt');
        if (leg.knee) {
          assert.ok(-heading * leg.side * leg.knee[2] > 0);
          assert.ok(Math.abs(dist(leg.hip, leg.knee) - L.femur) < 1e-6);
          assert.ok(Math.abs(dist(leg.knee, leg.ankle) - L.tibia) < 1e-6);
          assert.ok(Math.abs(dist(leg.ankle, leg.ball) - L.metatarsus) < 1e-6);
          if (sim.maneuver?.phase === 'eat') {
            assert.ok(leg.planted);
            assert.ok(Math.abs(leg.ankle[1] - leg.ball[1]) < 1e-8, 'Ferse hebt sich beim Nagen');
          }
        }
      }
      last = pose;
      if (sim.maneuver?.phase !== 'eat') continue;
      assert.ok(nut.held);
      smallest = Math.min(smallest, nut.scale);
      // Der Halsansatz liegt unter dem Hinterhaupt, erst die Schnauze
      // neigt sich zur Nuss. Der Brustkorb bleibt dabei nahezu waagerecht.
      assert.ok(pose.head.noseTip[1] < pose.thorax.origin[1] - 0.02);
      assert.ok(pose.head.origin[1] > pose.head.noseTip[1] + 0.035);
      assert.ok(Math.abs(pose.thorax.forward[1]) < 0.25);
      assert.ok(pose.spine.every(node => node.origin[1] < 0.11));
      assert.ok(Math.abs(dist(pose.head.neckBase, pose.head.origin)) <= L.neck);
      assert.ok(dist(pose.head.incisors, nut.position) < 0.006 * nut.scale);
      writeSkeletonFrames(pose, sim.tail.frames, nut, frames);
      for (const [side, name] of ['foreLeft', 'foreRight'].entries()) {
        const arm = pose.limbs[name];
        const hand = FRAME.fore(side, 3) * 16;
        const tip = arm.wrist.map((v, j) => v + (L.palm + L.fingers) * frames[hand + j]);
        assert.ok(-heading * arm.side * tip[2] > 0, 'Finger kreuzen sich');
        assert.ok(dist(tip, nut.position) < 0.010 * nut.scale + 0.002, 'Finger nahe der Schale');
      }
    }
    assert.ok(smallest < 0.34);
    assert.ok(sim.feet.every(foot => foot.planted));
    assert.equal(sim.maneuver, null);
  }
});
