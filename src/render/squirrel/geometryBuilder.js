// Erzeugt aus den Querschnitten der Körperform das Hautnetz und die Fellsträhnen.
//
// Hautnetz: Jeder Ring wird zu einem Kranz von Punkten im System seines Rahmens.
// Fell: Jede Strähne wurzelt zwischen zwei benachbarten Ringen. Sie speichert ihren
// Fußpunkt in beiden Rahmen und ein Mischgewicht; so bleibt sie beim Beugen der
// Wirbelsäule oder des Schwanzes auf der Oberfläche.

import { createRandom, mix, smoothstep } from '../../core/math.js';
import { HEAD_MARKS, MATERIAL, WHISKER_ROOTS, FRAME, earEdgesAt } from './bodyShape.js';

/** Punkte je Ring des Hautnetzes, sofern der Körperteil nichts anderes verlangt. */
const DEFAULT_RING_SIDES = 14;
/** Nennabstand zweier Ringe, die an verschiedenen Rahmen hängen (Wirbelabstand) [m]. */
const DEFAULT_RING_SPACING = 0.013;

/**
 * Punkt eines Rings im System seines Rahmens. cos = 1 ist die Oberkante, cos = -1 die
 * Unterkante, sin = ±1 die Seiten. Mit egg > 0 ist der Querschnitt eiförmig.
 */
const ringPoint = (r, cos, sin) => [r.x, r.y + r.ry * cos, r.z + r.rz * sin * (1 - (r.egg ?? 0) * cos)];

/**
 * Nach außen gerichtete Flächennormale. Sie steht senkrecht auf der Umfangsrichtung des
 * Rings und – wenn Nachbarringe desselben Rahmens angegeben sind – auf der Linie, die
 * denselben Umfangswinkel von Ring zu Ring verbindet. So kippt sie an Verjüngungen
 * (Schnauze, Augapfel, Nuss) richtig zur Achse hin.
 */
function ringNormal(r, cos, sin, before = r, after = r) {
  const egg = r.egg ?? 0;
  const aroundY = -r.ry * sin;
  const aroundZ = r.rz * (cos - egg * (cos * cos - sin * sin));
  let nx = 0;
  const dx = after.x - before.x;
  if (Math.abs(dx) > 1e-6) {
    const a = ringPoint(after, cos, sin);
    const b = ringPoint(before, cos, sin);
    nx = -(((a[1] - b[1]) / dx) * aroundZ - ((a[2] - b[2]) / dx) * aroundY);
  }
  const n = [nx, aroundZ, -aroundY];
  const len = Math.hypot(n[0], n[1], n[2]);
  return len > 1e-12 ? [n[0] / len, n[1] / len, n[2] / len] : [0, cos, sin];
}

/** Zwischenring für eine Fellwurzel zwischen zwei Ringen. */
const mixRing = (a, b, t) => ({
  x: mix(a.x, b.x, t),
  y: mix(a.y, b.y, t),
  z: mix(a.z, b.z, t),
  ry: mix(a.ry, b.ry, t),
  rz: mix(a.rz, b.rz, t),
  egg: mix(a.egg ?? 0, b.egg ?? 0, t),
});

export function buildSquirrelGeometry(lofts, furSpec, coat, skin, seed = 20261130) {
  const random = createRandom(seed);
  const mesh = { positions: [], normals: [], colors: [], frames: [], indices: [] };
  const strands = { frames: [], rootA: [], rootB: [], direction: [], normal: [], colorRoot: [], colorTip: [], params: [] };

  const pushVertex = (position, normal, color, frame, material) => {
    mesh.positions.push(...position);
    mesh.normals.push(...normal);
    mesh.colors.push(...color);
    mesh.frames.push(frame, material);
    return mesh.positions.length / 3 - 1;
  };

  const skinColor = (loft, ring, u, cos, local) => {
    switch (loft.region) {
      case 'eye':
        return skin.eye;
      case 'nose':
        return skin.nose;
      case 'claw':
        return skin.claw;
      case 'incisor':
        return skin.incisor;
      case 'digit':
        return skin.digit;
      case 'nut': {
        // Heller Nabel am breiten Ende (etwa zwei Drittel des Durchmessers), feine dunkle
        // Längsstreifen auf der Schale.
        const base = 1 - smoothstep(0.04, 0.13, u);
        const stripe = 0.5 + 0.5 * Math.sin(local[1] * 2600 + local[2] * 1900);
        const shell = skin.nutShell.map((value, i) => mix(skin.nutDark[i], value, 0.55 + 0.45 * stripe));
        return shell.map((value, i) => mix(value, skin.nutBase[i], base));
      }
      default: {
        // Haut unter dem Fell: Farbe der Haarwurzeln, etwas zur Spitzenfarbe hin aufgehellt.
        const fur = coat(loft.region, { u, up: cos, local, noise: 0, outward: loft.outward ?? 1 });
        return fur.root.map((value, i) => mix(value, fur.tip[i], 0.4));
      }
    }
  };

  for (const loft of lofts) {
    const rings = loft.rings;
    const material = loft.material ?? MATERIAL.fur;
    const sides = loft.sides ?? DEFAULT_RING_SIDES;
    const first = [];

    // --- Hautnetz -------------------------------------------------------------------
    rings.forEach((ring, k) => {
      const before = rings[k - 1]?.frame === ring.frame ? rings[k - 1] : ring;
      const after = rings[k + 1]?.frame === ring.frame ? rings[k + 1] : ring;
      first.push(mesh.positions.length / 3);
      const u = k / (rings.length - 1);
      for (let j = 0; j < sides; j++) {
        const angle = (2 * Math.PI * j) / sides;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const position = ringPoint(ring, cos, sin);
        pushVertex(position, ringNormal(ring, cos, sin, before, after), skinColor(loft, ring, u, cos, position), ring.frame, material);
      }
    });
    for (let k = 0; k < rings.length - 1; k++) {
      for (let j = 0; j < sides; j++) {
        const a = first[k] + j;
        const b = first[k] + ((j + 1) % sides);
        const c = first[k + 1] + j;
        const d = first[k + 1] + ((j + 1) % sides);
        mesh.indices.push(a, c, b, b, c, d);
      }
    }
    const cap = (k, direction) => {
      const ring = rings[k];
      const u = k / (rings.length - 1);
      const centre = pushVertex([ring.x, ring.y, ring.z], [direction, 0, 0], skinColor(loft, ring, u, 0, [ring.x, ring.y, ring.z]), ring.frame, material);
      for (let j = 0; j < sides; j++) {
        mesh.indices.push(centre, first[k] + j, first[k] + ((j + 1) % sides));
      }
    };
    if (loft.caps === 'start' || loft.caps === 'both') cap(0, -1);
    if (loft.caps === 'end' || loft.caps === 'both') cap(rings.length - 1, 1);

    // --- Fell -----------------------------------------------------------------------
    const spec = loft.fur ? furSpec[loft.fur] : null;
    if (!spec) continue;
    // Strähnen nach Oberfläche auf die Ringabschnitte verteilen.
    const weights = [];
    let total = 0;
    for (let k = 0; k < rings.length - 1; k++) {
      const a = rings[k];
      const b = rings[k + 1];
      const spacing = a.frame === b.frame ? Math.max(Math.abs(b.x - a.x), 0.002) : DEFAULT_RING_SPACING;
      total += spacing * (a.ry + a.rz + b.ry + b.rz);
      weights.push(total);
    }
    for (let n = 0; n < spec.count; n++) {
      const pick = random() * total;
      let k = 0;
      while (weights[k] < pick) k++;
      const a = rings[k];
      const b = rings[k + 1];
      const t = random();
      const angle = random() * 2 * Math.PI;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const rootA = ringPoint(a, cos, sin);
      const rootB = ringPoint(b, cos, sin);
      // Hängen beide Ringe am selben Rahmen, ist die Neigung der Fläche bekannt; das Fell
      // wird dann wie die Haut darunter beleuchtet (Schnauze, Stirn, Läufe).
      const between = mixRing(a, b, t);
      const normal = a.frame === b.frame ? ringNormal(between, cos, sin, a, b) : ringNormal(between, cos, sin);
      const u = (k + t) / (rings.length - 1);
      const local = [mix(rootA[0], rootB[0], t), mix(rootA[1], rootB[1], t), mix(rootA[2], rootB[2], t)];
      const fur = coat(loft.region, { u, up: cos, local, noise: random() * 2 - 1, outward: loft.outward ?? 1 });
      // Zur Schwanzspitze hin legen sich die Fahnenhaare in Achsrichtung und verlängern den Schwanz.
      const lay = loft.region === 'tail' ? mix(spec.lay, 0.92, smoothstep(0.82, 1, u)) : spec.lay;
      const along = loft.layVector ?? [loft.lay, 0, 0];
      const direction = [
        along[0] * lay + (random() - 0.5) * 0.24,
        along[1] * lay + normal[1] * (1 - lay) + (random() - 0.5) * 0.24,
        along[2] * lay + normal[2] * (1 - lay) + (random() - 0.5) * 0.24,
      ];
      const length = spec.length * fur.length * (1 + (random() * 2 - 1) * spec.jitter);
      if (length < 1e-4) continue;
      strands.frames.push(a.frame, b.frame, t);
      strands.rootA.push(...rootA);
      strands.rootB.push(...rootB);
      strands.direction.push(...direction);
      strands.normal.push(...normal);
      strands.colorRoot.push(...fur.root);
      strands.colorTip.push(...fur.tip);
      strands.params.push(length, spec.width, spec.lag, random());
    }
  }

  // --- Ohrpinsel: lange dunkle Haare am oberen Rand der Ohrmuschel ---------------------
  // Sie wurzeln in der oberen Hälfte des Ohrs, laufen zur Verlängerung der Ohrachse
  // zusammen und schwingen leicht nach hinten aus – ein spitzer Pinsel, kein Fächer.
  const pushSingle = (frame, root, direction, normal, fur, length, spec) => {
    strands.frames.push(frame, frame, 0);
    strands.rootA.push(...root);
    strands.rootB.push(...root);
    strands.direction.push(...direction);
    strands.normal.push(...normal);
    strands.colorRoot.push(...fur.root);
    strands.colorTip.push(...fur.tip);
    strands.params.push(length, spec.width, spec.lag, random());
  };
  for (const frame of [FRAME.earLeft, FRAME.earRight]) {
    const spec = furSpec.earTuft;
    for (let n = 0; n < spec.count; n++) {
      const along = mix(0.5, 1, Math.sqrt(random()));
      const x = along * HEAD_MARKS.earLength;
      const [front, rear] = earEdgesAt(x);
      const across = random();
      const root = [x, mix(rear, front, across), (random() * 2 - 1) * 0.0008];
      const direction = [1, (0.5 - across) * 0.3 - 0.14 + (random() - 0.5) * 0.2, (random() - 0.5) * 0.28];
      const fur = coat('earTuft', { u: 1, up: 0, local: root, noise: random() * 2 - 1 });
      const length = spec.length * (0.5 + 0.6 * along) * (1 + (random() * 2 - 1) * spec.jitter);
      pushSingle(frame, root, direction, [0, 0, 1], fur, length, spec);
    }
  }

  // --- Tasthaare ---------------------------------------------------------------------
  // Fächer schräg nach hinten-außen; die oberen Reihen zeigen etwas aufwärts, die unteren
  // abwärts. In der Seitenansicht streichen sie über die Wange zurück.
  for (const side of [1, -1]) {
    const spec = furSpec.whisker;
    WHISKER_ROOTS.slice(0, spec.count).forEach((root) => {
      const position = [root[0], root[1], root[2] * side];
      const fan = (root[1] - HEAD_MARKS.whiskerRowY) * 120;
      const direction = [-0.62 + (random() - 0.5) * 0.3, fan - 0.16 + (random() - 0.5) * 0.14, 0.72 * side];
      const fur = coat('whisker', { u: 0, up: 0, local: position, noise: 0 });
      const length = spec.length * (1 + (random() * 2 - 1) * spec.jitter);
      pushSingle(FRAME.head, position, direction, [0, 0, side], fur, length, spec);
    });
  }

  return {
    mesh: {
      positions: new Float32Array(mesh.positions),
      normals: new Float32Array(mesh.normals),
      colors: new Float32Array(mesh.colors),
      frames: new Float32Array(mesh.frames),
      indices: new Uint32Array(mesh.indices),
    },
    strands: {
      count: strands.params.length / 4,
      frames: new Float32Array(strands.frames),
      rootA: new Float32Array(strands.rootA),
      rootB: new Float32Array(strands.rootB),
      direction: new Float32Array(strands.direction),
      normal: new Float32Array(strands.normal),
      colorRoot: new Float32Array(strands.colorRoot),
      colorTip: new Float32Array(strands.colorTip),
      params: new Float32Array(strands.params),
    },
  };
}
