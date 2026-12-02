// Dünne Hilfsschicht über WebGL2: Programme, Puffer und Vertex-Arrays.

/**
 * @param {object} [options]  transparent: Zeichenfläche mit durchsichtigem Hintergrund
 *                            (Farbwerte mit dem Deckungsgrad vormultipliziert)
 */
export function createContext(canvas, { transparent = false } = {}) {
  const gl = canvas.getContext('webgl2', {
    antialias: true,
    alpha: transparent,
    premultipliedAlpha: true,
    depth: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  if (!gl) throw new Error('WebGL2 wird von diesem Browser nicht unterstützt.');
  return gl;
}

function compile(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Shader "${label}" lässt sich nicht übersetzen:\n${log}`);
  }
  return shader;
}

/** Programm samt Tabelle seiner Uniform-Orte. */
export function createProgram(gl, vertexSource, fragmentSource, label, attributes = {}) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource, `${label}.vert`));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource, `${label}.frag`));
  for (const [name, location] of Object.entries(attributes)) gl.bindAttribLocation(program, location, name);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`Programm "${label}" lässt sich nicht binden:\n${gl.getProgramInfoLog(program)}`);
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i++) {
    const info = gl.getActiveUniform(program, i);
    const name = info.name.replace(/\[0\]$/, '');
    uniforms[name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
}

/**
 * Vertex-Array aus verschachtelten Attributen.
 * @param {Array<{location:number, size:number, data:Float32Array, perInstance?:boolean}>} attributes
 * @param {Uint16Array|Uint32Array} [indices]
 */
export function createVertexArray(gl, attributes, indices) {
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buffers = [];
  for (const attribute of attributes) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, attribute.data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(attribute.location);
    gl.vertexAttribPointer(attribute.location, attribute.size, gl.FLOAT, false, 0, 0);
    if (attribute.perInstance) gl.vertexAttribDivisor(attribute.location, 1);
    buffers.push(buffer);
  }
  if (indices) {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    buffers.push(buffer);
  }
  gl.bindVertexArray(null);
  return { vao, buffers };
}

/** Gleitkomma-Textur, in der jede Zeile eine 4×4-Matrix (vier RGBA-Texel) hält. */
export function createMatrixTexture(gl, rows) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, 4, rows, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

export function updateMatrixTexture(gl, texture, rows, data) {
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, rows, gl.RGBA, gl.FLOAT, data);
}

/** sRGB-Farbe (0…1) in linearen Lichtwert umrechnen. */
export const toLinear = (color) => color.map((channel) => Math.pow(channel, 2.2));
