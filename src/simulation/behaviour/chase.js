// Zu zweit auf dem Schreibtisch: Solange der Mauszeiger bewegt wird, wollen beide Tiere zu
// ihm. Ruht er, jagen sie sich gegenseitig – eines ist Jäger, das andere flieht, und bei
// Berührung tauschen sie die Rollen. Nach ein paar Wechseln machen sie Pause und gehen
// wieder ihren eigenen Nüssen nach (behaviour/foraging.js).
//
// Dieses Modul entscheidet nur, wohin die beiden wollen. Den Weg dorthin – Sprünge,
// Klettern, Wenden – sucht jede Simulation für sich.

/** Einstellgrößen der Jagd. Zeiten in s, Längen in m. */
export const CHASE = Object.freeze({
  /** Ruht der Zeiger so lange, beginnt die Jagd. Wie beim Sammeln, damit beides gleich einsetzt. */
  restAfter: 2.5,
  /** Verschiebung des Zeigers, ab der er als bewegt gilt. */
  pointerSlack: 0.012,
  /** So nah gilt als Berührung: etwa eine Rumpflänge. */
  tagDistance: 0.14,
  /**
   * Nach einem Rollentausch so lange keine weitere Berührung. Ohne diese Sperre tauschen
   * die beiden im Stand jedes Bild aufs Neue, weil sie sich noch berühren.
   */
  swapPause: 1.2,
  /** So viele Rollentausche, dann ist die Runde vorbei. */
  tagsPerRound: 3,
  /** Pause zwischen zwei Jagden (kleinste, größte); darin sammelt jedes für sich. */
  roundPause: Object.freeze([12, 30]),
  /** So nah am Zufluchtsort gilt er als erreicht. */
  refugeReached: 0.22,
  /**
   * Am Zufluchtsort verschnauft der Flüchtende so lange und sieht sich um. Ohne diese
   * Pause liefen beide gleich schnell in dieselbe Richtung und der Abstand bliebe für
   * immer gleich – es gäbe nie eine Berührung.
   */
  breather: 0.9,
  /** Abstand des Zufluchtsorts von den Enden seiner Fläche, damit das Tier ganz darauf steht. */
  refugeInset: 0.25,
  /**
   * Wie stark der eigene Weg gegen den Abstand zum Jäger zählt. Ohne dieses Gewicht rennt
   * der Flüchtende immer in dieselbe ferne Ecke, statt in der Nähe auszuweichen.
   */
  homebodyWeight: 0.45,
  /** Kommt so lange keine Berührung zustande, endet die Runde trotzdem. */
  giveUpAfter: 45,
});

const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

export class Chase {
  /**
   * @param {{simulation: SquirrelSimulation, forager: Forager|null}[]} squirrels  genau zwei
   * @param {object} [options]  random: Zufallsquelle 0…1 (für wiederholbare Prüfungen)
   */
  constructor(squirrels, { random = Math.random } = {}) {
    if (squirrels.length !== 2) throw new Error('Die Jagd braucht genau zwei Tiere.');
    this.squirrels = squirrels;
    this.random = random;
    /** 'follow' folgt dem Zeiger, 'chase' jagt, 'pause' überlässt beiden ihre Nüsse. */
    this.phase = 'follow';
    this.reset();
  }

  /** Von vorn beginnen: Tier 0 jagt, der Zeiger gilt als gerade bewegt. */
  reset() {
    this.still = 0;
    this.lastPointer = null;
    this.phase = 'follow';
    /** Welches Tier gerade jagt (0 oder 1). */
    this.it = 0;
    this.#newRound();
    this.pauseLeft = 0;
  }

  /** Eine frische Jagdrunde vorbereiten; wer jagt, bleibt vom letzten Mal stehen. */
  #newRound() {
    this.tags = 0;
    this.sinceSwap = CHASE.swapPause;
    this.roundTime = 0;
    this.#newFlight();
  }

  /** Der Flüchtende sucht sich ein neues Ziel (nach einem Rollentausch oder zu Rundenbeginn). */
  #newFlight() {
    /** Wohin der Flüchtende gerade unterwegs ist, oder null für „noch keines". */
    this.refuge = null;
    this.breather = 0;
  }

  /** Rolle eines Tiers für die Prüfausgabe: 'hunt', 'flee' oder was es sonst gerade tut. */
  modeOf(index) {
    if (this.phase !== 'chase') return this.squirrels[index].forager?.mode ?? this.phase;
    return index === this.it ? 'hunt' : 'flee';
  }

  /** Becken eines Tiers in der Ebene [m]. */
  #positionOf(index) {
    const origin = this.squirrels[index].simulation.pose.pelvis.origin;
    return [origin[0], origin[1]];
  }

  /**
   * @param {number} dt
   * @param {number[]|null} pointer  Mauszeiger im Maß des Geländes [m]
   */
  update(dt, pointer) {
    const C = CHASE;
    if (pointer) {
      if (!this.lastPointer || distance(pointer, this.lastPointer) > C.pointerSlack) {
        this.lastPointer = pointer.slice();
        this.still = 0;
      } else {
        this.still += dt;
      }
    }
    if (this.still < C.restAfter) {
      // Der Zeiger führt: beide kommen. Die nächste Ruhe beginnt wieder mit einer Jagd.
      if (this.phase !== 'follow') {
        this.phase = 'follow';
        this.#newRound();
        this.pauseLeft = 0;
      }
      this.#delegate(dt, pointer);
      return;
    }
    if (this.phase === 'follow') this.phase = 'chase';
    if (this.phase === 'pause') {
      this.pauseLeft -= dt;
      if (this.pauseLeft > 0) {
        this.#delegate(dt, pointer);
        return;
      }
      this.phase = 'chase';
      this.#newRound();
    }
    this.#hunt(dt);
  }

  /** Beide Tiere ihrem eigenen Kopf überlassen: zum Zeiger laufen oder Nüsse suchen. */
  #delegate(dt, pointer) {
    for (const { simulation, forager } of this.squirrels) {
      if (forager) forager.update(dt, pointer);
      else if (pointer) simulation.setPointer(pointer);
    }
  }

  #hunt(dt) {
    const C = CHASE;
    this.roundTime += dt;
    this.sinceSwap += dt;
    const hunter = this.squirrels[this.it].simulation;
    const prey = this.squirrels[1 - this.it].simulation;
    const hunterAt = this.#positionOf(this.it);
    const preyAt = this.#positionOf(1 - this.it);

    // Was sie gerade vorhatten, lassen sie liegen; eine Nuss im Maul behalten sie.
    for (const { simulation } of this.squirrels) {
      simulation.cancelNut();
      simulation.stopEating();
    }

    hunter.gaze = preyAt;
    hunter.setPointer(preyAt);
    prey.gaze = hunterAt;
    this.#flee(dt, prey, preyAt, hunterAt);

    if (distance(hunterAt, preyAt) < C.tagDistance && this.sinceSwap >= C.swapPause) {
      this.it = 1 - this.it;
      this.sinceSwap = 0;
      this.tags++;
      // Der neue Flüchtende sucht sich sofort ein eigenes Ziel.
      this.#newFlight();
    }
    if (this.tags >= C.tagsPerRound || this.roundTime > C.giveUpAfter) {
      const [low, high] = C.roundPause;
      this.pauseLeft = low + (high - low) * this.random();
      this.phase = 'pause';
    }
  }

  /**
   * Der Flüchtende läuft nicht einfach vom Jäger weg – bei gleicher Geschwindigkeit bliebe
   * der Abstand dann ewig gleich. Er läuft stattdessen einen Zufluchtsort an, verschnauft
   * dort kurz und sucht sich den nächsten. In dieser Atempause holt der Jäger auf.
   */
  #flee(dt, prey, preyAt, hunterAt) {
    const C = CHASE;
    if (this.refuge && distance(preyAt, this.refuge) < C.refugeReached) {
      this.refuge = null;
      this.breather = C.breather;
    }
    if (this.breather > 0) {
      this.breather -= dt;
      prey.setPointer(preyAt);
      return;
    }
    // Steht der Jäger näher am Ziel als der Flüchtende selbst, taugt es nicht mehr.
    if (!this.refuge || distance(hunterAt, this.refuge) < distance(preyAt, this.refuge)) {
      this.refuge = this.#chooseRefuge(prey, preyAt, hunterAt);
    }
    prey.setPointer(this.refuge);
  }

  /**
   * Zufluchtsort: unter allen erreichbaren waagrechten Stellen die, die weit vom Jäger weg
   * liegt, ohne quer über den ganzen Schreibtisch zu führen. So weicht das Tier auch nach
   * oben auf die Fenster aus statt nur am Boden hin und her zu laufen.
   */
  #chooseRefuge(prey, preyAt, hunterAt) {
    const C = CHASE;
    const terrain = prey.terrain;
    const reachable = terrain.reachableFrom(prey.locomotion.trackId);
    let best = null;
    for (const track of Object.values(terrain.tracks)) {
      if (!reachable.has(track.id)) continue;
      for (const segment of track.segments) {
        if (segment.kind !== 'level') continue;
        const low = Math.min(segment.a[0], segment.b[0]) + C.refugeInset;
        const high = Math.max(segment.a[0], segment.b[0]) - C.refugeInset;
        if (high <= low) continue;
        for (const x of [low, (low + high) / 2, high]) {
          const point = [x, segment.a[1]];
          const score = distance(hunterAt, point) - C.homebodyWeight * distance(preyAt, point);
          if (!best || score > best.score) best = { point, score };
        }
      }
    }
    return best?.point ?? [preyAt[0], preyAt[1]];
  }
}
