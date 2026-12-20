// Sprung zwischen zwei Standflächen als zusammenhängende Bewegung:
// Ducken → Abdruck der Hinterläufe → Flug auf einer Wurfparabel → Abfangen der Landung.
//
// Referenzwerte (Baumhörnchen): Ducken 100–150 ms; Abdruck rund 100 ms mit 0,10–0,12 m
// Weg des Körperschwerpunkts; die Vorderpfoten landen zuerst und nehmen den größten Teil
// der Energie auf, die Hinterpfoten folgen 70–125 ms später; nach 230–310 ms steht das Tier.
//
// Der Rumpf wird über drei Größen geführt: den Mittelpunkt zwischen Becken- und
// Schulterknoten, die Neigung der Körperachse und die Biegung der Wirbelsäule.
//
// Die Landung wird im System der Zielfläche beschrieben (vorwärts entlang der Bahn,
// Normale von der Fläche weg). Auf waagrechtem Grund ist das die gewohnte Landung; an
// einer senkrechten Fläche fängt sich das Tier mit denselben Regeln als Klammersprung:
// Die Vorderpfoten greifen zuerst, der Rumpf schwingt nach, die Hinterpfoten setzen
// darunter auf, und das Tier hängt kopfaufwärts.
//
// Derselbe Ablauf dient als Fall: Verliert das Tier den Halt, beginnt er ohne Ducken und
// Abdruck in der Flugphase.

import { clamp, hermite, mix, rad, smoothstep } from '../../core/math.js';
import { GIRDLE_OFFSET_M, PAD_HEIGHT_M } from '../skeleton/skeletonDefinition.js';
import { spineChordLength } from '../skeleton/spineSolver.js';
import { contactPose } from './foot.js';
import { GRAVITY } from './gaits.js';

/** Einstellgrößen des Sprungs. Längen in m, Zeiten in s, Winkel in rad. */
export const JUMP = Object.freeze({
  crouchDuration: 0.14,
  /** Die Hinterpfoten rücken beim Ducken bis auf diesen Abstand hinter die Schulter nach. */
  gatherBehindFront: 0.072,
  gatherStepDuration: 0.07,
  /** Rumpfmitte im Ducken relativ zu den Hinterpfoten (vorwärts, aufwärts). */
  crouchOffset: Object.freeze([0.05, 0.054]),
  crouchBend: rad(88),
  crouchPitch: rad(3),
  /** Abstand Hüfte–Ballen im Augenblick des Abhebens (Bein fast gestreckt). */
  takeoffLegLength: 0.118,
  takeoffBend: rad(-6),
  /** Scheitelhöhe der Flugbahn über dem höheren der beiden Endpunkte. */
  apexClearance: 0.04,
  /** Abstand Schulterblatt–Handgelenk beim ersten Bodenkontakt (Arm vorgestreckt). */
  landingArmLength: 0.086,
  landingArmAngle: rad(-58),
  landingBend: rad(30),
  /** Größte Rundung des Rückens, wenn die Hinterpfoten neben den Händen aufsetzen. */
  absorbBend: rad(84),
  hindLandingDelay: 0.07,
  hindLandingBehind: 0.045,
  landingDuration: 0.26,
  /** Anteil der Aufprallgeschwindigkeit, den der Rumpf nach dem ersten Kontakt behält. */
  impactCarry: 0.5,
  /** Geringster Abstand der Rumpfmitte von der Landefläche beim Abfangen. */
  minLandingClearance: 0.044,
});

const point = (p, heading, forward, up) => [p[0] + heading * forward, p[1] + up];

export class JumpManeuver {
  /**
   * @param {object} link       Sprungverbindung { from, to, heading, landingFront, apexClearance? }
   * @param {object} [options]  fall: { body, velocity } – ohne Absprung aus der Haltung `body`
   *                            mit der Geschwindigkeit `velocity` [m/s] fallen
   */
  constructor(simulation, link, options = {}) {
    this.simulation = simulation;
    this.link = link;
    this.kind = 'jump';
    this.time = 0;
    this.finished = false;
    /** Zusätzliches Senken (-) oder Heben (+) des Schwanzes, das die Schwanzführung liest. */
    this.tailPump = 0;
    this.airborne = false;
    const falling = (this.falling = Boolean(options.fall));

    const locomotion = (this.locomotion = simulation.locomotion);
    const terrain = simulation.terrain;
    const h = (this.heading = link.heading);
    const from = falling ? null : locomotion.track;
    const to = terrain.track(link.to);
    this.fromTrackId = falling ? null : locomotion.trackId;

    // --- Griffpunkte -----------------------------------------------------------------
    this.landingFrontS = link.landingFront;
    this.landingHindS = clamp(link.landingFront - h * JUMP.hindLandingBehind, 0.004, to.length - 0.004);
    const landingSurface = to.surfaceAt(this.landingFrontS);
    /** System der Landefläche: Aufsetzpunkt, vorwärts in Blickrichtung, Normale. */
    this.landingFrame = {
      point: landingSurface.point,
      forward: [h * landingSurface.tangent[0], h * landingSurface.tangent[1]],
      normal: landingSurface.normal,
    };
    this.gatherS = falling ? 0 : clamp(locomotion.sFront - h * JUMP.gatherBehindFront, 0.004, from.length - 0.004);
    const takeoffPoint = falling ? null : from.surfaceAt(this.gatherS).point;
    this.takeoffPoint = takeoffPoint;

    // --- Ausgangshaltung -------------------------------------------------------------
    const body = falling ? options.fall.body : locomotion.body;
    this.start = this.#describe(body.anchorHind, body.anchorFront, body.bend);
    this.crouch = falling
      ? this.start
      : {
          centre: point(takeoffPoint, h, JUMP.crouchOffset[0], JUMP.crouchOffset[1]),
          pitch: JUMP.crouchPitch,
          bend: JUMP.crouchBend,
        };

    // --- Wurfparabel -----------------------------------------------------------------
    // Absprung- und Landehaltung hängen von der Flugrichtung ab und umgekehrt; wenige
    // Durchläufe genügen, bis beide zueinander passen.
    const apexClearance = link.apexClearance ?? JUMP.apexClearance;
    const { forward, normal } = this.landingFrame;
    let launchAngle = rad(40);
    let landingPitch = rad(-12);
    let takeoff;
    let landing;
    let flight;
    for (let i = 0; i < 5; i++) {
      takeoff = falling ? this.start : this.#takeoffPose(takeoffPoint, launchAngle);
      landing = this.#landingPose(landingPitch);
      let duration;
      let velocity;
      if (falling) {
        // Fall: Die Höhe bestimmt die Dauer, der seitliche Versatz die Quergeschwindigkeit.
        const vy = options.fall.velocity?.[1] ?? 0;
        const drop = Math.max(takeoff.centre[1] - landing.centre[1], 0.004);
        duration = (vy + Math.sqrt(vy * vy + 2 * GRAVITY * drop)) / GRAVITY;
        velocity = [(landing.centre[0] - takeoff.centre[0]) / duration, vy];
      } else {
        const apex = Math.max(takeoff.centre[1], landing.centre[1]) + apexClearance;
        const rise = Math.sqrt((2 * (apex - takeoff.centre[1])) / GRAVITY);
        const fall = Math.sqrt((2 * (apex - landing.centre[1])) / GRAVITY);
        duration = rise + fall;
        velocity = [(landing.centre[0] - takeoff.centre[0]) / duration, GRAVITY * rise];
      }
      flight = { duration, velocity };
      launchAngle = Math.atan2(velocity[1], velocity[0] * h);
      // Anflugwinkel im System der Landefläche: negativ = auf die Fläche zu.
      const impact = [velocity[0], velocity[1] - GRAVITY * duration];
      const descent = Math.atan2(
        impact[0] * normal[0] + impact[1] * normal[1],
        impact[0] * forward[0] + impact[1] * forward[1],
      );
      landingPitch = clamp(0.5 * descent, rad(-30), rad(12));
    }
    this.takeoff = takeoff;
    this.landing = landing;
    this.flight = flight;
    this.impactVelocity = [flight.velocity[0], flight.velocity[1] - GRAVITY * flight.duration];

    // Abdruck: gleichmäßig beschleunigt vom Ducken bis zur Abfluggeschwindigkeit.
    const pushDistance = Math.hypot(
      takeoff.centre[0] - this.crouch.centre[0],
      takeoff.centre[1] - this.crouch.centre[1],
    );
    const launchSpeed = Math.hypot(flight.velocity[0], flight.velocity[1]);
    this.pushDuration = falling ? 0 : clamp((2 * pushDistance) / launchSpeed, 0.1, 0.16);

    // --- Endhaltung auf der Zielfläche -----------------------------------------------
    const standBend = locomotion.gait.bendMean;
    const frontFinal = this.landingFrontS - h * 0.012;
    this.finalSHind = clamp(
      frontFinal - h * spineChordLength(standBend),
      to.limits.hind[0],
      to.limits.hind[1],
    );
    const preview = locomotion.previewStand(link.to, this.finalSHind, h);
    this.final = this.#describe(preview.anchorHind, preview.anchorFront, preview.bend);

    const crouchDuration = falling ? 0 : JUMP.crouchDuration;
    this.phaseEnds = {
      crouch: crouchDuration,
      push: crouchDuration + this.pushDuration,
      flight: crouchDuration + this.pushDuration + flight.duration,
      landing: crouchDuration + this.pushDuration + flight.duration + JUMP.landingDuration,
    };
    // Im Fall sind alle Pfoten von Anfang an frei.
    this.footState = new Map(
      simulation.feet.map((foot) => [
        foot,
        falling ? { stage: 'air', from: foot.position.slice(), since: 0 } : { stage: 'ground', from: null, since: 0 },
      ]),
    );
    this.body = body;
    this.phase = falling ? 'flight' : 'crouch';
    this.airborne = falling;
  }

  /** Geschwindigkeit des Rumpfs im Flug zum aktuellen Zeitpunkt [m/s]; am Boden null. */
  get velocity() {
    const time = this.time - this.phaseEnds.push;
    if (time < 0 || this.time >= this.phaseEnds.flight) return [0, 0];
    return [this.flight.velocity[0], this.flight.velocity[1] - GRAVITY * time];
  }

  /**
   * Nach einem Wechsel des Geländes prüfen, ob der Sprung noch stimmt.
   * @returns {'ok'|'aborted'|'lost'}  'aborted': noch am Boden, Absprung abbrechen;
   *                                   'lost': in der Luft, das Ziel ist nicht mehr da
   */
  reanchor(terrain) {
    const moved = (before, trackId, s) => {
      const track = terrain.track(trackId);
      if (!track || !before) return Infinity;
      const now = track.surfaceAt(s).point;
      return Math.hypot(now[0] - before[0], now[1] - before[1]);
    };
    const landingShift = moved(this.landingFrame.point, this.link.to, this.landingFrontS);
    const grounded = this.time < this.phaseEnds.push;
    if (grounded) {
      const takeoffShift = moved(this.takeoffPoint, this.fromTrackId, this.gatherS);
      return takeoffShift < 0.002 && landingShift < 0.002 ? 'ok' : 'aborted';
    }
    if (landingShift < 0.002) return 'ok';
    if (this.time < this.phaseEnds.flight || landingShift === Infinity) return 'lost';
    // Beim Abfangen fährt das Tier mit der Fläche mit, auf der es gerade gelandet ist.
    const now = terrain.track(this.link.to).surfaceAt(this.landingFrontS).point;
    const delta = [now[0] - this.landingFrame.point[0], now[1] - this.landingFrame.point[1]];
    this.landingFrame.point = now;
    for (const pose of [this.landing, this.final]) {
      pose.centre = [pose.centre[0] + delta[0], pose.centre[1] + delta[1]];
    }
    for (const foot of this.simulation.feet) foot.refresh(terrain);
    return 'ok';
  }

  /** Rumpfhaltung aus zwei Gürtelpunkten als Mittelpunkt, Neigung und Biegung. */
  #describe(hind, front, bend) {
    return {
      centre: [(hind[0] + front[0]) / 2, (hind[1] + front[1]) / 2],
      pitch: Math.atan2(front[1] - hind[1], (front[0] - hind[0]) * this.heading),
      bend,
    };
  }

  #axes(pitch) {
    const h = this.heading;
    return {
      axis: [h * Math.cos(pitch), Math.sin(pitch)],
      dorsal: [-h * Math.sin(pitch), Math.cos(pitch)],
    };
  }

  /** Haltung beim Abheben: Hinterläufe gestreckt, Körper in Flugrichtung ausgerichtet. */
  #takeoffPose(takeoffPoint, launchAngle) {
    const h = this.heading;
    const legAngle = clamp(launchAngle + rad(6), rad(28), rad(82));
    const hip = [
      takeoffPoint[0] + h * Math.cos(legAngle) * JUMP.takeoffLegLength,
      takeoffPoint[1] + PAD_HEIGHT_M.hind + Math.sin(legAngle) * JUMP.takeoffLegLength,
    ];
    const pitch = launchAngle - rad(4);
    const { axis, dorsal } = this.#axes(pitch);
    const o = GIRDLE_OFFSET_M.hip;
    const pelvis = [
      hip[0] - axis[0] * o.forward - dorsal[0] * o.dorsal,
      hip[1] - axis[1] * o.forward - dorsal[1] * o.dorsal,
    ];
    const half = spineChordLength(JUMP.takeoffBend) / 2;
    return {
      centre: [pelvis[0] + axis[0] * half, pelvis[1] + axis[1] * half],
      pitch,
      bend: JUMP.takeoffBend,
    };
  }

  /**
   * Haltung beim ersten Kontakt: Vorderläufe vorgestreckt, Rücken noch gestreckt.
   * @param {number} pitch  Neigung der Körperachse gegenüber der Landefläche [rad]
   */
  #landingPose(pitch) {
    const { point: landingPoint, forward, normal } = this.landingFrame;
    const armAngle = pitch + JUMP.landingArmAngle;
    const along = Math.cos(armAngle) * JUMP.landingArmLength;
    const away = PAD_HEIGHT_M.fore - Math.sin(armAngle) * JUMP.landingArmLength;
    const pivot = [
      landingPoint[0] - forward[0] * along + normal[0] * away,
      landingPoint[1] - forward[1] * along + normal[1] * away,
    ];
    const cos = Math.cos(pitch);
    const sin = Math.sin(pitch);
    const axis = [forward[0] * cos + normal[0] * sin, forward[1] * cos + normal[1] * sin];
    const dorsal = [-forward[0] * sin + normal[0] * cos, -forward[1] * sin + normal[1] * cos];
    const o = GIRDLE_OFFSET_M.scapulaPivot;
    const thorax = [
      pivot[0] - axis[0] * o.forward - dorsal[0] * o.dorsal,
      pivot[1] - axis[1] * o.forward - dorsal[1] * o.dorsal,
    ];
    const half = spineChordLength(JUMP.landingBend) / 2;
    return {
      centre: [thorax[0] - axis[0] * half, thorax[1] - axis[1] * half],
      // Neigung im Raum, wie sie der übrige Ablauf verwendet.
      pitch: Math.atan2(axis[1], axis[0] * this.heading),
      bend: JUMP.landingBend,
    };
  }

  /** Rumpfhaltung zum Zeitpunkt t. */
  #bodyAt(t) {
    const ends = this.phaseEnds;
    const blend = (a, b, u) => ({
      centre: [mix(a.centre[0], b.centre[0], u), mix(a.centre[1], b.centre[1], u)],
      pitch: mix(a.pitch, b.pitch, u),
      bend: mix(a.bend, b.bend, u),
    });
    if (t < ends.crouch) {
      return blend(this.start, this.crouch, smoothstep(0, 1, t / ends.crouch));
    }
    if (t < ends.push) {
      const u = (t - ends.crouch) / this.pushDuration;
      const v = this.flight.velocity;
      const d = this.pushDuration;
      const shape = u * u; // Beugung löst sich erst spät: die Streckung läuft von der Hüfte zu den Zehen
      return {
        centre: [
          hermite(this.crouch.centre[0], 0, this.takeoff.centre[0], v[0] * d, u),
          hermite(this.crouch.centre[1], 0, this.takeoff.centre[1], v[1] * d, u),
        ],
        pitch: mix(this.crouch.pitch, this.takeoff.pitch, smoothstep(0, 0.85, u)),
        bend: mix(this.crouch.bend, this.takeoff.bend, shape),
      };
    }
    if (t < ends.flight) {
      const time = t - ends.push;
      const u = time / this.flight.duration;
      const v = this.flight.velocity;
      return {
        centre: [
          this.takeoff.centre[0] + v[0] * time,
          this.takeoff.centre[1] + v[1] * time - 0.5 * GRAVITY * time * time,
        ],
        pitch: mix(this.takeoff.pitch, this.landing.pitch, smoothstep(0.1, 0.95, u)),
        // Gestreckt fliegen, vor der Landung die Hinterläufe unter den Körper ziehen.
        bend: mix(this.takeoff.bend, this.landing.bend, smoothstep(0.5, 1, u)),
      };
    }
    const time = Math.min(t - ends.flight, JUMP.landingDuration);
    const u = time / JUMP.landingDuration;
    const d = JUMP.landingDuration * JUMP.impactCarry;
    const v = this.impactVelocity;
    const gather = smoothstep(0, JUMP.hindLandingDelay / JUMP.landingDuration, u);
    const recover = smoothstep(0.45, 1, u);
    const centre = [
      hermite(this.landing.centre[0], v[0] * d, this.final.centre[0], 0, u),
      hermite(this.landing.centre[1], v[1] * d, this.final.centre[1], 0, u),
    ];
    // Der Rumpf taucht beim Abfangen nicht in die Landefläche ein.
    const { point: landingPoint, normal } = this.landingFrame;
    const gap = (centre[0] - landingPoint[0]) * normal[0] + (centre[1] - landingPoint[1]) * normal[1];
    if (gap < JUMP.minLandingClearance) {
      centre[0] += normal[0] * (JUMP.minLandingClearance - gap);
      centre[1] += normal[1] * (JUMP.minLandingClearance - gap);
    }
    return {
      centre,
      pitch: mix(this.landing.pitch, this.final.pitch, smoothstep(0, 0.8, u)),
      bend: mix(mix(this.landing.bend, JUMP.absorbBend, gather), this.final.bend, recover),
    };
  }

  update(dt) {
    this.time += dt;
    const t = this.time;
    const ends = this.phaseEnds;
    const h = this.heading;
    const terrain = this.simulation.terrain;
    const locomotion = this.locomotion;
    const feet = this.simulation.feet;

    const state = this.#bodyAt(t);
    const { axis, dorsal } = this.#axes(state.pitch);
    const half = spineChordLength(state.bend) / 2;
    const hind = [state.centre[0] - axis[0] * half, state.centre[1] - axis[1] * half];
    const front = [state.centre[0] + axis[0] * half, state.centre[1] + axis[1] * half];
    this.body = {
      heading: h,
      anchorHind: hind,
      anchorFront: front,
      bend: state.bend,
      turn: null,
      trunkHind: 0,
      trunkFront: 0,
      inCornerZone: false,
    };
    this.airborne = t >= ends.push && t < ends.flight;
    this.phase = t < ends.crouch ? 'crouch' : t < ends.push ? 'push' : t < ends.flight ? 'flight' : 'landing';

    // Schwanz: beim Abdruck nach unten schlagen, im Flug gestreckt, zur Landung anheben.
    const pushProgress = this.pushDuration > 0 ? clamp((t - ends.crouch) / this.pushDuration, 0, 1) : 1;
    const flightProgress = clamp((t - ends.push) / this.flight.duration, 0, 1);
    this.tailPump =
      -0.45 * Math.sin(Math.PI * pushProgress) * (t < ends.push ? 1 : 0) +
      0.6 * smoothstep(0.7, 1, flightProgress) * (1 - smoothstep(0, 1, (t - ends.flight) / JUMP.landingDuration));

    const axis3 = [axis[0], axis[1], 0];
    const dorsal3 = [dorsal[0], dorsal[1], 0];
    const bodyPoint = (origin, forward, up, z) => [
      origin[0] + axis[0] * forward + dorsal[0] * up,
      origin[1] + axis[1] * forward + dorsal[1] * up,
      z,
    ];
    // Pfoten in der Luft dürfen sich höchstens eine Beinlänge vom Gelenk entfernen.
    const withinReach = (joint, target, reach) => {
      const dx = target[0] - joint[0];
      const dy = target[1] - joint[1];
      const distance = Math.hypot(dx, dy);
      if (distance <= reach) return target;
      return [joint[0] + (dx / distance) * reach, joint[1] + (dy / distance) * reach, target[2]];
    };
    const hipJoint = bodyPoint(hind, GIRDLE_OFFSET_M.hip.forward, GIRDLE_OFFSET_M.hip.dorsal, 0);
    const scapulaJoint = bodyPoint(front, GIRDLE_OFFSET_M.scapulaPivot.forward, GIRDLE_OFFSET_M.scapulaPivot.dorsal, 0);
    const blendFrom = (info, target, duration) => {
      const u = smoothstep(0, 1, (t - info.since) / duration);
      return [mix(info.from[0], target[0], u), mix(info.from[1], target[1], u), mix(info.from[2], target[2], u)];
    };

    for (const foot of feet) {
      const info = this.footState.get(foot);
      const hindFoot = foot.pair === 'hind';
      const z = -h * foot.side * (hindFoot ? 0.026 : 0.021);

      if (hindFoot) {
        // Ducken: Hinterpfoten rücken unter den Körper nach.
        if (info.stage === 'ground' && t >= 0.012 + (foot.side > 0 ? 0 : 0.012)) {
          info.stage = 'gathering';
          const contact = { trackId: this.fromTrackId, s: this.gatherS, z, heading: h, toeSign: 1 };
          foot.beginSwing(terrain, contact, JUMP.gatherStepDuration, 0.012);
        }
        if (info.stage !== 'air' && info.stage !== 'landing' && info.stage !== 'landed' && t >= ends.push) {
          info.stage = 'air';
          info.from = foot.position.slice();
          info.since = t;
        }
        if (info.stage === 'air') {
          // Nach dem Abdruck hängen die Hinterläufe gestreckt nach, dann werden sie angezogen.
          const trailing = bodyPoint(hind, -0.078, -0.05, z);
          const tucked = bodyPoint(hind, 0.03, -0.062, z);
          const pull = smoothstep(0.4, 0.95, flightProgress);
          const target = [0, 1, 2].map((k) => mix(trailing[k], tucked[k], pull));
          foot.setAir(withinReach(hipJoint, blendFrom(info, target, 0.07), 0.122), dorsal3, axis3);
          if (t >= ends.flight) {
            info.stage = 'landing';
            const contact = { trackId: this.link.to, s: this.landingHindS, z, heading: h, toeSign: 1 };
            foot.beginSwing(terrain, contact, JUMP.hindLandingDelay + (foot.side > 0 ? 0 : 0.012), 0.004);
          }
        }
      } else {
        // Vorderpfoten lösen sich früh im Abdruck und greifen im Flug nach vorn.
        const liftTime = ends.crouch + 0.3 * this.pushDuration;
        if (info.stage === 'ground' && t >= liftTime) {
          info.stage = 'air';
          info.from = foot.position.slice();
          info.since = t;
        }
        if (info.stage === 'air') {
          const contact = { trackId: this.link.to, s: this.landingFrontS, z, heading: h, toeSign: 1 };
          if (t >= ends.flight) {
            info.stage = 'landed';
            foot.plant(terrain, contact);
          } else {
            const tucked = bodyPoint(front, 0.034, -0.05, z);
            const reach = smoothstep(0.35, 1, flightProgress);
            const landing = contactPose(terrain, contact, 'fore');
            const goal = landing.position;
            const target = [0, 1, 2].map((k) => mix(tucked[k], goal[k], reach));
            foot.setAir(withinReach(scapulaJoint, blendFrom(info, target, 0.06), JUMP.landingArmLength + 0.004),
              dorsal3, axis3, reach > 0.7 ? landing : null);
          }
        }
      }
      foot.advance(terrain, dt);
      if (info.stage === 'landing' && foot.mode === 'stance') info.stage = 'landed';
    }

    if (t >= ends.landing) this.#finish();
  }

  #finish() {
    const locomotion = this.locomotion;
    const terrain = this.simulation.terrain;
    for (const foot of this.simulation.feet) {
      if (foot.mode !== 'stance') foot.plant(terrain, foot.contact);
    }
    locomotion.trackId = this.link.to;
    locomotion.heading = this.heading;
    locomotion.sHind = this.finalSHind;
    locomotion.speed = 0;
    locomotion.acceleration = 0;
    locomotion.phase = 0;
    locomotion.surface = { trunk: 0, trunkHind: 0, trunkFront: 0, upness: 0 };
    locomotion.adjust = { hindDrop: 0, frontDrop: 0, bendExtra: 0 };
    locomotion.solveBody();
    locomotion.solveBody(); // zweiter Durchlauf mit den nun bekannten Untergrundgewichten
    this.tailPump = 0;
    this.airborne = false;
    this.finished = true;
  }
}
