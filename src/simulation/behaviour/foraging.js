// Eigenleben auf dem Schreibtisch: Solange der Mauszeiger bewegt wird, will das Tier zu
// ihm. Ruht er, beschäftigt es sich selbst – es holt eine herabgefallene Nuss, trägt sie
// an einen ruhigen Platz, setzt sich und frisst sie. Jede Bewegung des Zeigers unterbricht
// das; die Nuss bleibt dann im Maul.
//
// Dieses Modul entscheidet nur, was das Tier will. Wie es dorthin kommt (Weg, Sprünge,
// Klettern, Aufnehmen, Hinsetzen), ist Sache der Simulation.

/** Einstellgrößen des Eigenlebens. Zeiten in s, Längen in m. */
export const FORAGING = Object.freeze({
  /** Ruht der Zeiger so lange, beginnt das Tier mit eigenen Dingen. */
  restAfter: 2.5,
  /** Verschiebung des Zeigers, ab der er als bewegt gilt. */
  pointerSlack: 0.012,
  /** Wartezeit bis zur ersten Nuss und (kleinste, größte) Pause zwischen zwei Nüssen. */
  firstNutAfter: 3,
  nutPause: Object.freeze([14, 40]),
  /** Höhe über der höchsten kletterbaren Stelle, aus der eine Nuss fällt. */
  dropHeight: 0.25,
  /** Abstand von den Bildschirmrändern, in dem keine Nuss fällt. */
  dropMargin: 0.3,
  /** Größte Seitwärtsgeschwindigkeit einer fallenden Nuss [m/s]. */
  dropDrift: 0.25,
  /**
   * Abstand des Fressplatzes (Nase) von den Enden seiner Fläche: Rumpf und Hinterpfoten
   * liegen bis zu 0,17 m hinter der Nase und sollen nicht über der Kante hängen.
   */
  perchInset: 0.27,
  /** Ist die Nuss so lange nicht zu holen, gibt das Tier sie auf. */
  giveUpAfter: 25,
});

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class Forager {
  /**
   * @param {SquirrelSimulation} simulation
   * @param {object} [options]  random: Zufallsquelle 0…1 (für wiederholbare Prüfungen)
   */
  constructor(simulation, { random = Math.random } = {}) {
    this.simulation = simulation;
    this.random = random;
    /** 'follow' folgt dem Zeiger, 'idle' wartet, 'fetch' holt, 'carry' trägt, 'eat' frisst. */
    this.mode = 'follow';
    this.reset();
  }

  /** Von vorn beginnen: keine Nuss, der Zeiger gilt als gerade bewegt. */
  reset() {
    this.still = 0;
    this.lastPointer = null;
    // Nach einer Jagdrunde startet das zweite Tier seine Suche zeitversetzt.
    this.nextNutIn = FORAGING.firstNutAfter + 1.65 * this.simulation.individual;
    this.perch = null;
    this.waited = 0;
    this.simulation.nut.vanish();
  }

  /**
   * @param {number} dt
   * @param {number[]|null} pointer  Mauszeiger im Maß des Geländes [m]
   */
  update(dt, pointer) {
    const F = FORAGING;
    if (pointer) {
      if (!this.lastPointer || distance(pointer, this.lastPointer) > F.pointerSlack) {
        this.lastPointer = pointer.slice();
        this.still = 0;
      } else {
        this.still += dt;
      }
    }
    // Der Blick gehört dem Zeiger, auch wenn das Tier gerade woanders hinläuft.
    this.simulation.gaze = pointer ?? undefined;
    if (this.still < F.restAfter) this.#follow(pointer);
    else this.#forage(dt);
  }

  #follow(pointer) {
    const simulation = this.simulation;
    this.mode = 'follow';
    this.perch = null;
    this.waited = 0;
    simulation.cancelNut();
    simulation.stopEating();
    if (pointer) simulation.setPointer(pointer);
  }

  #forage(dt) {
    const F = FORAGING;
    const simulation = this.simulation;
    const nut = simulation.nut;
    if (simulation.maneuver?.kind === 'eat') {
      this.mode = 'eat';
      return;
    }
    if (nut.held) {
      // Mit der Nuss an einen ruhigen Platz und dort fressen.
      this.mode = 'carry';
      if (!this.perch || !simulation.terrain.track(this.perch.trackId)) this.perch = this.#choosePerch();
      simulation.setPointer(this.perch.point);
      if (this.#settledOnPerch() && simulation.canSit) simulation.startEating();
      return;
    }
    this.perch = null;
    if (nut.available) {
      const reachable = simulation.terrain.reachableFrom(simulation.locomotion.trackId).has(nut.rest.trackId);
      this.mode = 'fetch';
      this.waited += dt;
      if (reachable) simulation.requestNut();
      if (this.waited > F.giveUpAfter) {
        // Die Nuss liegt, wo das Tier nicht hinkommt: aufgeben, später fällt eine neue.
        simulation.cancelNut();
        nut.vanish();
        this.waited = 0;
      }
      return;
    }
    this.waited = 0;
    this.mode = 'idle';
    if (nut.state === 'falling') return;
    this.nextNutIn -= dt;
    if (this.nextNutIn <= 0) {
      this.#dropNut();
      const [low, high] = F.nutPause;
      this.nextNutIn = low + (high - low) * this.random();
    }
  }

  /**
   * Steht das Tier ganz auf der Fläche des Fressplatzes, weit genug von ihren Enden? Ein
   * genauer Punkt wird nicht verlangt: Läuft es beim Aufnehmen der Nuss ein Stück über den
   * Platz hinaus, läge er sonst zu dicht hinter ihm zum Wenden, und es bliebe stehen.
   */
  #settledOnPerch() {
    const simulation = this.simulation;
    if (simulation.locomotion.trackId !== this.perch.trackId) return false;
    const margin = 0.06;
    const xs = [simulation.pose.pelvis.origin[0], simulation.pose.head.noseTip[0], simulation.tail.nodes[0][0]];
    const y = this.perch.point[1];
    return Object.values(simulation.terrain.tracks).some((track) =>
      track.id === this.perch.trackId &&
      track.segments.some((segment) => {
        if (segment.kind !== 'level' || Math.abs(segment.a[1] - y) > 1e-6) return false;
        const low = Math.min(segment.a[0], segment.b[0]) + margin;
        const high = Math.max(segment.a[0], segment.b[0]) - margin;
        return xs.every((x) => x > low && x < high);
      }),
    );
  }

  /** Waagrechte Abschnitte aller Bahnen, die das Tier von seinem Standort aus erreicht. */
  #reachableLevels() {
    const simulation = this.simulation;
    const reachable = simulation.terrain.reachableFrom(simulation.locomotion.trackId);
    const levels = [];
    for (const track of Object.values(simulation.terrain.tracks)) {
      if (!reachable.has(track.id)) continue;
      for (const segment of track.segments) {
        if (segment.kind === 'level') levels.push({ track, segment, low: Math.min(segment.a[0], segment.b[0]), high: Math.max(segment.a[0], segment.b[0]), y: segment.a[1] });
      }
    }
    return levels;
  }

  /**
   * Fressplatz: die nächstgelegene Fensterkante mit genug Platz, sonst der Boden an Ort
   * und Stelle. Erhöht sitzt das Tier lieber als am Boden.
   */
  #choosePerch() {
    const inset = FORAGING.perchInset;
    const here = this.simulation.pose.pelvis.origin;
    let best = null;
    for (const level of this.#reachableLevels()) {
      if (level.high - level.low < 2 * inset + 0.05) continue;
      const x = Math.min(Math.max(here[0], level.low + inset), level.high - inset);
      const point = [x, level.y];
      // Der Boden zählt wie ein weit entfernter Platz: Er wird nur gewählt, wenn keine Kante in der Nähe ist.
      const cost = distance(here, point) + (level.track.id === 'ground' ? 1.5 : 0);
      if (!best || cost < best.cost) best = { trackId: level.track.id, point, cost };
    }
    return best ?? { trackId: this.simulation.locomotion.trackId, point: [here[0], here[1]], cost: 0 };
  }

  /** Eine Nuss von oben fallen lassen, möglichst dorthin, wo das Tier sie holen kann. */
  #dropNut() {
    const F = FORAGING;
    const simulation = this.simulation;
    const levels = this.#reachableLevels();
    const ground = simulation.terrain.track('ground');
    const floor = ground.segments.find((segment) => segment.kind === 'level');
    const left = Math.min(floor.a[0], floor.b[0]) + F.dropMargin;
    const right = Math.max(floor.a[0], floor.b[0]) - F.dropMargin;
    const top = Math.max(...ground.segments.flatMap((segment) => [segment.a[1], segment.b[1]])) + F.dropHeight;
    let x = (left + right) / 2;
    for (let attempt = 0; attempt < 12; attempt++) {
      x = left + (right - left) * this.random();
      // Die höchste Fläche unter dieser Stelle muss erreichbar sein.
      let highest = null;
      for (const track of Object.values(simulation.terrain.tracks)) {
        for (const segment of track.segments) {
          if (segment.kind !== 'level') continue;
          const low = Math.min(segment.a[0], segment.b[0]);
          const high = Math.max(segment.a[0], segment.b[0]);
          if (x > low + 0.05 && x < high - 0.05 && (!highest || segment.a[1] > highest.y)) highest = { segment, y: segment.a[1] };
        }
      }
      if (highest && levels.some((level) => level.segment === highest.segment)) break;
    }
    simulation.dropNut([x, top], [(this.random() * 2 - 1) * F.dropDrift, 0]);
  }
}
