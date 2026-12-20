// Schwanz als aktiv geführte Wirbelkette mit Trägheit, Schwerkraft und Dämpfung.
//
// Modell: Der Ansatz ist starr mit dem Becken verbunden. Jeder weitere Knoten ist eine
// Punktmasse, die ein Feder-Dämpfer-Glied (Muskeln und Bänder) in seine Sollrichtung
// zieht. Die Sollrichtung mischt zwei Anteile: den Gelenkwinkel relativ zum tatsächlichen
// Vorgängerabschnitt – dadurch läuft eine Bewegung des Beckens zeitversetzt von Gelenk
// zu Gelenk bis zur Spitze – und die Richtung, die der Abschnitt in der vom Becken aus
// aufgebauten Sollhaltung hätte ("Formgedächtnis" der Haltemuskulatur). Ohne den zweiten
// Anteil würde sich jede Auslenkung entlang der Kette wie bei einer Peitsche aufschaukeln.
// Abschnittslänge, Biegegrenze und Kontakte mit dem Raum werden danach als harte
// Bedingungen durchgesetzt.

import { clamp, mix, rad, smoothstep } from '../../core/math.js';
import { add, addScaled, combine, cross, dot, length, lerp, normalize, reject, scale, sub } from '../../core/vec3.js';
import { SEGMENT_LENGTH_M } from '../skeleton/skeletonDefinition.js';
import { TAIL_SEGMENT_COUNT } from './tailPostures.js';

/** Einstellgrößen der Schwanzphysik. */
export const TAIL_PHYSICS = Object.freeze({
  /** Eigenfrequenz der Gelenkführung am Ansatz und an der Spitze [rad/s]. */
  jointFrequencyBase: 120,
  jointFrequencyTip: 40,
  /** Dämpfungsgrad der Gelenke (1 = aperiodisch); < 1 erlaubt sichtbares Nachschwingen. */
  dampingRatioBase: 1.0,
  dampingRatioTip: 0.7,
  /** Anteil des Formgedächtnisses an der Sollrichtung, am Ansatz und an der Spitze (0…1). */
  shapeMemoryBase: 0.55,
  shapeMemoryTip: 0.42,
  /** Luftwiderstand des buschigen Fells [1/s]. */
  airDrag: 2.6,
  /** Erdbeschleunigung [m/s²] und Anteil, den die Haltemuskulatur nicht ausgleicht. */
  gravity: 9.81,
  gravityShare: 0.1,
  /** Größter Knickwinkel zwischen zwei benachbarten Abschnitten [rad]. */
  maxBendPerJoint: (26 * Math.PI) / 180,
  /** Kontaktradius eines Knotens samt Unterwolle [m]. */
  contactRadius: 0.011,
  /** Größte Schrittweite der Integration [s]. */
  maxSubstep: 1 / 240,
});

export class TailPhysics {
  /** @param {Array<{min:number[], max:number[]}>} obstacles  Quader des Raums
   *  @param {number} tailLength  Länge der gestreckten Wirbelkette in Metern */
  constructor(obstacles, tailLength = SEGMENT_LENGTH_M.tail) {
    this.segmentLength = tailLength / TAIL_SEGMENT_COUNT;
    this.obstacles = obstacles;
    this.nodes = [];
    this.velocities = [];
    this.frames = [];
    this.base = null;
  }

  /** Kette ohne Eigenbewegung in ihre Sollhaltung legen. */
  reset(base, jointTargets) {
    this.base = { position: base.position.slice(), caudal: base.caudal.slice(), dorsal: base.dorsal.slice() };
    this.nodes = [base.position.slice()];
    this.velocities = [[0, 0, 0]];
    let tangent = base.caudal;
    let normal = base.dorsal;
    for (let i = 0; i < TAIL_SEGMENT_COUNT; i++) {
      const direction = combine(tangent, Math.cos(jointTargets[i]), normal, Math.sin(jointTargets[i]));
      this.nodes.push(addScaled(this.nodes[i], direction, this.segmentLength));
      this.velocities.push([0, 0, 0]);
      normal = normalize(reject(normal, direction), normal);
      tangent = direction;
    }
    this.#updateFrames(base);
  }

  /**
   * @param {number} dt  Zeitschritt [s]
   * @param {{position:number[], caudal:number[], dorsal:number[]}} base  Schwanzansatz am Becken
   * @param {number[]} jointTargets  Sollwinkel je Gelenk [rad], positiv zum Rücken
   * @param {number} sweep  Seitenausschlag in Grad, positiv zur linken Flanke
   */
  step(dt, base, jointTargets, sweep = 0) {
    if (!this.base) this.reset(base, jointTargets);
    const P = TAIL_PHYSICS;
    const substeps = Math.max(1, Math.ceil(dt / P.maxSubstep));
    const h = dt / substeps;
    const previousBase = this.base;
    const cosLimit = Math.cos(P.maxBendPerJoint);
    const sinLimit = Math.sin(P.maxBendPerJoint);

    for (let step = 1; step <= substeps; step++) {
      const blend = step / substeps;
      const basePosition = lerp(previousBase.position, base.position, blend);
      let tangent = normalize(lerp(previousBase.caudal, base.caudal, blend), base.caudal);
      let normal = normalize(reject(lerp(previousBase.dorsal, base.dorsal, blend), tangent), base.dorsal);
      // Im mitbewegten System integrieren. Sonst wird die Beschleunigung des
      // Beckens an jedem Gelenk erneut als Auslenkung der Feder eingekoppelt.
      let oldParentVelocity = this.velocities[0];
      let oldParent = this.nodes[0];
      this.velocities[0] = scale(sub(basePosition, this.nodes[0]), 1 / h);
      this.nodes[0] = basePosition;
      // Sollhaltung, vom Becken aus aufgebaut: Richtung jedes Abschnitts im Raum.
      let poseTangent = tangent;
      let poseNormal = normal;
      const lateral = cross(tangent, normal);

      for (let i = 1; i <= TAIL_SEGMENT_COUNT; i++) {
        const q = i / TAIL_SEGMENT_COUNT;
        const parent = this.nodes[i - 1];
        const frequency = mix(P.jointFrequencyBase, P.jointFrequencyTip, q);
        const damping = mix(P.dampingRatioBase, P.dampingRatioTip, q);
        const targetAngle = jointTargets[i - 1];
        const cosTarget = Math.cos(targetAngle);
        const sinTarget = Math.sin(targetAngle);
        const relativeDirection = combine(tangent, cosTarget, normal, sinTarget);
        const poseDirection = combine(poseTangent, cosTarget, poseNormal, sinTarget);
        poseNormal = combine(poseTangent, -sinTarget, poseNormal, cosTarget);
        poseTangent = poseDirection;
        const yaw = rad(sweep) * smoothstep(0, 0.58, q);
        const aimed = sweep ? combine(poseDirection, Math.cos(yaw), lateral, Math.sin(yaw)) : poseDirection;
        const memory = mix(P.shapeMemoryBase, P.shapeMemoryTip, q);
        const target = addScaled(
          parent,
          normalize(lerp(relativeDirection, aimed, memory), relativeDirection),
          this.segmentLength,
        );

        // Feder zur Sollage, Dämpfung relativ zum Vorgänger, Luftwiderstand, Schwerkraft.
        const position = this.nodes[i];
        const relative = sub(position, oldParent);
        const previous = this.velocities[i];
        let velocity = sub(previous, oldParentVelocity);
        const acceleration = combine(
          sub(sub(target, parent), relative),
          frequency * frequency,
          velocity,
          -2 * damping * frequency,
          previous,
          -P.airDrag,
        );
        acceleration[1] -= P.gravity * P.gravityShare;
        velocity = addScaled(velocity, acceleration, h);
        let next = addScaled(add(parent, relative), velocity, h);
        oldParentVelocity = previous;
        oldParent = position;

        // Kontakte: Der Knoten wird aus Boden und Quadern geschoben …
        next = this.#resolveContacts(next);
        // … danach gelten feste Abschnittslänge und begrenzter Knickwinkel gegenüber dem
        // Vorgänger. Die Biegegrenze hat Vorrang, damit die Kette nie einknickt.
        let direction = normalize(sub(next, parent), tangent);
        const cosBend = dot(direction, tangent);
        if (cosBend < cosLimit) {
          const side = normalize(reject(direction, tangent), normal);
          direction = combine(tangent, cosLimit, side, sinLimit);
        }
        direction = this.#floorClearance(parent, direction, tangent, i);
        next = addScaled(parent, direction, this.segmentLength);

        this.velocities[i] = scale(sub(next, position), 1 / h);
        this.nodes[i] = next;
        normal = normalize(reject(normal, direction), normal);
        tangent = direction;
      }
    }
    this.base = { position: base.position.slice(), caudal: base.caudal.slice(), dorsal: base.dorsal.slice() };
    this.#updateFrames(base);
  }

  // Schon vor dem ersten Bodenkontakt Platz für den Bogen lassen. Ein
  // senkrecht fallender Abschnitt kann erst nach vier Gelenken waagrecht sein.
  #floorClearance(parent, direction, tangent, index) {
    const bend = TAIL_PHYSICS.maxBendPerJoint;
    const height = (parent[1] - TAIL_PHYSICS.contactRadius) / this.segmentLength;
    if (direction[1] >= 0 || height > 4) return direction;
    const descent = Math.asin(clamp(-direction[1], 0, 1));
    const drop = angle => {
      let total = 0;
      for (let j = index; angle > 0 && j <= TAIL_SEGMENT_COUNT; j++, angle -= bend) total += Math.sin(angle);
      return total;
    };
    if (drop(descent) <= height) return direction;
    let low = 0, high = descent;
    for (let n = 0; n < 24; n++) {
      const mid = (low + high) / 2;
      if (drop(mid) <= height) low = mid;
      else high = mid;
    }
    // Bei einer seitlichen Bewegung muss auch der Azimut im Biegekegel bleiben.
    const flat = normalize([tangent[0], 0, tangent[2]]);
    const heading = normalize([direction[0], 0, direction[2]], flat);
    const y = -Math.sin(low);
    const span = Math.cos(low);
    const limit = (Math.cos(bend) - y * tangent[1]) / Math.max(1e-9, span * dot(flat, tangent));
    if (dot(flat, heading) >= limit) return [heading[0] * span, y, heading[2] * span];
    const turn = Math.acos(clamp(limit, -1, 1)) * Math.sign(flat[0] * heading[2] - flat[2] * heading[0]);
    return [span * (flat[0]*Math.cos(turn) - flat[2]*Math.sin(turn)), y,
      span * (flat[2]*Math.cos(turn) + flat[0]*Math.sin(turn))];
  }

  /** Punkt aus Boden und Hindernissen schieben; gibt denselben Punkt zurück, wenn er frei liegt. */
  #resolveContacts(point) {
    const radius = TAIL_PHYSICS.contactRadius;
    let result = point;
    if (result[1] < radius) result = [result[0], radius, result[2]];
    for (const box of this.obstacles) {
      const inside =
        result[0] > box.min[0] - radius &&
        result[0] < box.max[0] + radius &&
        result[1] < box.max[1] + radius &&
        result[2] > box.min[2] - radius &&
        result[2] < box.max[2] + radius;
      if (!inside) continue;
      // Kürzester Weg nach außen: seitlich oder nach oben.
      const exits = [
        { axis: 0, value: box.min[0] - radius, depth: result[0] - (box.min[0] - radius) },
        { axis: 0, value: box.max[0] + radius, depth: box.max[0] + radius - result[0] },
        { axis: 1, value: box.max[1] + radius, depth: box.max[1] + radius - result[1] },
      ];
      exits.sort((a, b) => a.depth - b.depth);
      result = result.slice();
      result[exits[0].axis] = exits[0].value;
    }
    return result;
  }

  /** Begleitende Koordinatensysteme entlang der Kette für Fell und Darstellung. */
  #updateFrames(base) {
    let normal = base.dorsal;
    this.frames = this.nodes.map((position, i) => {
      const ahead = this.nodes[Math.min(i + 1, TAIL_SEGMENT_COUNT)];
      const behind = this.nodes[Math.max(i - 1, 0)];
      const tangent = normalize(sub(ahead, behind), base.caudal);
      normal = normalize(reject(normal, tangent), normal);
      return { position, tangent, normal };
    });
  }

  /** Größter aktueller Knickwinkel zwischen zwei Abschnitten [rad] (für Prüfungen). */
  maxBend() {
    let worst = 0;
    for (let i = 1; i < TAIL_SEGMENT_COUNT; i++) {
      const a = normalize(sub(this.nodes[i], this.nodes[i - 1]));
      const b = normalize(sub(this.nodes[i + 1], this.nodes[i]));
      worst = Math.max(worst, Math.acos(clamp(dot(a, b), -1, 1)));
    }
    return worst;
  }

  /** Geschwindigkeit der Schwanzspitze [m/s]. */
  tipSpeed() {
    return length(this.velocities[TAIL_SEGMENT_COUNT]);
  }
}
