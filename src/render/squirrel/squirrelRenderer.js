// Zeichnet Eichhörnchen und Nuss: Hautnetz und Fellsträhnen folgen den Skelettrahmen.

import { DESKTOP_HEAD_M, HEAD_LANDMARK_M } from '../../simulation/skeleton/skeletonDefinition.js';
import { createMatrixTexture, createProgram, createVertexArray, updateMatrixTexture } from '../gl.js';
import { FRAME, createBodyLofts } from './bodyShape.js';
import { createCoat, createSkinColors } from './coat.js';
import { buildSquirrelGeometry } from './geometryBuilder.js';
import { writeSkeletonFrames } from './skeletonFrames.js';

/** Zeitkonstante, mit der die Haarspitzen der Körperbewegung nachlaufen [s]. */
const FUR_LAG_TIME = 0.045;
/** Mindestbreite einer Strähne auf dem Bildschirm [Gerätepixel]. */
const MIN_STRAND_WIDTH_PX = 1.25;
/** Stützstellen je Strähne (Bandstreifen mit so vielen Querschnitten). */
const STRAND_SECTIONS = 4;
/** Verschiebt sich das Skelett in einem Bild weiter als dies, wird der Nachlauf verworfen [m]. */
const TELEPORT_DISTANCE = 0.25;

export class SquirrelRenderer {
  constructor(gl, assets) {
    this.gl = gl;
    this.skinProgram = createProgram(gl, assets.shaders['skin.vert'], assets.shaders['skin.frag'], 'skin');
    this.furProgram = createProgram(gl, assets.shaders['fur.vert'], assets.shaders['fur.frag'], 'fur');

    const geometry = assets.model ?? buildSquirrelGeometry(
      createBodyLofts(),
      assets.fur,
      createCoat(assets.palette.coat),
      createSkinColors(assets.palette),
    );
    this.eyeCenter = (assets.model ? DESKTOP_HEAD_M : HEAD_LANDMARK_M).eye.dorsal;
    this.indexCount = geometry.mesh.indices.length;
    this.skin = createVertexArray(
      gl,
      [
        { location: 0, size: 3, data: geometry.mesh.positions },
        { location: 1, size: 3, data: geometry.mesh.normals },
        { location: 2, size: 3, data: geometry.mesh.colors },
        { location: 3, size: 2, data: geometry.mesh.frames },
      ],
      geometry.mesh.indices,
    );

    // Ein Bandstreifen je Strähne; alle Strähnen teilen sich diese Eckpunkte.
    const corners = [];
    for (let i = 0; i < STRAND_SECTIONS; i++) {
      const along = i / (STRAND_SECTIONS - 1);
      corners.push(along, -1, along, 1);
    }
    const s = geometry.strands;
    this.strandCount = s.count;
    this.fur = createVertexArray(gl, [
      { location: 0, size: 2, data: new Float32Array(corners) },
      { location: 1, size: 3, data: s.frames, perInstance: true },
      { location: 2, size: 3, data: s.rootA, perInstance: true },
      { location: 3, size: 3, data: s.rootB, perInstance: true },
      { location: 4, size: 3, data: s.direction, perInstance: true },
      { location: 5, size: 3, data: s.normal, perInstance: true },
      { location: 6, size: 3, data: s.colorRoot, perInstance: true },
      { location: 7, size: 3, data: s.colorTip, perInstance: true },
      { location: 8, size: 4, data: s.params, perInstance: true },
    ]);

    this.frames = new Float32Array(FRAME.count * 16);
    this.laggedFrames = new Float32Array(FRAME.count * 16);
    this.frameTexture = createMatrixTexture(gl, FRAME.count);
    this.lagTexture = createMatrixTexture(gl, FRAME.count);
    this.lagValid = false;
  }

  /** Nachlauf des Fells verwerfen (nach einem Rücksprung). */
  reset() {
    this.lagValid = false;
  }

  #updateFrames(state, dt) {
    writeSkeletonFrames(state.pose, state.tailFrames, state.nut, this.frames);
    const frames = this.frames;
    const lagged = this.laggedFrames;
    // Sprung des Beckens erkennen (Rücksprung zur Startposition).
    const pelvis = FRAME.spine(0) * 16 + 12;
    const jump = Math.hypot(frames[pelvis] - lagged[pelvis], frames[pelvis + 1] - lagged[pelvis + 1]);
    if (!this.lagValid || jump > TELEPORT_DISTANCE) {
      lagged.set(frames);
      this.lagValid = true;
    } else if (dt > 0) {
      const follow = 1 - Math.exp(-dt / FUR_LAG_TIME);
      for (let i = 0; i < frames.length; i++) lagged[i] += (frames[i] - lagged[i]) * follow;
    }
    const gl = this.gl;
    updateMatrixTexture(gl, this.frameTexture, FRAME.count, frames);
    updateMatrixTexture(gl, this.lagTexture, FRAME.count, lagged);
  }

  #setLight(uniforms, light) {
    const gl = this.gl;
    gl.uniform3fv(uniforms.uLightDirection, light.direction);
    gl.uniform3fv(uniforms.uLightColor, light.color);
    gl.uniform3fv(uniforms.uSkyColor, light.sky);
    gl.uniform3fv(uniforms.uBounceColor, light.bounce);
  }

  /**
   * @param {Camera} camera
   * @param {object} state    pose, tailFrames, nut
   * @param {number} dt       simulierte Zeit seit dem letzten Bild [s]
   * @param {object} options  ghost (0…1 Aufhellung), pixelRatio, light,
   *                          over: auf durchsichtigem Grund zeichnen
   */
  render(camera, state, dt, { ghost, pixelRatio, light, over = false }) {
    const gl = this.gl;
    this.#updateFrames(state, dt);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.frameTexture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lagTexture);

    // Haut
    let { program, uniforms } = this.skinProgram;
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.uProjection, false, camera.matrix);
    gl.uniform1f(uniforms.uEyeCenter, this.eyeCenter);
    gl.uniform1f(uniforms.uEyeOpen, state.pose.head.eyeOpen ?? 1);
    gl.uniform1i(uniforms.uFrames, 0);
    gl.uniform1f(uniforms.uGhost, ghost);
    this.#setLight(uniforms, light);
    gl.bindVertexArray(this.skin.vao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);

    // Fell
    ({ program, uniforms } = this.furProgram);
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.uProjection, false, camera.matrix);
    gl.uniform1i(uniforms.uFrames, 0);
    gl.uniform1i(uniforms.uFramesLag, 1);
    gl.uniform2f(uniforms.uViewport, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform1f(uniforms.uPixelsPerMeter, camera.pixelsPerMeter * pixelRatio);
    gl.uniform1f(uniforms.uMinWidthPx, MIN_STRAND_WIDTH_PX);
    gl.uniform1f(uniforms.uGhost, ghost);
    gl.uniform1f(uniforms.uOver, over ? 1 : 0);
    gl.uniform1f(uniforms.uSitting, over ? state.pose.sitting ?? 0 : 0);
    this.#setLight(uniforms, light);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    // Auf durchsichtigem Grund muss auch der Deckungsgrad des Bildes stimmen: Die Strähne
    // wird vormultipliziert über das gelegt, was schon da ist (siehe fur.frag).
    if (over) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.bindVertexArray(this.fur.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, STRAND_SECTIONS * 2, this.strandCount);
    if (over) gl.disable(gl.BLEND);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.bindVertexArray(null);
  }
}
