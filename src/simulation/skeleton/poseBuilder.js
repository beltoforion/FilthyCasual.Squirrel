// Setzt aus Rumpfhaltung, Pfotenpositionen und Kopfrichtung das vollständige Skelett
// zusammen. Ergebnis sind Gelenkpunkte im Raum; der Renderer liest nur diese Pose.
//
// Die Bewegung liegt in der Bildebene. Nur beim Wenden dreht sich der Körper aus ihr
// heraus: Dann erhält jeder Körperabschnitt einen Gierwinkel um die Flächennormale,
// der Kopf voran, das Becken zuletzt. In der Seitenansicht erscheint der Rumpf dabei
// verkürzt, bis er in Gegenrichtung wieder gestreckt ist.

import { mix, mixAngle } from '../../core/math.js';
import { add, addScaled, combine, cross, lerp, limitLength, sub } from '../../core/vec3.js';
import { solveForeLimb, solveHindLimb } from './limbSolver.js';
import {
  BODY_FRACTION,
  GIRDLE_OFFSET_M,
  HEAD_LANDMARK_M,
  NECK_REACH_MAX_M,
  SEGMENT_LENGTH_M,
  SPINE_SEGMENT_COUNT,
  TAIL_AXIS_STABILISATION,
} from './skeletonDefinition.js';
import { solveSpine } from './spineSolver.js';

const direction2 = (angle) => [Math.cos(angle), Math.sin(angle)];

/**
 * Hebt Richtungen der Bildebene in den Raum.
 * Ohne Wende bleibt z = 0. Mit Wende wird die Komponente entlang der Laufrichtung um
 * den Gierwinkel zum Betrachter gedreht, die Komponente entlang der Normale bleibt.
 */
function createLifter(heading, turn) {
  if (!turn) {
    return {
      yawAt: () => 0,
      direction: (d) => [d[0], d[1], 0],
      dorsal: (d) => [-d[1] * heading, d[0] * heading, 0],
    };
  }
  const tangent = [turn.tangent[0], turn.tangent[1], 0];
  const normal = [turn.normal[0], turn.normal[1], 0];
  const towardViewer = [0, 0, -1];
  const along = (yaw) => combine(tangent, Math.cos(yaw), towardViewer, Math.sin(yaw));
  const split = (d) => [
    d[0] * tangent[0] + d[1] * tangent[1],
    d[0] * normal[0] + d[1] * normal[1],
  ];
  return {
    yawAt: turn.yawAt,
    direction: (d, yaw) => {
      const [u, v] = split(d);
      return combine(along(yaw), u, normal, v);
    },
    dorsal: (d, yaw) => {
      const [u, v] = split(d);
      return combine(along(yaw), -v, normal, u);
    },
  };
}

function frame(origin, forward2, yaw, lifter) {
  const forward = lifter.direction(forward2, yaw);
  const dorsal = lifter.dorsal(forward2, yaw);
  return { origin, forward, dorsal, lateral: cross(dorsal, forward) };
}

const offsetPoint = (f, o, side = 0) =>
  add(f.origin, combine(f.forward, o.forward, f.dorsal, o.dorsal, f.lateral, (o.lateral ?? 0) * side));

/**
 * @param {object} input
 * @param {object} input.body   Rumpfhaltung: heading, anchorHind, anchorFront, bend,
 *                              trunkHind, trunkFront und optional turn
 *                              { tangent, normal, yawAt(fraction), pivotNode }
 * @param {Foot[]} input.feet   Pfoten in der Reihenfolge hinten links/rechts, vorn links/rechts
 * @param {object} input.head   angle (Blickrichtung in der Bildebene), reach (0…1),
 *                              mouthTarget (Punkt, den die Schneidezähne erreichen sollen)
 */
/**
 * Wirbelsäule aufspannen und ihre Knoten in den Raum heben.
 * Manöver nutzen dies, um die Lage von Becken und Brustkorb während einer Wende
 * vorauszuberechnen.
 * @returns {{spine:object, frames:object[], lifter:object}}
 */
export function buildSpineFrames(body) {
  const { heading, turn } = body;
  const lifter = createLifter(heading, turn);
  const spine = solveSpine(body.anchorHind, body.anchorFront, body.bend, heading);
  const fractionOf = (i) => mix(BODY_FRACTION.pelvis, BODY_FRACTION.thorax, i / SPINE_SEGMENT_COUNT);
  const positions = new Array(SPINE_SEGMENT_COUNT + 1);
  if (!turn) {
    for (let i = 0; i <= SPINE_SEGMENT_COUNT; i++) positions[i] = [spine.nodes[i][0], spine.nodes[i][1], 0];
  } else {
    const pivot = turn.pivotNode;
    positions[pivot] = [spine.nodes[pivot][0], spine.nodes[pivot][1], 0];
    const step = (i) => {
      const delta = [spine.nodes[i + 1][0] - spine.nodes[i][0], spine.nodes[i + 1][1] - spine.nodes[i][1]];
      return lifter.direction(delta, lifter.yawAt(fractionOf(i + 0.5)));
    };
    for (let i = pivot; i < SPINE_SEGMENT_COUNT; i++) positions[i + 1] = add(positions[i], step(i));
    for (let i = pivot - 1; i >= 0; i--) positions[i] = sub(positions[i + 1], step(i));
  }
  const spineFrames = positions.map((origin, i) => {
    const angle =
      i === 0
        ? spine.pelvisAngle
        : i === SPINE_SEGMENT_COUNT
          ? spine.thoraxAngle
          : mixAngle(spine.angles[i - 1], spine.angles[i], 0.5);
    return frame(origin, direction2(angle), lifter.yawAt(fractionOf(i)), lifter);
  });
  return { spine, frames: spineFrames, lifter };
}

export function buildPose({ body, feet, head }) {
  const { heading } = body;
  const { spine, frames: spineFrames, lifter } = buildSpineFrames(body);
  const pelvis = spineFrames[0];
  const thorax = spineFrames[SPINE_SEGMENT_COUNT];

  // --- Schwanzansatz: fest mit dem Becken verbunden -------------------------------
  const rumpAngle = Math.atan2(
    body.anchorFront[1] - body.anchorHind[1],
    body.anchorFront[0] - body.anchorHind[0],
  );
  const tailAxisAngle = mixAngle(spine.pelvisAngle, rumpAngle, TAIL_AXIS_STABILISATION);
  const tailFrame = frame(pelvis.origin, direction2(tailAxisAngle), lifter.yawAt(0), lifter);
  const tailBase = {
    position: offsetPoint(pelvis, GIRDLE_OFFSET_M.tailBase),
    caudal: [-tailFrame.forward[0], -tailFrame.forward[1], -tailFrame.forward[2]],
    dorsal: tailFrame.dorsal,
  };

  // --- Hals und Kopf --------------------------------------------------------------
  const neckBase = offsetPoint(thorax, GIRDLE_OFFSET_M.neckBase);
  const headYaw = lifter.yawAt(BODY_FRACTION.head);
  const headFrame = frame([0, 0, 0], direction2(head.angle), headYaw, lifter);
  const neckAngle = mixAngle(spine.thoraxAngle, head.angle, 0.45) + heading * 0.35;
  const neckVector = lifter.direction(direction2(neckAngle), lifter.yawAt(0.86));
  let occiput = addScaled(neckBase, neckVector, SEGMENT_LENGTH_M.neck);
  if (head.mouthTarget && head.reach > 0) {
    // Der Kopf wird so geführt, dass die Schneidezähne den Zielpunkt treffen; der Hals
    // kann sich dabei nur begrenzt strecken.
    const incisors = HEAD_LANDMARK_M.incisors;
    const wanted = sub(
      head.mouthTarget,
      combine(headFrame.forward, incisors.forward, headFrame.dorsal, incisors.dorsal),
    );
    const reachable = add(neckBase, limitLength(sub(wanted, neckBase), NECK_REACH_MAX_M));
    occiput = lerp(occiput, reachable, head.reach);
  }
  headFrame.origin = occiput;
  const headPose = {
    ...headFrame,
    neckBase,
    noseTip: offsetPoint(headFrame, HEAD_LANDMARK_M.noseTip),
    incisors: offsetPoint(headFrame, HEAD_LANDMARK_M.incisors),
    jawHinge: offsetPoint(headFrame, HEAD_LANDMARK_M.jawHinge),
    jawOpen: head.jawOpen ?? 0,
    eyeOpen: head.eyeOpen ?? 1,
    earTwitch: head.earTwitch ?? 0,
  };

  // --- Gliedmaßen -----------------------------------------------------------------
  const limbs = {};
  for (const foot of feet) {
    const outwardOf = (f) => [f.lateral[0] * foot.side, f.lateral[1] * foot.side, f.lateral[2] * foot.side];
    if (foot.pair === 'hind') {
      limbs[foot.name] = solveHindLimb({
        hip: offsetPoint(pelvis, GIRDLE_OFFSET_M.hip, foot.side),
        ball: foot.position,
        normal: foot.normal,
        toeDir: foot.toeDirection,
        forward: pelvis.forward,
        outward: outwardOf(pelvis),
        planted: foot.planted,
        trunk: body.trunkHind ?? 0,
        drive: body.drive ?? 0,
      });
    } else {
      limbs[foot.name] = solveForeLimb({
        pivot: offsetPoint(thorax, GIRDLE_OFFSET_M.scapulaPivot, foot.side),
        wrist: foot.position,
        normal: foot.normal,
        toeDir: foot.toeDirection,
        forward: thorax.forward,
        dorsal: thorax.dorsal,
        outward: outwardOf(thorax),
        planted: foot.planted,
        abduction: body.trunkFront ?? 0,
      });
    }
    limbs[foot.name].planted = foot.planted;
    limbs[foot.name].side = foot.side;
    limbs[foot.name].normal = foot.normal;
    limbs[foot.name].toeDirection = foot.toeDirection;
  }

  return {
    heading,
    bend: spine.bend,
    /** Vorwärtsrichtung des Brustkorbs in der Bildebene [rad], vor einer Wende. */
    thoraxAngle: spine.thoraxAngle,
    pelvisAngle: spine.pelvisAngle,
    spine: spineFrames,
    pelvis,
    thorax,
    tailBase,
    head: headPose,
    limbs,
    contacts: feet.map((foot) => ({
      name: foot.name,
      pair: foot.pair,
      point: foot.surfacePoint,
      planted: foot.planted,
      toeSign: foot.contact?.toeSign ?? 1,
    })),
  };
}
