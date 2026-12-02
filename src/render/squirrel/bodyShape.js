// Körperform des Eichhörnchens als Folge von Querschnitten entlang des Skeletts.
//
// Jeder Körperteil ist ein Schlauch aus elliptischen Ringen. Ein Ring ist starr an einen
// "Rahmen" gebunden – das Koordinatensystem eines Knochens oder Wirbelknotens (x entlang
// des Knochens, y zum Rücken bzw. zur Vorderkante, z zur rechten Körperseite). Weil die
// Ringe den Rahmen folgen, folgt die Körperkontur dem Skelett.
//
// Maße in Metern, abgeleitet aus Seitenaufnahmen (Kopf-Rumpf-Länge = 1): Kopftiefe hinter
// dem Auge 0,19, Brusttiefe 0,21, Lendentiefe 0,22, Keule in Hockstellung 0,32, sichtbare
// Ohrmuschel 0,06–0,08, Schwanzbusch 0,28–0,34 breit.

import { SPINE_SEGMENT_COUNT } from '../../simulation/skeleton/skeletonDefinition.js';
import { TAIL_SEGMENT_COUNT } from '../../simulation/tail/tailPostures.js';
import { HAZELNUT } from '../../world/testRoom.js';

// --- Rahmen ------------------------------------------------------------------------
const SPINE_FIRST = 1;
const NECK = SPINE_FIRST + SPINE_SEGMENT_COUNT + 1;
const LIMB_FIRST = NECK + 5;
const TAIL_FIRST = LIMB_FIRST + 16;

export const FRAME = Object.freeze({
  rump: 0,
  spine: (i) => SPINE_FIRST + i,
  neck: NECK,
  head: NECK + 1,
  jaw: NECK + 2,
  earLeft: NECK + 3,
  earRight: NECK + 4,
  /** Hinterlauf: Oberschenkel, Unterschenkel, Mittelfuß, Zehen. side: 0 = links, 1 = rechts */
  hind: (side, part) => LIMB_FIRST + side * 4 + part,
  /** Vorderlauf: Schulterblatt, Oberarm, Unterarm, Hand. */
  fore: (side, part) => LIMB_FIRST + 8 + side * 4 + part,
  tail: (i) => TAIL_FIRST + i,
  nut: TAIL_FIRST + TAIL_SEGMENT_COUNT + 1,
  count: TAIL_FIRST + TAIL_SEGMENT_COUNT + 2,
});

export const MATERIAL = Object.freeze({ fur: 0, eye: 1, horn: 2, tooth: 3, nut: 4 });

/**
 * Ring: Rahmen, x, y, Halbachse in y, Halbachse in z, Versatz in z, Eiform.
 * egg > 0 macht den Querschnitt oben schmaler und unten breiter (0 = Ellipse).
 */
const ring = (frame, x, y, ry, rz, z = 0, egg = 0) => ({ frame, x, y, z, ry, rz, egg });

/**
 * Ringe aus einem Seitenriss. Jede Station nennt [x, Oberkante, Unterkante, halbe Breite]
 * im Rahmen; so steht die Silhouette der Seitenansicht unmittelbar in der Tabelle.
 */
const profile = (frame, stations, egg = 0) =>
  stations.map(([x, top, bottom, halfWidth]) =>
    ring(frame, x, (top + bottom) / 2, (top - bottom) / 2, halfWidth, 0, egg),
  );

/** Lineare Zwischenwerte einer Stationstabelle an der Stelle x. */
function stationAt(stations, x) {
  const last = stations.length - 1;
  if (x <= stations[0][0]) return stations[0];
  for (let i = 0; i < last; i++) {
    const a = stations[i];
    const b = stations[i + 1];
    if (x <= b[0]) {
      const t = (x - a[0]) / (b[0] - a[0]);
      return a.map((value, k) => value + (b[k] - value) * t);
    }
  }
  return stations[last];
}

/** Kugel als Schlauch entlang x. */
function sphere(frame, centre, radius, steps = 5) {
  const rings = [];
  for (let i = 0; i <= steps; i++) {
    const a = (Math.PI * i) / steps;
    const r = Math.max(radius * Math.sin(a), radius * 0.02);
    rings.push(ring(frame, centre[0] - radius * Math.cos(a), centre[1], r, r, centre[2]));
  }
  return rings;
}

function trunk() {
  const s = FRAME.spine;
  return {
    region: 'trunk',
    fur: 'trunk',
    lay: -1,
    caps: 'start',
    rings: [
      ring(FRAME.rump, -0.014, -0.013, 0.008, 0.008),
      ring(FRAME.rump, -0.004, -0.016, 0.019, 0.017),
      ring(FRAME.rump, 0.012, -0.019, 0.0255, 0.022),
      ring(s(0), 0, -0.021, 0.0285, 0.0245),
      ring(s(1), 0, -0.021, 0.029, 0.026),
      ring(s(2), 0, -0.021, 0.029, 0.0265),
      ring(s(3), 0, -0.021, 0.0285, 0.0265),
      ring(s(4), 0, -0.0205, 0.028, 0.026),
      ring(s(5), 0, -0.02, 0.0275, 0.0255),
      ring(s(6), 0, -0.0195, 0.027, 0.025),
      ring(s(7), 0, -0.019, 0.0265, 0.024),
      ring(s(8), 0, -0.017, 0.0245, 0.0225),
      ring(FRAME.neck, 0.004, -0.009, 0.0195, 0.018),
      ring(FRAME.neck, 0.014, -0.005, 0.0178, 0.0165),
      // Der Hals endet im Hinterkopf; Nackenfell und Kehle schließen an Scheitel und Wangen an.
      ring(FRAME.head, 0.005, -0.0025, 0.017, 0.0152),
    ],
  };
}

/**
 * Seitenriss des Kopfs im Kopfsystem (Ursprung am Hinterhaupt, x zur Nase, y zum Scheitel):
 * [x, Oberkante, Unterkante, halbe Breite].
 *
 * Abgenommen von Profilaufnahmen des lebenden Tiers, Maßstab über den Abstand Auge–Nase
 * (≈ 26 mm). Was den Eichhörnchenkopf vom spitzen Kegel einer Ratte unterscheidet:
 *   – Stirn und Nasenrücken bilden einen Bogen ("Ramsnase"): über dem Auge flach,
 *     zur Nase hin mit etwa 47° abfallend.
 *   – Der Kopf ist hinter dem Auge am tiefsten (≈ 42 mm mit Wangen und Kehle) und damit
 *     fast so hoch wie lang; die Schnauze ist kurz und stumpf.
 *   – Unter der Nase weicht die Oberlippe zurück, das Kinn liegt noch weiter hinten.
 * Die Tabelle beschreibt den Oberkopf samt Wangen; der Unterkiefer liegt bei geschlossenem
 * Maul zwischen den Wangen und zeigt nur Unterlippe und Kinn.
 */
const HEAD_PROFILE = Object.freeze([
  [-0.0015, 0.0095, -0.014, 0.0115],
  [0.002, 0.015, -0.0195, 0.015],
  [0.007, 0.0186, -0.0216, 0.0166],
  [0.013, 0.0205, -0.0222, 0.0172],
  [0.019, 0.0202, -0.022, 0.017],
  [0.025, 0.0182, -0.0214, 0.0159],
  [0.03, 0.0156, -0.0208, 0.0144],
  [0.035, 0.012, -0.0198, 0.0126],
  [0.0395, 0.0079, -0.0176, 0.0106],
  [0.044, 0.003, -0.015, 0.0087],
  [0.048, -0.0014, -0.0124, 0.0066],
  [0.0506, -0.0042, -0.0104, 0.0046],
  [0.052, -0.0058, -0.0086, 0.0026],
]);
/** Der Schädel ist über den Augen schmaler als an den Jochbögen und Wangen. */
const HEAD_EGG = 0.18;

/**
 * Unterkiefer im Kiefersystem (Ursprung am Kiefergelenk, x zum Kinn):
 * [x, Oberkante, Unterkante, halbe Breite].
 *
 * Unterhalb der Lippenlinie (y ≈ -1 mm) trägt er das weiße Kinnfell. Der Teil darüber ist
 * die Mundhöhle: Bei geschlossenem Maul steckt er unsichtbar im Oberkopf, bei geöffnetem
 * füllt er den Spalt zwischen Oberlippe und Unterlippe dunkel aus, sodass man nicht durch
 * das Maul hindurchsieht. Vor der Mundhöhle stehen die unteren Schneidezähne frei.
 */
const JAW_PROFILE = Object.freeze([
  [0.004, 0.0021, -0.0097, 0.008],
  [0.012, 0.0034, -0.0093, 0.0084],
  [0.019, 0.0046, -0.0086, 0.0078],
  [0.025, 0.0058, -0.008, 0.0068],
  [0.03, 0.0066, -0.0072, 0.0056],
  [0.0326, 0.0062, -0.0061, 0.0046],
  [0.0338, 0.0002, -0.0054, 0.004],
  [0.0352, -0.0012, -0.0038, 0.0024],
]);
/** Höhe der Lippenlinie im Kiefersystem: darüber Mundhöhle, darunter Kinnfell [m]. */
export const JAW_LIP_LINE_M = -0.0011;

/**
 * Ohrmuschel im Ohrsystem (x von der Wurzel zur Spitze, y zur Vorderkante):
 * [x, Vorderkante, Hinterkante, halbe Dicke]. Blattförmig mit schmaler Wurzel; die Spitze
 * neigt sich nach hinten. Die Wurzel sitzt seitlich am Hinterkopf unterhalb des Scheitels,
 * daher ragt nur gut die Hälfte der Muschel über die Stirnlinie.
 */
const EAR_PROFILE = Object.freeze([
  [-0.003, 0.004, -0.004, 0.003],
  [0.002, 0.0056, -0.0052, 0.003],
  [0.007, 0.0064, -0.0058, 0.0026],
  [0.012, 0.0059, -0.0055, 0.0021],
  [0.017, 0.0045, -0.0047, 0.0016],
  [0.021, 0.0027, -0.0037, 0.0012],
  [0.024, 0.0009, -0.0027, 0.0009],
  [0.0258, -0.0005, -0.0017, 0.0005],
]);

/** Auge: Mittelpunkt im Kopfsystem [x, y, z-Betrag] und Halbmesser des Augapfels [m]. */
const EYE = Object.freeze({ centre: [0.027, 0.0046, 0.0123], radius: 0.0045 });

function head() {
  const h = FRAME.head;
  const [ex, ey, ez] = EYE.centre;
  return [
    {
      region: 'head',
      fur: 'head',
      lay: -1,
      caps: 'both',
      sides: 20,
      rings: profile(h, HEAD_PROFILE, HEAD_EGG),
    },
    {
      // Unterkiefer, um das Kiefergelenk drehbar.
      region: 'jaw',
      fur: 'jaw',
      lay: -1,
      caps: 'both',
      rings: profile(FRAME.jaw, JAW_PROFILE),
    },
    // Augen: groß, dunkel, seitlich am Schädel; etwa ein Drittel des Augapfels wölbt sich vor.
    { region: 'eye', material: MATERIAL.eye, caps: 'none', sides: 20, rings: sphere(h, [ex, ey, ez], EYE.radius, 10) },
    { region: 'eye', material: MATERIAL.eye, caps: 'none', sides: 20, rings: sphere(h, [ex, ey, -ez], EYE.radius, 10) },
    // Nasenspiegel: klein, am vorderen oberen Ende der Schnauze.
    { region: 'nose', material: MATERIAL.horn, caps: 'none', rings: sphere(h, [0.0504, -0.007, 0], 0.003, 6) },
    // Schneidezähne: oben am Schädel, unten am Kiefer. Bei geschlossenem Maul verdecken
    // Oberlippe und Kinn sie ganz; sichtbar werden sie erst, wenn der Kiefer öffnet.
    {
      region: 'incisor',
      material: MATERIAL.tooth,
      caps: 'both',
      rings: [ring(h, 0.0464, -0.0112, 0.0011, 0.0019), ring(h, 0.0473, -0.0142, 0.0008, 0.0016)],
    },
    {
      region: 'incisor',
      material: MATERIAL.tooth,
      caps: 'both',
      rings: [ring(FRAME.jaw, 0.0334, -0.0022, 0.001, 0.0017), ring(FRAME.jaw, 0.035, 0.002, 0.0007, 0.0014)],
    },
  ];
}

/** @param {number} outward  +1, wenn die Außenseite des Ohrs in +z des Ohrsystems liegt, sonst -1 */
function ear(frame, outward) {
  return {
    region: 'ear',
    fur: 'ear',
    lay: 1,
    caps: 'end',
    outward,
    rings: profile(frame, EAR_PROFILE),
  };
}

/** Zehen oder Finger: vier schlanke Glieder mit gebogener Kralle. */
function digits(frame, startX, length, spreadStart, spreadEnd, radius) {
  const lofts = [];
  const share = [0.86, 1.0, 1.0, 0.88];
  [-1.5, -0.5, 0.5, 1.5].forEach((j, k) => {
    const len = length * share[k];
    lofts.push({
      region: 'digit',
      fur: null,
      caps: 'start',
      rings: [
        ring(frame, startX, 0, radius, radius, j * spreadStart),
        ring(frame, startX + len * 0.5, 0.0004, radius * 0.9, radius * 0.9, j * (spreadStart + spreadEnd) * 0.5),
        ring(frame, startX + len * 0.86, -0.0003, radius * 0.72, radius * 0.72, j * spreadEnd),
      ],
    });
    lofts.push({
      region: 'claw',
      material: MATERIAL.horn,
      caps: 'end',
      rings: [
        ring(frame, startX + len * 0.84, -0.0003, radius * 0.6, radius * 0.5, j * spreadEnd),
        ring(frame, startX + len * 0.96, -0.0012, radius * 0.42, radius * 0.34, j * spreadEnd),
        ring(frame, startX + len * 1.06, -0.0032, radius * 0.12, radius * 0.1, j * spreadEnd),
      ],
    });
  });
  return lofts;
}

function hindLimb(side) {
  const f = (part) => FRAME.hind(side, part);
  return [
    {
      // Keule: die Muskelmasse sitzt hinter dem Oberschenkelknochen; ihr Fell liegt
      // schräg nach hinten-unten und geht in das Flankenfell über.
      region: 'thigh',
      fur: 'thigh',
      lay: 1,
      layVector: [0.5, -0.86, 0],
      caps: 'both',
      rings: [
        ring(f(0), -0.012, -0.004, 0.012, 0.008),
        ring(f(0), 0.0, -0.005, 0.0235, 0.012),
        ring(f(0), 0.014, -0.004, 0.024, 0.0125),
        ring(f(0), 0.03, -0.001, 0.0175, 0.0105),
        ring(f(0), 0.043, 0.001, 0.011, 0.0085),
        ring(f(0), 0.05, 0.001, 0.0075, 0.0068),
      ],
    },
    {
      region: 'shank',
      fur: 'shank',
      lay: 1,
      caps: 'both',
      rings: [
        ring(f(1), -0.004, 0, 0.0075, 0.0065),
        ring(f(1), 0.006, -0.001, 0.0085, 0.007),
        ring(f(1), 0.022, -0.001, 0.007, 0.0058),
        ring(f(1), 0.04, 0, 0.0042, 0.004),
        ring(f(1), 0.0535, 0, 0.0036, 0.0036),
      ],
    },
    {
      // Langer Mittelfuß, zum Ballen hin breit und flach.
      region: 'foot',
      fur: 'foot',
      lay: 1,
      caps: 'both',
      rings: [
        ring(f(2), -0.005, 0, 0.003, 0.0035),
        ring(f(2), 0.002, 0, 0.0042, 0.0046),
        ring(f(2), 0.016, 0, 0.0036, 0.006),
        ring(f(2), 0.031, -0.0005, 0.0032, 0.0082),
        ring(f(2), 0.036, -0.001, 0.0022, 0.0075),
      ],
    },
    ...digits(f(3), -0.002, 0.026, 0.0034, 0.0056, 0.0023),
  ];
}

function foreLimb(side) {
  const f = (part) => FRAME.fore(side, part);
  return [
    {
      region: 'shoulder',
      fur: 'shoulder',
      lay: 1,
      layVector: [0.6, -0.8, 0],
      caps: 'both',
      rings: [
        ring(f(0), -0.004, 0, 0.008, 0.005),
        ring(f(0), 0.008, 0, 0.0135, 0.0075),
        ring(f(0), 0.02, 0, 0.0135, 0.008),
        ring(f(0), 0.03, 0, 0.009, 0.007),
      ],
    },
    {
      region: 'upperArm',
      fur: 'upperArm',
      lay: 1,
      caps: 'both',
      rings: [
        ring(f(1), -0.005, 0, 0.008, 0.007),
        ring(f(1), 0.006, 0, 0.0105, 0.0085),
        ring(f(1), 0.022, 0, 0.0085, 0.0072),
        ring(f(1), 0.0365, 0, 0.006, 0.0056),
        ring(f(1), 0.041, 0, 0.004, 0.004),
      ],
    },
    {
      region: 'forearm',
      fur: 'forearm',
      lay: 1,
      caps: 'both',
      rings: [
        ring(f(2), -0.003, 0, 0.0055, 0.005),
        ring(f(2), 0.006, 0, 0.0062, 0.0055),
        ring(f(2), 0.02, 0, 0.0048, 0.0045),
        ring(f(2), 0.033, 0, 0.0033, 0.0036),
        ring(f(2), 0.037, 0, 0.003, 0.0036),
      ],
    },
    {
      region: 'hand',
      fur: 'hand',
      lay: 1,
      caps: 'both',
      rings: [
        ring(f(3), -0.002, 0, 0.0028, 0.0036),
        ring(f(3), 0.006, 0, 0.003, 0.0058),
        ring(f(3), 0.012, -0.0005, 0.0026, 0.0068),
      ],
    },
    ...digits(f(3), 0.01, 0.018, 0.0036, 0.0054, 0.002),
  ];
}

/** Schwanzrübe mit Unterwolle; die langen Fahnenhaare kommen als Fellsträhnen hinzu. */
function tail() {
  const radius = (q) => 0.0085 + 0.0055 * Math.sin(Math.PI * Math.min(1, q * 1.15)) - 0.004 * q * q;
  const rings = [];
  for (let i = 0; i <= TAIL_SEGMENT_COUNT; i++) {
    const r = radius(i / TAIL_SEGMENT_COUNT);
    rings.push(ring(FRAME.tail(i), 0, 0, r, r));
  }
  rings.push(ring(FRAME.tail(TAIL_SEGMENT_COUNT), 0.008, 0, 0.002, 0.002));
  return { region: 'tail', fur: 'tail', lay: 1, caps: 'both', rings };
}

/** Haselnuss: rundlich, mit stumpfer Spitze und hellem Nabel am breiten Ende. */
function nut() {
  const half = HAZELNUT.length / 2;
  const radius = HAZELNUT.diameter / 2;
  const rings = [];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = -half + 2 * half * t;
    const profile = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.8)), 0.62);
    const r = Math.max(radius * profile, 0.0005);
    rings.push(ring(FRAME.nut, x, 0, r, r));
  }
  return { region: 'nut', material: MATERIAL.nut, caps: 'both', rings };
}

/** Alle Körperteile. Regionen bestimmen Fellfarbe und Felllänge. */
export function createBodyLofts() {
  return [
    tail(),
    trunk(),
    ...hindLimb(0),
    ...hindLimb(1),
    ...foreLimb(0),
    ...foreLimb(1),
    ...head(),
    ear(FRAME.earLeft, 1),
    ear(FRAME.earRight, -1),
    nut(),
  ];
}

/**
 * Ansatzpunkte der Tasthaare auf dem Vibrissenpolster im Kopfsystem: [x, y, z-Betrag].
 * Die Haare stehen als Fächer schräg nach hinten-außen ab.
 */
export const WHISKER_ROOTS = Object.freeze([
  [0.0465, -0.007, 0.0068],
  [0.0455, -0.0086, 0.0072],
  [0.0473, -0.0084, 0.0064],
  [0.0446, -0.0066, 0.0076],
  [0.0462, -0.01, 0.0068],
  [0.0444, -0.0096, 0.0076],
  [0.048, -0.0098, 0.0058],
]);

/** Lage von Auge und Ohr für Fellzeichnung, Ohrpinsel und Tasthaare. */
export const HEAD_MARKS = Object.freeze({
  /** Punkt auf der Hautoberfläche über der Augenmitte [x, y, z-Betrag]. */
  eye: [EYE.centre[0], EYE.centre[1], 0.0135],
  eyeRadius: EYE.radius,
  earLength: EAR_PROFILE[EAR_PROFILE.length - 1][0],
  /** Mittlere Höhe der Tasthaarreihen im Kopfsystem [m]. */
  whiskerRowY: -0.0085,
});

/** Vorder- und Hinterkante der Ohrmuschel an der Stelle x des Ohrsystems: [vorn, hinten]. */
export function earEdgesAt(x) {
  const [, front, rear] = stationAt(EAR_PROFILE, x);
  return [front, rear];
}
