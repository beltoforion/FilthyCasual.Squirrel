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
  /** Abstand der Rumpfmitten beim Fangen, auch wenn sie einander entgegenlaufen. */
  tagDistance: 0.18,
  /** Platz für zwei nebeneinander wartende Tiere entlang derselben Bahn. */
  followSpacing: 0.33,
  /** Nach dem Wechsel lässt der neue Jäger dem anderen Zeit zum Wenden. */
  headStart: 0.46,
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
  /** Am Zufluchtsort kann auch das langsamere Tier aufholen. */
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
    this.order = null;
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

  #bodyCenter(index) {
    const { pelvis, thorax } = this.squirrels[index].simulation.pose;
    return [0, 1].map(i => (pelvis.origin[i] + thorax.origin[i]) / 2);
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
        this.order = null;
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
    // Beide beobachten denselben Zeiger. Die Zielorte liegen auf der Bahn
    // auseinander, auch an der Bildschirmwand oder um eine Fensterecke.
    const first = this.squirrels[0].simulation;
    // Nach dem letzten Treffen bleiben sie zum Verschnaufen in der Nähe,
    // statt gemeinsam zum alten Zeiger zurückzuspringen.
    const resting = this.phase === 'pause' && this.restSpot && first.terrain.track(this.restSpot.trackId);
    const hold = resting ? this.restSpot : pointer && first.terrain.resolveHold(pointer, first.locomotion.trackId);
    const track = hold && first.terrain.track(hold.trackId);
    if (track && this.order?.trackId !== track.id) {
      const positions = this.squirrels.map(({ simulation }) => track.closestS(simulation.pose.pelvis.origin).s);
      this.order = { trackId: track.id, leading: positions[0] > positions[1] ? 0 : 1 };
    }
    for (const [index, { simulation, forager }] of this.squirrels.entries()) {
      if (forager) forager.update(dt, pointer);
      if (!track || (forager && forager.mode !== 'follow' && forager.mode !== 'idle')) continue;
      const [min, max] = track.limits.front;
      const spacing = Math.min(CHASE.followSpacing, max - min);
      const low = Math.max(min, Math.min(max - spacing, hold.s - spacing / 2));
      const s = index === this.order.leading ? low + spacing : low;
      simulation.gaze = pointer;
      simulation.setPointer(track.surfaceAt(s).point);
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
    if (this.sinceSwap < C.headStart) hunter.setPointer(hunterAt);
    else hunter.setPointer(preyAt);
    prey.gaze = hunterAt;
    this.#flee(dt, prey, preyAt, hunterAt);

    if (this.sinceSwap >= C.swapPause && distance(this.#bodyCenter(0), this.#bodyCenter(1)) < C.tagDistance) {
      this.it = 1 - this.it;
      this.sinceSwap = 0;
      this.tags++;
      // Der neue Flüchtende sucht sich sofort ein eigenes Ziel.
      this.#newFlight();
    }
    if (this.tags >= C.tagsPerRound || this.roundTime > C.giveUpAfter) {
      const [low, high] = C.roundPause;
      this.pauseLeft = low + (high - low) * this.random();
      this.order = null;
      this.restSpot = hunter.terrain.resolveHold(hunterAt, hunter.locomotion.trackId);
      this.phase = 'pause';
    }
  }

  /** Der Flüchtende läuft zum nächsten Zufluchtsort und verschnauft dort. */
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
