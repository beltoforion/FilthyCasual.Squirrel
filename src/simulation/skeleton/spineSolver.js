// Brust-Lenden-Wirbelsäule als Kette fester Länge zwischen Becken und Brustkorb.
//
// Eingabe sind zwei Punkte in der Bewegungsebene: das Lumbosakralgelenk (hinten) und
// der erste Brustwirbel (vorn). Weil die Wirbelsäule ihre Länge behält, legt ihr Abstand
// die Gesamtbiegung fest; die Biegung verteilt sich nach SPINE_BEND_SHARE auf die Gelenke.
// Aus der Kette ergeben sich die Neigungen von Becken und Brustkorb – sie werden also
// nicht vorgegeben, sondern folgen aus der Haltung der beiden Gürtel.

import { clamp } from '../../core/math.js';
import {
  JOINT_LIMITS_RAD,
  SEGMENT_LENGTH_M,
  SPINE_BEND_SHARE,
  SPINE_SEGMENT_COUNT,
} from './skeletonDefinition.js';

const SEGMENT_LENGTH = SEGMENT_LENGTH_M.spine / SPINE_SEGMENT_COUNT;

/** Aufsummierte Biegeanteile: Richtung von Segment i relativ zum Becken. */
const CUMULATIVE_SHARE = SPINE_BEND_SHARE.reduce((list, share) => {
  list.push((list.length ? list[list.length - 1] : 0) + share);
  return list;
}, []);

// Beim Sitzen rollt sich auch der vordere Rumpf über den Schoß.
// Geschätzte kumulierte Winkelanteile bei gleicher Länge und Gesamtbeugung.
const SEATED_SHARE = [0.07, 0.26, 0.48, 0.69, 0.86, 0.96, 0.99, 1];

/**
 * Kette im Körpersystem: Becken zeigt nach +x, Rücken nach +y.
 * Positive Biegung (Rundrücken) dreht die Segmente im Uhrzeigersinn.
 */
function localChain(bend, sitting = 0) {
  const points = [[0, 0]];
  const angles = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < SPINE_SEGMENT_COUNT; i++) {
    const angle = -bend * (CUMULATIVE_SHARE[i] + sitting * (SEATED_SHARE[i] - CUMULATIVE_SHARE[i]));
    angles.push(angle);
    x += Math.cos(angle) * SEGMENT_LENGTH;
    y += Math.sin(angle) * SEGMENT_LENGTH;
    points.push([x, y]);
  }
  return { points, angles };
}

/** Abstand Becken–Brustkorb bei gegebener Gesamtbiegung [m]. */
export function spineChordLength(bend, sitting = 0) {
  const end = localChain(bend, sitting).points[SPINE_SEGMENT_COUNT];
  return Math.hypot(end[0], end[1]);
}

/** Größter und kleinster Gürtelabstand, den die Gelenkgrenzen zulassen. */
export const SPINE_CHORD_MAX = SEGMENT_LENGTH_M.spine;

/**
 * Biegung, bei der die Kette genau den Abstand `chord` überbrückt.
 * `flexion` wählt die Lösung: true = Rundrücken, false = Hohlkreuz.
 */
export function spineBendForChord(chord, flexion) {
  const limit = flexion ? JOINT_LIMITS_RAD.spineFlexionMax : JOINT_LIMITS_RAD.spineExtensionMax;
  if (chord >= SPINE_CHORD_MAX) return 0;
  let low = 0;
  let high = limit;
  if (spineChordLength(high) > chord) return flexion ? high : -high;
  for (let i = 0; i < 18; i++) {
    const middle = (low + high) / 2;
    if (spineChordLength(middle) > chord) low = middle;
    else high = middle;
  }
  const magnitude = (low + high) / 2;
  return flexion ? magnitude : -magnitude;
}

/**
 * Wirbelsäule zwischen zwei Punkten aufspannen.
 * @param {number[]} hind   Lumbosakralgelenk [x, y]
 * @param {number[]} front  gewünschte Lage des ersten Brustwirbels [x, y]
 * @param {number} bend     Gesamtbiegung, positiv = Rundrücken
 * @param {number} heading  +1: Tier blickt entlang der Kette nach rechts herum (Rücken links
 *                          der Laufrichtung), -1: gespiegelt
 * @returns {{nodes:number[][], angles:number[], pelvisAngle:number, thoraxAngle:number}}
 *   Knoten vom Becken zum Brustkorb und die Vorwärtsrichtungen der Segmente [rad].
 */
export function solveSpine(hind, front, bend, heading, sitting = 0) {
  bend = clamp(bend, -JOINT_LIMITS_RAD.spineExtensionMax, JOINT_LIMITS_RAD.spineFlexionMax);
  const chain = localChain(bend, sitting);
  const mirror = heading < 0 ? -1 : 1;
  const end = chain.points[SPINE_SEGMENT_COUNT];
  const rotation =
    Math.atan2(front[1] - hind[1], front[0] - hind[0]) - Math.atan2(end[1], end[0] * mirror);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const nodes = chain.points.map(([x, y]) => {
    const mx = x * mirror;
    return [hind[0] + mx * cos - y * sin, hind[1] + mx * sin + y * cos];
  });
  const toWorld = (angle) => (mirror > 0 ? rotation + angle : rotation + Math.PI - angle);
  const angles = chain.angles.map(toWorld);
  return {
    nodes,
    angles,
    pelvisAngle: toWorld(0),
    thoraxAngle: angles[SPINE_SEGMENT_COUNT - 1],
    bend,
  };
}
