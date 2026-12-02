// Inverse Kinematik der Gliedmaßen im Raum.
//
// Beide Beinpaare eines kleinen Säugers bestehen funktionell aus drei Abschnitten, die
// im Zickzack gefaltet sind (Fischer et al. 2002): vorn Schulterblatt – Oberarm –
// Unterarm, hinten Oberschenkel – Unterschenkel – Mittelfuß. Während des Stützens bleiben
// der erste und der dritte Abschnitt annähernd parallel ("Pantograph"). Diese Annahme
// macht die dreigliedrige Kette eindeutig lösbar: Erster und dritter Abschnitt werden zu
// einem Stab der Länge a + c zusammengefasst, der mittlere bildet den zweiten Stab.
// Anschließend werden die anatomischen Grenzen geprüft und, falls nötig, der äußere
// Abschnitt neu ausgerichtet.

import { clamp } from '../../core/math.js';
import {
  add,
  addScaled,
  combine,
  distance,
  dot,
  length,
  lerp,
  normalize,
  reject,
  scale,
  sub,
} from '../../core/vec3.js';
import { JOINT_LIMITS_RAD, SEGMENT_LENGTH_M as L } from './skeletonDefinition.js';

/**
 * Zweigliedrige Kette start → mid → end. `pole` gibt an, nach welcher Seite das
 * Mittelgelenk ausweicht. Ist das Ziel zu weit entfernt, wird die Kette gestreckt.
 */
export function solveTwoBone(start, end, lengthA, lengthB, pole) {
  const chord = sub(end, start);
  const rawDistance = length(chord);
  const direction = normalize(chord, pole);
  const reach = clamp(rawDistance, Math.abs(lengthA - lengthB) + 1e-4, lengthA + lengthB - 1e-4);
  const cosA = clamp((lengthA * lengthA + reach * reach - lengthB * lengthB) / (2 * lengthA * reach), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const side = normalize(reject(pole, direction), [0, 1, 0]);
  const mid = add(start, combine(direction, lengthA * cosA, side, lengthA * sinA));
  return { mid, stretched: rawDistance > lengthA + lengthB };
}

const HIND_REACH = L.femur + L.tibia + L.metatarsus;
const FORE_REACH = L.scapula + L.humerus + L.forearm;
export const LIMB_REACH_M = Object.freeze({ hind: HIND_REACH, fore: FORE_REACH });

/**
 * Hinterlauf: Hüfte → Knie → Ferse → Zehengrundgelenk → Zehenspitze.
 *
 * @param {object} p
 * @param {number[]} p.hip        Hüftgelenk
 * @param {number[]} p.ball       Zehengrundgelenk (Ballen), Ziel der Kette
 * @param {number[]} p.normal     Flächennormale an der Pfote bzw. Rückenrichtung im Flug
 * @param {number[]} p.toeDir     Richtung der Zehen auf der Fläche
 * @param {number[]} p.forward    Vorwärtsrichtung des Beckens
 * @param {number[]} p.outward    seitlich vom Körper weg
 * @param {boolean} p.planted     Pfote trägt Last
 * @param {number} p.abduction    0 = Knie in der Körperebene, 1 = stark abgespreizt (Klettern)
 */
export function solveHindLimb({ hip, ball, normal, toeDir, forward, outward, planted, abduction }) {
  const spread = 0.35 + 0.75 * abduction;
  const kneePole = normalize(combine(forward, 1, outward, spread, normal, 0.5 * abduction));

  // 1. Pantograph-Lösung: Oberschenkel und Mittelfuß parallel.
  const prior = solveTwoBone(hip, ball, L.femur + L.metatarsus, L.tibia, kneePole);
  const parallel = normalize(sub(prior.mid, hip));

  // 2. Fersenhöhe begrenzen. Der Winkel misst, wie steil der Mittelfuß auf der Fläche
  //    steht: Beim Sohlengänger liegt er im frühen Stütz auf, beim Abdruck hebt sich
  //    die Ferse, bis nur noch die Zehen tragen.
  const limits = planted ? JOINT_LIMITS_RAD.heelLiftStance : JOINT_LIMITS_RAD.heelLiftSwing;
  const heelLift = clamp(
    Math.atan2(-dot(parallel, normal), dot(parallel, toeDir)),
    limits[0],
    limits[1],
  );
  let footDir = combine(toeDir, Math.cos(heelLift), normal, -Math.sin(heelLift));
  // Seitliche Auslenkung des Fußes aus der Pantograph-Lösung übernehmen (Spreizstellung).
  const sideways = sub(parallel, combine(toeDir, dot(parallel, toeDir), normal, dot(parallel, normal)));
  footDir = normalize(addScaled(footDir, sideways, planted ? 0.5 : 1));
  let ankle = addScaled(ball, footDir, -L.metatarsus);

  // 3. Liegt die Ferse außer Reichweite von Ober- und Unterschenkel, den Fuß zur Hüfte
  //    hin aufrichten, bis die Kette schließt.
  const thighReach = L.femur + L.tibia - 5e-4;
  let stretched = false;
  if (distance(hip, ankle) > thighReach) {
    const towardHip = normalize(sub(hip, ball));
    let low = 0;
    let high = 1;
    for (let i = 0; i < 10; i++) {
      const middle = (low + high) / 2;
      const candidate = addScaled(ball, normalize(lerp(scale(footDir, -1), towardHip, middle)), L.metatarsus);
      if (distance(hip, candidate) > thighReach) low = middle;
      else high = middle;
    }
    const direction = normalize(lerp(scale(footDir, -1), towardHip, high));
    ankle = addScaled(ball, direction, L.metatarsus);
    footDir = scale(direction, -1);
    stretched = distance(hip, ankle) > thighReach + 1e-4;
  }
  const knee = solveTwoBone(hip, ankle, L.femur, L.tibia, kneePole).mid;

  // 4. Zehen: aufgesetzt liegen sie flach und halten mit den Krallen, in der Luft
  //    setzen sie den Mittelfuß leicht gebeugt fort.
  let toeTip;
  if (planted) {
    toeTip = addScaled(addScaled(ball, toeDir, L.toes), normal, -0.003);
  } else {
    const plantar = normalize(reject(scale(normal, -1), footDir), scale(normal, -1));
    toeTip = add(ball, combine(footDir, L.toes * 0.9, plantar, L.toes * 0.42));
  }
  return { hip, knee, ankle, ball, toeTip, stretched };
}

/**
 * Vorderlauf: Schulterblatt-Drehpunkt → Schultergelenk → Ellbogen → Handgelenk → Fingerspitze.
 *
 * @param {object} p
 * @param {number[]} p.pivot      Drehpunkt des Schulterblatts am Brustkorb
 * @param {number[]} p.wrist      Handgelenk, Ziel der Kette
 * @param {number[]} p.normal     Flächennormale an der Pfote bzw. Rückenrichtung im Flug
 * @param {number[]} p.toeDir     Richtung der Finger auf der Fläche
 * @param {number[]} p.forward    Vorwärtsrichtung des Brustkorbs
 * @param {number[]} p.dorsal     Rückenrichtung des Brustkorbs
 * @param {number[]} p.outward    seitlich vom Körper weg
 * @param {boolean} p.planted
 * @param {number} p.abduction    0 = Ellbogen am Körper, 1 = abgespreizt (Klettern)
 */
export function solveForeLimb({ pivot, wrist, normal, toeDir, forward, dorsal, outward, planted, abduction }) {
  // 1. Pantograph-Lösung: Schulterblatt und Unterarm parallel, Oberarm zeigt nach hinten.
  const prior = solveTwoBone(pivot, wrist, L.scapula + L.forearm, L.humerus, forward);
  let scapulaDir = normalize(sub(prior.mid, pivot));

  // 2. Das Schulterblatt gleitet auf dem Brustkorb nur in dessen Längsebene und in
  //    einem begrenzten Winkelbereich.
  const ventral = scale(dorsal, -1);
  const tilt = clamp(
    Math.atan2(dot(scapulaDir, forward), dot(scapulaDir, ventral)),
    JOINT_LIMITS_RAD.scapulaTilt[0],
    JOINT_LIMITS_RAD.scapulaTilt[1],
  );
  scapulaDir = combine(ventral, Math.cos(tilt), forward, Math.sin(tilt));
  const shoulder = addScaled(pivot, scapulaDir, L.scapula);

  // 3. Oberarm und Unterarm schließen die Kette; der Ellbogen weicht nach hinten aus.
  const elbowPole = normalize(
    combine(forward, -1, outward, 0.25 + 0.9 * abduction, normal, 0.35 * abduction),
  );
  const arm = solveTwoBone(shoulder, wrist, L.humerus, L.forearm, elbowPole);
  const elbow = arm.mid;

  // 4. Hand: aufgesetzt liegt sie flach in Zehenrichtung, in der Luft hängt sie gebeugt.
  const handLength = L.palm + L.fingers;
  let fingerTip;
  if (planted) {
    fingerTip = addScaled(addScaled(wrist, toeDir, handLength), normal, -0.004);
  } else {
    const forearmDir = normalize(sub(wrist, elbow));
    const palmar = normalize(reject(scale(normal, -1), forearmDir), scale(normal, -1));
    fingerTip = add(wrist, combine(forearmDir, handLength * 0.8, palmar, handLength * 0.5));
  }
  return { pivot, shoulder, elbow, wrist, fingerTip, stretched: arm.stretched };
}
