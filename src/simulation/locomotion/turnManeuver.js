// Wende auf der Stelle – am Boden, auf einer Kante sitzend oder mitten am Stamm.
//
// Beobachtung: Das Tier schwenkt die Vorhand über die stehenden Hinterfüße herum, die
// Wirbelsäule biegt sich dabei seitlich zu einem C; erst danach setzen die Hinterfüße
// mit einem kleinen Hüpfer um. Am Boden dauert das rund 0,33 s, am Stamm etwa 0,2 s je
// Viertelkreis. Der Schwanz folgt 100–200 ms später.
//
// Der Körper dreht sich um die Flächennormale zum Betrachter hin. Der Kopf führt, das
// Becken folgt zuletzt. Jede Pfote greift um, sobald ihr Griff zu weit von der Stelle
// unter ihrem schwenkenden Gürtel entfernt liegt; am Stamm immer nur eine gleichzeitig,
// sodass drei Halt haben. Nach der Wende kopfabwärts sitzen die Hinterfüße umgedreht
// oberhalb des Beckens.

import { clamp, smootherstep } from '../../core/math.js';
import { normalize } from '../../core/vec3.js';
import { buildSpineFrames } from '../skeleton/poseBuilder.js';
import { BODY_FRACTION, SPINE_SEGMENT_COUNT } from '../skeleton/skeletonDefinition.js';
import { solveSpine } from '../skeleton/spineSolver.js';
import { contactPose } from './foot.js';

/** Einstellgrößen der Wende. */
export const TURN = Object.freeze({
  /** Dauer am Boden und am Stamm [s]. */
  durationLevel: 0.34,
  durationTrunk: 0.52,
  /** Anteil der Dauer, um den das Becken dem Kopf nachläuft. */
  pelvisDelay: 0.36,
  /** Entfernung vom Sollgriffpunkt, ab der eine Pfote umgreift [m]. */
  stepThresholdLevel: 0.034,
  stepThresholdTrunk: 0.034,
  /** Dauer eines Umgreifens [s]. */
  stepDurationLevel: 0.06,
  stepDurationTrunk: 0.08,
  /** Abheben der Pfote beim Umgreifen [m]. */
  footLiftLevel: 0.016,
  footLiftTrunk: 0.011,
  /** Ducken während der Wende am Boden [m]. */
  crouch: 0.008,
  /** Schwenk der Vorhand am Boden: Beginn und Ende als Anteil der Dauer, Anheben [m]. */
  rearStart: 0.05,
  rearLand: 0.62,
  rearEnd: 0.84,
  rearLift: 0.014,
  /** Längste Zeit, die nach der Drehung auf aufsetzende Pfoten gewartet wird [s]. */
  settleTimeout: 0.12,
  /** Ein Umgreifen zielt auf die Stelle, die der Gürtel so viele Schrittdauern später erreicht. */
  stepLookahead: 1.5,
  /** Liegt ein Griff weiter als das Vielfache der Schwelle zurück, wartet die Drehung … */
  strainFactor: 1.3,
  /** … und läuft nur mit diesem Anteil ihrer Geschwindigkeit weiter. */
  strainedRate: 0.25,
});

/** Darf das Tier in dieser Haltung auf der Stelle wenden? */
export function turnAllowed(locomotion, body) {
  if (!body.inCornerZone) return true;
  // Auf der schmalen Pfostenoberkante sitzt das Tier symmetrisch über beiden Kanten.
  const track = locomotion.track;
  const middle = track.surfaceAt((body.sHind + body.sFront) / 2);
  if (middle.kind !== 'level') return false;
  const segment = middle.segment;
  const hindOn = body.sHind >= segment.s0 && body.sHind <= segment.s1;
  const frontOn = body.sFront >= segment.s0 && body.sFront <= segment.s1;
  const centre = (segment.s0 + segment.s1) / 2;
  return hindOn && frontOn && Math.abs((body.sHind + body.sFront) / 2 - centre) < 0.012;
}

export class TurnManeuver {
  constructor(simulation) {
    const locomotion = (this.locomotion = simulation.locomotion);
    this.simulation = simulation;
    this.kind = 'turn';
    this.time = 0;
    this.finished = false;

    const heading = locomotion.heading;
    const body = locomotion.body;
    const track = locomotion.track;
    const surface = track.surfaceAt((locomotion.sHind + locomotion.sFront) / 2);
    this.tangent = [surface.tangent[0] * heading, surface.tangent[1] * heading];
    this.normal = surface.normal;
    this.onTrunk = surface.kind === 'trunk';
    this.duration = this.onTrunk ? TURN.durationTrunk : TURN.durationLevel;

    // Am Boden ist das Becken der Drehpunkt, sofern dahinter eine Körperlänge gerader
    // Untergrund frei ist. Am Stamm und auf der schmalen Oberkante dreht das Tier um die
    // Körpermitte: Der Pfosten ist nur 12 cm breit, die Pfoten müssen auf ihm bleiben.
    const spine = solveSpine(body.anchorHind, body.anchorFront, body.bend, heading);
    const along = (i) =>
      (spine.nodes[i][0] - spine.nodes[0][0]) * this.tangent[0] +
      (spine.nodes[i][1] - spine.nodes[0][1]) * this.tangent[1];
    const span = Math.abs(locomotion.sFront - locomotion.sHind);
    const mirroredFront = locomotion.sHind - heading * span;
    const limits = track.limits.front;
    const pelvisPivotFits =
      !this.onTrunk &&
      !body.inCornerZone &&
      mirroredFront > limits[0] &&
      mirroredFront < limits[1] &&
      !track.cornerZoneAt(mirroredFront);
    this.pivotNode = pelvisPivotFits ? 0 : SPINE_SEGMENT_COUNT / 2;

    this.newHeading = -heading;
    this.newSHind = clamp(
      locomotion.sHind + heading * 2 * along(this.pivotNode),
      track.limits.hind[0],
      track.limits.hind[1],
    );
    const preview = locomotion.previewStand(locomotion.trackId, this.newSHind, this.newHeading);
    const after = {
      heading: this.newHeading,
      sHind: this.newSHind,
      sFront: preview.sFront,
      surface: {
        trunkHind: preview.trunkHind,
        trunkFront: preview.trunkFront,
        trunk: (preview.trunkHind + preview.trunkFront) / 2,
        upness: -locomotion.surface.upness,
      },
    };

    this.after = after;
    this.before = { ...locomotion.surface };
    this.trackTangent = surface.tangent;
    this.middleS = (locomotion.sHind + locomotion.sFront) / 2;
    this.middlePoint = surface.point;
    this.kind = 'turn';
    this.rearing = this.pivotNode === 0;
    this.rearStarted = false;
    this.rearLanding = false;
    // Reihenfolge der Prüfung: zuerst die Vorderpfote auf der Seite, zu der sich der Kopf dreht.
    const feet = simulation.feet;
    const leading = heading; // +1 = linke Pfote liegt dem Betrachter zugewandt
    this.order = [
      feet.find((foot) => foot.pair === 'fore' && foot.side === leading),
      feet.find((foot) => foot.pair === 'fore' && foot.side === -leading),
      feet.find((foot) => foot.pair === 'hind' && foot.side === -leading),
      feet.find((foot) => foot.pair === 'hind' && foot.side === leading),
    ];
  }

  /** Gierwinkel eines Körperabschnitts; fraction 0 = Schwanzansatz, 1 = Kopf. */
  yawAt(fraction, progress) {
    const start = TURN.pelvisDelay * (1 - clamp(fraction, 0, 1));
    return Math.PI * smootherstep((progress - start) / (1 - TURN.pelvisDelay));
  }

  /** Becken- und Brustkorbrahmen zum Fortschritt `progress` der Wende. */
  #girdles(progress) {
    const body = {
      ...this.locomotion.body,
      turn: {
        tangent: this.tangent,
        normal: this.normal,
        pivotNode: this.pivotNode,
        yawAt: (fraction) => this.yawAt(fraction, progress),
      },
    };
    const { frames } = buildSpineFrames(body);
    return { body, pelvis: frames[0], thorax: frames[frames.length - 1] };
  }

  /**
   * Griffpunkt, an dem eine Pfote zum Fortschritt `progress` unter ihrem Gürtel stünde.
   * Die Pfoten greifen dem schwenkenden Körper schrittweise nach; so bleibt jeder Griff
   * in Reichweite des Laufs.
   */
  #wantedContact(foot, progress, girdleNow = null) {
    const locomotion = this.locomotion;
    const { pelvis, thorax } = this.#girdles(progress);
    const girdle = foot.pair === 'hind' ? pelvis : thorax;
    const fraction = foot.pair === 'hind' ? BODY_FRACTION.pelvis : BODY_FRACTION.thorax;
    const turned = this.yawAt(fraction, progress) > Math.PI / 2;
    const heading = turned ? this.newHeading : locomotion.heading;
    const placement = locomotion.standPlacement(foot.pair, turned ? this.after.surface : this.before);
    const track = locomotion.track;
    // Der Bezugspunkt wird aus der Bahn gelesen: Sie kann sich während der Wende mit
    // ihrem Träger verschoben haben.
    const middlePoint = track.surfaceAt(this.middleS).point;
    const headDown = heading * this.trackTangent[1] < -0.5;
    const toeSign = foot.pair === 'hind' && this.onTrunk && headDown ? -1 : 1;
    const contactAt = (reach) => {
      const point = [0, 1, 2].map(
        (k) => girdle.origin[k] + girdle.forward[k] * reach + girdle.lateral[k] * foot.side * placement.halfTrack,
      );
      const along =
        (point[0] - middlePoint[0]) * this.trackTangent[0] + (point[1] - middlePoint[1]) * this.trackTangent[1];
      const s = clamp(this.middleS + along, 0.004, track.length - 0.004);
      const halfDepth = track.segmentAt(s).halfDepth - 0.01;
      return { trackId: locomotion.trackId, s, z: clamp(point[2], -halfDepth, halfDepth), heading, toeSign };
    };
    let contact = contactAt(placement.along);
    if (!this.onTrunk) return contact;
    // Am Stamm muss der Griff in Reichweite des Laufs liegen: von dort, wo der Gürtel beim
    // Aufsetzen sein wird, und von dort, wo er jetzt ist – die Drehung wartet, solange Pfoten
    // umgreifen, der Gürtel kommt also später an als vorausberechnet. Das betrifft vor allem
    // den umgedrehten Hinterfuß, der kopfabwärts weit hinter dem Becken hält. Der Griff rückt
    // zum Gürtel, bis der Lauf ihn erreicht; die Pfote setzt später nach.
    const distanceFrom = (origin) => {
      const surfacePoint = track.surfaceAt(contact.s).point;
      return Math.hypot(surfacePoint[0] - origin[0], surfacePoint[1] - origin[1], contact.z - origin[2]);
    };
    const limit = locomotion.touchdownReach(foot, contact);
    const limitNow = locomotion.touchdownReach(foot, { toeSign: 1 });
    let reach = placement.along;
    for (let i = 0; i < 6; i++) {
      if (distanceFrom(girdle.origin) <= limit && (!girdleNow || distanceFrom(girdleNow) <= limitNow)) break;
      reach *= 0.78;
      contact = contactAt(reach);
    }
    return contact;
  }

  update(dt) {
    // Der Körper dreht nur so schnell, wie die Pfoten nachgreifen können: Liegt ein Griff
    // weit hinter seinem Soll, läuft die Drehung verlangsamt, bis umgegriffen ist.
    this.time += dt * (this.strained ? TURN.strainedRate : 1);
    const progress = clamp(this.time / this.duration, 0, 1);
    const locomotion = this.locomotion;
    const terrain = this.simulation.terrain;

    // Am Boden hebt die Vorhand ab und schwenkt über die stehenden Hinterfüße herum
    // (Beobachtung: "rear-up turn"); die Hinterhand duckt sich dabei leicht.
    const rearing = this.rearing ? Math.sin(Math.PI * clamp(progress / TURN.rearEnd, 0, 1)) : 0;
    const crouch = this.onTrunk ? 0 : TURN.crouch * Math.sin(Math.PI * progress);
    locomotion.adjust.hindDrop = crouch;
    locomotion.adjust.frontDrop = crouch - TURN.rearLift * rearing;
    locomotion.solveBody();
    const { body, pelvis, thorax } = this.#girdles(progress);
    this.body = body;

    if (this.rearing) {
      const fore = this.order.filter((foot) => foot.pair === 'fore');
      if (!this.rearStarted && progress >= TURN.rearStart) {
        this.rearStarted = true;
        this.rearFrom = new Map(fore.map((foot) => [foot, foot.position.slice()]));
      }
      if (this.rearStarted && !this.rearLanding) {
        if (progress >= TURN.rearLand) {
          // Die Vorderpfoten setzen dort auf, wo sie nach der Wende stehen.
          this.rearLanding = true;
          fore.forEach((foot, k) => {
            const duration = (TURN.rearEnd - TURN.rearLand + 0.06 * k) * this.duration;
            foot.beginSwing(terrain, this.#wantedContact(foot, 1), duration, 0.004, [0, 0, 0], thorax.origin);
          });
        } else {
          // In der Luft hängen die Vorderpfoten angezogen unter der Brust.
          const blend = smootherstep((progress - TURN.rearStart) / 0.16);
          for (const foot of fore) {
            const tucked = [0, 1, 2].map(
              (k) =>
                thorax.origin[k] +
                thorax.forward[k] * 0.012 -
                thorax.dorsal[k] * 0.031 +
                thorax.lateral[k] * foot.side * 0.02,
            );
            const from = this.rearFrom.get(foot);
            const position = [0, 1, 2].map((k) => from[k] + (tucked[k] - from[k]) * blend);
            // Die Vorderpfoten folgen dem Brustkorb durch die Drehung.
            // Die Abhebehöhe über der Standfläche begrenzt die Fingerbeugung.
            const forward = normalize([thorax.forward[0], 0, thorax.forward[2]]);
            foot.setAir(position, thorax.dorsal, thorax.forward, {
              position: from, normal: [0, 1, 0], toeDirection: forward,
            });
          }
        }
      }
    }

    const threshold = this.onTrunk ? TURN.stepThresholdTrunk : TURN.stepThresholdLevel;
    const stepDuration = this.onTrunk ? TURN.stepDurationTrunk : TURN.stepDurationLevel;
    const lift = this.onTrunk ? TURN.footLiftTrunk : TURN.footLiftLevel;
    const ahead = Math.min(1, progress + (TURN.stepLookahead * stepDuration) / this.duration);
    this.strained = false;
    for (const foot of this.order) {
      const girdle = foot.pair === 'hind' ? pelvis.origin : thorax.origin;
      if (foot.mode === 'stance' && !(this.rearing && foot.pair === 'fore' && progress < TURN.rearEnd)) {
        const wanted = this.#wantedContact(foot, ahead, girdle);
        const pose = contactPose(terrain, wanted, foot.pair);
        const error = Math.hypot(
          pose.surfacePoint[0] - foot.surfacePoint[0],
          pose.surfacePoint[1] - foot.surfacePoint[1],
          pose.surfacePoint[2] - foot.surfacePoint[2],
        );
        if (error > threshold * TURN.strainFactor) this.strained = true;
        const flipped = wanted.toeSign !== foot.contact.toeSign && progress > 0.7;
        if ((error > threshold || flipped || (progress >= 1 && error > 0.012)) && this.#mayStep(foot)) {
          foot.beginSwing(terrain, wanted, stepDuration, lift, [0, 0, 0], girdle);
        }
      }
      foot.advance(terrain, dt, girdle);
    }
    const settled = this.order.every((foot) => foot.mode === 'stance');
    if (progress >= 1) this.overtime = (this.overtime ?? 0) + dt;
    if (progress >= 1 && (settled || this.overtime > TURN.settleTimeout)) this.#finish();
  }

  /**
   * Höchstens eine Vorder- und eine Hinterpfote greifen gleichzeitig um; am Stamm halten
   * dann immer noch zwei Pfoten über Kreuz. Am Boden schwebt währenddessen die Vorhand.
   */
  #mayStep(foot) {
    const swinging = this.order.filter((other) => other.mode !== 'stance');
    if (this.rearing && foot.pair === 'hind') return !swinging.some((other) => other.pair === 'hind');
    return swinging.length < 2 && !swinging.some((other) => other.pair === foot.pair);
  }

  #finish() {
    const locomotion = this.locomotion;
    const terrain = this.simulation.terrain;
    for (const foot of this.order) {
      if (foot.mode !== 'stance') foot.plant(terrain, foot.contact);
    }
    locomotion.heading = this.newHeading;
    locomotion.sHind = this.newSHind;
    locomotion.speed = 0;
    locomotion.acceleration = 0;
    locomotion.adjust.hindDrop = 0;
    locomotion.adjust.frontDrop = 0;
    locomotion.surface.upness = -locomotion.surface.upness;
    locomotion.solveBody();
    this.simulation.head.mirror(this.tangent);
    this.body = locomotion.body;
    this.finished = true;
  }
}
