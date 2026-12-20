// Kinematische Ausgleichsbewegung. Die Körperhaltung liefert den Antrieb, die
// Federkette bestimmt, wie weit und wie schnell die Spitze tatsächlich folgt.
// Winkel in Grad, Zeit in Sekunden. Verstärkungen sind Animationsparameter.
import { approach, clamp, deg, mix, smoothNoise, smoothstep, wrapAngle } from '../../core/math.js';
import { cross, dot, sub } from '../../core/vec3.js';

export class TailBalance {
  constructor() {
    this.pitch = 0;
    this.side = 0;
    this.rate = 0;
    this.lastPitch = null;
  }

  update(dt, { pose, body, locomotion, feet, maneuver, time, individual }) {
    const { anchorFront: front, anchorHind: hind } = body;
    // Vorzeichen auch bei umgekehrter Laufrichtung beibehalten. Die Gier der
    // Wende ist in diesen Ankerpunkten noch nicht enthalten.
    const pitch = Math.atan2(front[1] - hind[1], (front[0] - hind[0]) * body.heading);
    const turning = maneuver?.kind === 'turn';
    const jumping = maneuver?.kind === 'jump';
    const delta = wrapAngle(pitch - (this.lastPitch ?? pitch));
    this.lastPitch = pitch;
    this.rate = mix(this.rate, turning ? 0 : clamp(deg(delta) / dt, -540, 540), approach(55, dt));

    const trunk = locomotion.surface.trunk;
    const speed = Math.abs(locomotion.speed);
    const travel = smoothstep(0.025, 0.35, speed);
    const lateral = cross(pose.tailBase.caudal, pose.tailBase.dorsal);
    let load = 0;
    let support = 0;
    let fore = 0;
    for (const foot of feet) {
      if (!foot.planted) continue;
      load += foot.side;
      if (foot.pair === 'fore') fore++;
      support++;
    }

    // Der Schwanz zeigt nach hinten. Heben sich Brust und Schwanzspitze
    // gleichzeitig, drehen sie sich um die Querachse in entgegengesetztem Sinn.
    let lift = 0;
    let sweep = support ? 13 * load / support : 0;
    if (turning) {
      // Bei der Wende führt der Vorderkörper. Noch vor der Beckendrehung
      // öffnet sich der Schwanzbogen und schwenkt auf die Gegenseite.
      const offset = dot(sub(pose.thorax.origin, pose.pelvis.origin), lateral);
      const turn = Math.sin(Math.PI * Math.min(1, maneuver.time / maneuver.duration));
      sweep = -clamp(offset / 0.066, -1, 1) * 38;
      // Abstand zur Wand auch während des abschließenden Umgreifens halten.
      lift = maneuver.onTrunk ? 17 + 20 * turn : -43 * turn;
    } else if (jumping) {
      // Der Richtungswechsel am Scheitel und das Abfangen an der Kante
      // bestimmen den Ausschlag zusätzlich zum aktiven Pumpen beim Absprung.
      lift = this.rate * (maneuver.airborne ? 0.054 : 0.025);
      if (maneuver.phase === 'landing') lift += 14 * (1 - smoothstep(0, 0.14, maneuver.time - maneuver.phaseEnds.flight));
    } else if (!maneuver) {
      const nod = clamp((deg(pitch) + 7) * 1.65 + this.rate * 0.038, -33, 35);
      const thrust = clamp(-locomotion.acceleration * 1.9, -15, 23);
      const climb = 13 + 19 * (body.trunkFront - body.trunkHind) + 0.026 * this.rate;
      lift = mix(nod * travel + thrust, climb, trunk);
      // Kopf und Brust verlagern beim Sichern Gewicht. Langsame, unregelmäßige
      // Stellwechsel und das kurze Schwanzzucken haben getrennte Zeitskalen.
      const t = time + individual * 7.13;
      const look = dot(pose.head.forward, pose.tailBase.dorsal);
      const settle = 1 - travel;
      lift += settle * (clamp(look * 19, -10, 10) + 12 * smoothNoise(0.83 * t, 19));
      sweep += settle * 16 * smoothNoise(0.67 * t, 21);
      lift += trunk * (2 * fore - support) * 10;
    }
    const response = approach(turning || jumping || travel > 0 ? 56 : 12, dt);
    this.pitch = mix(this.pitch, lift, response);
    this.side = mix(this.side, sweep, response);
  }
}
