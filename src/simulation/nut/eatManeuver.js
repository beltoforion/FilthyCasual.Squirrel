// Fressen: Das Tier setzt sich auf die Hinterläufe, hält die Nuss mit beiden Vorderpfoten
// vor dem Maul und benagt sie.
//
// Seitenansicht eines auf einem Ast fressenden Sciurus vulgaris. Die Fersen
// liegen flach auf, die Beugung liegt vor allem in der Lende. Der Brustkorb
// liegt annähernd waagerecht. Die Schnauze senkt sich zu den Pfoten.
// Zeitverlauf, Bissfrequenz und Winkel sind Animationsannahmen.
//
// Der Rumpf wird wie beim Sprung über Mittelpunkt, Neigung und Biegung geführt und
// zwischen Standhaltung und Sitzhaltung überblendet. Die Hinterpfoten setzen nacheinander
// unter den Körper um; die Vorderpfoten werden frei geführt.

import { TAU, clamp, mix, rad, smootherstep, smoothstep } from '../../core/math.js';
import { add, addScaled, combine, lerp, mixDirection, normalize, sub } from '../../core/vec3.js';
import { spineChordLength } from '../skeleton/spineSolver.js';
import { HEAD_CONTROL } from '../head/headControl.js';

/** Einstellgrößen des Fressens. Längen in m, Zeiten in s, Winkel in rad. */
export const EATING = Object.freeze({
  sitDuration: 0.42,
  riseDuration: 0.32,
  /** So lange nagt das Tier an einer Haselnuss. */
  duration: 9,
  /** Sitzhaltung: Höhe des Beckenknotens über der Fläche und sein Versatz nach hinten. */
  pelvisHeight: 0.061,
  pelvisBack: 0.035,
  /** Neigung der Linie Becken–Brustkorb gegen die Fläche und Rundung des Rückens. */
  trunkAngle: rad(23),
  bend: rad(101),
  /** Hinterpfoten relativ zur ursprünglichen Standposition, halbe Spurbreite, Schrittdauer. */
  hindFootAhead: 0.022,
  hindHalfTrack: 0.026,
  hindStepDuration: 0.1,
  /** Kopfneigung gegen die Waagrechte im Sitzen (negativ = Nase gesenkt). */
  headPitch: rad(-44),
  /** Nagen: Bisse je Sekunde, Hub des Kiefers, Nicken des Kopfs. */
  nibbleRate: 6.5,
  nibbleGape: rad(8),
  nodAmplitude: rad(1.8),
  /** Auf so viele Sekunden Nagen folgt eine Pause dieser Länge. */
  burstDuration: 1.5,
  pauseDuration: 0.55,
  /** Dauer, in der die Vorderpfoten vom Boden zur Nuss greifen. */
  graspDuration: 0.26,
  /** Größe der Nuss am Ende, bevor der Rest verschwindet. */
  finalScale: 0.32,
  /** Drehung der Nuss zwischen den Pfoten [rad/s]. */
  rollRate: rad(70),
});

export class EatManeuver {
  constructor(simulation) {
    this.simulation = simulation;
    this.locomotion = simulation.locomotion;
    this.kind = 'eat';
    this.time = 0;
    this.finished = false;
    /** 0 = steht, 1 = sitzt; Kopf- und Schwanzführung lesen den Wert. */
    this.amount = 0;
    this.phase = 'sit';
    this.eaten = 0;
    this.chewing = 0;
    this.headPitch = EATING.headPitch;
    this.jawCommand = HEAD_CONTROL.jawHoldingNut;
    this.riseFrom = null;
    this.body = this.locomotion.body;
    this.footState = new Map(simulation.feet.map((foot) => [foot, { stage: 'ground', from: null, since: 0 }]));
  }

  /** Vorzeitig aufhören (das Tier will weiter); die Nuss bleibt im Maul. */
  stop() {
    if (this.phase !== 'rise') {
      this.phase = 'rise';
      this.riseFrom = { time: this.time, amount: this.amount };
    }
  }

  /** Rumpfhaltung aus Mittelpunkt, Neigung und Biegung. */
  #pose(centre, pitch, bend) {
    const h = this.locomotion.heading;
    const half = spineChordLength(bend, this.amount) / 2;
    const axis = [h * Math.cos(pitch), Math.sin(pitch)];
    return {
      heading: h,
      sitting: this.amount,
      anchorHind: [centre[0] - axis[0] * half, centre[1] - axis[1] * half],
      anchorFront: [centre[0] + axis[0] * half, centre[1] + axis[1] * half],
      bend,
      turn: null,
      trunkHind: 0,
      trunkFront: 0,
      inCornerZone: false,
    };
  }

  update(dt) {
    this.time += dt;
    const E = EATING;
    const simulation = this.simulation;
    const locomotion = this.locomotion;
    const terrain = simulation.terrain;
    const nut = simulation.nut;
    const h = locomotion.heading;
    const t = this.time;

    // --- Ablauf ----------------------------------------------------------------------
    if (this.phase === 'sit') {
      this.amount = smootherstep(t / E.sitDuration);
      if (t >= E.sitDuration) this.phase = 'eat';
    } else if (this.phase === 'eat') {
      this.amount = 1;
      // Nagen in Folgen mit kurzen Pausen; nur beim Nagen wird die Nuss kleiner.
      const cycle = (t - E.sitDuration) % (E.burstDuration + E.pauseDuration);
      const gnawing = cycle < E.burstDuration ? 1 : 0;
      this.chewing = mix(this.chewing, gnawing, 1 - Math.exp(-dt / 0.06));
      this.eaten += (dt * gnawing) / (E.duration * (E.burstDuration / (E.burstDuration + E.pauseDuration)));
      nut.roll += E.rollRate * this.chewing * dt;
      nut.scale = mix(1, E.finalScale, smoothstep(0, 1, clamp(this.eaten, 0, 1)));
      if (this.eaten >= 1) {
        nut.vanish();
        this.stop();
      }
    } else {
      const u = clamp((t - this.riseFrom.time) / E.riseDuration, 0, 1);
      this.amount = this.riseFrom.amount * (1 - smootherstep(u));
      this.chewing = mix(this.chewing, 0, 1 - Math.exp(-dt / 0.05));
      if (u >= 1) this.finished = true;
    }
    const bite = Math.sin(TAU * E.nibbleRate * t);
    const gape = HEAD_CONTROL.jawHoldingNut - E.nibbleGape * this.chewing * (0.5 + 0.5 * bite);
    this.jawCommand = nut.held
      ? mix(HEAD_CONTROL.jawClosed, gape, nut.scale)
      : HEAD_CONTROL.jawClosed;
    this.headPitch = E.headPitch + E.nodAmplitude * this.chewing * Math.sin(TAU * E.nibbleRate * 0.5 * t);

    // --- Rumpf -----------------------------------------------------------------------
    // Standhaltung und Sitzhaltung werden in jedem Schritt aus der Bahn gelesen: Der Träger
    // (ein Fenster) kann sich währenddessen verschieben.
    const stand = locomotion.solveBody();
    const standCentre = [
      (stand.anchorHind[0] + stand.anchorFront[0]) / 2,
      (stand.anchorHind[1] + stand.anchorFront[1]) / 2,
    ];
    const standPitch = Math.atan2(
      stand.anchorFront[1] - stand.anchorHind[1],
      (stand.anchorFront[0] - stand.anchorHind[0]) * h,
    );
    const ground = locomotion.track.surfaceAt(locomotion.sHind).point;
    const sitHind = [ground[0] - h * E.pelvisBack, ground[1] + E.pelvisHeight];
    const half = spineChordLength(E.bend, 1) / 2;
    const sitCentre = [sitHind[0] + h * Math.cos(E.trunkAngle) * half, sitHind[1] + Math.sin(E.trunkAngle) * half];
    const a = this.amount;
    this.body = this.#pose(
      [mix(standCentre[0], sitCentre[0], a), mix(standCentre[1], sitCentre[1], a)],
      mix(standPitch, E.trunkAngle, a),
      mix(stand.bend, E.bend, a),
    );

    // --- Pfoten ----------------------------------------------------------------------
    const pelvisPoint = [this.body.anchorHind[0], this.body.anchorHind[1], 0];
    const thoraxPoint = [this.body.anchorFront[0], this.body.anchorFront[1], 0];
    const sitting = this.phase !== 'rise';
    for (const foot of simulation.feet) {
      const info = this.footState.get(foot);
      if (foot.pair === 'hind') {
        // Hinterpfoten nacheinander unter den Körper setzen.
        const startAt = 0.03 + (foot.side > 0 ? 0 : E.hindStepDuration * 0.9);
        if (sitting && info.stage === 'ground' && t >= startAt && foot.mode === 'stance') {
          info.stage = 'placed';
          const track = locomotion.track;
          const s = clamp(locomotion.sHind + h * E.hindFootAhead, 0.004, track.length - 0.004);
          const halfDepth = track.segmentAt(s).halfDepth - 0.01;
          const contact = { trackId: locomotion.trackId, s, z: clamp(-h * foot.side * E.hindHalfTrack, -halfDepth, halfDepth), heading: h, toeSign: 1 };
          foot.beginSwing(terrain, contact, E.hindStepDuration, 0.008, [0, 0, 0], pelvisPoint);
        }
        foot.advance(terrain, dt, pelvisPoint);
        continue;
      }
      // Vorderpfoten: vom Boden lösen und die Nuss von unten-hinten fassen.
      if (sitting && info.stage === 'ground' && t >= 0.08) {
        info.stage = 'grasp';
        info.from = foot.position.slice();
        info.since = t;
      }
      if (!sitting && info.stage === 'grasp') {
        // Aufstehen: Die Pfoten lassen los und schwingen in ihre Ruhestellung zurück.
        info.stage = 'return';
        foot.beginSwing(terrain, locomotion.neutralContact(foot), E.riseDuration * 0.85, 0.01, [0, 0, 0], thoraxPoint);
      }
      foot.advance(terrain, dt, thoraxPoint);
    }
    // Beim Aufstehen übernimmt der Lauf die frei geführten Vorderpfoten wieder.
    if (this.finished) {
      locomotion.solveBody();
      this.body = locomotion.body;
    }
  }

  // Erst nach der Kopfbewegung lösen, damit beide Pfoten auch beim Nicken
  // die aktuelle Nuss und nicht die Position des vorigen Zeitschritts greifen.
  grasp(head) {
    const { nut, feet } = this.simulation;
    if (!nut.held) return;
    const centre = nut.gripCentre(head);
    const h = this.locomotion.heading;
    for (const foot of feet) {
      const info = this.footState.get(foot);
      if (info.stage !== 'grasp') continue;
      const u = smootherstep((this.time - info.since) / EATING.graspDuration);
      const side = foot.side;
      // Ballen unter der Schale, Finger seitlich daran vorbei. Bei der
      // kleiner werdenden Nuss rücken die Pfoten nach innen.
      const offset = [-h * (0.012 + 0.003 * nut.scale), 0.002, 0];
      const wrist = addScaled(add(centre, offset), head.lateral, side * (0.005 + 0.008 * nut.scale));
      const position = lerp(info.from, wrist, u);
      position[0] += h * Math.sin(Math.PI * u) * 0.012;
      const normal = mixDirection([0, 1, 0], combine(head.lateral, side, [0, 1, 0], -0.32), u);
      const tip = add(centre, combine(head.lateral, side * 0.007 * nut.scale, [h, -0.78, 0], 0.007 * nut.scale));
      const direction = mixDirection([h, 0, 0], normalize(sub(tip, wrist)), u);
      foot.setAir(position, normal, direction);
    }
  }
}
