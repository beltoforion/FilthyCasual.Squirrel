// Zweite Sprunganimation: der Sprung aus dem Video "Hüpfendes Eichhörnchen in Zeitlupe".
//
// Der Ablauf (Ducken, Abdruck, Wurfparabel, Abfangen) kommt unverändert aus dem Sprung
// der Studie (JumpManeuver); dieser bleibt unangetastet. Für die Flugphase legt dieses
// Manöver die Körperhaltung neu fest, so wie sie die Einzelbilder des Videos (10 %
// Geschwindigkeit, 0,025 s je Bild) zeigen:
//
//   u = 0 … 0,25  gestreckt wie ein Pfeil: Rücken leicht hohl, Hinterläufe lang nach hinten,
//                 Vorderpfoten unter dem Kinn, Schwanz in Verlängerung des Körpers
//   u = 0,3 … 0,8 Rundrücken ("C"): Körper waagrecht, Hinterläufe unter den Bauch gezogen,
//                 Vorderläufe greifen nach vorn unten, der Schwanz hängt als Haken nach unten
//   u = 0,8 … 1   Nase senkt sich zur Astspitze, Vorderläufe strecken sich zum Griff, der
//                 Schwanz beginnt aufzuschwingen
//   Landung       Vorderpfoten an der Spitze, der Rumpf schwingt am Ast nach unten, der
//                 Schwanz schlägt steil nach oben und steht wie eine Fahne
//
// u ist der Anteil der Flugzeit. Die Schwanzhaltung liest die Szene aus `tailProfile`.

import { clamp, mix, rad, smoothstep } from '../core/math.js';
import { JumpManeuver } from '../simulation/locomotion/jumpManeuver.js';
import { contactPose } from '../simulation/locomotion/foot.js';
import { GIRDLE_OFFSET_M } from '../simulation/skeleton/skeletonDefinition.js';
import { spineChordLength } from '../simulation/skeleton/spineSolver.js';

/** Haltungen der Flugphase aus dem Video. Winkel in rad, Längen in m (Körpersystem). */
export const VIDEO_FLIGHT = Object.freeze({
  /** Hohlkreuz der gestreckten Anfangshaltung und Rundung in der Mitte des Flugs. */
  stretchBend: rad(-8),
  arcBend: rad(36),
  /** Anteil der Abflugneigung, den der Körper im ersten Drittel des Flugs behält. */
  earlyPitchShare: 0.8,
  /** Neigung der Körperachse in der Mitte des Flugs und kurz vor dem Griff. */
  midPitch: rad(2),
  latePitch: rad(-22),
  /** Hinterpfote relativ zum Beckenknoten (vorwärts, rückenwärts): gestreckt, angezogen, vorgebracht. */
  hindTrailing: Object.freeze([-0.128, -0.008]),
  hindTucked: Object.freeze([0.03, -0.064]),
  hindForward: Object.freeze([0.062, -0.05]),
  /** Vorderpfote relativ zum Schulterknoten unter dem Kinn. */
  foreTucked: Object.freeze([0.03, -0.048]),
});

const HIND_REACH = 0.122;
const FORE_REACH = 0.09;

export class VideoJump {
  /**
   * @param {SquirrelSimulation} simulation
   * @param {object} link  Sprungverbindung (siehe branchScene.js)
   */
  constructor(simulation, link) {
    this.simulation = simulation;
    this.link = link;
    this.kind = 'jump';
    this.base = new JumpManeuver(simulation, link);
    this.body = this.base.body;
    /** 0…1: Anteil der Flugzeit (vor dem Abheben 0, nach der Landung 1). */
    this.flightProgress = 0;
    /** Zeit seit dem Griff an der Astspitze [s] (vorher negativ). */
    this.sinceLanding = -1;
  }

  get phase() {
    return this.base.phase;
  }
  get airborne() {
    return this.base.airborne;
  }
  get finished() {
    return this.base.finished;
  }
  get tailPump() {
    return this.base.tailPump;
  }
  get velocity() {
    return this.base.velocity;
  }
  get time() {
    return this.base.time;
  }
  get phaseEnds() {
    return this.base.phaseEnds;
  }
  reanchor(terrain) {
    return this.base.reanchor(terrain);
  }

  update(dt) {
    const base = this.base;
    base.update(dt);
    this.body = base.body;
    const ends = base.phaseEnds;
    const t = base.time;
    this.flightProgress = clamp((t - ends.push) / base.flight.duration, 0, 1);
    this.sinceLanding = t - ends.flight;
    if (base.phase === 'flight' && !base.finished) this.#restyleFlight(t - ends.push);
  }

  /** Rumpf und Pfoten in der Flugphase nach dem Video stellen; die Flugbahn bleibt. */
  #restyleFlight(time) {
    const base = this.base;
    const u = time / base.flight.duration;
    const h = base.heading;
    const V = VIDEO_FLIGHT;

    // Rumpfmitte aus dem Sprung der Studie übernehmen (Wurfparabel).
    const b = base.body;
    const centre = [(b.anchorHind[0] + b.anchorFront[0]) / 2, (b.anchorHind[1] + b.anchorFront[1]) / 2];

    // Neigung: vom Abflugwinkel über die Waagrechte zur Nase-voran-Haltung, zuletzt
    // in die Landehaltung der Studie, damit das Abfangen nahtlos anschließt.
    // Im ersten Drittel bleibt der Körper fast unverändert schräg (Video): Ein schnelles
    // Kippen würde den Schwanzansatz hochreißen.
    const takeoffPitch = base.takeoff.pitch;
    let pitch = mix(takeoffPitch, V.earlyPitchShare * takeoffPitch, smoothstep(0, 0.3, u));
    pitch = mix(pitch, V.midPitch, smoothstep(0.3, 0.62, u));
    pitch = mix(pitch, V.latePitch, smoothstep(0.55, 0.88, u));
    pitch = mix(pitch, base.landing.pitch, smoothstep(0.86, 1, u));

    // Biegung: Hohlkreuz → Rundrücken → Landehaltung.
    let bend = mix(base.takeoff.bend, V.stretchBend, smoothstep(0, 0.2, u));
    bend = mix(bend, V.arcBend, smoothstep(0.3, 0.6, u));
    bend = mix(bend, base.landing.bend, smoothstep(0.82, 1, u));

    const axis = [h * Math.cos(pitch), Math.sin(pitch)];
    const dorsal = [-h * Math.sin(pitch), Math.cos(pitch)];
    const half = spineChordLength(bend) / 2;
    const hind = [centre[0] - axis[0] * half, centre[1] - axis[1] * half];
    const front = [centre[0] + axis[0] * half, centre[1] + axis[1] * half];
    this.body = { ...b, anchorHind: hind, anchorFront: front, bend };

    const bodyPoint = (origin, [forward, up], z) => [
      origin[0] + axis[0] * forward + dorsal[0] * up,
      origin[1] + axis[1] * forward + dorsal[1] * up,
      z,
    ];
    const withinReach = (joint, target, reach) => {
      const dx = target[0] - joint[0];
      const dy = target[1] - joint[1];
      const distance = Math.hypot(dx, dy);
      if (distance <= reach) return target;
      return [joint[0] + (dx / distance) * reach, joint[1] + (dy / distance) * reach, target[2]];
    };
    const o = GIRDLE_OFFSET_M;
    const hipJoint = bodyPoint(hind, [o.hip.forward, o.hip.dorsal], 0);
    const scapulaJoint = bodyPoint(front, [o.scapulaPivot.forward, o.scapulaPivot.dorsal], 0);
    const axis3 = [axis[0], axis[1], 0];
    const dorsal3 = [dorsal[0], dorsal[1], 0];
    const lerp3 = (p, q, s) => [mix(p[0], q[0], s), mix(p[1], q[1], s), mix(p[2], q[2], s)];
    // Übergang vom Abdruck: die Pfoten der Studie gleiten in die Videohaltung.
    const settle = smoothstep(0, 0.12, u);

    for (const foot of this.simulation.feet) {
      if (foot.mode !== 'air') continue;
      if (foot.pair === 'hind') {
        const z = -h * foot.side * 0.026;
        let target = bodyPoint(hind, V.hindTrailing, z);
        target = lerp3(target, bodyPoint(hind, V.hindTucked, z), smoothstep(0.28, 0.62, u));
        target = lerp3(target, bodyPoint(hind, V.hindForward, z), smoothstep(0.7, 1, u));
        target = lerp3(foot.position, target, settle);
        foot.setAir(withinReach(hipJoint, target, HIND_REACH), dorsal3, axis3);
      } else {
        const z = -h * foot.side * 0.021;
        const contact = { trackId: this.link.to, s: base.landingFrontS, z, heading: h, toeSign: 1 };
        const goal = contactPose(this.simulation.terrain, contact, 'fore').position;
        const tucked = bodyPoint(front, V.foreTucked, z);
        const reaching = bodyPoint(front, [0.075, -0.045], z);
        let target = lerp3(tucked, reaching, smoothstep(0.3, 0.6, u));
        target = lerp3(target, goal, smoothstep(0.62, 1, u));
        target = lerp3(foot.position, target, settle);
        foot.setAir(withinReach(scapulaJoint, target, FORE_REACH), dorsal3, axis3);
      }
    }
  }
}

/**
 * Schwanzhaltungen des Videosprungs als Winkel gegenüber der nach hinten verlängerten
 * Beckenachse [Grad], positiv zum Rücken; q läuft vom Ansatz (0) zur Spitze (1).
 */
const TAIL_PROFILE_DEG = {
  /** Flugmitte: Ansatz waagrecht nach hinten, dann ein Haken nach unten. */
  hook: (q) => 8 - 70 * smoothstep(0.1, 1, q),
  /** Griff an der Spitze: der Schwanz schlägt steil auf und steht wie eine Fahne. */
  flick: (q) => 58 + 38 * smoothstep(0.05, 0.6, q) - 34 * smoothstep(0.7, 1, q),
};

/**
 * Sollhaltung des Schwanzes im Videosprung.
 *
 * Abflug: Der Schwanz zieht gestreckt der Flugbahn nach. Sein Sollwinkel ist deshalb die
 * Richtung entgegen der Fluggeschwindigkeit, gemessen im System des Beckens
 * (`trailDeg`). Ein fester Winkel zum Becken drehte beim Abdruck mit dem Becken
 * (rund 700°/s) und ließe den Schwanz wie eine Peitsche über den Rücken schlagen.
 *
 * @param {VideoJump} jump
 * @param {number} trailDeg  Winkel der Gegenrichtung zur Flugbahn gegen die Beckenachse [Grad]
 * @returns {{weight:number, angle:(q:number)=>number}|null}  weight: Anteil, mit dem die
 *          Haltung die übliche Schwanzführung ersetzt; angle in Grad
 */
export function tailProfile(jump, trailDeg = 0) {
  const stretchDeg = (q) => trailDeg - 4 * q;
  if (!jump) return null;
  const u = jump.flightProgress;
  const landed = jump.sinceLanding;
  const hook = smoothstep(0.12, 0.42, u) * (1 - smoothstep(0.74, 0.98, u));
  const flick = landed >= 0 ? 1 : smoothstep(0.8, 1, u) * 0.5;
  const stretch = Math.max(0, 1 - hook - flick);
  const total = stretch + hook + flick;
  // Schon im Ducken in die Flugrichtung führen: Hinge er beim Abdruck noch herab, würde er
  // wie ein Pendel mitgerissen und schlüge über den Rücken.
  const weight = jump.phase === 'crouch' ? smoothstep(0, jump.phaseEnds.crouch, jump.time) : 1;
  return {
    weight,
    angle: (q) =>
      (stretch * stretchDeg(q) + hook * TAIL_PROFILE_DEG.hook(q) + flick * TAIL_PROFILE_DEG.flick(q)) /
      total,
  };
}

export const FLICK_PROFILE_DEG = TAIL_PROFILE_DEG.flick;
