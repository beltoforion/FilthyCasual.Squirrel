// Kopfhaltung: Blickstabilisierung, Blick zum Zeiger, Kiefer, Ohren und Lidschlag.
//
// Annahme: Wie andere Säuger hält das Eichhörnchen den Kopf im Lauf nahezu waagrecht,
// auch wenn der Rumpf nickt (vestibuläre Stabilisierung). Am Stamm folgt der Kopf dem
// Rumpf und wird vom Untergrund weggehoben – beim Abstieg kopfvoran deutlich stärker,
// damit das Tier nach unten und nach vorn sehen kann.

import { approach, clamp, hash01, mix, mixAngle, rad, smoothNoise, smoothstep, wrapAngle } from '../../core/math.js';
import { JOINT_LIMITS_RAD } from '../skeleton/skeletonDefinition.js';

/** Einstellgrößen der Kopfführung. */
export const HEAD_CONTROL = Object.freeze({
  /** Anteil, zu dem der Kopf am Boden waagrecht bleibt statt dem Rumpf zu folgen. */
  levelStabilisation: 0.85,
  /** Kopfneigung gegenüber der Waagrechten im Schritt und im Rennen [rad]. */
  pitchWalking: rad(-8),
  pitchRunning: rad(-2),
  /**
   * Abheben des Kopfs vom Stamm [rad]: im Aufstieg wenig, im ruhigen Hang kopfaufwärts
   * etwas mehr (Blick schräg nach oben-außen), beim Abstieg kopfvoran 30–60°.
   */
  liftClimbingUp: rad(24),
  liftClingingUp: rad(32),
  liftClimbingDown: rad(50),
  /** Größte Kopfneigung beim Blick zum Zeiger [rad]. */
  gazeRange: Object.freeze([rad(-26), rad(34)]),
  /** Nachführrate der Kopfrichtung [1/s]. */
  followRate: 16,
  /** Kieferöffnung mit Nuss zwischen den Schneidezähnen [rad] (≈ 15 mm Zahnabstand). */
  jawHoldingNut: rad(19),
  jawClosed: rad(1.5),
});

export class HeadControl {
  constructor() {
    this.angle = 0;
    this.jawOpen = HEAD_CONTROL.jawClosed;
    this.eyeOpen = 1;
    this.earTwitch = 0;
  }

  reset(heading) {
    this.angle = heading > 0 ? 0 : Math.PI;
    this.jawOpen = HEAD_CONTROL.jawClosed;
  }

  /** Nach einer Wende zeigt der Kopf in die gespiegelte Richtung. */
  mirror(tangent) {
    const x = Math.cos(this.angle);
    const y = Math.sin(this.angle);
    const along = x * tangent[0] + y * tangent[1];
    this.angle = Math.atan2(y - 2 * along * tangent[1], x - 2 * along * tangent[0]);
  }

  /**
   * @param {number} dt
   * @param {object} c  heading, thoraxAngle, surface {trunk, upness}, speed, time,
   *                    headPosition und gazePoint in der Bildebene, carrying,
   *                    reach (0…1 Kopf zur Nuss gesenkt), jawCommand (optional, rad),
   *                    sitting (0…1 sitzt beim Fressen), sitPitch (Kopfneigung im Sitzen, rad)
   */
  update(dt, c) {
    const H = HEAD_CONTROL;
    const level = c.heading > 0 ? 0 : Math.PI;
    const stabilised = mixAngle(c.thoraxAngle, level, H.levelStabilisation * (1 - c.surface.trunk));

    // Im Stand sucht der Blick den Zeiger, im Lauf richtet er sich nach vorn.
    const running = smoothstep(0.3, 1.2, Math.abs(c.speed));
    let levelPitch = mix(H.pitchWalking, H.pitchRunning, running);
    if (c.gazePoint && Math.abs(c.speed) < 0.25) {
      const dx = (c.gazePoint[0] - c.headPosition[0]) * c.heading;
      const dy = c.gazePoint[1] - c.headPosition[1];
      if (dx > 0.03) {
        const gaze = clamp(Math.atan2(dy, dx), H.gazeRange[0], H.gazeRange[1]);
        levelPitch = mix(levelPitch, gaze * 0.8, 1 - smoothstep(0.05, 0.25, Math.abs(c.speed)));
      }
    }
    // Kleine, unregelmäßige Kopfbewegungen halten das Tier auch im Stand lebendig.
    levelPitch += rad(2.5) * smoothNoise(c.time * 1.3, 11) * (1 - running);
    if (c.carrying) levelPitch += rad(5);

    const liftUp = mix(H.liftClingingUp, H.liftClimbingUp, smoothstep(0.05, 0.4, Math.abs(c.speed)));
    const climbLift = mix(H.liftClimbingDown, liftUp, smoothstep(-0.3, 0.3, c.surface.upness));
    const pitch = mix(levelPitch, climbLift, c.surface.trunk);
    let target = stabilised + c.heading * pitch;
    if (c.reach > 0) {
      // Nussaufnahme: Schnauze steil nach unten, damit die Schneidezähne von oben greifen.
      target = mixAngle(target, level - c.heading * rad(46), smoothstep(0, 1, c.reach));
    }
    if (c.sitting > 0) {
      // Fressen im Sitzen: Der Brustkorb steht steil, der Kopf bleibt nahezu waagrecht.
      target = mixAngle(target, level + c.heading * c.sitPitch, smoothstep(0, 1, c.sitting));
    }
    // Gelenkgrenze des Halses gegenüber dem Brustkorb einhalten.
    const relative = clamp(
      wrapAngle(target - c.thoraxAngle) * c.heading,
      JOINT_LIMITS_RAD.headPitch[0],
      JOINT_LIMITS_RAD.headPitch[1],
    );
    target = c.thoraxAngle + relative * c.heading;
    this.angle = mixAngle(this.angle, target, approach(H.followRate, dt));

    const jawTarget = c.jawCommand ?? (c.carrying ? H.jawHoldingNut : H.jawClosed);
    this.jawOpen = mix(this.jawOpen, clamp(jawTarget, 0, JOINT_LIMITS_RAD.jawGapeMax), approach(45, dt));

    // Lidschlag etwa alle vier Sekunden, Ohrenzucken unregelmäßig.
    const blinkSlot = Math.floor(c.time / 0.16);
    const blinking = hash01(blinkSlot * 1.37) > 0.955;
    this.eyeOpen = mix(this.eyeOpen, blinking ? 0.05 : 1, approach(40, dt));
    const twitchSlot = Math.floor(c.time / 0.22);
    this.earTwitch = mix(this.earTwitch, hash01(twitchSlot * 2.11 + 5) > 0.93 ? 1 : 0, approach(30, dt));
  }
}
