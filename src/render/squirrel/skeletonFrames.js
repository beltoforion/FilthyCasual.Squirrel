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
  const ear = HEAD_LANDMARK_M.earBase;
  [
    [FRAME.earLeft, 1],
    [FRAME.earRight, -1],
  ].forEach(([index, side]) => {
    const base = add(
      head.origin,
      combine(head.forward, ear.forward, head.dorsal, ear.dorsal, head.lateral, ear.lateral * side),
    );
    const back = 0.2 + 0.5 * head.earTwitch;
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

