// Zeichnet den Testraum: Boden, Rückwand, Pfosten und Podeste.

import { normalize } from '../core/vec3.js';
import { OBSTACLE_BOXES, ROOM } from '../world/testRoom.js';
import { createProgram, createVertexArray, toLinear } from './gl.js';

const MATERIAL = Object.freeze({ floor: 0, wall: 1, post: 2, podest: 3 });
/** Höchstzahl der Schattenkugeln; muss zu MAX_SPHERES im Shader passen. */
export const MAX_SHADOW_SPHERES = 48;

/** Ein Rechteck aus vier Ecken (gegen den Uhrzeigersinn) mit gemeinsamer Normale. */
function pushQuad(mesh, corners, normal, material) {
  const base = mesh.positions.length / 3;
  for (const corner of corners) {
    mesh.positions.push(...corner);
    mesh.normals.push(...normal);
    mesh.materials.push(material);
  }
  mesh.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function buildRoomMesh() {
  const mesh = { positions: [], normals: [], materials: [], indices: [] };
  const far = 9; // Boden und Wand reichen weit über den Bildausschnitt hinaus
  const wallZ = ROOM.wallZ;
  pushQuad(mesh, [[-far, 0, -3], [far, 0, -3], [far, 0, wallZ], [-far, 0, wallZ]], [0, 1, 0], MATERIAL.floor);
  pushQuad(mesh, [[-far, 0, wallZ], [far, 0, wallZ], [far, 6, wallZ], [-far, 6, wallZ]], [0, 0, -1], MATERIAL.wall);
  for (const box of OBSTACLE_BOXES) {
    const [x0, y0, z0] = box.min;
    const [x1, y1, z1] = box.max;
    const material = box.id === 'post' ? MATERIAL.post : MATERIAL.podest;
    pushQuad(mesh, [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], material); // Vorderseite
    pushQuad(mesh, [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], material); // Oberseite
    pushQuad(mesh, [[x0, y0, z1], [x0, y0, z0], [x0, y1, z0], [x0, y1, z1]], [-1, 0, 0], material); // links
    pushQuad(mesh, [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], material); // rechts
  }
  return mesh;
}

/** Seitenlicht und Umgebungslicht aus der Farbpalette (lineare Werte). */
export function createLight(palette) {
  return {
    direction: new Float32Array(normalize(palette.light.direction)),
    color: new Float32Array(toLinear(palette.light.color).map((c) => c * palette.light.intensity)),
    sky: new Float32Array(toLinear(palette.light.sky)),
    bounce: new Float32Array(toLinear(palette.light.bounce)),
    penumbra: palette.light.penumbra,
  };
}

export class RoomRenderer {
  constructor(gl, assets) {
    this.gl = gl;
    const palette = assets.palette;
    this.program = createProgram(gl, assets.shaders['room.vert'], assets.shaders['room.frag'], 'room');
    const mesh = buildRoomMesh();
    this.indexCount = mesh.indices.length;
    this.mesh = createVertexArray(
      gl,
      [
        { location: 0, size: 3, data: new Float32Array(mesh.positions) },
        { location: 1, size: 3, data: new Float32Array(mesh.normals) },
        { location: 2, size: 1, data: new Float32Array(mesh.materials) },
      ],
      new Uint16Array(mesh.indices),
    );

    const room = palette.room;
    this.albedo = new Float32Array([room.floor, room.wall, room.post, room.podest].flatMap(toLinear));
    this.light = createLight(palette);
    this.boxMin = new Float32Array(OBSTACLE_BOXES.flatMap((box) => box.min));
    this.boxMax = new Float32Array(OBSTACLE_BOXES.flatMap((box) => box.max));
    this.sphereData = new Float32Array(MAX_SHADOW_SPHERES * 4);
  }

  /**
   * @param {Camera} camera
   * @param {number[][]} shadowSpheres  Kugeln [x, y, z, Radius], die Schatten werfen
   */
  render(camera, shadowSpheres) {
    const gl = this.gl;
    const { program, uniforms } = this.program;
    gl.useProgram(program);
    gl.uniformMatrix4fv(uniforms.uProjection, false, camera.matrix);
    gl.uniform3fv(uniforms.uAlbedo, this.albedo);
    gl.uniform3fv(uniforms.uLightDirection, this.light.direction);
    gl.uniform3fv(uniforms.uLightColor, this.light.color);
    gl.uniform3fv(uniforms.uSkyColor, this.light.sky);
    gl.uniform3fv(uniforms.uBounceColor, this.light.bounce);
    gl.uniform1f(uniforms.uPenumbra, this.light.penumbra);
    gl.uniform3fv(uniforms.uBoxMin, this.boxMin);
    gl.uniform3fv(uniforms.uBoxMax, this.boxMax);
    gl.uniform1f(uniforms.uWallZ, ROOM.wallZ);
    gl.uniform2f(uniforms.uResolution, gl.drawingBufferWidth, gl.drawingBufferHeight);
    const count = Math.min(shadowSpheres.length, MAX_SHADOW_SPHERES);
    for (let i = 0; i < count; i++) this.sphereData.set(shadowSpheres[i], i * 4);
    gl.uniform4fv(uniforms.uSpheres, this.sphereData);
    gl.uniform1i(uniforms.uSphereCount, count);
    gl.bindVertexArray(this.mesh.vao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_SHORT, 0);
    gl.bindVertexArray(null);
  }
}
