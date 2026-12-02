// Aktive Grundhaltungen des Schwanzes.
//
// Jede Haltung beschreibt den Winkel eines Schwanzabschnitts gegenüber der nach hinten
// verlängerten Beckenachse, positiv zum Rücken hin. q läuft vom Ansatz (0) zur Spitze (1).
// Beobachtete Haltungen von Sciurus vulgaris (Einzelbildfolgen):
//   Stand, ruhig    – Haken: Ansatz nach hinten, Bogen nach oben, Spitze fällt ab
//   Sichern         – nach einem abrupten Halt schlägt der Schwanz hoch und bleibt
//                     mindestens 0,7 s fast senkrecht stehen
//   Ruhiger Lauf    – beim Strecken gerade nachgezogen, nach der Landung federt er in
//                     einen nach oben gewölbten Bogen
//   Rennen          – gerade; im Flug 0–15° über der Waagrechten, im Stütz der
//                     Hinterpfoten 35–45°, also ein Nicken je Zyklus
//   Sprung          – in Körperlinie gestreckt, beim Abdruck nach unten "gepumpt"
//   Aufstieg        – hängt passiv dem Stamm entlang nach unten
//   Abstieg         – liegt in Körperlinie oberhalb des Tiers am Stamm
//   Sitz auf Kante  – S-förmig über dem Rücken
//   Fressen im Sitz – das Becken ist untergeschoben, der Ansatz zeigt zum Boden; der
//                     Schwanz liegt kurz auf, steigt dann hinter dem Rücken auf, und die
//                     Spitze fällt nach hinten ab

import { TAU, rad, smoothNoise, smoothstep } from '../../core/math.js';

export const TAIL_SEGMENT_COUNT = 14;

const POSTURE_ANGLE_DEG = {
  stand: (q) => 24 + 40 * Math.sin(Math.PI * Math.pow(q, 0.85)) - 52 * smoothstep(0.55, 1, q),
  alert: (q) => 60 + 40 * smoothstep(0, 0.5, q) - 22 * smoothstep(0.65, 1, q),
  walk: (q) => 20 + 16 * Math.sin(Math.PI * q) - 8 * q,
  run: (q) => 30 + 6 * Math.sin(Math.PI * q) - 4 * q,
  flight: (q) => 4 + 10 * q,
  climbUp: (q) => -5 - 5 * q,
  climbDown: (q) => 6 + 16 * q,
  perch: (q) => 48 + 78 * smoothstep(0, 0.6, q) - 74 * smoothstep(0.55, 1, q),
  sit: (q) => 96 + 82 * smoothstep(0.04, 0.5, q) - 46 * smoothstep(0.68, 1, q),
};

export const TAIL_POSTURES = Object.freeze(Object.keys(POSTURE_ANGLE_DEG));

/**
 * Sollwinkel aller Schwanzgelenke [rad], jeweils relativ zum vorhergehenden Abschnitt.
 * @param {Record<string, number>} weights  Gewicht je Haltung (werden normiert)
 * @param {object} motion  phase: Schrittphase, runAmount: 0…1 Anteil des Sprunglaufs,
 *                         pump: -1…1 zusätzliches Senken/Heben, time: Sekunden
 */
export function tailJointTargets(weights, motion) {
  let total = 0;
  for (const name of TAIL_POSTURES) total += weights[name] ?? 0;
  if (total <= 0) total = 1;

  const targets = new Array(TAIL_SEGMENT_COUNT);
  let previous = 0;
  for (let i = 0; i < TAIL_SEGMENT_COUNT; i++) {
    const q = (i + 1) / TAIL_SEGMENT_COUNT;
    let angle = 0;
    for (const name of TAIL_POSTURES) {
      const weight = weights[name] ?? 0;
      if (weight > 0) angle += (weight / total) * POSTURE_ANGLE_DEG[name](q);
    }
    // Die Aufrichtung verteilt sich auf die ersten vier Wirbel hinter dem Becken, damit
    // kein einzelnes Gelenk über seine Biegegrenze geknickt wird.
    angle *= Math.min(1, (i + 1) / 4);
    // Im Sprunglauf schwingt der Schwanz gegen die Nickbewegung des Beckens; die Welle
    // erreicht die Spitze eine Viertelperiode später.
    angle += motion.runAmount * (13 + 6 * q) * Math.cos(TAU * (motion.phase - 0.2 - 0.18 * q));
    // "Pumpen" beim Absprung und Aufrichten bei der Landung.
    angle += motion.pump * (18 + 22 * q);
    // Langsames, unregelmäßiges Spiel im Ruhezustand.
    angle += motion.idleAmount * 5 * q * smoothNoise(motion.time * 0.7 + q * 1.3, 3);
    const absolute = rad(angle);
    targets[i] = absolute - previous;
    previous = absolute;
  }
  return targets;
}
