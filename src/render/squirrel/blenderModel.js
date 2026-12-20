// SCV2 aus blender/build.py. Alle Attribute sind bereits in der Reihenfolge
// der WebGL-Puffer abgelegt. Beide Tiere teilen sich die Daten im Hauptspeicher.
import { FRAME } from './bodyShape.js';

export function decodeModel(buffer) {
  const [signature, vertices, indices, count, frames] = new Uint32Array(buffer, 0, 5);
  const bytes = 20 + 4 * (14 * vertices + indices + 31 * count);
  if (signature !== 0x32564353 || frames !== FRAME.count || buffer.byteLength !== bytes || indices % 3) {
    throw new Error('Das Blender-Modell ist beschädigt oder passt nicht zum Skelett.');
  }
  let offset = 20;
  const read = (size, Type = Float32Array) => {
    const data = new Type(buffer, offset, size);
    offset += data.byteLength;
    return data;
  };
  const mesh = {
    positions: read(vertices * 3),
    normals: read(vertices * 3),
    colors: read(vertices * 3),
    frames: read(vertices * 2),
    indices: read(indices, Uint32Array),
  };
  const strands = {
    count,
    frames: read(count * 3),
    rootA: read(count * 3),
    rootB: read(count * 3),
    direction: read(count * 3),
    normal: read(count * 3),
    colorRoot: read(count * 3),
    colorTip: read(count * 3),
    params: read(count * 4),
  };
  const black = {
    mesh: { ...mesh, colors: read(vertices * 3) },
    strands: { ...strands, colorRoot: read(count * 3), colorTip: read(count * 3) },
  };
  return { mesh, strands, black };
}

export async function loadModel(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Modell ${url} konnte nicht geladen werden (${response.status}).`);
  return decodeModel(await response.arrayBuffer());
}
