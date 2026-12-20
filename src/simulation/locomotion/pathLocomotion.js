// Fortbewegung entlang einer Bahn: Laufen, Rennen, Klettern und die Übergänge an Kanten.
//
// Der Rumpf wird von zwei Punkten getragen, die im Abstand über der Oberfläche geführt
// werden: dem Beckenknoten (Lumbosakralgelenk) bei sHind und dem Schulterknoten (erster
// Brustwirbel) bei sFront. Die Pfoten greifen an festen Punkten der Bahn und werden
// nach dem Takt der Gangart umgesetzt. Weil alle Größen entlang der Bahn definiert
// sind, entstehen der Einstieg in den Pfosten, der Überstieg über die Oberkante und der
// Abstieg aus demselben Ablauf wie das Laufen am Boden.

import { TAU, approach, clamp, fract, mix, rad, smoothstep, wrapAngle } from '../../core/math.js';
import { JOINT_LIMITS_RAD, SEGMENT_LENGTH_M } from '../skeleton/skeletonDefinition.js';
import { spineBendForChord, spineChordLength } from '../skeleton/spineSolver.js';
import { POSTURE, girdleLift, sampleGait } from './gaits.js';

/** Schwungphasen dauern höchstens so lange wie bei dieser Schrittfrequenz [Hz]. */
const MIN_STEP_FREQUENCY_HZ = 3.2;
/** Größter Rückstand einer Stützpfote hinter ihrer Mittelstellung, bevor sie umsetzen muss [m]. */
const MAX_STANCE_LAG_M = Object.freeze({ hind: 0.068, fore: 0.06 });
/** Abweichung von der Ruhestellung, ab der eine stehende Pfote nachsetzt [m]. */
const SETTLE_TOLERANCE_M = 0.026;
const SETTLE_STEP_DURATION_S = 0.11;
/** Dauer, in der eine frei geführte Pfote nach einem abgebrochenen Manöver wieder aufsetzt [s]. */
const RECOVER_STEP_DURATION_S = 0.09;
/** Geschwindigkeit, unterhalb der das Tier als stehend gilt [m/s]. */
const STANDING_SPEED = 0.03;
/**
 * Anhalten: Weite, die ein Pfotenpaar dem Gürtel höchstens vorausgreift [m], Rückstand,
 * ab dem es nachsetzt [m], und Dauer dieses Nachsetzens [s]. Beobachtung: Der Halt aus
 * dem Rennen dauert einen Sprung – steife Vorderläufe, Hinterpfoten unter den Körper.
 */
const GATHER_REACH_M = Object.freeze({ hind: 0.07, fore: 0.06 });
const GATHER_LAG_M = 0.03;
const GATHER_STEP_DURATION_S = 0.075;
/** Verzögerung, mit der der Bremsweg für das Anhalten abgeschätzt wird [m/s²]. */
const GATHER_BRAKING = 10;
/**
 * Größter räumlicher Abstand eines neuen Griffpunkts vom Gürtelknoten [m] und Abstand,
 * ab dem eine Stützpfote umgreifen muss. Die Werte folgen aus den Beinlängen:
 * Schulterblatt + Oberarm + Unterarm ≈ 0,10 m, Oberschenkel + Unterschenkel + Mittelfuß ≈ 0,13 m.
 */
const TOUCHDOWN_REACH_M = Object.freeze({ hind: 0.118, fore: 0.088 });
const STANCE_REACH_M = Object.freeze({ hind: 0.128, fore: 0.098 });
/**
 * Ein umgedrehter Hinterfuß (Abstieg kopfvoran) hält weiter hinter dem Becken, als die beiden
 * Grenzen oben erlauben: Das Hüftgelenk liegt rund 2 cm hinter dem Beckenknoten, also dem
 * Griff zugewandt, und der Lauf hängt nach hinten gestreckt. Zugabe beim Fassen eines Griffs
 * und – kleiner, damit ein wartender Rumpf den Lauf nicht überstreckt – beim Halten [m].
 * Hat das Becken den Stamm verlassen, liegt die Hüfte vom Griff abgewandt: Dann wird abgezogen.
 */
const REVERSED_REACH_M = Object.freeze({ touchdown: 0.028, stance: 0.02, offTrunk: 0 });

export class PathLocomotion {
  constructor(terrain, feet, profile = {}) {
    this.profile = profile;
    this.terrain = terrain;
    this.feet = feet;
    this.trackId = 'ground';
    this.sHind = 0;
    this.sFront = 0;
    this.heading = 1;
    this.speed = 0;
    /** Geglättete Längsbeschleunigung [m/s²] für die Gewichtsverlagerung. */
    this.acceleration = 0;
    this.phase = 0;
    this.surface = { trunk: 0, trunkHind: 0, trunkFront: 0, upness: 0 };
    /** Haltungsänderungen, die Manöver überlagern (Ducken, Kopf zur Nuss senken). */
    this.adjust = { hindDrop: 0, frontDrop: 0, bendExtra: 0 };
    /** Abklingender Versatz der Gürtelpunkte nach der Übergabe aus einem Manöver. */
    this.handoverOffset = { hind: [0, 0], front: [0, 0] };
    this.body = null;
    this.gait = sampleGait(this.surface, 0);
  }

  get track() {
    return this.terrain.track(this.trackId);
  }

  get moving() {
    return Math.abs(this.speed) > STANDING_SPEED;
  }

  /** Tier an eine Stelle setzen und alle Pfoten in Ruhestellung aufsetzen. */
  placeAt(trackId, sHind, heading) {
    this.trackId = trackId;
    this.sHind = sHind;
    this.heading = heading;
    this.speed = 0;
    this.acceleration = 0;
    this.phase = 0;
    this.adjust = { hindDrop: 0, frontDrop: 0, bendExtra: 0 };
    this.handoverOffset = { hind: [0, 0], front: [0, 0] };
    this.surface = { trunk: 0, trunkHind: 0, trunkFront: 0, upness: 0 };
    this.blocked = false;
    this.solveBody();
    this.solveBody(); // zweiter Durchlauf mit den nun bekannten Untergrundgewichten
    for (const foot of this.feet) foot.plant(this.terrain, this.neutralContact(foot));
  }

  /**
   * Einen Simulationsschritt ausführen.
   * @param {number} dt  Schrittweite [s]
   * @param {{speed:number, accel:number, decel:number}} command  Sollgeschwindigkeit
   *        entlang der Blickrichtung [m/s] (negativ = rückwärts) und Grenzen [m/s²]
   */
  update(dt, command) {
    const track = this.track;
    const previousSpeed = this.speed;
    if (this.blocked) command = { ...command, speed: Math.min(command.speed, 0.06), decel: 16 };
    const speedError = command.speed - this.speed;
    const slowing = Math.abs(command.speed) < Math.abs(this.speed) || command.speed * this.speed < 0;
    const limit = (slowing ? command.decel : command.accel) * dt;
    this.speed += clamp(speedError, -limit, limit);
    this.acceleration = mix(
      this.acceleration,
      ((Math.abs(this.speed) - Math.abs(previousSpeed)) / dt) * Math.sign(this.speed || 1),
      approach(18, dt),
    );

    const gait = (this.gait = sampleGait(this.surface, Math.abs(this.speed)));
    const ripple = 1 + gait.speedRipple * Math.cos(TAU * (this.phase - gait.ripplePeakPhase));
    const limits = track.limits.hind;
    const nextHind = clamp(this.sHind + this.heading * this.speed * ripple * dt, limits[0], limits[1]);
    // Steht die Schulter an der Bahngrenze, darf das Becken nicht weiter aufschieben.
    const frontBlocked =
      this.body &&
      this.body.frontClamped &&
      (nextHind - this.sHind) * this.heading > 0 &&
      this.body.bend > JOINT_LIMITS_RAD.spineFlexionMax * 0.75;
    if (frontBlocked) this.speed = 0;
    else this.sHind = nextHind;

    this.stepFrequency = Math.abs(this.speed) / gait.strideLength;
    this.phase = fract(this.phase + this.stepFrequency * dt);

    const before = this.body;
    this.solveBody();
    // Geschwindigkeit der Gürtelpunkte, damit schwingende Pfoten ihrem Gürtel vorauseilen können.
    this.girdleVelocity = {
      hind: before ? this.#rate(before.anchorHind, this.body.anchorHind, dt) : [0, 0, 0],
      fore: before ? this.#rate(before.anchorFront, this.body.anchorFront, dt) : [0, 0, 0],
    };
    this.#updateFeet(dt, command);
    for (const key of ['hind', 'front']) {
      const fade = 1 - approach(14, dt);
      this.handoverOffset[key][0] *= fade;
      this.handoverOffset[key][1] *= fade;
    }
  }

  /**
   * Gürtelpunkte und Rumpfbiegung für einen Standort bestimmen.
   *
   * Schwer erkennbare Berechnung: Die Schulter wird nicht in festem Bahnabstand vor dem
   * Becken geführt, sondern so, dass ihr räumlicher Abstand zur Wirbelsäulenlänge bei
   * der aktuellen Biegung passt. Die Biegung setzt sich aus der Gangart (Beugen und
   * Strecken im Sprunglauf) und dem Knick des Untergrunds zusammen: An einer Innenkante
   * (Boden → Stamm) geht der Rücken ins Hohlkreuz, über einer Außenkante rundet er sich.
   */
  solveBodyAt(sHind, heading, gaitBend, clearHind, clearFront, track = this.track) {
    const hind = track.anchorAt(sHind, clearHind);
    const forwardOf = (angle) => (heading > 0 ? angle : angle + Math.PI);
    const hindForward = forwardOf(hind.angle);
    const frontLimits = track.limits.front;
    const evaluate = (reach) => {
      const sFront = clamp(sHind + heading * reach, frontLimits[0], frontLimits[1]);
      const front = track.anchorAt(sFront, clearFront);
      const pathBend = -heading * wrapAngle(forwardOf(front.angle) - hindForward);
      const bend = clamp(
        gaitBend + pathBend,
        -JOINT_LIMITS_RAD.spineExtensionMax,
        JOINT_LIMITS_RAD.spineFlexionMax,
      );
      const chord = Math.hypot(front.point[0] - hind.point[0], front.point[1] - hind.point[1]);
      return { sFront, front, bend, chord, gap: chord - spineChordLength(bend) };
    };
    let low = 0.02;
    // An einer Innenkante ist der Weg des Rumpfs viel kürzer als die Bahn darunter;
    // die Schulter darf deshalb weit über die Wirbelsäulenlänge hinaus vorausliegen.
    let high = SEGMENT_LENGTH_M.spine + 0.24;
    let solution = evaluate(high);
    if (solution.gap > 0) {
      for (let i = 0; i < 16; i++) {
        const middle = (low + high) / 2;
        solution = evaluate(middle);
        if (solution.gap > 0) high = middle;
        else low = middle;
      }
      solution = evaluate((low + high) / 2);
    }
    const frontClamped =
      solution.sFront <= frontLimits[0] + 1e-6 || solution.sFront >= frontLimits[1] - 1e-6;
    const bend = spineBendForChord(solution.chord, solution.bend >= 0);
    return {
      heading,
      sHind,
      sFront: solution.sFront,
      anchorHind: hind.point,
      anchorFront: solution.front.point,
      bend,
      frontClamped,
      trunkHind: hind.trunk,
      trunkFront: solution.front.trunk,
      inCornerZone: hind.inZone || solution.front.inZone,
    };
  }

  /** Ruhige Standhaltung an einer beliebigen Stelle, ohne den Zustand zu verändern. */
  previewStand(trackId, sHind, heading) {
    const gait = sampleGait({ trunk: 0, upness: 0 }, 0);
    const clearHind = { level: POSTURE.level.hipClearance + (this.profile.hipRaise ?? 0), trunk: POSTURE.trunk.hipClearance };
    const clearFront = { level: POSTURE.level.shoulderClearance, trunk: POSTURE.trunk.shoulderClearance };
    return this.solveBodyAt(sHind, heading, gait.bendMean, clearHind, clearFront, this.terrain.track(trackId));
  }

  /** Körperhaltung für den aktuellen Zustand berechnen und in `this.body` ablegen. */
  solveBody() {
    const gait = this.gait;
    const travel = smoothstep(0.05, 0.3, Math.abs(this.speed));
    const liftHind = this.#pairLift('hind', gait) * travel;
    const liftFore = this.#pairLift('fore', gait) * travel;

    // Gewichtsverlagerung: Beim Bremsen senkt sich die Hinterhand und der Rücken rundet
    // sich, beim Antritt streckt sich der Körper flach nach vorn.
    const levelShare = 1 - this.surface.trunk;
    const brake = clamp(-this.acceleration / 12, 0, 1) * levelShare *
      (this.profile.groundBound ? smoothstep(0, 0.6, Math.abs(this.speed)) : 1);
    const push = clamp(this.acceleration / 10, 0, 1) * levelShare;
    const adjust = this.adjust;

    const clearHind = {
      level: POSTURE.level.hipClearance + (this.profile.hipRaise ?? 0) + liftHind - adjust.hindDrop - gait.bodyDrop - 0.014 * brake,
      trunk: POSTURE.trunk.hipClearance + 0.3 * liftHind - 0.3 * adjust.hindDrop,
    };
    const clearFront = {
      level: POSTURE.level.shoulderClearance + liftFore - adjust.frontDrop - gait.bodyDrop + 0.004 * brake - 0.006 * push,
      trunk: POSTURE.trunk.shoulderClearance + 0.3 * liftFore - 0.3 * adjust.frontDrop,
    };
    const gaitBend =
      gait.bendMean +
      gait.bendAmplitude * Math.cos(TAU * (this.phase - gait.bendPeakPhase)) * travel +
      adjust.bendExtra +
      rad(14) * brake -
      rad(8) * push;

    const body = this.solveBodyAt(this.sHind, this.heading, gaitBend, clearHind, clearFront);
    this.sFront = body.sFront;
    const offset = this.handoverOffset;
    body.anchorHind = [body.anchorHind[0] + offset.hind[0], body.anchorHind[1] + offset.hind[1]];
    body.anchorFront = [body.anchorFront[0] + offset.front[0], body.anchorFront[1] + offset.front[1]];
    const dx = body.anchorFront[0] - body.anchorHind[0];
    const dy = body.anchorFront[1] - body.anchorHind[1];
    this.surface = {
      trunkHind: body.trunkHind,
      trunkFront: body.trunkFront,
      trunk: (body.trunkHind + body.trunkFront) / 2,
      upness: dy / (Math.hypot(dx, dy) || 1),
    };
    body.turn = null;
    body.brake = brake;
    /** 0 = Halt, 1 = in Bewegung; die Beinlösung hebt beim Klettern damit die Ferse. */
    body.drive = travel;
    this.body = body;
    return body;
  }

  // Beim Sprunglauf trägt die zuerst aufsetzende Vorderpfote etwas länger.
  #dutyOffset(index, trunk) {
    if (index < 2) return 0;
    return (index === 2 ? 1 : -1) * (this.profile.foreDutyOffset ?? 0) * (1 - trunk) * smoothstep(0.75, 1.3, this.speed);
  }

  /** Mittlere Höhenänderung eines Gürtels aus den Phasen seiner beiden Pfoten. */
  #pairLift(pair, gait) {
    const duty = pair === 'hind' ? gait.dutyHind : gait.dutyFore;
    const dip = pair === 'hind' ? gait.stanceDipHind : gait.stanceDipFore;
    const swingDuration = (1 - duty) / Math.max(this.stepFrequency || 0, MIN_STEP_FREQUENCY_HZ);
    const first = pair === 'hind' ? 0 : 2;
    let lift = 0;
    for (let i = first; i < first + 2; i++) {
      lift += girdleLift(fract(this.phase - gait.touchdownPhase[i]), duty + this.#dutyOffset(i, this.surface.trunk), dip, swingDuration, gait.flightRise);
    }
    return lift / 2;
  }

  /** Kennwerte eines Pfotenpaars; jedes Paar richtet sich nach dem Untergrund unter seinem Gürtel. */
  #pairParameters(pair, speed = Math.abs(this.speed), surface = this.surface) {
    const trunk = pair === 'hind' ? surface.trunkHind : surface.trunkFront;
    const gait = sampleGait({ trunk, upness: surface.upness }, speed);
    const hind = pair === 'hind';
    return {
      trunk,
      duty: hind ? gait.dutyHind : gait.dutyFore,
      center: (hind ? gait.stanceCenterHind : gait.stanceCenterFore) + 0.02 * (this.body?.brake ?? 0),
      lift: hind ? gait.footLiftHind : gait.footLiftFore,
      strideLength: gait.strideLength,
      girdleS: hind ? this.sHind : this.sFront,
    };
  }

  /** Griffpunkt, der `along` Meter vor dem Gürtel der Pfote liegt. */
  contactAt(foot, girdleS, along, heading = this.heading, trackId = this.trackId) {
    const track = this.terrain.track(trackId);
    const s = clamp(girdleS + heading * along, 0.004, track.length - 0.004);
    const surface = track.surfaceAt(s);
    const onTrunk = surface.kind === 'trunk';
    const posture = onTrunk ? POSTURE.trunk : POSTURE.level;
    const halfTrack = foot.pair === 'hind' ? posture.halfTrackHind : posture.halfTrackFore;
    // Kopfabwärts am Stamm hängt das Tier an nach hinten gedrehten Hinterfüßen:
    // Die Zehen zeigen dann entgegen der Laufrichtung nach oben.
    const headDown = heading * surface.tangent[1] < -0.5;
    const toeSign = foot.pair === 'hind' && onTrunk && headDown ? -1 : 1;
    const z = clamp(-heading * foot.side * halfTrack, -surface.segment.halfDepth + 0.01, surface.segment.halfDepth - 0.01);
    return { trackId, s, z, heading, toeSign };
  }

  /**
   * Ruhestellung einer Pfote im Stand. Ohne Angabe gilt der aktuelle Standort; Manöver
   * fragen damit auch die Griffpunkte nach einer Wende oder Landung ab.
   */
  neutralContact(foot, state = this) {
    const surface = state.surface ?? this.surface;
    const parameters = this.#pairParameters(foot.pair, 0, surface);
    const girdleS = foot.pair === 'hind' ? state.sHind : state.sFront;
    return this.contactAt(foot, girdleS, parameters.center, state.heading, state.trackId ?? this.trackId);
  }

  /**
   * Lage der Ruhestellung relativ zum Gürtel [m, in Blickrichtung] und halbe Spurbreite [m]
   * für ein Pfotenpaar auf dem angegebenen Untergrund.
   */
  standPlacement(pair, surface = this.surface) {
    const trunk = pair === 'hind' ? surface.trunkHind : surface.trunkFront;
    const posture = trunk > 0.5 ? POSTURE.trunk : POSTURE.level;
    return {
      along: this.#pairParameters(pair, 0, surface).center,
      halfTrack: pair === 'hind' ? posture.halfTrackHind : posture.halfTrackFore,
    };
  }

  /** Größter räumlicher Abstand vom Gürtelknoten, in dem eine Pfote diesen Griffpunkt neu fassen darf [m]. */
  touchdownReach(foot, contact) {
    return TOUCHDOWN_REACH_M[foot.pair] + this.#reversedReach(contact, 'touchdown');
  }

  #reversedReach(contact, phase) {
    if (contact.toeSign >= 0) return 0;
    return mix(REVERSED_REACH_M.offTrunk, REVERSED_REACH_M[phase], this.surface.trunkHind ?? 0);
  }

  /** Am Stamm müssen nach dem Lösen einer Pfote noch genügend andere tragen. */
  #mayLift(foot) {
    const others = this.feet.filter((other) => other !== foot && other.planted);
    // Beim Einstieg in den Stamm und über Kanten greift immer nur eine Pfote um.
    const transition = this.body?.inCornerZone && this.surface.trunk > 0.02 && this.surface.trunk < 0.98;
    if (transition) return others.length >= 3;
    if (this.surface.trunk < 0.35) return true;
    if (others.length < 2) return false;
    if (foot.pair === 'hind' && this.surface.upness < -0.3) {
      return others.some((other) => other.pair === 'hind');
    }
    return true;
  }

  #rate(from, to, dt) {
    const velocity = [(to[0] - from[0]) / dt, (to[1] - from[1]) / dt, 0];
    // Ein Haltungssprung (Übergabe aus einem Manöver) ist keine Geschwindigkeit.
    const limit = Math.abs(this.speed) * 1.6 + 0.6;
    const magnitude = Math.hypot(velocity[0], velocity[1]);
    return magnitude > limit ? [0, 0, 0] : velocity;
  }

  /** Gürtelpunkt eines Pfotenpaars im Raum (Becken- bzw. Schulterknoten). */
  #girdlePoint(pair) {
    const anchor = pair === 'hind' ? this.body.anchorHind : this.body.anchorFront;
    return [anchor[0], anchor[1], 0];
  }

  /** Räumlicher Abstand eines Griffpunkts vom Gürtel seiner Pfote [m]. */
  #distanceFromGirdle(pair, contact) {
    const anchor = this.#girdlePoint(pair);
    const point = this.terrain.track(contact.trackId).surfaceAt(contact.s).point;
    return Math.hypot(point[0] - anchor[0], point[1] - anchor[1], contact.z);
  }

  /**
   * Griffpunkt `along` Meter vor dem Gürtel, bei Bedarf zum Gürtel hin verkürzt, bis er in
   * Reichweite des Laufs liegt. An Kanten ist der Weg auf der Bahn kein Maß für die
   * Entfernung im Raum; ohne diese Prüfung würde die Pfote dort ins Leere greifen.
   * @param {number} travel  Weg, den der Gürtel bis zum Aufsetzen noch zurücklegt [m]
   */
  reachableContact(foot, girdleS, along, travel = 0) {
    const limit = TOUCHDOWN_REACH_M[foot.pair] + 0.8 * travel;
    let contact = this.contactAt(foot, girdleS, along);
    // Auf der Geraden den zulässigen Vorgriff aus dem Restabstand
    // bestimmen. Prozentweises Kürzen erzeugt Sprünge im Schwungbogen.
    if (this.profile.groundBound && this.surface.trunk === 0 && !this.body.inCornerZone) {
      const anchor = this.#girdlePoint(foot.pair);
      const surface = this.track.surfaceAt(contact.s);
      if (surface.kind === 'level' && Math.abs(surface.point[0] - anchor[0] - along * this.heading) < 1e-6) {
        const height = anchor[1] - surface.point[1];
        const max = Math.sqrt(Math.max(0, limit ** 2 - height ** 2 - contact.z ** 2));
        return this.contactAt(foot, girdleS, clamp(along, -max, max));
      }
    }
    for (let i = 0; i < 7 && this.#distanceFromGirdle(foot.pair, contact) > limit + this.#reversedReach(contact, 'touchdown'); i++) {
      along *= 0.78;
      contact = this.contactAt(foot, girdleS, along);
    }
    return contact;
  }

  #updateFeet(dt, command) {
    const moving = this.moving;
    const direction = this.speed < 0 ? -1 : 1;
    const gait = this.gait;
    const speed = Math.abs(this.speed);
    // Letzte Bremsstrecke vor dem Ziel: Die Pfoten folgen nicht mehr dem Takt der
    // Gangart, sondern setzen dorthin, wo sie im Stand gebraucht werden.
    const stopDistance = command.stopDistance ?? (Math.abs(command.speed) < STANDING_SPEED ? 0 : Infinity);
    const brakingDistance = (this.speed * this.speed) / (2 * GATHER_BRAKING);
    const gatherDistance = brakingDistance * 1.15 + 0.03;
    const gathering = moving && direction > 0 && this.surface.trunk < 0.35 && stopDistance < gatherDistance;
    this.blocked = false;
    for (let i = 0; i < this.feet.length; i++) {
      const foot = this.feet[i];
      const p = this.#pairParameters(foot.pair);
      p.duty += this.#dutyOffset(i, p.trunk);
      const bounding = this.profile.groundBound && this.speed > 0.75 && p.trunk === 0 && !this.body.inCornerZone;
      // Das Schulterblatt liegt hinter T1. Bei vollem Vorgriff braucht der
      // Unterarm noch Spielraum zum Abfangen der Last.
      // Die Hinterpfote bleibt beim Abdruck hinter der Hüfte zurück.
      const boundAmount = bounding ? smoothstep(0.75, 1.65, this.speed) : 0;
      if (bounding) p.center -= this.profile.retraction[foot.pair] * boundAmount;
      if (this.profile.groundBound && foot.pair === 'hind' && !p.trunk) {
        p.lift *= 0.53 + 0.47 * smoothstep(0.5, 1.65, this.speed);
      }
      const girdle = this.#girdlePoint(foot.pair);
      const frequency = Math.max(this.stepFrequency, MIN_STEP_FREQUENCY_HZ);
      const stanceTravel = p.duty * p.strideLength * smoothstep(0, 0.12, speed);
      const localPhase = fract(this.phase - gait.touchdownPhase[i]);

      // Eine Pfote, die ein Manöver frei geführt hat (Flug, Vorhandschwenk der Wende), gehört
      // wieder dem Lauf, sobald er die Pfoten führt – etwa weil das Manöver abgebrochen wurde.
      // Sie schwingt in ihre Ruhestellung; sonst bliebe sie in der Luft stehen, während das
      // Tier weiterläuft.
      if (foot.mode === 'air') {
        const rest = this.reachableContact(foot, p.girdleS, this.#pairParameters(foot.pair, 0).center);
        foot.beginSwing(this.terrain, rest, RECOVER_STEP_DURATION_S, 0.008, [0, 0, 0], girdle);
      }

      if (foot.mode !== 'stance' || !moving) foot.liftPostponed = false;

      if (gathering) {
        if (foot.mode === 'swing') {
          const remaining = (1 - foot.swing.progress) * foot.swing.duration;
          // Den Zielpunkt beim Übergang zum Bremsen stetig vorverlegen.
          const gatherLead = this.#gatherLead(foot.pair, stopDistance, remaining);
          const lead = bounding && foot.pair === 'hind' ? mix(this.#touchdownLead(p, remaining, stanceTravel), gatherLead,
            smoothstep(0, 0.1, gatherDistance - stopDistance)) : gatherLead;
          foot.retarget(this.terrain, this.reachableContact(foot, p.girdleS, lead, speed * remaining));
        }
      } else if (foot.mode === 'stance' && moving) {
        // Rückstand der Pfote hinter ihrer Mittelstellung, in Bewegungsrichtung gemessen.
        const lag = (this.heading * (p.girdleS - foot.contact.s) + p.center) * direction;
        const scheduled = localPhase >= p.duty && lag > -0.2 * stanceTravel;
        const reach = STANCE_REACH_M[foot.pair] + this.#reversedReach(foot.contact, 'stance');
        const strained = lag > 0 && this.#distanceFromGirdle(foot.pair, foot.contact) > reach;
        const overdue = lag > MAX_STANCE_LAG_M[foot.pair] || strained;
        // Durfte die Pfote zu ihrer Zeit nicht lösen, holt sie es nach, sobald genügend andere
        // tragen – sonst bliebe sie einen ganzen Takt lang stehen, bis der Lauf überstreckt.
        const postponed = foot.liftPostponed && lag > -0.2 * stanceTravel;
        if (scheduled || overdue || postponed) {
          if (this.#mayLift(foot)) {
            // Den nächsten Aufsatztermin aus der aktuellen Phase ermitteln.
            // Ein vorzeitiges Lösen verschiebt sonst den gesamten Folgeschritt.
            const duration = clamp((1 - (bounding ? localPhase : p.duty)) / frequency, 0.045, 0.2);
            const lead = this.#touchdownLead(p, duration, stanceTravel);
            const target = this.reachableContact(foot, p.girdleS, lead, speed * duration);
            const back = foot.pair === 'hind' ? (this.profile.hindSwingBack ?? 0) * boundAmount : 0;
            foot.beginSwing(this.terrain, target, duration, p.lift, [-this.heading * back, 0, 0], girdle);
          } else {
            foot.liftPostponed = true;
            // Die Pfote müsste umgreifen, darf aber nicht, solange zu wenige andere halten:
            // Der Rumpf wartet, statt den Lauf zu überstrecken.
            if (overdue) this.blocked = true;
          }
        }
      } else if (foot.mode === 'swing') {
        const remaining = (1 - foot.swing.progress) * foot.swing.duration;
        const settling = !moving && Math.abs(command.speed) < STANDING_SPEED;
        const along = settling
          ? this.#pairParameters(foot.pair, 0).center
          : this.#touchdownLead(p, remaining, stanceTravel);
        foot.retarget(this.terrain, this.reachableContact(foot, p.girdleS, along, speed * remaining));
      }
      if (bounding && foot.mode === 'swing' && !gathering) {
        const swing = foot.swing;
        const remaining = (1 - localPhase) / frequency;
        const desired = (remaining + dt) / (1 - swing.progress);
        swing.duration = clamp(desired, swing.duration * 0.96, Math.min(0.2, swing.duration * 1.04));
      }
      foot.advance(this.terrain, dt, girdle, this.girdleVelocity?.[foot.pair]);
    }

    if (gathering) this.#gatherFeet(stopDistance);
    // Im Stand rücken zu weit versetzte Pfoten einzeln in die Ruhestellung nach.
    if (!moving && Math.abs(command.speed) < STANDING_SPEED) this.settleFeet();
  }

  /** Vorgriff eines Pfotenpaars beim Anhalten: bis zum Standort im Stand, höchstens die Reichweite. */
  #gatherLead(pair, stopDistance, remaining) {
    const speed = Math.abs(this.speed);
    const travel = Math.max(0, speed + 0.5 * Math.min(this.acceleration, 0) * remaining) * remaining;
    const reach = pair === 'fore' ? (this.profile.foreBrakingReach ?? GATHER_REACH_M.fore) : GATHER_REACH_M.hind;
    return Math.min(stopDistance, reach + travel) + this.#pairParameters(pair, 0).center;
  }

  /** Paarweises Nachsetzen während des Bremsens: erst die Vorderpfoten voraus, dann die Hinterpfoten darunter. */
  #gatherFeet(stopDistance) {
    const speed = Math.abs(this.speed);
    for (const pair of ['fore', 'hind']) {
      const feet = this.feet.filter((foot) => foot.pair === pair);
      const others = this.feet.filter((foot) => foot.pair !== pair);
      if (!feet.some((foot) => foot.mode === 'stance')) continue;
      // Im schnellen Sprunglauf dürfen beide Paare gleichzeitig in der Luft sein, darunter nicht.
      if (speed < 0.9 && !others.every((foot) => foot.mode === 'stance')) continue;
      const stand = this.#pairParameters(pair, 0);
      const planted = feet.filter((foot) => foot.mode === 'stance');
      const lag = Math.max(...planted.map((foot) => this.heading * (stand.girdleS - foot.contact.s) + stand.center));
      const lead = this.#gatherLead(pair, stopDistance, GATHER_STEP_DURATION_S);
      const gain = lead - stand.center + lag; // so viel weiter vorn stünde das Paar nach dem Schritt
      if (lag > GATHER_LAG_M || (stopDistance < 0.02 && gain > 0.014)) {
        planted.forEach((foot, k) => {
          const duration = GATHER_STEP_DURATION_S * (1 + 0.14 * k);
          const target = this.reachableContact(foot, stand.girdleS, lead, speed * duration);
          foot.beginSwing(this.terrain, target, duration, 0.018, [0, 0, 0], this.#girdlePoint(pair));
        });
        return;
      }
    }
  }

  /**
   * Abstand des Aufsetzpunkts vor dem Gürtel [m] für eine Pfote, die in `remaining`
   * Sekunden landet. Der Gürtel legt bis dahin noch Weg zurück; beim Bremsen weniger,
   * als die momentane Geschwindigkeit erwarten ließe. Die Pfote setzt eine halbe
   * Stützstrecke vor ihrer Mittelstellung auf.
   */
  #touchdownLead(p, remaining, stanceTravel) {
    const direction = this.speed < 0 ? -1 : 1;
    const speedNow = Math.abs(this.speed);
    const change = clamp(this.acceleration * direction * remaining, -speedNow, 0.6 * speedNow);
    const speedAtTouchdown = speedNow + change;
    const travel = (speedNow + 0.5 * change) * remaining;
    const stanceShare = speedNow > 1e-3 ? speedAtTouchdown / speedNow : 0;
    return direction * (travel + stanceTravel * 0.5 * stanceShare) + p.center;
  }

  /** Eine Pfote nachsetzen, falls sie zu weit von ihrer Ruhestellung entfernt steht. */
  settleFeet() {
    if (this.feet.some((foot) => foot.mode !== 'stance')) return;
    let worst = null;
    for (const foot of this.feet) {
      // Die Ruhestellung, soweit der Lauf sie erreicht – sonst setzte die Pfote endlos nach.
      const stand = this.#pairParameters(foot.pair, 0);
      const neutral = this.reachableContact(foot, stand.girdleS, stand.center);
      const error =
        Math.abs(neutral.s - foot.contact.s) +
        Math.abs(neutral.z - foot.contact.z) +
        (neutral.toeSign !== foot.contact.toeSign ? 1 : 0);
      if (error > SETTLE_TOLERANCE_M && (!worst || error > worst.error)) worst = { foot, neutral, error };
    }
    if (worst && this.#mayLift(worst.foot)) {
      worst.foot.beginSwing(this.terrain, worst.neutral, SETTLE_STEP_DURATION_S, 0.01, [0, 0, 0], this.#girdlePoint(worst.foot.pair));
    }
  }
}
