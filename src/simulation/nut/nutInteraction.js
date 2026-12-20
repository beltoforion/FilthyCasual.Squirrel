// Haselnuss: Zustand und das Aufnehmen mit dem Maul.
//
// Annahme zur Aufnahme (Beobachtung an fressenden und Vorräte tragenden Tieren): Das
// Eichhörnchen senkt Kopf und Vorderkörper, öffnet den Kiefer weit, fasst die Nuss mit
// den Schneidezähnen von vorn-oben und trägt sie quer vor den Lippen. Die Nuss ragt
// dabei sichtbar vor die Schnauze. Sie verlässt den Boden erst, nachdem der Kiefer
// geschlossen hat.
//
// Auf dem Schreibtisch fällt die Nuss außerdem von oben herab, springt ein-, zweimal auf
// und bleibt auf einer Fensterkante oder am Boden liegen; beim Fressen wird sie kleiner.

import { clamp, rad, smoothstep } from '../../core/math.js';
import { add, combine } from '../../core/vec3.js';
import { HAZELNUT, NUT_HOME } from '../../world/testRoom.js';
import { HEAD_CONTROL } from '../head/headControl.js';

/** Einstellgrößen der Nussaufnahme. Längen in m, Zeiten in s. */
export const NUT_PICKUP = Object.freeze({
  /** Abstand der Schulter vor der Nuss, aus dem der gesenkte Kopf sie erreicht. */
  standOff: 0.046,
  reachDuration: 0.24,
  /** Die Schnauze verharrt kurz an der Nuss, bevor der Kiefer schließt. */
  sniffDuration: 0.14,
  biteDuration: 0.08,
  holdDuration: 0.05,
  liftDuration: 0.26,
  /** Absenken des Vorderkörpers und zusätzliche Rundung des Rückens beim Greifen. */
  shoulderDrop: 0.015,
  /** Kieferöffnung beim Annähern [rad]; weit genug, dass die Schneidezähne die Nuss umfassen. */
  reachGape: (24 * Math.PI) / 180,
  hipDrop: 0.004,
  extraBend: rad(9),
  /** Lage des Nussmittelpunkts relativ zum Greifpunkt der Schneidezähne (vorwärts, dorsal). */
  gripOffset: Object.freeze([0.0055, -0.002]),
});

/** Einstellgrößen der fallenden Nuss. */
export const NUT_FALL = Object.freeze({
  gravity: 9.81,
  /** Anteil der Aufprallgeschwindigkeit, mit dem die Nuss wieder hochspringt. */
  restitution: 0.36,
  /** Anteil der Seitwärtsgeschwindigkeit, der einen Aufprall übersteht. */
  friction: 0.55,
  /** Springt sie langsamer als dies hoch, bleibt sie liegen [m/s]. */
  restSpeed: 0.35,
  /** Abstand vom Ende einer Fläche, innerhalb dessen sie nicht liegen bleibt (sie fällt hinunter) [m]. */
  edgeMargin: 0.012,
});

/** Ruhelage: Längsachse und Oberseite; am Boden liegt die Nuss quer zur Laufrichtung gekippt. */
const REST_AXIS = Object.freeze([0.94, 0.12, -0.32]);
const REST_UP = Object.freeze([0, 1, 0]);
export const NUT_REST_ORIENTATION = Object.freeze({ axis: REST_AXIS, up: REST_UP });

export class Nut {
  constructor() {
    this.reset();
  }

  reset() {
    this.held = false;
    this.position = [NUT_HOME.x, HAZELNUT.diameter / 2, 0];
    this.axis = REST_AXIS.slice();
    this.up = REST_UP.slice();
    /** Bahn, auf der die Nuss liegt, und ihr Bahnparameter; null, solange sie fällt oder getragen wird. */
    this.rest = { trackId: 'ground', s: null };
    /** 'rest' liegt, 'falling' fällt, 'gone' gefressen oder noch nicht da. Getragen wird sie, solange `held` gilt. */
    this.state = 'rest';
    this.velocity = [0, 0];
    /** Drehung um die Blickachse beim Fallen und Rollen [rad]. */
    this.spin = 0;
    /** Drehung zwischen den Pfoten beim Fressen [rad] und verbliebene Größe (1 = ganz). */
    this.roll = 0;
    this.scale = 1;
  }

  /** Es gibt eine Nuss, die geholt werden kann. */
  get available() {
    return this.state === 'rest' && !this.held;
  }

  /** Nuss an einem Punkt loslassen; sie fällt auf die nächste Fläche darunter. */
  drop(position, velocity = [0, 0]) {
    this.held = false;
    this.state = 'falling';
    this.position = [position[0], position[1], 0];
    this.velocity = [velocity[0], velocity[1]];
    this.rest = null;
    this.roll = 0;
    this.scale = 1;
  }

  /** Keine Nuss mehr (gefressen). */
  vanish() {
    this.held = false;
    this.state = 'gone';
    this.rest = null;
    this.scale = 0;
    this.position = [0, -50, 0];
  }

  #orient() {
    const cos = Math.cos(this.spin);
    const sin = Math.sin(this.spin);
    const turn = (v) => [v[0] * cos - v[1] * sin, v[0] * sin + v[1] * cos, v[2]];
    this.axis = turn(REST_AXIS);
    this.up = turn(REST_UP);
  }

  /** Fallende Nuss fortschreiben: Wurf, Aufprall auf waagrechten Flächen, Liegenbleiben. */
  step(dt, terrain) {
    if (this.state !== 'falling') return;
    const F = NUT_FALL;
    const radius = HAZELNUT.diameter / 2;
    const before = this.position[1];
    this.velocity[1] -= F.gravity * dt;
    this.position[0] += this.velocity[0] * dt;
    this.position[1] += this.velocity[1] * dt;
    this.spin -= (this.velocity[0] / radius) * dt;
    this.#orient();
    if (this.velocity[1] >= 0) return;
    // Höchste waagrechte Fläche, die die Unterseite der Nuss in diesem Schritt durchquert.
    let hit = null;
    for (const track of Object.values(terrain.tracks)) {
      for (const segment of track.segments) {
        if (segment.kind !== 'level') continue;
        const low = Math.min(segment.a[0], segment.b[0]) + F.edgeMargin;
        const high = Math.max(segment.a[0], segment.b[0]) - F.edgeMargin;
        const y = segment.a[1] + radius;
        if (this.position[0] < low || this.position[0] > high) continue;
        if (before >= y - 1e-9 && this.position[1] <= y && (!hit || y > hit.y)) hit = { track, segment, y };
      }
    }
    if (!hit) {
      if (this.position[1] < -1) this.vanish(); // unter den Bildschirm gefallen
      return;
    }
    this.position[1] = hit.y;
    if (-this.velocity[1] * F.restitution < F.restSpeed) {
      this.state = 'rest';
      this.velocity = [0, 0];
      this.rest = {
        trackId: hit.track.id,
        s: hit.segment.s0 + (this.position[0] - hit.segment.a[0]) * hit.segment.tangent[0],
      };
    } else {
      this.velocity = [this.velocity[0] * F.friction, -this.velocity[1] * F.restitution];
    }
  }

  /**
   * Nach einem Wechsel des Geländes: Eine liegende Nuss wandert mit ihrer Fläche; gibt es
   * die Fläche an dieser Stelle nicht mehr, fällt sie.
   */
  reanchor(terrain, sameShape) {
    if (this.state !== 'rest' || !this.rest || this.rest.s === null) return;
    const track = terrain.track(this.rest.trackId);
    const radius = HAZELNUT.diameter / 2;
    if (track && sameShape(track)) {
      const point = track.surfaceAt(this.rest.s).point;
      this.position = [point[0], point[1] + radius, 0];
      return;
    }
    const hit = track?.closestS([this.position[0], this.position[1] - radius]);
    if (hit && hit.distance < 0.004 && track.surfaceAt(hit.s).kind === 'level') this.rest.s = hit.s;
    else this.drop(this.position);
  }

  /** Greifpunkt für die Schneidezähne, wenn der Kopf in Richtung `headAngle` zeigt. */
  biteTarget(headAngle, heading) {
    const forward = [Math.cos(headAngle), Math.sin(headAngle), 0];
    const dorsal = [-forward[1] * heading, forward[0] * heading, 0];
    const [f, d] = NUT_PICKUP.gripOffset;
    return add(this.position, combine(forward, -f, dorsal, -d));
  }

  /** Gemeinsames Ziel für die Nuss und die beiden greifenden Pfoten. */
  gripCentre(head) {
    const [f, d] = NUT_PICKUP.gripOffset;
    return add(head.incisors, combine(head.forward, f * this.scale, head.dorsal, d * this.scale));
  }

  /** Getragene Nuss folgt dem Kopf. */
  follow(head) {
    if (!this.held) return;
    this.position = this.gripCentre(head);
    this.axis = head.lateral;
    // Beim Fressen dreht das Tier die Nuss zwischen den Pfoten um ihre Längsachse.
    this.up = this.roll
      ? combine(head.dorsal, Math.cos(this.roll), head.forward, Math.sin(this.roll))
      : head.dorsal;
  }
}

/** Ablauf: Kopf senken und Kiefer öffnen → zubeißen → kurz halten → Kopf heben. */
export class NutPickup {
  constructor(simulation) {
    this.simulation = simulation;
    this.kind = 'pickup';
    this.time = 0;
    this.finished = false;
    this.reach = 0;
    /** Greifpunkt der Schneidezähne im Augenblick des Zubeißens. */
    this.biteTarget = null;
    /** Abstand zwischen Zähnen und Greifpunkt beim Zubeißen [m] (für Prüfungen). */
    this.gripError = null;
    this.jawCommand = HEAD_CONTROL.jawClosed;
    const P = NUT_PICKUP;
    const sniff = P.reachDuration + P.sniffDuration;
    this.ends = {
      reach: P.reachDuration,
      sniff,
      bite: sniff + P.biteDuration,
      hold: sniff + P.biteDuration + P.holdDuration,
      lift: sniff + P.biteDuration + P.holdDuration + P.liftDuration,
    };
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    const { ends, simulation } = this;
    const locomotion = simulation.locomotion;
    const nut = simulation.nut;
    const P = NUT_PICKUP;

    if (t < ends.reach) {
      const u = t / P.reachDuration;
      this.reach = smoothstep(0, 1, u);
      // Der Kiefer öffnet, während sich die Schnauze nähert.
      this.jawCommand = P.reachGape * smoothstep(0.25, 0.8, u);
      this.phase = 'reach';
    } else if (t < ends.sniff) {
      this.reach = 1;
      this.jawCommand = P.reachGape;
      this.phase = 'sniff';
    } else if (t < ends.bite) {
      const u = (t - ends.sniff) / P.biteDuration;
      this.reach = 1;
      this.jawCommand = P.reachGape + (HEAD_CONTROL.jawHoldingNut - P.reachGape) * smoothstep(0, 1, u);
      this.phase = 'bite';
    } else {
      // Erst jetzt, mit geschlossenem Kiefer, gehört die Nuss dem Tier. Der Punkt, an dem
      // die Zähne zugefasst haben, bleibt Ausgangspunkt für das Anheben des Kopfs.
      if (!nut.held) {
        const head = simulation.pose.head;
        this.biteTarget = nut.biteTarget(simulation.head.angle, simulation.body.heading);
        this.gripError = Math.hypot(
          head.incisors[0] - this.biteTarget[0],
          head.incisors[1] - this.biteTarget[1],
          head.incisors[2] - this.biteTarget[2],
        );
      }
      nut.held = true;
      this.jawCommand = HEAD_CONTROL.jawHoldingNut;
      const u = clamp((t - ends.hold) / P.liftDuration, 0, 1);
      this.reach = 1 - smoothstep(0, 1, u);
      this.phase = t < ends.hold ? 'hold' : 'lift';
    }

    locomotion.adjust.frontDrop = P.shoulderDrop * this.reach;
    locomotion.adjust.hindDrop = P.hipDrop * this.reach;
    locomotion.adjust.bendExtra = P.extraBend * this.reach;
    locomotion.update(dt, { speed: 0, accel: 20, decel: 20 });
    this.body = locomotion.body;

    if (t >= ends.lift) {
      locomotion.adjust.frontDrop = 0;
      locomotion.adjust.hindDrop = 0;
      locomotion.adjust.bendExtra = 0;
      this.reach = 0;
      this.finished = true;
    }
  }
}
