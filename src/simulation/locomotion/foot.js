// Eine Pfote mit ihrem Kontaktzustand.
//
// 'stance': Die Pfote trägt Last und bleibt an ihrem Griffpunkt, bis sie gelöst wird.
// 'swing' : Sie schwingt auf einen neuen Griffpunkt zu, der unterwegs nachgeführt werden darf.
// 'air'   : Ihre Lage wird von außen vorgegeben (Flugphase eines Sprungs).

import { smoothstep } from '../../core/math.js';
import { add, addScaled, dot, lerp, normalize, scale, sub } from '../../core/vec3.js';
import { PAD_HEIGHT_M } from '../skeleton/skeletonDefinition.js';

export const FOOT_NAMES = Object.freeze(['hindLeft', 'hindRight', 'foreLeft', 'foreRight']);

/**
 * Lage eines Griffpunkts in der Welt.
 * @param {object} contact  { trackId, s, z, heading, toeSign }
 *   z = seitlicher Abstand zur Bewegungsebene, toeSign = -1 bei umgedrehtem Hinterfuß
 */
export function contactPose(terrain, contact, pair) {
  const surface = terrain.track(contact.trackId).surfaceAt(contact.s);
  const normal = [surface.normal[0], surface.normal[1], 0];
  const toeSign = contact.heading * contact.toeSign;
  const toeDirection = [surface.tangent[0] * toeSign, surface.tangent[1] * toeSign, 0];
  const surfacePoint = [surface.point[0], surface.point[1], contact.z];
  return {
    surfacePoint,
    position: addScaled(surfacePoint, normal, PAD_HEIGHT_M[pair]),
    normal,
    toeDirection,
    kind: surface.kind,
  };
}

export class Foot {
  /**
   * @param {string} name
   * @param {'hind'|'fore'} pair
   * @param {number} side  +1 = links, -1 = rechts
   */
  constructor(name, pair, side) {
    this.name = name;
    this.pair = pair;
    this.side = side;
    this.mode = 'stance';
    this.contact = null;
    /** Gelenkpunkt, den die Beinkinematik ansteuert (Ballen bzw. Handgelenk). */
    this.position = [0, 0, 0];
    this.surfacePoint = [0, 0, 0];
    this.normal = [0, 1, 0];
    this.toeDirection = [1, 0, 0];
    this.swing = null;
    /** Zeit seit dem letzten Aufsetzen [s]; der Renderer liest daraus das Einfedern. */
    this.timeSinceTouchdown = 1;
    /** Die Pfote war im Takt zum Lösen an der Reihe, durfte aber nicht (zu wenige andere trugen). */
    this.liftPostponed = false;
  }

  get planted() {
    return this.mode === 'stance';
  }

  plant(terrain, contact) {
    const pose = contactPose(terrain, contact, this.pair);
    this.mode = 'stance';
    this.contact = { ...contact };
    this.position = pose.position;
    this.surfacePoint = pose.surfacePoint;
    this.normal = pose.normal;
    this.toeDirection = pose.toeDirection;
    this.swing = null;
    this.timeSinceTouchdown = 0;
  }

  /**
   * Pfote lösen und auf einen neuen Griffpunkt schwingen.
   * @param {number} duration  Dauer der Schwungphase [s]
   * @param {number} lift      größter Abstand von der Fläche [m]
   * @param {number[]} via     zusätzlicher Bogen (z. B. seitlich um den Körper herum) [m]
   * @param {number[]} girdle  Lage des zugehörigen Gürtels; ist sie angegeben, schwingt die
   *                           Pfote relativ zum Körper – sie bleibt nach dem Lösen nicht hinter
   *                           dem weiterlaufenden Rumpf zurück
   */
  beginSwing(terrain, contact, duration, lift, via = [0, 0, 0], girdle = null) {
    this.swing = {
      from: this.position.slice(),
      fromRelative: girdle ? sub(this.position, girdle) : null,
      fromNormal: this.normal.slice(),
      fromToe: this.toeDirection.slice(),
      progress: 0,
      duration,
      lift,
      via,
      target: contactPose(terrain, contact, this.pair),
    };
    this.contact = { ...contact };
    this.mode = 'swing';
  }

  /**
   * Lage nach einem Wechsel des Geländes neu bestimmen: Eine stehende Pfote bleibt an
   * ihrem Griffpunkt auf der Bahn und wandert mit ihr; eine schwingende zielt weiter auf
   * ihren Griffpunkt.
   */
  refresh(terrain) {
    if (!this.contact || !terrain.track(this.contact.trackId)) return;
    const pose = contactPose(terrain, this.contact, this.pair);
    if (this.mode === 'stance') {
      this.position = pose.position;
      this.surfacePoint = pose.surfacePoint;
      this.normal = pose.normal;
      this.toeDirection = pose.toeDirection;
    } else if (this.mode === 'swing') {
      this.swing.target = pose;
    }
  }

  /** Ziel der laufenden Schwungphase nachführen. */
  retarget(terrain, contact) {
    if (this.mode !== 'swing') return;
    this.contact = { ...contact };
    this.swing.target = contactPose(terrain, contact, this.pair);
  }

  /** Von außen geführte Pfote (Flugphase). */
  setAir(position, normal, toeDirection, landingTarget = null) {
    this.landingTarget = landingTarget;
    this.mode = 'air';
    this.swing = null;
    this.position = position;
    this.surfacePoint = position;
    this.normal = normal;
    this.toeDirection = toeDirection;
  }

  /**
   * Schwungphase fortschreiben. Liefert true, wenn die Pfote in diesem Schritt aufsetzt.
   * @param {number[]} girdle          Lage des zugehörigen Gürtels (optional)
   * @param {number[]} girdleVelocity  seine Geschwindigkeit [m/s] (optional)
   */
  advance(terrain, dt, girdle = null, girdleVelocity = null) {
    this.timeSinceTouchdown += dt;
    if (this.mode !== 'swing') return false;
    const swing = this.swing;
    swing.progress += dt / swing.duration;
    if (swing.progress >= 1) {
      this.plant(terrain, this.contact);
      return true;
    }
    const u = swing.progress;
    const travel = smoothstep(0, 1, u);
    // Die Pfote hebt früh ab und senkt sich flach auf den neuen Griffpunkt.
    const arc = Math.sin(Math.PI * Math.pow(u, 0.75));
    const normal = normalize(lerp(swing.fromNormal, swing.target.normal, travel), swing.target.normal);
    let position;
    if (swing.fromRelative && girdle) {
      // Relativ zum Körper schwingen: vom Abstand beim Lösen zum Abstand, den der
      // Griffpunkt haben wird, wenn der Gürtel beim Aufsetzen dort angekommen ist.
      const remaining = (1 - u) * swing.duration;
      const girdleAtTouchdown = girdleVelocity ? addScaled(girdle, girdleVelocity, remaining) : girdle;
      const toRelative = sub(swing.target.position, girdleAtTouchdown);
      position = add(girdle, lerp(swing.fromRelative, toRelative, travel));
    } else {
      position = lerp(swing.from, swing.target.position, travel);
    }
    // Über einer ebenen Fläche ist die Flugbahn der Pfote unabhängig vom
    // Einfedern des Schulter- oder Beckengürtels.
    if (swing.fromNormal[1] === 1 && swing.target.normal[1] === 1 &&
        Math.abs(swing.from[1] - swing.target.position[1]) < 1e-6) {
      position[1] = swing.target.position[1];
    }
    position = add(position, addScaled(scale(swing.via, arc), normal, swing.lift * arc));
    // Dreht sich die Zehenrichtung um (Umgreifen beim Wenden), führt der Weg über die Normale.
    let toe = lerp(swing.fromToe, swing.target.toeDirection, travel);
    if (dot(swing.fromToe, swing.target.toeDirection) < -0.3) toe = addScaled(toe, normal, arc * 0.9);
    this.position = position;
    this.surfacePoint = position;
    this.normal = normal;
    this.toeDirection = normalize(toe, swing.target.toeDirection);
    return false;
  }
}

export function createFeet() {
  return [
    new Foot('hindLeft', 'hind', 1),
    new Foot('hindRight', 'hind', -1),
    new Foot('foreLeft', 'fore', 1),
    new Foot('foreRight', 'fore', -1),
  ];
}
