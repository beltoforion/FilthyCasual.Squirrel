// Ablauf der Videoszene: Das Tier sitzt auf dem Zweig der rechten Krone, springt zur
// Spitze des dürren Asts, läuft kopfvoran hinab, hält am Ansatz mit aufgestelltem Schwanz
// inne und verschwindet in der Krone. Danach beginnt die Szene von vorn.
//
// Bewegung, Pfoten, Kopf und Schwanzphysik stammen aus der Simulation der Studie; diese
// Klasse wählt nur die Ziele und den Zeitpunkt des Sprungs. Zwei Sprungarten stehen zur
// Wahl: der Videosprung (videoJump.js) und zum Vergleich der unveränderte Sprung der
// Studie. Den Schwanz führt die Klasse selbst, damit der Videosprung seine eigenen
// Schwanzhaltungen bekommt; im Sprung der Studie läuft er wie dort.

import { clamp, mix, smoothNoise, smoothstep } from '../core/math.js';
import { dot } from '../core/vec3.js';
import { SquirrelSimulation } from '../simulation/squirrelSimulation.js';
import { GRAVITY } from '../simulation/locomotion/gaits.js';
import { JumpManeuver } from '../simulation/locomotion/jumpManeuver.js';
import { TAIL_PHYSICS, TailPhysics } from '../simulation/tail/tailPhysics.js';
import { SEGMENT_LENGTH_M } from '../simulation/skeleton/skeletonDefinition.js';
import { TAIL_SEGMENT_COUNT, tailJointTargets } from '../simulation/tail/tailPostures.js';
import { Terrain } from '../world/terrain.js';
import { LANDING_BRANCH, branchPointFromTip, createBranchLayout } from './branchScene.js';
import { VideoJump, tailProfile } from './videoJump.js';

/** Zeitplan der Szene [s, Echtzeit des Tiers]. */
export const SCENE_TIMING = Object.freeze({
  /** Ruhe auf dem Absprungzweig vor dem Sprung. */
  waitBeforeJump: 0.9,
  /** Ruhe am Astansatz, bevor das Tier in der Krone verschwindet. */
  pauseAtBase: 1.4,
  /** Dauer des Abgangs in die Krone und des Abblendens. */
  exit: 0.9,
  step: 1 / 240,
});

/** Sprungarten: der Sprung aus dem Video und der unveränderte Sprung der Studie. */
export const JUMP_STYLES = Object.freeze(['video', 'study']);

/** Rate, mit der der Schwanz beim Absprung zu seiner Sollform gezogen wird [1/s]. */
const TAIL_GUIDANCE = 110;

/** Geschwindigkeit, mit der das Tier nach dem Abfangen den Ast hinabläuft [m/s]. */
const HANDOVER_SPEED = 1.1;

/** Abstand von der Spitze, an dem das Tier mit dem Kopf voran innehält [m]. */
const STOP_FROM_TIP = 0.6;

export class BranchJumpScene {
  constructor() {
    this.terrain = new Terrain(createBranchLayout());
    this.simulation = new SquirrelSimulation(this.terrain);
    this.tail = new TailPhysics([]);
    this.jumpStyle = 'video';
    this.reset();
  }

  /** Sprungart wählen und die Szene neu beginnen, ohne einen Durchlauf weiterzuzählen. */
  setJumpStyle(style) {
    if (!JUMP_STYLES.includes(style)) throw new Error(`Unbekannte Sprungart: ${style}`);
    this.jumpStyle = style;
    // reset() zählt einen Durchlauf weiter; das wechselte in der Videofolge das Tempo.
    this.loops -= 1;
    this.reset();
  }

  /** Der laufende Sprung, wenn er der Videosprung ist, sonst null. */
  get videoJump() {
    return this.jump instanceof VideoJump ? this.jump : null;
  }

  /** Szene von vorn beginnen; `restart` setzt auch den Durchlaufzähler zurück. */
  reset(restart = false) {
    if (restart) this.loops = -1;
    const sim = this.simulation;
    sim.reset();
    sim.gaze = [LANDING_BRANCH.tip[0], LANDING_BRANCH.tip[1] + 0.05];
    this.time = 0;
    this.stage = 'wait';
    this.stageTime = 0;
    this.jump = null;
    this.flickFade = 0;
    /** 0…1: Abblenden am Ende der Szene (der Renderer liest es). */
    this.fade = 0;
    /** Zählt die Durchläufe; die Seite wechselt danach das Tempo (Videofolge). */
    this.loops = (this.loops ?? -1) + 1;
    this.tail = new TailPhysics([]);
    this.tail.reset(sim.pose.tailBase, this.#tailTargets());
  }

  get pose() {
    return this.simulation.pose;
  }
  get tailFrames() {
    return this.tail.frames;
  }
  get nut() {
    return this.simulation.nut;
  }

  /** Szene um dt Sekunden vorrücken (feste innere Schrittweite). */
  step(dt) {
    const h = SCENE_TIMING.step;
    this.carry = (this.carry ?? 0) + dt;
    while (this.carry >= h) {
      this.carry -= h;
      this.#advance(h);
    }
  }

  #setStage(stage) {
    this.stage = stage;
    this.stageTime = 0;
  }

  #advance(dt) {
    const sim = this.simulation;
    this.time += dt;
    this.stageTime += dt;

    switch (this.stage) {
      case 'wait':
        if (this.stageTime >= SCENE_TIMING.waitBeforeJump) {
          const link = this.terrain.jumpLinks[0];
          this.jump = this.jumpStyle === 'video' ? new VideoJump(sim, link) : new JumpManeuver(sim, link);
          sim.maneuver = this.jump;
          this.#setStage('jump');
        }
        break;
      case 'jump':
        if (this.jump.finished) {
          // Den Ast hinab: Ziel ist eine Stelle kurz vor dem Ansatz in der Krone.
          const target = branchPointFromTip(STOP_FROM_TIP);
          sim.setPointer([target[0] - 0.02, target[1] + 0.02]);
          sim.gaze = null;
          // Im Video läuft das Tier mit dem Schwung der Landung sofort weiter.
          // Die Simulation wählt zwischen ruhigem Lauf und Rennen nur aus dem Stand.
          sim.locomotion.speed = HANDOVER_SPEED;
          sim.calm = false;
          this.#setStage('descend');
        } else if (this.jump.time > this.jump.phaseEnds.flight) {
          sim.gaze = branchPointFromTip(STOP_FROM_TIP);
        }
        break;
      case 'descend':
        if (this.stageTime > 0.3 && Math.abs(sim.locomotion.speed) < 0.03 && !sim.maneuver) {
          this.#setStage('pause');
        }
        break;
      case 'pause': {
        // Sichern: Der Kopf wandert langsam umher.
        const look = smoothNoise(this.stageTime * 0.9, 7);
        const base = branchPointFromTip(STOP_FROM_TIP + 0.25);
        sim.gaze = [base[0] - 0.3 + 0.25 * look, base[1] + 0.25 + 0.15 * smoothNoise(this.stageTime * 0.7, 9)];
        if (this.stageTime >= SCENE_TIMING.pauseAtBase) this.#setStage('exit');
        break;
      }
      case 'exit': {
        const u = this.stageTime / SCENE_TIMING.exit;
        this.fade = smoothstep(0.35, 1, u);
        if (u >= 1) {
          this.reset();
          return;
        }
        break;
      }
    }

    sim.step(dt);
    this.flickFade = this.stage === 'jump' ? 1 : Math.max(0, this.flickFade - dt / 0.5);
    const targets = this.#tailTargets();
    this.tail.step(dt, sim.pose.tailBase, targets);
    this.#freeFallTail(dt);
    this.#guideTail(dt, targets);
  }

  /**
   * Vom Abdruck bis kurz nach der Flugmitte hält das Tier den Schwanz aktiv in Form: Die
   * Kette wird zusätzlich zu ihrer Sollform gezogen. Ohne diese Führung federt sie nach
   * dem Abdruck zurück und schlägt über den Rücken, was das Video nicht zeigt; Nachlauf
   * und Schwung der Physik bleiben erhalten.
   */
  #guideTail(dt, targets) {
    const jump = this.videoJump;
    if (this.stage !== 'jump' || !jump || jump.phase === 'landing') return;
    const ramp = jump.phase === 'crouch' ? smoothstep(0, jump.phaseEnds.crouch, jump.time) : 1;
    const amount = ramp * (1 - smoothstep(0.55, 0.85, jump.flightProgress));
    if (amount <= 0) return;
    const pull = 1 - Math.exp(-TAIL_GUIDANCE * amount * dt);
    const { position, caudal, dorsal } = this.simulation.pose.tailBase;
    const nodes = this.tail.nodes;
    const segment = SEGMENT_LENGTH_M.tail / TAIL_SEGMENT_COUNT;
    let wanted = position;
    let angle = 0;
    for (let i = 1; i < nodes.length; i++) {
      angle += targets[i - 1];
      const direction = [
        caudal[0] * Math.cos(angle) + dorsal[0] * Math.sin(angle),
        caudal[1] * Math.cos(angle) + dorsal[1] * Math.sin(angle),
        caudal[2] * Math.cos(angle) + dorsal[2] * Math.sin(angle),
      ];
      wanted = [wanted[0] + direction[0] * segment, wanted[1] + direction[1] * segment, wanted[2] + direction[2] * segment];
      const node = nodes[i];
      nodes[i] = [node[0] + (wanted[0] - node[0]) * pull, node[1] + (wanted[1] - node[1]) * pull, node[2] + (wanted[2] - node[2]) * pull];
    }
  }

  /**
   * Die Schwanzphysik der Studie rechnet nur mit einem Zehntel der Schwerkraft: Den Rest
   * tragen die Haltemuskeln. Im freien Flug fällt der Körper aber mit voller Schwerkraft;
   * ohne Ausgleich erführe der Schwanz relativ zu ihm eine Kraft von 0,9 g nach oben und
   * rollte sich Gelenk für Gelenk über den Rücken. Hier fällt er mit dem Körper.
   */
  #freeFallTail(dt) {
    if (this.stage !== 'jump' || !this.videoJump?.airborne) return;
    const extra = GRAVITY * (1 - TAIL_PHYSICS.gravityShare) * dt;
    const velocities = this.tail.velocities;
    for (let i = 1; i < velocities.length; i++) velocities[i] = [velocities[i][0], velocities[i][1] - extra, velocities[i][2]];
  }


  /** Sollwinkel des Schwanzes: übliche Führung der Studie, im Videosprung dessen Haltungen. */
  #tailTargets() {
    const sim = this.simulation;
    const locomotion = sim.locomotion;
    const speed = Math.abs(locomotion.speed);
    const jumping = sim.maneuver?.kind === 'jump';
    const relative = tailJointTargets(sim.tailWeights, {
      phase: locomotion.phase,
      runAmount: jumping ? 0 : smoothstep(0.5, 1.3, speed) * (1 - locomotion.surface.trunk),
      pump: sim.maneuver?.tailPump ?? 0,
      idleAmount: 1 - smoothstep(0.04, 0.3, speed),
      time: sim.time,
    });
    const video = this.videoJump;
    const profile = video && (this.stage === 'jump' || this.flickFade > 0) ? tailProfile(video, this.#trailAngle()) : null;
    if (!profile) return relative;
    const weight = profile.weight * (this.stage === 'jump' ? 1 : this.flickFade);
    if (weight <= 0) return relative;
    // In absolute Winkel umrechnen, mischen, zurück in Gelenkwinkel.
    const out = new Array(TAIL_SEGMENT_COUNT);
    let absolute = 0;
    let previous = 0;
    for (let i = 0; i < TAIL_SEGMENT_COUNT; i++) {
      absolute += relative[i];
      const q = (i + 1) / TAIL_SEGMENT_COUNT;
      const wanted = (profile.angle(q) * Math.PI) / 180 * Math.min(1, (i + 1) / 4);
      const mixed = mix(absolute, wanted, weight);
      out[i] = mixed - previous;
      previous = mixed;
    }
    return out;
  }

  /** Richtung entgegen der Flugbahn im System des Schwanzansatzes [Grad], positiv zum Rücken. */
  #trailAngle() {
    const jump = this.videoJump;
    if (!jump) return 0;
    const v = jump.phase === 'flight' ? jump.velocity : jump.base.flight.velocity;
    const speed = Math.hypot(v[0], v[1]);
    if (speed < 1e-6) return 0;
    const trail = [-v[0] / speed, -v[1] / speed, 0];
    const { caudal, dorsal } = this.simulation.pose.tailBase;
    const angle = Math.atan2(dot(trail, dorsal), dot(trail, caudal));
    return clamp((angle * 180) / Math.PI, -45, 35);
  }

  /** Kurzbeschreibung für Anzeige und Prüfung. */
  get activity() {
    if (this.stage === 'jump') return `Sprung: ${this.jump.phase}`;
    return this.stage;
  }
}
