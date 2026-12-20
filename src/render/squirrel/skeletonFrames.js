// Übersetzt die Pose der Simulation in die Rahmen (4×4-Matrizen), an denen Körperform
// und Fell hängen. Achsen jedes Rahmens: x entlang des Knochens, y zum Rücken bzw. zur
// Vorderkante der Gliedmaße, z zur rechten Körperseite.

import { smoothstep } from '../../core/math.js';
import { add, addScaled, combine, cross, dot, normalize, reject, sub } from '../../core/vec3.js';
import { HEAD_LANDMARK_M } from '../../simulation/skeleton/skeletonDefinition.js';
import { FRAME } from './bodyShape.js';

function write(out, index, origin, x, y) {
  const z = cross(x, y);
  out.set([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, origin[0], origin[1], origin[2], 1], index * 16);
}

/** Rahmen eines Knochens von `from` nach `to`; `reference` legt die y-Achse fest. */
function writeBone(out, index, from, to, reference) {
  const x = normalize(sub(to, from));
  const y = normalize(reject(reference, x), [0, 1, 0]);
  write(out, index, from, x, y);
}

// Je Wirbel: Hautgrenzen im Blender-Profil, Rücken- und Bauchpunkte
// relativ zum Becken [mm] und Breitenfaktor in der Sitzhaltung.
const SEATED_BODY = [
  [8, -42, -4, 0, 27, -42, 1.05],
  [8, -44, -3, 10, 36, -44, 1.10],
  [8, -44, 1, 23, 47, -46, 1.15],
  [8, -42, 11, 37, 58, -42, 1.17],
  [8, -44, 24, 45, 66, -36, 1.20],
  [8, -45, 36, 47, 70, -26, 1.20],
  [8, -44, 50, 45, 72, -13, 1.22],
  [8, -40, 65, 44, 84, -5, 1.21],
  [9, -35, 80, 46, 96, 7, 1.13],
];

// Weichteile legen sich in der Hocke über die gefalteten Läufe.
// Nur die Querschnitte der Haut und die Haarwurzeln werden mitgeführt.
function sittingCoat(out, amount, nutScale, pelvis, heading) {
  function contour(frame, depth, offset, width = 1) {
    const start = frame * 16;
    for (let j = 0; j < 3; j++) {
      out[start + 12 + j] += out[start + 4 + j] * offset * amount;
      out[start + 4 + j] *= 1 + (depth - 1) * amount;
      out[start + 8 + j] *= 1 + (width - 1) * amount;
    }
  }
  // Konturen im Beckenraum der Hocke. Zwei gegenüberliegende Punkte
  // steuern jeden Querschnitt unabhängig an Rücken und Bauch.
  for (const [i, [hi, lo, dx, dy, vx, vy, width]] of SEATED_BODY.entries()) {
    const start = FRAME.spine(i) * 16;
    const axisX = heading * (dx - vx) / (hi - lo);
    const axisY = (dy - vy) / (hi - lo);
    const originX = pelvis[0] + (heading * dx - axisX * hi) * 0.001;
    const originY = pelvis[1] + (dy - axisY * hi) * 0.001;
    out[start + 12] += (originX - out[start + 12]) * amount;
    out[start + 13] += (originY - out[start + 13]) * amount;
    out[start + 4] += (axisX - out[start + 4]) * amount;
    out[start + 5] += (axisY - out[start + 5]) * amount;
    out[start + 10] *= 1 + (width - 1) * amount;
  }
  contour(FRAME.neck, 1.2, -0.002);
  for (const side of [0, 1]) {
    contour(FRAME.hind(side, 0), 1.26, 0.001, 1.22);
    contour(FRAME.hind(side, 1), 1.62, 0, 1.30);
    contour(FRAME.hind(side, 2), 1.16, 0);
    contour(FRAME.fore(side, 1), 1.40, 0);
    contour(FRAME.fore(side, 2), 1.65, 0.001);
    contour(FRAME.fore(side, 3), 1, 0, 0.86);
    // Ein gemeinsamer Rahmen nähert die kürzere Projektion der
    // eingerollten Finger an der kleiner werdenden Schale an.
    const hand = FRAME.fore(side, 3) * 16;
    for (let j = 0; j < 3; j++) out[hand + j] *= 1 - amount * (0.61 - 0.33 * nutScale);
  }
}

/**
 * @param {object} pose        Pose aus der Simulation
 * @param {Array} tailFrames   Schwanzkette { position, tangent, normal }
 * @param {object} nut         Nuss { position, axis, up }
 * @param {Float32Array} out   Zielpuffer, FRAME.count × 16 Werte
 */
export function writeSkeletonFrames(pose, tailFrames, nut, out) {
  const { pelvis, thorax, head } = pose;

  write(out, FRAME.rump, pose.tailBase.position, pelvis.forward, pelvis.dorsal);
  pose.spine.forEach((node, i) => write(out, FRAME.spine(i), node.origin, node.forward, node.dorsal));

  // Hals: vom Halsansatz zum Hinterhaupt, Rückenrichtung zwischen Brustkorb und Kopf.
  const neckAxis = normalize(sub(head.origin, head.neckBase), thorax.forward);
  const neckDorsal = normalize(reject(add(thorax.dorsal, head.dorsal), neckAxis), thorax.dorsal);
  write(out, FRAME.neck, head.neckBase, neckAxis, neckDorsal);
  write(out, FRAME.head, head.origin, head.forward, head.dorsal);

  // Unterkiefer: dreht um die Querachse durch das Kiefergelenk nach unten.
  const cos = Math.cos(head.jawOpen);
  const sin = Math.sin(head.jawOpen);
  write(
    out,
    FRAME.jaw,
    head.jawHinge,
    combine(head.forward, cos, head.dorsal, -sin),
    combine(head.forward, sin, head.dorsal, cos),
  );

  // Ohren: aufgestellt, nur leicht nach hinten-außen geneigt (in Ruhe etwa 11° hinter der
  // Senkrechten auf der Kopfachse); ein Zucken legt sie kurz an.
  const ear = head.earBase ?? HEAD_LANDMARK_M.earBase;
  [
    [FRAME.earLeft, 1],
    [FRAME.earRight, -1],
  ].forEach(([index, side]) => {
    const base = add(
      head.origin,
      combine(head.forward, ear.forward, head.dorsal, ear.dorsal, head.lateral, ear.lateral * side),
    );
    const back = 0.2 + 0.54 * (pose.sitting ?? 0) + 0.5 * head.earTwitch;
    const up = normalize(combine(head.dorsal, 1, head.forward, -back, head.lateral, 0.3 * side));
    writeBone(out, index, base, add(base, up), head.forward);
  });

  // Gliedmaßen. Die y-Achse von Ober- und Unterschenkel bzw. Arm zeigt zur Vorderkante,
  // bei Fuß und Hand zum Fußrücken (von der Auflagefläche weg).
  const limbs = [
    ['hindLeft', 0],
    ['hindRight', 1],
  ];
  for (const [name, side] of limbs) {
    const limb = pose.limbs[name];
    // Vorderkante der Keule: Sie steht quer zur Körperseite. Zeigt der Oberschenkel selbst zur
    // Seite (kopfabwärts am Stamm), verliert diese Richtung ihre Bedeutung; dann gilt die
    // Seite, die dem angewinkelten Unterschenkel gegenüberliegt.
    const thigh = normalize(sub(limb.knee, limb.hip));
    const sagittal = cross(thigh, pelvis.lateral);
    const sideways = smoothstep(0.2, 0.7, 1 - dot(sagittal, sagittal));
    const oppositeShank = normalize(reject(sub(limb.knee, limb.ankle), thigh), sagittal);
    const front = addScaled(sagittal, oppositeShank, sideways);
    writeBone(out, FRAME.hind(side, 0), limb.hip, limb.knee, front);
    writeBone(out, FRAME.hind(side, 1), limb.knee, limb.ankle, cross(sub(limb.ankle, limb.knee), pelvis.lateral));
    writeBone(out, FRAME.hind(side, 2), limb.ankle, limb.ball, limb.normal);
    writeBone(out, FRAME.hind(side, 3), limb.ball, limb.toeTip, limb.normal);
  }
  const arms = [
    ['foreLeft', 0],
    ['foreRight', 1],
  ];
  for (const [name, side] of arms) {
    const limb = pose.limbs[name];
    writeBone(out, FRAME.fore(side, 0), limb.pivot, limb.shoulder, thorax.forward);
    writeBone(out, FRAME.fore(side, 1), limb.shoulder, limb.elbow, cross(sub(limb.elbow, limb.shoulder), thorax.lateral));
    writeBone(out, FRAME.fore(side, 2), limb.elbow, limb.wrist, cross(sub(limb.wrist, limb.elbow), thorax.lateral));
    writeBone(out, FRAME.fore(side, 3), limb.wrist, limb.fingerTip, limb.normal);
  }

  if (pose.sitting) sittingCoat(out, pose.sitting, nut.scale ?? 1, pelvis.origin, pose.heading);
  tailFrames.forEach((node, i) => write(out, FRAME.tail(i), node.position, node.tangent, node.normal));

  const nutAxis = normalize(nut.axis);
  write(out, FRAME.nut, nut.position, nutAxis, normalize(reject(nut.up, nutAxis), [0, 1, 0]));
  // Eine angefressene Nuss ist kleiner: die Achsen ihres Rahmens entsprechend stauchen.
  const scale = nut.scale ?? 1;
  if (scale !== 1) for (let i = 0; i < 12; i++) out[FRAME.nut * 16 + i] *= scale;
  return out;
}

/** Hilfsfunktion für Prüfungen: Ursprung eines Rahmens. */
export const frameOrigin = (frames, index) => [frames[index * 16 + 12], frames[index * 16 + 13], frames[index * 16 + 14]];

