// Zeichnet den berechneten Zustand: erst den Raum, dann das Tier und die Nuss.
// Der Renderer liest nur Pose, Schwanzkette und Nuss – er rechnet keine Bewegung.
//
// Für die Schreibtischfassung zeichnet er das Tier ohne Raum auf durchsichtigen Grund.

import { addScaled } from '../core/vec3.js';
import { HAZELNUT } from '../world/testRoom.js';
import { createContext } from './gl.js';
import { RoomRenderer, createLight } from './roomRenderer.js';
import { ContactShadows } from './squirrel/contactShadows.js';
import { SquirrelRenderer } from './squirrel/squirrelRenderer.js';

/**
 * Kugeln, die den Körper für Schatten und Kontaktschatten annähern.
 * Radien in Metern: Rumpf mit Fell ≈ 28 mm, Schwanzbusch ≈ 22 mm, Gelenke 6–12 mm.
 */
function shadowSpheres(pose, tailFrames, nut) {
  const spheres = [];
  for (const frame of pose.spine) {
    const centre = addScaled(frame.origin, frame.dorsal, -0.019);
    spheres.push([centre[0], centre[1], centre[2], 0.027]);
  }
  const head = addScaled(pose.head.origin, pose.head.forward, 0.022);
  spheres.push([head[0], head[1], head[2], 0.019]);
  for (let i = 1; i < tailFrames.length; i++) {
    const p = tailFrames[i].position;
    spheres.push([p[0], p[1], p[2], 0.022]);
  }
  for (const limb of Object.values(pose.limbs)) {
    if (limb.knee) {
      spheres.push([...limb.knee, 0.012], [...limb.ankle, 0.007], [...limb.ball, 0.006]);
    } else {
      spheres.push([...limb.elbow, 0.008], [...limb.wrist, 0.005]);
    }
  }
  spheres.push([...nut.position, HAZELNUT.diameter / 2]);
  return spheres;
}

export class SceneRenderer {
  /** @param {object} [options]  transparent: nur das Tier, auf durchsichtigem Grund */
  constructor(canvas, camera, assets, { transparent = false } = {}) {
    this.canvas = canvas;
    this.camera = camera;
    this.transparent = transparent;
    const gl = (this.gl = createContext(canvas, { transparent }));
    this.room = transparent ? null : new RoomRenderer(gl, assets);
    this.shadows = transparent ? new ContactShadows(gl) : null;
    this.light = this.room ? this.room.light : createLight(assets.palette);
    this.squirrel = new SquirrelRenderer(gl, assets);
    this.ghost = 0;
  }

  resize(widthPx, heightPx, pixelRatio) {
    this.canvas.width = Math.round(widthPx * pixelRatio);
    this.canvas.height = Math.round(heightPx * pixelRatio);
    this.pixelRatio = pixelRatio;
  }

  /** Fell und Bewegungsnachlauf auf den aktuellen Zustand setzen (nach Rücksprung). */
  reset() {
    this.squirrel.reset();
  }

  /**
   * @param {object} state  pose, tailFrames, nut aus der Simulation
   * @param {number} dt     seit dem letzten Bild simulierte Zeit [s]
   * @param {boolean} showSkeleton  Fell aufhellen, damit das Skelett lesbar wird
   */
  render(state, dt, showSkeleton) {
    const gl = this.gl;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    if (this.transparent) gl.clearColor(0, 0, 0, 0);
    else gl.clearColor(0.72, 0.72, 0.71, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.room?.render(this.camera, shadowSpheres(state.pose, state.tailFrames, state.nut));
    this.shadows?.render(this.camera, state.pose.limbs, state.pose.sitting);
    // Sanft zwischen Fell- und Skelettansicht wechseln.
    const target = showSkeleton ? 1 : 0;
    this.ghost += (target - this.ghost) * Math.min(1, 0.2);
    this.squirrel.render(this.camera, state, dt, {
      ghost: this.ghost,
      pixelRatio: this.pixelRatio,
      light: this.light,
      over: this.transparent,
    });
  }
}
