// Umgebung der Videoszene: blauer Himmel, links eine dunkle, dicht belaubte Krone mit dem
// dürren Ast, rechts eine sonnige Krone mit gelbgrünem Laub, an deren Rand der Absprung-
// zweig liegt, und oben links überhängende Blätter. Alles aus einfachen Körpern; die
// Blätter sind instanzierte Flächen.

import * as THREE from 'three';
import { createRandom, mix, smoothstep } from '../core/math.js';
import { LANDING_BRANCH, LAUNCH_TWIG, branchBase } from './branchScene.js';

/**
 * Schlauch mit veränderlichem Halbmesser entlang einer Punktfolge.
 * @param {THREE.Vector3[]} points
 * @param {number[]} radii
 */
function taperedTube(points, radii, radialSegments = 10) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const steps = Math.max(8, points.length * 6);
  const frames = curve.computeFrenetFrames(steps, false);
  const positions = [];
  const normals = [];
  const indices = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const centre = curve.getPointAt(u);
    const at = u * (radii.length - 1);
    const k = Math.min(Math.floor(at), radii.length - 2);
    const radius = mix(radii[k], radii[k + 1], at - k);
    for (let j = 0; j <= radialSegments; j++) {
      const a = (j / radialSegments) * Math.PI * 2;
      const n = new THREE.Vector3()
        .addScaledVector(frames.normals[i], Math.cos(a))
        .addScaledVector(frames.binormals[i], Math.sin(a));
      positions.push(centre.x + n.x * radius, centre.y + n.y * radius, centre.z + n.z * radius);
      normals.push(n.x, n.y, n.z);
    }
  }
  const ring = radialSegments + 1;
  for (let i = 0; i < steps; i++) {
    for (let j = 0; j < radialSegments; j++) {
      const a = i * ring + j;
      indices.push(a, a + ring, a + 1, a + 1, a + ring, a + ring + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** Blattfläche: Ellipse mit Spitze, Stiel am Ursprung, Spitze entlang +y. */
function leafGeometry(length, width) {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(width * 0.9, length * 0.18, width * 0.7, length * 0.75, 0, length);
  shape.bezierCurveTo(-width * 0.7, length * 0.75, -width * 0.9, length * 0.18, 0, 0);
  const geometry = new THREE.ShapeGeometry(shape, 6);
  // Leicht gewölbt, damit das Licht über das Blatt läuft.
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    p.setZ(i, -2.2 * (x * x) / width);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Laubwolke als Haufen von Blättern.
 * Die Krone besteht aus mehreren Laubballen (lobes), damit ihr Umriss unregelmäßig wird.
 * @param {object} spec  centre, radii [x,y,z], count, colors (sRGB) [hell, dunkel], leaf [Länge, Breite],
 *                       lobes (Zahl der Laubballen), keepOut(point) → true, wenn dort kein Blatt sitzen darf
 */
function foliage(spec, sunDirection, random) {
  const geometry = leafGeometry(spec.leaf[0], spec.leaf[1]);
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const mesh = new THREE.InstancedMesh(geometry, material, spec.count);
  const matrix = new THREE.Matrix4();
  const quaternion = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const position = new THREE.Vector3();
  const scale = new THREE.Vector3();
  const color = new THREE.Color();
  const light = new THREE.Color(...spec.colors[0]);
  const dark = new THREE.Color(...spec.colors[1]);
  const sun = new THREE.Vector3(...sunDirection);
  const lobes = [];
  for (let i = 0; i < (spec.lobes ?? 1); i++) {
    const spread = spec.lobes > 1 ? 0.55 : 0;
    const size = spec.lobes > 1 ? 0.5 + 0.25 * random() : 1;
    lobes.push({
      centre: spec.radii.map((r, k) => spec.centre[k] + (random() * 2 - 1) * r * spread),
      radii: spec.radii.map((r) => r * size),
    });
  }
  let placed = 0;
  let attempts = 0;
  while (placed < spec.count && attempts < spec.count * 20) {
    attempts++;
    // Punkt in einem Laubballen, nach außen verdichtet (Laub sitzt an der Oberfläche).
    const lobe = lobes[Math.floor(random() * lobes.length)];
    const dir = new THREE.Vector3(random() * 2 - 1, random() * 2 - 1, random() * 2 - 1);
    if (dir.lengthSq() > 1 || dir.lengthSq() < 1e-4) continue;
    const r = Math.pow(random(), 0.35);
    dir.normalize().multiplyScalar(r);
    position.set(
      lobe.centre[0] + dir.x * lobe.radii[0],
      lobe.centre[1] + dir.y * lobe.radii[1],
      lobe.centre[2] + dir.z * lobe.radii[2],
    );
    if (spec.keepOut?.(position)) continue;
    // Büschel: Nachbarblätter teilen grob die Richtung.
    euler.set((random() - 0.5) * 2.6, random() * Math.PI * 2, (random() - 0.5) * 2.6 + (spec.droop ?? 0));
    quaternion.setFromEuler(euler);
    const size = 0.75 + 0.5 * random();
    scale.set(size, size, size);
    matrix.compose(position, quaternion, scale);
    mesh.setMatrixAt(placed, matrix);
    // Innenschatten: Blätter auf der sonnenabgewandten Seite und tief im Inneren der ganzen
    // Krone sind dunkler.
    const fromCentre = new THREE.Vector3(
      (position.x - spec.centre[0]) / spec.radii[0],
      (position.y - spec.centre[1]) / spec.radii[1],
      (position.z - spec.centre[2]) / spec.radii[2],
    );
    const depth = Math.min(fromCentre.length(), 1);
    const sunSide = fromCentre.normalize().dot(sun);
    const lit = smoothstep(-0.6, 0.8, sunSide) * smoothstep(0.15, 0.9, depth) * smoothstep(0.2, 1, r) * (0.7 + 0.3 * random());
    color.copy(dark).lerp(light, lit * spec.sunlit);
    color.offsetHSL((random() - 0.5) * 0.03, 0, (random() - 0.5) * 0.06);
    mesh.setColorAt(placed, color);
    placed++;
  }
  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  return mesh;
}

function skyDome() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0.40, 0.58, 0.95) },
      uHorizon: { value: new THREE.Color(0.74, 0.84, 0.98) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_Position.z = gl_Position.w; // immer ganz hinten
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      varying vec3 vDirection;
      void main() {
        float up = clamp(vDirection.y, -0.2, 1.0);
        vec3 color = mix(uHorizon, uZenith, smoothstep(-0.05, 0.75, up));
        gl_FragColor = vec4(color, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 16), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}

/**
 * @param {object} light  direction (zur Sonne), sunColor (linear), skyColor, groundColor
 * @returns {THREE.Group}
 */
export function buildCanopyWorld(light) {
  const random = createRandom(4711);
  const world = new THREE.Group();
  world.add(skyDome());

  const sun = new THREE.DirectionalLight(new THREE.Color(...light.sunColor), 2.6);
  sun.position.set(...light.direction).multiplyScalar(10);
  world.add(sun);
  world.add(new THREE.HemisphereLight(new THREE.Color(...light.skyColor), new THREE.Color(...light.groundColor), 1.5));

  const bark = new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(0.36, 0.31, 0.27, THREE.SRGBColorSpace) });
  const deadBark = new THREE.MeshLambertMaterial({ color: new THREE.Color().setRGB(0.42, 0.37, 0.33, THREE.SRGBColorSpace) });
  const v = (x, y, z = 0) => new THREE.Vector3(x, y, z);

  // --- Dürrer Ast der linken Krone ---------------------------------------------------
  // Die Oberseite des Asts ist die Bahn des Tiers; die Achse liegt einen Halbmesser darunter.
  const { tip, slope } = LANDING_BRANCH;
  const base = branchBase();
  const normal = [-Math.sin(slope), Math.cos(slope)]; // Flächennormale (nach links oben)
  const axisPoint = (point, radius) => v(point[0] - normal[0] * radius, point[1] - normal[1] * radius);
  const along = (t) => [mix(base[0], tip[0], t), mix(base[1], tip[1], t)];
  const radiusAt = (t) => mix(LANDING_BRANCH.radiusBase, LANDING_BRANCH.radiusTip, Math.pow(t, 0.8));
  const mainPoints = [];
  const mainRadii = [];
  // In die Krone hinein verlängert, mit leichtem Knick.
  mainPoints.push(v(base[0] - 0.5, base[1] - 0.62, -0.12), v(base[0] - 0.22, base[1] - 0.3, -0.05));
  mainRadii.push(0.05, 0.034);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const r = radiusAt(t);
    mainPoints.push(axisPoint(along(t), r));
    mainRadii.push(r);
  }
  // Dürre Spitze: ragt nur wenige Millimeter über den Griffpunkt hinaus.
  mainPoints.push(v(tip[0] + 0.012, tip[1] + 0.012 - LANDING_BRANCH.radiusTip));
  mainRadii.push(0.002);
  world.add(new THREE.Mesh(taperedTube(mainPoints, mainRadii, 10), deadBark));

  // Seitentriebe des dürren Asts (nach hinten, weg vom Weg des Tiers).
  const twig = (from, to, r0, r1, bendZ) => {
    const mid = v((from.x + to.x) / 2, (from.y + to.y) / 2 + 0.02, (from.z + to.z) / 2 + bendZ);
    world.add(new THREE.Mesh(taperedTube([from, mid, to], [r0, (r0 + r1) / 2, r1], 6), deadBark));
  };
  const branchAxis = (t, depth) => {
    const p = axisPoint(along(t), radiusAt(t));
    return v(p.x, p.y, depth);
  };
  twig(branchAxis(0.62, 0.0), v(0.02, 3.86, -0.18), 0.006, 0.0015, -0.03);
  twig(branchAxis(0.45, 0.0), v(-0.36, 3.92, -0.14), 0.008, 0.002, -0.02);
  twig(branchAxis(0.3, 0.0), v(0.0, 3.55, -0.2), 0.009, 0.002, 0.02);
  twig(branchAxis(0.18, 0.0), v(-0.55, 3.66, -0.22), 0.011, 0.0025, -0.04);

  // --- Absprungzweig der rechten Krone -------------------------------------------------
  const twigR = LAUNCH_TWIG.radius;
  const launchPoints = [
    v(LAUNCH_TWIG.from[0] - 0.03, LAUNCH_TWIG.from[1] - twigR - 0.004),
    v(LAUNCH_TWIG.from[0], LAUNCH_TWIG.from[1] - twigR),
    v(mix(LAUNCH_TWIG.from[0], LAUNCH_TWIG.to[0], 0.5), mix(LAUNCH_TWIG.from[1], LAUNCH_TWIG.to[1], 0.5) - twigR),
    v(LAUNCH_TWIG.to[0], LAUNCH_TWIG.to[1] - twigR),
    v(LAUNCH_TWIG.to[0] + 0.35, LAUNCH_TWIG.to[1] - 0.12, -0.18),
    v(LAUNCH_TWIG.to[0] + 0.7, LAUNCH_TWIG.to[1] - 0.55, -0.3),
  ];
  world.add(new THREE.Mesh(taperedTube(launchPoints, [0.004, twigR, twigR * 1.1, twigR * 1.25, 0.026, 0.045], 8), bark));
  twig(v(1.16, 4.04 - twigR, 0), v(1.11, 4.24, -0.16), 0.007, 0.002, -0.04);
  twig(v(1.31, 4.04 - twigR, 0), v(1.41, 3.82, -0.12), 0.007, 0.002, -0.03);

  // --- Laub --------------------------------------------------------------------------
  const sunDirection = light.direction;
  // Rund um den Weg des Tiers bleibt die Sicht frei.
  const clearOfPath = (p) => {
    const nearFlight = p.y > 3.95 && p.y < 4.5 && p.x > -0.15 && p.x < 1.1 && p.z > -0.25;
    const nearBranch = (() => {
      const dx = p.x - tip[0];
      const dy = p.y - tip[1];
      const d = Math.abs(dx * normal[0] + dy * normal[1]);
      const s = -(dx * Math.cos(slope) + dy * Math.sin(slope));
      return s > -0.05 && s < 0.72 && d < 0.2 && p.z > -0.18;
    })();
    const nearPerch = p.x < 1.28 && p.x > 0.76 && p.y > 3.98 && p.y < 4.26 && p.z > -0.12;
    return nearFlight || nearBranch || nearPerch;
  };

  // Linke Krone: dunkel, im Schatten, dichtes Laub (Efeu und Ahorn).
  world.add(
    foliage(
      {
        centre: [-1.05, 3.22, -0.35],
        radii: [0.72, 0.62, 0.6],
        lobes: 6,
        count: 5200,
        leaf: [0.055, 0.036],
        colors: [
          [0.22, 0.3, 0.11],
          [0.035, 0.06, 0.03],
        ],
        sunlit: 0.55,
        keepOut: clearOfPath,
      },
      sunDirection,
      random,
    ),
  );
  // Überhängende Blätter oben links, gegen den Himmel.
  world.add(
    foliage(
      {
        centre: [-0.75, 4.78, -0.25],
        radii: [0.55, 0.22, 0.45],
        lobes: 4,
        count: 700,
        leaf: [0.085, 0.048],
        colors: [
          [0.25, 0.33, 0.14],
          [0.06, 0.09, 0.04],
        ],
        sunlit: 0.5,
        droop: 2.6,
        keepOut: clearOfPath,
      },
      sunDirection,
      random,
    ),
  );
  // Rechte Krone: sonnig, gelbgrün.
  world.add(
    foliage(
      {
        centre: [2.0, 3.95, -0.4],
        radii: [0.85, 0.85, 0.7],
        lobes: 8,
        count: 7000,
        leaf: [0.052, 0.034],
        colors: [
          [0.78, 0.78, 0.32],
          [0.08, 0.12, 0.04],
        ],
        sunlit: 1,
        keepOut: clearOfPath,
      },
      sunDirection,
      random,
    ),
  );
  // Einzelne Blattbüschel am Absprungzweig.
  world.add(
    foliage(
      {
        centre: [1.36, 4.1, -0.2],
        radii: [0.22, 0.2, 0.2],
        count: 420,
        leaf: [0.05, 0.032],
        colors: [
          [0.8, 0.8, 0.34],
          [0.2, 0.26, 0.08],
        ],
        sunlit: 1,
        keepOut: clearOfPath,
      },
      sunDirection,
      random,
    ),
  );
  return world;
}
