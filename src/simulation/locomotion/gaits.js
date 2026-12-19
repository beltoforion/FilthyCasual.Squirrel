// Gangarten: Kennwerte in Abhängigkeit von der Geschwindigkeit.
//
// Abgeleitet aus Einzelbildfolgen von Sciurus vulgaris (Wikimedia Commons, 25–50 Bilder/s)
// und ergänzt um Literaturwerte für Baumhörnchen:
//
//   Ruhiger Lauf  – auch langsam hüpft das Tier paarweise. Die Vorderpfoten lösen sich,
//                   der Körper streckt sich waagrecht, sie setzen nach etwa 130 ms auf;
//                   die Hinterpfoten folgen rund 70 ms später dicht hinter die Hände,
//                   der Rücken wölbt sich dabei hoch. Keine Flugphase. Ein Hüpfer dauert
//                   etwa 230–300 ms und bringt 0,11–0,15 m.
//   Rennen        – Sprunglauf (Halbgalopp): Hinterpfoten gemeinsam, gestreckte Flugphase
//                   von 70–100 ms, Vorderpfoten kurz nacheinander (Stütz etwa 70 ms),
//                   danach fast ohne zweite Flugphase wieder die Hinterpfoten, die vor
//                   den Abdrücken der Hände landen. Zyklus 300 ms, im Sprint 200 ms.
//   Aufstieg      – Hüpfen am Stamm mit paarweise greifenden Pfoten, 8–10 Zyklen/s,
//                   0,13–0,15 m je Zyklus.
//   Abstieg       – kopfvoran in kurzen Schüben, die Vorderpfoten greifen abwechselnd,
//                   die umgedrehten Hinterfüße halten oberhalb des Beckens.
//   Kriechschritt – nur für wenige Zentimeter Nachrücken und Rückwärtstreten.
//
// Die Wirbelsäule ist beim Aufsetzen der Hinterpfoten am stärksten gebeugt und kurz
// nach deren Abdruck gestreckt (Schilling & Hackert 2006).
//
// Reihenfolge der Pfoten in allen Feldern: hinten links, hinten rechts, vorn links, vorn rechts.

import { clamp, mix, rad, smoothstep } from '../../core/math.js';

/** Erdbeschleunigung [m/s²]. */
export const GRAVITY = 9.81;

/** Höchstgeschwindigkeiten je Fortbewegungsart [m/s]. */
export const SPEED_LIMIT = Object.freeze({
  calmWalk: 0.5,
  sprint: 3.2,
  climbUp: 1.15,
  climbDown: 0.4,
  corner: 0.5,
  backward: 0.2,
});

/** Geschwindigkeitsbänder der Übergänge zwischen den Gangarten am Boden [m/s]. */
const CREEP_TO_HOP = Object.freeze([0.1, 0.24]);
const HOP_TO_BOUND = Object.freeze([0.6, 0.95]);

function creep(v) {
  return {
    strideLength: 0.06 + 0.15 * v, // m
    dutyHind: 0.72,
    dutyFore: 0.72,
    // Laterale Schrittfolge: hinten links, vorn links, hinten rechts, vorn rechts.
    touchdownPhase: [0.0, 0.5, 0.28, 0.78],
    // Im Stand hockt das Tier kompakt: Hinterpfoten weit unter dem Körper, Rücken gerundet.
    stanceCenterHind: 0.03, // m vor dem Beckenknoten
    stanceCenterFore: -0.004, // m vor dem Schulterknoten
    bodyDrop: 0.008, // m, um die beide Gürtel tiefer getragen werden
    footLiftHind: 0.012,
    footLiftFore: 0.011,
    bendMean: rad(70),
    bendAmplitude: rad(2),
    bendPeakPhase: 0,
    stanceDipHind: 0.001,
    stanceDipFore: 0.001,
    flightRise: 0.1, // Anteil der ballistischen Steighöhe, den der Gürtel in der Schwungphase mitmacht
    speedRipple: 0,
    ripplePeakPhase: 0,
  };
}

function hop(v) {
  return {
    strideLength: 0.1 + 0.08 * v,
    dutyHind: 0.7,
    dutyFore: 0.44,
    // Vorderpfoten setzen auf, wenn die Hinterpfoten abdrücken: keine Flugphase.
    touchdownPhase: [0.0, 0.03, 0.7, 0.735],
    stanceCenterHind: 0.03, // Hinterpfoten landen dicht hinter den Händen
    stanceCenterFore: 0.0,
    bodyDrop: 0.002,
    footLiftHind: 0.03,
    footLiftFore: 0.02,
    bendMean: rad(38),
    bendAmplitude: rad(28),
    bendPeakPhase: -0.02,
    stanceDipHind: 0.004,
    stanceDipFore: 0.005,
    flightRise: 0.8,
    speedRipple: 0.22,
    ripplePeakPhase: 0.45,
  };
}

function bound(v) {
  const fast = smoothstep(0.9, 3.0, v);
  const dutyHind = clamp(0.62 - 0.1 * v, 0.28, 0.55);
  const dutyFore = clamp(0.4 - 0.06 * v, 0.2, 0.36);
  const foreTouchdown = 1 - dutyFore - mix(0.0, 0.07, fast);
  return {
    strideLength: 0.1 + 0.15 * v,
    dutyHind,
    dutyFore,
    touchdownPhase: [0.0, 0.03, foreTouchdown, foreTouchdown + mix(0.04, 0.07, fast)],
    // Langsam landen die Hinterpfoten weit unter dem Körper, schnell wird der Stütz
    // nach hinten in den gestreckten Abdruck verlagert.
    stanceCenterHind: mix(0.03, -0.012, fast),
    stanceCenterFore: mix(0.0, -0.004, fast),
    bodyDrop: 0,
    footLiftHind: mix(0.024, 0.034, fast),
    footLiftFore: mix(0.02, 0.026, fast),
    bendMean: rad(34),
    bendAmplitude: mix(rad(24), rad(30), fast),
    bendPeakPhase: -0.04,
    stanceDipHind: mix(0.006, 0.01, fast),
    stanceDipFore: mix(0.006, 0.009, fast),
    flightRise: 0.8,
    speedRipple: 0,
    ripplePeakPhase: 0,
  };
}

/** Waagrechter Untergrund: Kriechschritt, ruhiger Lauf, Sprunglauf und ihre Übergänge. */
function levelGait(v) {
  const slow = blendGaits(creep(v), hop(v), smoothstep(CREEP_TO_HOP[0], CREEP_TO_HOP[1], v));
  return blendGaits(slow, bound(v), smoothstep(HOP_TO_BOUND[0], HOP_TO_BOUND[1], v));
}

/**
 * Aufstieg am Stamm: Hüpfen mit paarweise greifenden Vorder- und Hinterpfoten.
 * Der Stützanteil liegt über 0,5, sodass stets ein Pfotenpaar hält.
 */
function climbUp(v) {
  return {
    strideLength: 0.1 + 0.035 * v,
    dutyHind: 0.58,
    dutyFore: 0.58,
    touchdownPhase: [0.0, 0.05, 0.5, 0.56],
    // Im Halt sitzen die Hinterpfoten auf Höhe der Hüfte, die Ferse am Schwanzansatz; im Aufstieg
    // setzen sie knapp vor der Hüfte auf und stemmen bis weit dahinter.
    stanceCenterHind: mix(-0.012, -0.04, smoothstep(0.1, 0.5, v)),
    stanceCenterFore: 0.02, // Vorderpfoten greifen oberhalb der Schulter, etwa auf Ohrhöhe
    bodyDrop: 0,
    footLiftHind: 0.012,
    footLiftFore: 0.012,
    bendMean: rad(22),
    bendAmplitude: rad(20),
    bendPeakPhase: 0.0,
    stanceDipHind: 0.002,
    stanceDipFore: 0.002,
    flightRise: 0.1,
    // Der Körper wird schubweise gehoben: am schnellsten, während die Hinterläufe strecken.
    speedRipple: 0.45,
    ripplePeakPhase: 0.3,
  };
}

/**
 * Abstieg kopfvoran: Kreuzgang in kurzen Schüben, bei dem nur eine Pfote gleichzeitig
 * umgreift. Die Hinterfüße sind um etwa 180° nach hinten gedreht und hängen oberhalb
 * des Beckens mit den Krallen im Untergrund (Jenkins & McClearn 1984).
 */
function climbDown(v) {
  return {
    strideLength: 0.075 + 0.06 * v,
    dutyHind: 0.77,
    dutyFore: 0.77,
    touchdownPhase: [0.0, 0.5, 0.75, 0.25],
    // Die Hinterläufe hängen nach hinten: im Halt fast gestreckt neben dem Schwanzansatz, im
    // Abstieg greifen sie in kurzen Schritten nach.
    stanceCenterHind: mix(-0.122, -0.07, smoothstep(0.1, 0.4, v)),
    stanceCenterFore: 0.03,
    bodyDrop: 0,
    footLiftHind: 0.011,
    footLiftFore: 0.011,
    bendMean: rad(12),
    bendAmplitude: rad(5),
    bendPeakPhase: 0.0,
    stanceDipHind: 0.001,
    stanceDipFore: 0.001,
    flightRise: 0.05,
    speedRipple: 0.55,
    ripplePeakPhase: 0.1,
  };
}

function blendGaits(a, b, t) {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out = {};
  for (const key of Object.keys(a)) {
    out[key] = Array.isArray(a[key])
      ? a[key].map((value, i) => mix(value, b[key][i], t))
      : mix(a[key], b[key], t);
  }
  return out;
}

/**
 * Haltung des Rumpfs je Untergrund: Abstand der Wirbelsäule (Becken- und Schulterknoten)
 * von der Fläche und halbe Spurbreite [m]. Am Stamm hockt das Tier wie am Boden, es liegt
 * nicht mit dem Bauch an: Auf Profilfotos steht die Rückenlinie über dem Becken rund 8 cm
 * von der Rinde ab (geschätzt an der Kopflänge), und aus den Segmentwinkeln, die Schmidt &
 * Fischer (2011) am 60° steilen Ast gemessen haben, ergibt sich mit den Knochenlängen hier
 * eine Hüfthöhe von etwa 7 cm. Zwischen Rücken und Rinde sitzt die Keule mit dem
 * angewinkelten Hinterlauf. Die Pfoten greifen breiter als am Boden.
 */
export const POSTURE = Object.freeze({
  level: Object.freeze({ hipClearance: 0.072, shoulderClearance: 0.064, halfTrackHind: 0.026, halfTrackFore: 0.021 }),
  trunk: Object.freeze({ hipClearance: 0.07, shoulderClearance: 0.066, halfTrackHind: 0.036, halfTrackFore: 0.03 }),
});

/**
 * Kennwerte der aktuellen Gangart.
 * @param {{trunk:number, upness:number}} surface  trunk: 0 = waagrecht … 1 = am Stamm;
 *        upness: +1 = Kopf nach oben, -1 = Kopf nach unten
 * @param {number} speed  Betrag der Geschwindigkeit [m/s]
 */
export function sampleGait(surface, speed) {
  const level = levelGait(speed);
  if (surface.trunk <= 0.001) return level;
  const climbing = blendGaits(climbDown(speed), climbUp(speed), smoothstep(-0.35, 0.35, surface.upness));
  return blendGaits(level, climbing, surface.trunk);
}

/**
 * Höhenänderung eines Gürtels über einen Schrittzyklus [m].
 * Im Stütz federt er ein, in der Schwungphase seiner Pfoten folgt er einer Wurfparabel
 * (Steighöhe g·T²/8 für die Flugdauer T).
 * @param {number} localPhase  Phase seit dem Aufsetzen des Pfotenpaars, 0…1
 */
export function girdleLift(localPhase, duty, dip, swingDuration, riseShare) {
  if (localPhase < duty) return -dip * Math.sin((Math.PI * localPhase) / duty);
  const rise = clamp((riseShare * GRAVITY * swingDuration * swingDuration) / 8, 0, 0.032);
  return rise * Math.sin((Math.PI * (localPhase - duty)) / (1 - duty));
}
