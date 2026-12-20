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
//   Aufstieg        – am Stamm nach unten, mit aktivem Ausgleich in der App
//   Abstieg         – liegt in Körperlinie oberhalb des Tiers am Stamm
//   Sitz auf Kante  – S-förmig über dem Rücken
//   Fressen im Sitz – flacher Bogen von der Hüfte nach hinten

import { TAU, hash01, rad, smoothNoise, smoothstep } from '../../core/math.js';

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
  sit: (q) => 65 - 129 * smoothstep(0.16, 0.89, q),
};

export const TAIL_POSTURES = Object.freeze(Object.keys(POSTURE_ANGLE_DEG));

// Ein kurzer Schlag aus dem Ansatz läuft bis zur Spitze, gefolgt von einem
// schwächeren Rückschlag. Zeiten und Winkel sind Animationsparameter.
function stroke(t) {
  return smoothstep(0, 0.075, t) - 1.27 * smoothstep(0.075, 0.19, t) + 0.27 * smoothstep(0.19, 0.33, t);
}

export class TailFlick {
  constructor(seed) {
    this.index = seed * 101;
    this.inSeconds = 1.35 + seed * 0.68;
  }

  step(dt, resting) {
    if (!resting) {
      // Nach einem Lauf erst die Stützhaltung ausklingen lassen.
      this.inSeconds = Math.max(this.inSeconds, 0.85);
      return;
    }
    this.inSeconds -= dt;
    if (this.inSeconds <= -0.75) {
      this.inSeconds = 2.1 + 4.3 * hash01(this.index + 17);
      this.index++;
    }
  }

  angle(q) {
    if (this.inSeconds >= 0) return 0;
    const t = -this.inSeconds - 0.074 * q;
    const echo = hash01(this.index + 1) < 0.32 ? 0.64 * stroke(t - 0.26) : 0;
    const strength = 17 + 14 * hash01(this.index);
    return strength * smoothstep(0, 0.38, q) * (stroke(t) + echo);
  }
}

/**
 * Sollwinkel aller Schwanzgelenke [rad], jeweils relativ zum vorhergehenden Abschnitt.
 * @param {Record<string, number>} weights  Gewicht je Haltung (werden normiert)
 * @param {object} motion  phase: Schrittphase, runAmount: 0…1 Anteil des Sprunglaufs,
 *                         pump: -1…1 zusätzliches Senken/Heben, time: Sekunden, flick: TailFlick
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
    if (motion.flick) {
      // Hoher, nach hinten auslaufender Bogen im Stand. Beim Sichern krümmt
      // sich das letzte Drittel weiter über den Rücken.
      angle += weights.stand * (33 * smoothstep(0, 0.37, q) - 29 * smoothstep(0.59, 1, q));
      angle += weights.alert * 33 * smoothstep(0.42, 0.95, q);
      angle += motion.flick.angle(q);
    }
    // Im Sprunglauf schwingt der Schwanz gegen die Nickbewegung des Beckens; die Welle
    // erreicht die Spitze eine Viertelperiode später.
    const nod = motion.balance ? 6 + 4 * q : 13 + 6 * q;
    angle += motion.runAmount * nod * Math.cos(TAU * (motion.phase - 0.2 - 0.18 * q));
    if (motion.balance) {
      angle += motion.balance.pitch * smoothstep(0, 0.42, q) * (0.83 + 0.4 * q);
    }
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
