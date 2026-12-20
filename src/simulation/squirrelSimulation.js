// Simulation des Eichhörnchens.
//
// Eingang ist allein das Bewegungsziel (ein Halt im Gelände oder die Nuss). Daraus
// bestimmt die Simulation Weg und Tempo, die Rumpfhaltung, die Pfotenkontakte, die
// Kopfhaltung und die Bewegung des Schwanzes. Ausgang ist `pose` (Gelenkpunkte im Raum),
// `tail.frames` (Wirbelkette des Schwanzes) und `nut`. Die Simulation kennt weder
// Bildschirm noch Renderer und läuft unverändert unter Node.

import { approach, clamp, mix, smoothstep } from '../core/math.js';
import { Terrain } from '../world/terrain.js';
import { HeadControl } from './head/headControl.js';
import { createFeet } from './locomotion/foot.js';
import { GRAVITY, SPEED_LIMIT } from './locomotion/gaits.js';
import { JumpManeuver } from './locomotion/jumpManeuver.js';
import { PathLocomotion } from './locomotion/pathLocomotion.js';
import { TurnManeuver, turnAllowed } from './locomotion/turnManeuver.js';
import { EatManeuver } from './nut/eatManeuver.js';
import { NUT_PICKUP, Nut, NutPickup } from './nut/nutInteraction.js';
import { DESKTOP_HEAD_M, DESKTOP_LENGTH_M } from './skeleton/skeletonDefinition.js';
import { buildPose } from './skeleton/poseBuilder.js';
import { TailPhysics } from './tail/tailPhysics.js';
import { TailBalance } from './tail/tailBalance.js';
import { TAIL_POSTURES, TailFlick, tailJointTargets } from './tail/tailPostures.js';

/** Einstellgrößen der Bewegungssteuerung. */
export const MOTION = Object.freeze({
  /** Beschleunigung beim Antritt im Rennen, im ruhigen Lauf und am Stamm [m/s²]. */
  accelerationRun: 9,
  accelerationCalm: 3.5,
  accelerationClimb: 5,
  /** Verzögerung, mit der das Anhalten geplant wird, und größte Verzögerung [m/s²]. */
  brakingPlanned: 11,
  brakingHard: 14,
  /** Ziele bis zu dieser Entfernung werden im ruhigen Lauf erreicht [m] … */
  calmTripDistance: 0.4,
  /** … wächst die Entfernung unterwegs darüber hinaus, beginnt das Tier zu rennen [m]. */
  runTripDistance: 0.55,
  /** Abstand, um den die Schulter vor dem Zielpunkt anhält, damit die Nase ihn erreicht [m]. */
  noseLead: 0.045,
  /** Steht die Schulter höchstens so weit hinter einer Absprungstelle, tritt das Tier zurück statt zu wenden [m]. */
  backUpMax: 0.15,
  arrivalTolerance: 0.012,
  /** Größte Schrittweite der Simulation [s]. */
  maxSubstep: 1 / 240,
  /**
   * Wechselt das Gelände unter dem Tier (ein Fenster wird verschoben oder in der Größe
   * geändert), gilt ein Griffpunkt als erhalten, wenn er höchstens so weit wandert [m].
   */
  footingTolerance: 0.03,
  /** Verschiebt sich der Träger in einem Schritt weiter als dies, wird der Schwanz neu gelegt [m]. */
  carrierJump: 0.3,
});

const STOP = Object.freeze({ speed: 0, accel: 10, decel: MOTION.brakingHard });

// Bodenlauf bei Sciurus vulgaris (Schmidt 2011). Die Differenz der Stützanteile
// ist eine Modellannahme. Die ursprüngliche Web-Studie behält ihre Referenzwerte.
export const DESKTOP_GAIT = Object.freeze({
  groundBound: true,
  landmarks: DESKTOP_HEAD_M,
  lengths: DESKTOP_LENGTH_M,
  runLimit: 1.8,
  tailLength: DESKTOP_LENGTH_M.tail,
  tailFlicks: true,
  activeBalance: true,
  foreDutyOffset: 0.015,
  retraction: { fore: 0.017, hind: 0.019 },
  hindSwingBack: 0.019,
  foreBrakingReach: 0.036,
  hipRaise: 0.007,
});

export const SECOND_DESKTOP_GAIT = Object.freeze({
  ...DESKTOP_GAIT,
  runLimit: 1.68,
  individual: 1,
});

export class SquirrelSimulation {
  constructor(terrain = new Terrain(), gait = {}) {
    this.landmarks = gait.landmarks;
    this.lengths = gait.lengths;
    this.individual = gait.individual ?? 0;
    this.tailFlicks = gait.tailFlicks;
    this.activeBalance = gait.activeBalance;
    this.runLimit = gait.runLimit ?? SPEED_LIMIT.sprint;
    this.terrain = terrain;
    this.feet = createFeet();
    this.locomotion = new PathLocomotion(terrain, this.feet, gait);
    this.head = new HeadControl();
    this.tail = new TailPhysics(terrain.obstaclesFor(terrain.start.trackId), gait.tailLength);
    this.nut = new Nut();
    this.reset();
  }

  /** Tier und Nuss in die Ausgangslage zurücksetzen. */
  reset() {
    const start = this.terrain.start;
    this.placeAt(start.trackId, start.s, start.heading);
  }

  /**
   * Tier ruhend an eine beliebige Stelle setzen; die Nuss kehrt an ihren Platz zurück.
   * Prüfsequenzen beginnen damit auch auf einem Podest oder vor dem Pfosten.
   * @param {string} trackId  Bahn (im Testraum 'ground', 'podestA', 'podestB')
   * @param {number} sHind    Bahnparameter des Beckens [m]
   * @param {number} heading  +1 = in Richtung wachsender Bahnparameter
   */
  placeAt(trackId, sHind, heading) {
    this.time = 0;
    this.maneuver = null;
    this.pointer = null;
    this.hold = null;
    this.wantsNut = false;
    this.calm = true;
    this.turnSpot = null;
    /** 0…1: Schwanz steht nach einem abrupten Halt aufgerichtet ("Sichern"). */
    this.alert = 0;
    this.flick = this.tailFlicks ? new TailFlick(this.individual) : null;
    this.balance = this.activeBalance ? new TailBalance() : null;
    this.locomotion.placeAt(trackId, sHind, heading);
    this.body = this.locomotion.body;
    this.head.reset(heading);
    this.nut.reset();
    this.tailWeights = Object.fromEntries(TAIL_POSTURES.map((name) => [name, name === 'stand' ? 1 : 0]));
    this.pose = null;
    this.#assemblePose(0);
    this.tail.reset(this.pose.tailBase, this.#tailTargets());
  }

  /** Zeigerposition in Weltkoordinaten [m]; daraus wird der nächste erreichbare Halt. */
  setPointer(position) {
    this.pointer = [position[0], position[1]];
    this.hold = this.terrain.resolveHold(this.pointer, this.locomotion.trackId);
  }

  /** Auftrag, die Nuss zu holen. Danach folgt das Tier wieder dem Zeiger. */
  requestNut() {
    if (!this.nut.held) this.wantsNut = true;
  }

  /** Den Auftrag zurücknehmen (ein begonnenes Aufnehmen läuft zu Ende). */
  cancelNut() {
    this.wantsNut = false;
  }

  /** Eine Nuss an einem Punkt fallen lassen; sie bleibt auf der nächsten Fläche darunter liegen. */
  dropNut(position, velocity = [0, 0]) {
    this.nut.drop(position, velocity);
  }

  /** Das Tier steht ruhig auf waagrechtem Grund und könnte sich zum Fressen setzen. */
  get canSit() {
    const locomotion = this.locomotion;
    return (
      !this.maneuver &&
      Math.abs(locomotion.speed) < 0.03 &&
      locomotion.surface.trunk < 0.05 &&
      !locomotion.body.inCornerZone &&
      this.feet.every((foot) => foot.planted)
    );
  }

  /** Sich setzen und die getragene Nuss fressen. Liefert false, wenn das gerade nicht geht. */
  startEating() {
    if (!this.nut.held || !this.canSit) return false;
    this.maneuver = new EatManeuver(this);
    return true;
  }

  /** Das Fressen unterbrechen; das Tier steht auf und behält die Nuss im Maul. */
  stopEating() {
    if (this.maneuver?.kind === 'eat') this.maneuver.stop();
  }

  /** Simulation um dt Sekunden vorrücken. */
  step(dt) {
    if (!(dt > 0)) return;
    const substeps = Math.max(1, Math.ceil(dt / MOTION.maxSubstep - 1e-9));
    const h = dt / substeps;
    for (let i = 0; i < substeps; i++) this.#advance(h);
  }

  #advance(dt) {
    this.time += dt;
    if (!this.maneuver) {
      const command = this.#navigate();
      if (!this.maneuver) {
        this.locomotion.update(dt, command);
        this.body = this.locomotion.body;
      }
    }
    if (this.maneuver) {
      this.maneuver.update(dt);
      this.body = this.maneuver.body;
      if (this.maneuver.finished) {
        this.lastManeuver = this.maneuver;
        this.maneuver = null;
      }
    }
    this.#assemblePose(dt);
    this.#updateTail(dt);
    this.nut.step(dt, this.terrain);
    this.nut.follow(this.pose.head);
  }

  // -------------------------------------------------------------------------------
  // Wechselndes Gelände (Schreibtischfassung)
  // -------------------------------------------------------------------------------

  /**
   * Neues Gelände übernehmen, während das Tier darauf unterwegs ist.
   *
   * Annahme: Pfoten und Rumpf sind über Bahn und Bahnparameter an ihren Träger gebunden.
   * Verschiebt sich der Träger nur (gleiche Form), fährt das Tier mit, und der Schwanz
   * schwingt nach. Ändert sich die Form, bleibt der Halt erhalten, solange die
   * Griffpunkte an ihrer Stelle im Raum weiter auf der Bahn liegen. Sonst – oder wenn der
   * Träger verschwindet – verliert das Tier den Halt und fällt auf die nächste Fläche
   * darunter.
   */
  applyTerrain(layout) {
    const terrain = this.terrain;
    const locomotion = this.locomotion;
    const maneuver = this.maneuver;
    const oldTrack = locomotion.track;
    const worldPoint = (trackId, s) => terrain.track(trackId)?.surfaceAt(s).point ?? null;
    // Lage aller Griffpunkte im Raum, bevor das Gelände wechselt.
    const before = {
      hind: oldTrack ? oldTrack.surfaceAt(locomotion.sHind).point : null,
      feet: this.feet.map((foot) => (foot.contact ? worldPoint(foot.contact.trackId, foot.contact.s) : null)),
    };
    const oldTracks = terrain.tracks;
    terrain.setLayout(layout);
    const track = locomotion.track;

    if (maneuver?.kind === 'jump') {
      const state = maneuver.reanchor(terrain);
      if (state === 'aborted') {
        // Noch am Boden: Der Absprung wird abgebrochen und der Weg neu gesucht.
        this.#abandonManeuver();
        if (track) this.#regainFooting(oldTrack, track, before);
        else this.#fall();
      } else if (state === 'lost') {
        this.#fall(maneuver.velocity);
      }
    } else if (!track) {
      this.#abandonManeuver();
      this.#fall();
    } else {
      if (maneuver && track.shapeKey !== oldTrack.shapeKey) this.#abandonManeuver(); // Wende oder Griff abbrechen
      this.#regainFooting(oldTrack, track, before);
    }
    if (this.pointer) this.hold = terrain.resolveHold(this.pointer, locomotion.trackId);
    // Eine liegende Nuss wandert mit ihrer Fläche oder fällt, wenn es die Fläche nicht mehr gibt.
    const oldShapes = new Map(Object.values(oldTracks).map((old) => [old.id, old.shapeKey]));
    this.nut.reanchor(terrain, (now) => now.shapeKey !== undefined && now.shapeKey === oldShapes.get(now.id));
  }

  /**
   * Ein laufendes Manöver aufgeben. Was es an der Haltung verstellt hat (Ducken, Anheben
   * der Vorhand), wird zurückgenommen; frei geführte Pfoten übernimmt der Lauf beim
   * nächsten Schritt wieder (siehe PathLocomotion).
   */
  #abandonManeuver() {
    this.maneuver = null;
    this.locomotion.adjust = { hindDrop: 0, frontDrop: 0, bendExtra: 0 };
  }

  /** Stand auf einer Bahn halten, die sich verschoben oder verändert hat; sonst fallen. */
  #regainFooting(oldTrack, track, before) {
    const locomotion = this.locomotion;
    const terrain = this.terrain;
    const rigid = oldTrack && track.shapeKey !== undefined && track.shapeKey === oldTrack.shapeKey;
    if (!rigid && oldTrack !== track) {
      // Form geändert: jeden Griffpunkt an seiner Stelle im Raum auf der neuen Bahn suchen.
      const hit = before.hind ? track.closestS(before.hind) : { distance: Infinity };
      if (hit.distance > MOTION.footingTolerance) {
        this.#abandonManeuver();
        this.#fall();
        return;
      }
      locomotion.sHind = clamp(hit.s, track.limits.hind[0], track.limits.hind[1]);
      this.feet.forEach((foot, i) => {
        if (!foot.contact || !before.feet[i]) return;
        const found = terrain.track(foot.contact.trackId)?.closestS(before.feet[i]);
        if (found) foot.contact.s = found.s;
        else foot.contact = locomotion.neutralContact(foot);
      });
    }
    const carried = before.hind ? track.surfaceAt(locomotion.sHind).point : null;
    const shift = carried ? Math.hypot(carried[0] - before.hind[0], carried[1] - before.hind[1]) : 0;
    if (!this.maneuver) {
      locomotion.solveBody();
      this.body = locomotion.body;
    }
    for (const foot of this.feet) foot.refresh(terrain);
    if (shift > MOTION.carrierJump) {
      // Der Träger ist gesprungen (Fenster maximiert oder eingerastet): Schwanz neu legen.
      this.#assemblePose(0);
      if (this.balance) this.balance = new TailBalance();
      this.tail.reset(this.pose.tailBase, this.#tailTargets());
    }
  }

  /** Den Halt verlieren: aus der aktuellen Haltung auf die nächste Fläche darunter fallen. */
  #fall(velocity = [0, 0]) {
    const body = this.body;
    const centre = [(body.anchorHind[0] + body.anchorFront[0]) / 2, (body.anchorHind[1] + body.anchorFront[1]) / 2];
    const landing = this.terrain.landingBelow(centre, velocity, body.heading, GRAVITY);
    if (!landing) {
      // Unter dem Tier liegt nichts mehr: an den Startpunkt setzen.
      this.reset();
      return;
    }
    const link = { id: 'fall', from: null, to: landing.trackId, heading: body.heading, takeoffFront: [0, 0], landingFront: landing.s };
    this.maneuver = new JumpManeuver(this, link, { fall: { body, velocity } });
    this.locomotion.trackId = landing.trackId;
    this.locomotion.speed = 0;
    this.locomotion.acceleration = 0;
  }

  // -------------------------------------------------------------------------------
  // Wegwahl und Tempo
  // -------------------------------------------------------------------------------

  /** Aktuelles Ziel: die Nuss, solange sie geholt werden soll, sonst der Halt am Zeiger. */
  #goal() {
    const locomotion = this.locomotion;
    if (this.wantsNut && this.nut.available) {
      const track = this.terrain.track(this.nut.rest.trackId);
      if (track) return { kind: 'nut', trackId: track.id, s: track.closestS(this.nut.position).s };
    }
    if (!this.pointer) return null;
    // Erreichbar ist nur, wohin vom aktuellen Standort ein Weg führt.
    this.hold = this.terrain.resolveHold(this.pointer, locomotion.trackId);
    if (!this.hold) return null;
    const holdTrack = this.terrain.track(this.hold.trackId);
    const top = holdTrack.segmentAt(this.hold.s);
    if (top.narrowPerch) {
      // Auf einer schmalen Oberkante setzt sich das Tier mit allen vier Pfoten hin.
      const here = locomotion.trackId === holdTrack.id;
      const fromLeft = here && locomotion.sFront < (top.s0 + top.s1) / 2;
      const seated = here && locomotion.sHind >= top.s0 && locomotion.sFront <= top.s1 && locomotion.sFront >= top.s0 && locomotion.sHind <= top.s1;
      const towardRight = seated ? locomotion.heading > 0 : fromLeft;
      return { kind: 'perch', trackId: holdTrack.id, s: towardRight ? top.s1 - 0.014 : top.s0 + 0.014 };
    }
    return { kind: 'hold', trackId: this.hold.trackId, s: this.hold.s };
  }

  /** Fahrbefehl für diesen Schritt bestimmen; startet bei Bedarf ein Manöver. */
  #navigate() {
    const locomotion = this.locomotion;
    const goal = this.#goal();
    if (!goal) return STOP;
    const route = this.terrain.planRoute(
      { trackId: locomotion.trackId, sFront: locomotion.sFront, heading: locomotion.heading },
      { trackId: goal.trackId, s: goal.s },
    );
    if (!route.length) return STOP;
    const leg = route[0];
    const next = route[1];
    const heading = locomotion.heading;
    const span = Math.abs(locomotion.sFront - locomotion.sHind);
    const standing = Math.abs(locomotion.speed) < 0.05;
    const feetPlanted = this.feet.every((foot) => foot.planted);

    // Nahe Ziele im ruhigen Lauf, weite im Rennen.
    let tripDistance = 0;
    let from = locomotion.sFront;
    for (const part of route) {
      if (part.type === 'travel') tripDistance += Math.abs(part.sFront - from);
      else {
        tripDistance += 0.4;
        from = part.link.landingFront;
      }
    }
    if (standing) this.calm = tripDistance < MOTION.calmTripDistance;
    else if (tripDistance > MOTION.runTripDistance) this.calm = false;

    // --- Anlauf zu einem Absprung ---------------------------------------------------
    if (next && next.type === 'jump' && next.link.drop) {
      return this.#approachDrop(leg, next.link, standing && feetPlanted);
    }
    if (next && next.type === 'jump' && this.terrain.freeApproach) {
      return this.#approachTakeoff(leg, next.link, span, standing && feetPlanted);
    }
    if (next && next.type === 'jump') {
      if (leg.heading !== heading) return this.#turnAround();
      this.turnSpot = null;
      const ahead = (leg.sFront - locomotion.sFront) * heading;
      if (ahead > MOTION.arrivalTolerance) return this.#forward(ahead);
      if (standing && feetPlanted) this.maneuver = new JumpManeuver(this, next.link);
      return STOP;
    }

    // --- Nuss ------------------------------------------------------------------------
    if (goal.kind === 'nut') {
      const nutAhead = (goal.s - locomotion.sHind) * heading;
      if (nutAhead < -0.01) return this.#turnAround();
      this.turnSpot = null;
      const ahead = (goal.s - heading * NUT_PICKUP.standOff - locomotion.sFront) * heading;
      if (ahead > 0.005) return this.#forward(ahead, 0.004);
      if (ahead < -0.005) return this.#backward(-ahead);
      if (standing && feetPlanted) {
        this.wantsNut = false;
        this.maneuver = new NutPickup(this);
      }
      return STOP;
    }

    // --- Halt am Zeiger --------------------------------------------------------------
    const relative = (goal.s - locomotion.sFront) * heading;
    if (goal.kind === 'perch') {
      if (relative < -(span + 0.03)) return this.#turnAround();
      this.turnSpot = null;
      return relative > 0.006 ? this.#forward(relative) : STOP;
    }
    if (relative < -(span + 0.03)) return this.#turnAround();
    this.turnSpot = null;
    const ahead = relative - MOTION.noseLead;
    return ahead > MOTION.arrivalTolerance ? this.#forward(ahead) : STOP;
  }

  /**
   * Eine Absprungstelle anlaufen, die frei auf einer Fläche liegt.
   *
   * Das Tier muss dort in Sprungrichtung stehen. Kommt es aus der Gegenrichtung, läuft es
   * erst an der Stelle vorbei und wendet dann: Die Wende um das Becken versetzt die
   * Schulter um zwei Rumpflängen in die neue Blickrichtung, danach liegt die Stelle
   * unmittelbar vor ihm.
   */
  #approachTakeoff(leg, link, span, ready) {
    const locomotion = this.locomotion;
    const heading = locomotion.heading;
    // Abstand zur Absprungstelle in Sprungrichtung: > 0 heißt, sie liegt noch voraus.
    const delta = (leg.sFront - locomotion.sFront) * link.heading;
    if (heading === link.heading) {
      if (delta > MOTION.arrivalTolerance) {
        this.turnSpot = null;
        return this.#forward(delta);
      }
      if (delta < -MOTION.arrivalTolerance) {
        if (-delta > MOTION.backUpMax) return this.#turnAround();
        this.turnSpot = null;
        return this.#backward(-delta);
      }
      this.turnSpot = null;
      if (ready) this.maneuver = new JumpManeuver(this, link);
      return STOP;
    }
    const limits = locomotion.track.limits.front;
    const room = heading > 0 ? limits[1] - locomotion.sFront : locomotion.sFront - limits[0];
    const past = Math.min(2 * span + 0.03 - delta, room - 0.005);
    if (past > MOTION.arrivalTolerance) {
      this.turnSpot = null;
      return this.#forward(past);
    }
    return this.#turnAround();
  }

  /**
   * Zu der Stelle einer Seitenkante klettern, an der sich das Tier fallen lässt. Liegt sie
   * hinter ihm, wendet es am Stamm und steigt kopfvoran ab.
   */
  #approachDrop(leg, link, ready) {
    const locomotion = this.locomotion;
    const delta = (leg.sFront - locomotion.sFront) * locomotion.heading;
    if (delta < -MOTION.arrivalTolerance) return this.#turnAround();
    this.turnSpot = null;
    if (delta > MOTION.arrivalTolerance) return this.#forward(delta);
    if (ready) this.#fall(link.drop.velocity);
    return STOP;
  }

  /** Vorwärts auf ein Ziel zu, das `ahead` Meter entfernt liegt. */
  #forward(ahead, stopMargin = 0.004) {
    const locomotion = this.locomotion;
    const surface = locomotion.surface;
    const trunk = Math.max(surface.trunkHind, surface.trunkFront);
    const climbLimit = mix(SPEED_LIMIT.climbDown, SPEED_LIMIT.climbUp, smoothstep(-0.3, 0.3, surface.upness));
    let limit = mix(this.calm ? SPEED_LIMIT.calmWalk : this.runLimit, climbLimit, trunk);
    const accel = mix(this.calm ? MOTION.accelerationCalm : MOTION.accelerationRun, MOTION.accelerationClimb, trunk);

    // Vor und in Kanten langsam, damit die Pfoten ihre Griffe finden.
    if (locomotion.body.inCornerZone) limit = Math.min(limit, SPEED_LIMIT.corner);
    const corner = locomotion.track.nextCorner(locomotion.sFront, locomotion.heading);
    if (corner) {
      const free = Math.max(corner.distance - corner.corner.zone, 0);
      limit = Math.min(limit, Math.sqrt(SPEED_LIMIT.corner ** 2 + 2 * MOTION.brakingPlanned * free));
    }
    const stopping = Math.sqrt(2 * MOTION.brakingPlanned * Math.max(ahead - stopMargin, 0)) + 0.04;
    return { speed: Math.min(limit, stopping), accel, decel: MOTION.brakingHard, stopDistance: ahead };
  }

  /** Wenige Zentimeter rückwärts treten. */
  #backward(distance) {
    const speed = Math.min(SPEED_LIMIT.backward, Math.sqrt(2 * 2.5 * distance) + 0.03);
    return { speed: -speed, accel: 3, decel: 10 };
  }

  /** Anhalten und wenden; wo das nicht geht, zuerst an eine geeignete Stelle rücken. */
  #turnAround() {
    const locomotion = this.locomotion;
    if (Math.abs(locomotion.speed) > 0.06 && !this.turnSpot) return STOP;
    if (turnAllowed(locomotion, locomotion.body)) {
      if (Math.abs(locomotion.speed) > 0.06 || !this.feet.every((foot) => foot.planted)) return STOP;
      this.turnSpot = null;
      this.maneuver = new TurnManeuver(this);
      return STOP;
    }
    if (!this.turnSpot) this.turnSpot = this.#findTurnSpot();
    if (!this.turnSpot) {
      if (this.feet.every((foot) => foot.planted)) this.maneuver = new TurnManeuver(this);
      return STOP;
    }
    const delta = (this.turnSpot - locomotion.sHind) * locomotion.heading;
    if (delta >= 0) {
      const speed = Math.min(SPEED_LIMIT.corner, Math.sqrt(2 * 4 * delta) + 0.05);
      return { speed, accel: MOTION.accelerationClimb, decel: 10 };
    }
    return this.#backward(-delta);
  }

  /** Nächste Stelle, an der gewendet werden kann; Rückwärtstreten zählt als aufwendiger. */
  #findTurnSpot() {
    const locomotion = this.locomotion;
    const limits = locomotion.track.limits.hind;
    let best = null;
    for (let distance = 0.01; distance <= 0.6; distance += 0.01) {
      for (const direction of [1, -1]) {
        const sHind = locomotion.sHind + locomotion.heading * direction * distance;
        if (sHind < limits[0] || sHind > limits[1]) continue;
        const cost = distance * (direction > 0 ? 1 : 1.6);
        if (best && cost >= best.cost) continue;
        const body = locomotion.previewStand(locomotion.trackId, sHind, locomotion.heading);
        if (turnAllowed(locomotion, body)) best = { sHind, cost };
      }
    }
    return best ? best.sHind : null;
  }

  // -------------------------------------------------------------------------------
  // Pose, Kopf und Schwanz
  // -------------------------------------------------------------------------------

  #assemblePose(dt) {
    const locomotion = this.locomotion;
    const maneuver = this.maneuver;
    const body = this.body;
    const jumping = maneuver?.kind === 'jump';
    const pickup = maneuver?.kind === 'pickup' ? maneuver : null;
    const eating = maneuver?.kind === 'eat' ? maneuver : null;
    const surface = jumping ? { trunk: 0, upness: 0 } : locomotion.surface;
    if (dt > 0 && this.pose) {
      this.head.update(dt, {
        heading: body.heading,
        thoraxAngle: this.pose.thoraxAngle,
        surface,
        speed: jumping ? 1.5 : locomotion.speed,
        time: this.time + this.individual * 3.73,
        headPosition: this.pose.head.origin,
        gazePoint: this.gaze ?? this.pointer,
        carrying: this.nut.held,
        reach: pickup ? pickup.reach : 0,
        jawCommand: pickup ? pickup.jawCommand : eating ? eating.jawCommand : undefined,
        sitting: eating ? eating.amount : 0,
        sitPitch: eating ? eating.headPitch : 0,
      });
    }
    this.pose = buildPose({
      landmarks: this.landmarks,
      lengths: this.lengths,
      grasp: eating ? (head) => eating.grasp(head) : undefined,
      body,
      feet: this.feet,
      head: {
        angle: this.head.angle,
        jawOpen: this.head.jawOpen,
        eyeOpen: this.head.eyeOpen,
        earTwitch: this.head.earTwitch,
        reach: pickup ? pickup.reach : 0,
        mouthTarget: pickup ? (pickup.biteTarget ?? this.nut.biteTarget(this.head.angle, body.heading)) : null,
      },
    });
    if (pickup?.gripError != null) this.lastGripError = pickup.gripError;
  }

  /** Gewichte der Schwanzhaltungen aus dem Bewegungszustand. */
  #tailWeights() {
    const locomotion = this.locomotion;
    const maneuver = this.maneuver;
    const weights = Object.fromEntries(TAIL_POSTURES.map((name) => [name, 0]));
    if (maneuver?.kind === 'jump' && (maneuver.phase === 'push' || maneuver.phase === 'flight')) {
      weights.flight = 1;
      return weights;
    }
    const speed = Math.abs(locomotion.speed);
    const trunk = locomotion.surface.trunk;
    const level = 1 - trunk;
    const run = smoothstep(0.5, 1.3, speed);
    const walk = smoothstep(0.04, 0.3, speed) * (1 - run);
    const still = Math.max(0, 1 - run - walk);
    const up = smoothstep(-0.3, 0.3, locomotion.surface.upness);
    const perch = this.#perchAmount();
    weights.stand = level * still * (1 - perch) * (1 - this.alert);
    weights.alert = level * still * (1 - perch) * this.alert;
    weights.perch = level * still * perch;
    weights.walk = level * walk;
    weights.run = level * run;
    weights.climbUp = trunk * up;
    weights.climbDown = trunk * (1 - up);
    if (maneuver?.kind === 'eat') {
      // Beim Nagen läuft die Schwanzspitze nach hinten aus.
      for (const name of TAIL_POSTURES) weights[name] *= 1 - maneuver.amount;
      weights.sit = maneuver.amount;
    }
    return weights;
  }

  /** 1, wenn das Tier auf einer schmalen Oberkante sitzt; auf erhöhten Flächen etwas aufgerichtet. */
  #perchAmount() {
    const locomotion = this.locomotion;
    const track = locomotion.track;
    if (!track) return 0;
    const middle = track.segmentAt((locomotion.sHind + locomotion.sFront) / 2);
    return middle.perch ?? track.perch;
  }

  #tailTargets() {
    const locomotion = this.locomotion;
    const speed = Math.abs(locomotion.speed);
    const run = smoothstep(0.5, 1.3, speed) * (1 - locomotion.surface.trunk);
    return tailJointTargets(this.tailWeights, {
      phase: locomotion.phase,
      runAmount: this.maneuver?.kind === 'jump' ? 0 : run,
      pump: this.maneuver?.tailPump ?? 0,
      idleAmount: 1 - smoothstep(0.04, 0.3, speed),
      flick: this.flick,
      balance: this.balance,
      time: this.time + this.individual * 1.79,
    });
  }

  #updateTail(dt) {
    this.flick?.step(dt, !this.maneuver && this.canSit);
    this.balance?.update(dt, this);
    // Starkes Bremsen versetzt das Tier in Alarmbereitschaft; sie klingt im Stand langsam ab.
    const locomotion = this.locomotion;
    if (locomotion.acceleration < -6 && Math.abs(locomotion.speed) > 0.3) this.alert = 1;
    else if (Math.abs(locomotion.speed) < 0.05) this.alert *= 1 - approach(0.45, dt);
    const wanted = this.#tailWeights();
    const rate = approach(this.balance && (this.maneuver?.kind === 'jump' || locomotion.acceleration > 2) ? 16 : 9, dt);
    for (const name of TAIL_POSTURES) {
      this.tailWeights[name] = mix(this.tailWeights[name], wanted[name], rate);
    }
    // Im Flug berührt der Schwanz nur, was überall im Gelände steht; sonst seinen Träger.
    const airborne = this.maneuver?.kind === 'jump' && this.maneuver.airborne;
    this.tail.obstacles = this.terrain.obstaclesFor(airborne ? null : locomotion.trackId);
    // Hinter der Hüfte schräg vom Ast wegführen. Die Auslenkung
    // wechselt zusammen mit dem lokalen Seitenvektor die Richtung.
    const sweep = (this.balance?.side ?? 0) - 58 * this.body.heading * this.tailWeights.sit;
    this.tail.step(dt, this.pose.tailBase, this.#tailTargets(), sweep);
  }

  // -------------------------------------------------------------------------------
  // Auskunft für Anzeige und Prüfungen
  // -------------------------------------------------------------------------------

  /** Kurzbeschreibung der aktuellen Bewegung. */
  get activity() {
    if (this.maneuver) return this.maneuver.kind === 'jump' ? `jump:${this.maneuver.phase}` : this.maneuver.kind;
    const locomotion = this.locomotion;
    const speed = Math.abs(locomotion.speed);
    if (speed < 0.03) return 'stand';
    if (locomotion.surface.trunk > 0.5) return locomotion.surface.upness > 0 ? 'climb-up' : 'climb-down';
    if (locomotion.speed < 0) return 'back-up';
    return speed < 0.2 ? 'creep' : speed < 0.75 ? 'hop' : 'bound';
  }

  snapshot() {
    const locomotion = this.locomotion;
    return {
      time: this.time,
      activity: this.activity,
      trackId: locomotion.trackId,
      heading: this.body.heading,
      speed: locomotion.speed,
      sHind: locomotion.sHind,
      sFront: locomotion.sFront,
      bend: this.pose.bend,
      feet: this.feet.map((foot) => ({
        name: foot.name,
        mode: foot.mode,
        point: foot.surfacePoint.slice(),
        toeSign: foot.contact?.toeSign ?? 1,
      })),
      stretched: Object.entries(this.pose.limbs)
        .filter(([, limb]) => limb.stretched)
        .map(([name]) => name),
      head: this.pose.head.origin.slice(),
      nose: this.pose.head.noseTip.slice(),
      pelvis: this.pose.pelvis.origin.slice(),
      thorax: this.pose.thorax.origin.slice(),
      tailTip: this.tail.nodes[this.tail.nodes.length - 1].slice(),
      tailMaxBend: this.tail.maxBend(),
      nut: { held: this.nut.held, position: this.nut.position.slice() },
      hold: this.hold ? { trackId: this.hold.trackId, s: this.hold.s, point: this.hold.point } : null,
    };
  }
}

