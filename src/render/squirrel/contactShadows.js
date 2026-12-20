// Kleine Kontaktschatten auf dem transparenten Desktop. Die Längsachse liegt
// zwischen Ballen und Zehenspitze, auch bei gedrehten Hinterfüßen an der Wand.
import { addScaled, lerp } from '../../core/vec3.js';
import { PAD_HEIGHT_M } from '../../simulation/skeleton/skeletonDefinition.js';
import { createProgram } from '../gl.js';

const vertex = `#version 300 es
uniform mat4 uProjection;
uniform vec3 uCentre;
uniform vec3 uAxis;
uniform vec3 uNormal;
out vec2 vOffset;

void main() {
  vOffset = 2.0 * vec2(gl_VertexID & 1, gl_VertexID >> 1) - 1.0;
  vec3 point = uCentre + vOffset.x * uAxis + vOffset.y * 0.0048 * uNormal;
  gl_Position = uProjection * vec4(point, 1.0);
}`;

const fragment = `#version 300 es
precision highp float;
in vec2 vOffset;
out vec4 outColor;

void main() {
  float falloff = max(0.0, 1.0 - dot(vOffset, vOffset));
  outColor = vec4(0.0, 0.0, 0.0, 0.36 * falloff * falloff);
}`;

export class ContactShadows {
  constructor(gl) {
    this.gl = gl;
    this.shader = createProgram(gl, vertex, fragment, 'Pfoten');
  }

  render(camera, limbs, sitting = 0) {
    const { gl, shader: { program, uniforms } } = this;
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.uProjection, false, camera.matrix);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    for (const leg of Object.values(limbs)) {
      if (!leg.planted) continue;
      // Im Sitzen reicht der Kontakt bis zur Ferse.
      const pad = leg.ankle && sitting ? lerp(leg.ball, leg.ankle, sitting) : leg.ball ?? leg.wrist;
      const height = leg.ball ? PAD_HEIGHT_M.hind : PAD_HEIGHT_M.fore;
      const surface = addScaled(pad, leg.normal, -height);
      const tip = leg.toeTip ?? leg.fingerTip;
      gl.uniform3fv(uniforms.uCentre, lerp(surface, tip, 0.44));
      gl.uniform3fv(uniforms.uNormal, leg.normal);
      const radius = 0.011 + 0.5 * Math.hypot(...tip.map((value, i) => value - pad[i]));
      gl.uniform3fv(uniforms.uAxis, leg.toeDirection.map(v => radius * v));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
  }
}
