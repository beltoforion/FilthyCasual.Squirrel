// Zeichenebene über der WebGL-Bühne: Zielmarke des Zeigers und – auf Wunsch – das
// Skelett mit seinen Pfotenkontakten. Gezeichnet wird mit Canvas 2D in Bildschirmpixeln.

const BONE_COLOR = 'rgba(250, 247, 238, 0.95)';
const BONE_FAR_COLOR = 'rgba(250, 247, 238, 0.5)';
const BONE_EDGE = 'rgba(30, 28, 26, 0.55)';
const MARK_COLOR = 'rgba(34, 34, 32, 0.62)';

export class StudyOverlay {
  constructor(canvas, camera) {
    this.canvas = canvas;
    this.camera = camera;
    this.context = canvas.getContext('2d');
    this.pixelRatio = 1;
  }

  resize(widthPx, heightPx, pixelRatio) {
    this.pixelRatio = pixelRatio;
    this.canvas.width = Math.round(widthPx * pixelRatio);
    this.canvas.height = Math.round(heightPx * pixelRatio);
  }

  /**
   * @param {object} scene  pose, tail (Knoten), hold, nut, showSkeleton
   */
  draw({ pose, tailNodes, hold, showSkeleton }) {
    const ctx = this.context;
    ctx.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    ctx.clearRect(0, 0, this.camera.widthPx, this.camera.heightPx);
    if (hold) this.#drawHold(hold.point);
    if (showSkeleton && pose) this.#drawSkeleton(pose, tailNodes);
  }

  /** Kleine Marke am gewählten Halt: zeigt, wohin das Tier tatsächlich läuft. */
  #drawHold(point) {
    const ctx = this.context;
    const [x, y] = this.camera.worldToScreen([point[0], point[1], 0]);
    ctx.strokeStyle = MARK_COLOR;
    ctx.fillStyle = MARK_COLOR;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(x, y, 6.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }

  #path(points) {
    const ctx = this.context;
    ctx.beginPath();
    points.forEach((point, i) => {
      const [x, y] = this.camera.worldToScreen(point);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
  }

  #bone(points, width, color = BONE_COLOR) {
    const ctx = this.context;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    this.#path(points);
    ctx.strokeStyle = BONE_EDGE;
    ctx.lineWidth = width + 1.6;
    ctx.stroke();
    this.#path(points);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  #joint(point, radius, color = BONE_COLOR) {
    const ctx = this.context;
    const [x, y] = this.camera.worldToScreen(point);
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = BONE_EDGE;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  #drawSkeleton(pose, tailNodes) {
    const scale = Math.max(0.75, this.camera.pixelsPerMeter / 620);
    const limbs = Object.values(pose.limbs);
    // Abgewandte Gliedmaßen zuerst und blasser, damit die Tiefe lesbar bleibt.
    const depthOf = (limb) => (limb.hip ?? limb.pivot)[2];
    limbs.sort((a, b) => depthOf(b) - depthOf(a));
    const drawLimb = (limb, color) => {
      const chain = limb.hip
        ? [limb.hip, limb.knee, limb.ankle, limb.ball, limb.toeTip]
        : [limb.pivot, limb.shoulder, limb.elbow, limb.wrist, limb.fingerTip];
      this.#bone(chain, 2.4 * scale, color);
      for (const point of chain.slice(0, -1)) this.#joint(point, 1.9 * scale, color);
    };
    const far = limbs.filter((limb) => depthOf(limb) > 0);
    const near = limbs.filter((limb) => depthOf(limb) <= 0);
    far.forEach((limb) => drawLimb(limb, BONE_FAR_COLOR));

    // Schwanzwirbel, Becken, Wirbelsäule, Hals und Schädel.
    if (tailNodes) {
      this.#bone(tailNodes, 1.8 * scale);
      for (const node of tailNodes) this.#joint(node, 1.3 * scale);
    }
    const spine = pose.spine.map((frame) => frame.origin);
    this.#bone([pose.tailBase.position, ...spine, pose.head.neckBase, pose.head.origin], 3 * scale);
    for (const node of spine) this.#joint(node, 2.1 * scale);
    this.#bone([pose.head.origin, pose.head.noseTip], 5.5 * scale);
    // Unterkiefer: um das Kiefergelenk geöffnet.
    const hinge = pose.head.jawHinge;
    const open = pose.head.jawOpen;
    const toIncisors = [0, 1, 2].map((k) => pose.head.incisors[k] - hinge[k]);
    const reach = Math.hypot(...toIncisors);
    const jawTip = [0, 1, 2].map(
      (k) =>
        hinge[k] +
        (toIncisors[k] / reach) * Math.cos(open) * reach -
        pose.head.dorsal[k] * Math.sin(open) * reach,
    );
    this.#bone([hinge, jawTip], 2.2 * scale);
    near.forEach((limb) => drawLimb(limb, BONE_COLOR));

    // Pfotenkontakte: gefüllt = trägt Last, offen = in der Luft.
    const ctx = this.context;
    for (const contact of pose.contacts) {
      const [x, y] = this.camera.worldToScreen(contact.point);
      ctx.beginPath();
      ctx.arc(x, y, 4.2 * scale, 0, Math.PI * 2);
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = 'rgba(20, 20, 20, 0.85)';
      if (contact.planted) {
        ctx.fillStyle = contact.toeSign < 0 ? 'rgba(214, 120, 40, 0.95)' : 'rgba(20, 20, 20, 0.85)';
        ctx.fill();
      }
      ctx.stroke();
    }
  }
}
