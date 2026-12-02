// Skalare Hilfsfunktionen, die Simulation und Renderer gemeinsam nutzen.

export const TAU = Math.PI * 2;

export const rad = (degrees) => (degrees * Math.PI) / 180;
export const deg = (radians) => (radians * 180) / Math.PI;

export const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
export const clamp01 = (value) => clamp(value, 0, 1);
export const mix = (a, b, t) => a + (b - a) * t;
export const fract = (value) => value - Math.floor(value);

export function smoothstep(edge0, edge1, value) {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Weicher 0→1-Übergang mit verschwindender Geschwindigkeit und Beschleunigung an beiden Enden. */
export function smootherstep(t) {
  t = clamp01(t);
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Winkel auf (-π, π] abbilden. */
export function wrapAngle(angle) {
  angle = (angle + Math.PI) % TAU;
  if (angle < 0) angle += TAU;
  return angle - Math.PI;
}

/** Winkel entlang des kürzeren Bogens überblenden. */
export const mixAngle = (a, b, t) => a + wrapAngle(b - a) * t;

/**
 * Anteil, um den ein Wert in der Zeit dt auf sein Ziel zuläuft, wenn die
 * Annäherung mit der Rate `ratePerSecond` [1/s] exponentiell abklingt.
 * Unabhängig von der Schrittweite, deshalb für Zeitlupe geeignet.
 */
export const approach = (ratePerSecond, dt) => 1 - Math.exp(-ratePerSecond * dt);

/** Kubische Hermite-Interpolation mit Anfangs-/Endgeschwindigkeit (pro Einheit von t). */
export function hermite(p0, v0, p1, v1, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    (2 * t3 - 3 * t2 + 1) * p0 +
    (t3 - 2 * t2 + t) * v0 +
    (-2 * t3 + 3 * t2) * p1 +
    (t3 - t2) * v1
  );
}

/** Deterministische Pseudozufallszahl in [0, 1) aus einem Zähler. */
export function hash01(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Glattes 1D-Rauschen in [-1, 1]; `seed` trennt unabhängige Kanäle. */
export function smoothNoise(t, seed = 0) {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  const a = hash01(i + seed * 57.0);
  const b = hash01(i + 1 + seed * 57.0);
  return (a + (b - a) * u) * 2 - 1;
}

/** Generator für reproduzierbare Zufallsfolgen (Mulberry32). */
export function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
