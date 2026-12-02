// Minimale 3D-Vektorrechnung auf einfachen Arrays [x, y, z].
// Weltachsen: x nach rechts, y nach oben, z vom Betrachter weg. Einheit: Meter.

export const vec3 = (x = 0, y = 0, z = 0) => [x, y, z];
export const fromXY = (p, z = 0) => [p[0], p[1], z];

export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const addScaled = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
export const negate = (a) => [-a[0], -a[1], -a[2]];

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const length = (a) => Math.hypot(a[0], a[1], a[2]);
export const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function normalize(a, fallback = [1, 0, 0]) {
  const len = length(a);
  return len > 1e-9 ? [a[0] / len, a[1] / len, a[2] / len] : fallback.slice();
}

export const lerp = (a, b, t) => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];

/** Linearkombination a·sa + b·sb (+ c·sc). */
export function combine(a, sa, b, sb, c, sc) {
  const out = [a[0] * sa + b[0] * sb, a[1] * sa + b[1] * sb, a[2] * sa + b[2] * sb];
  if (c) {
    out[0] += c[0] * sc;
    out[1] += c[1] * sc;
    out[2] += c[2] * sc;
  }
  return out;
}

/** Anteil von `a`, der senkrecht auf der Einheitsrichtung `axis` steht. */
export const reject = (a, axis) => addScaled(a, axis, -dot(a, axis));

/** Richtungen überblenden und wieder normieren. */
export const mixDirection = (a, b, t) => normalize(lerp(a, b, t), a);

/** Kürzt einen Vektor auf höchstens `maxLength`. */
export function limitLength(a, maxLength) {
  const len = length(a);
  return len > maxLength ? scale(a, maxLength / len) : a;
}
