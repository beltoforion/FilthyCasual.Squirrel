// Gelände der Videoszene "Hüpfendes Eichhörnchen in Zeitlupe": Das Tier springt von einem
// waagrechten Zweig am Rand der rechten Baumkrone zur Spitze eines dürren Asts, der schräg
// aus der linken Krone ragt, und läuft kopfvoran an ihm hinab.
//
// Maße aus den Einzelbildern des Videos (Bildbreite ≈ 1,3 m, gemessen an der Länge des
// Tiers): Lücke zwischen Absprung und Astspitze ≈ 0,85 m, Astspitze etwa auf Höhe des
// Absprungs, Ast fällt unter ≈ 55° zur Krone hin ab. Die Flugphase dauert im Video
// 0,4–0,45 s (18 Bilder zu 0,25 s bei 10 % Geschwindigkeit).
//
// Die ganze Szene liegt hoch über y = 0, weil die Schwanzphysik dort einen Boden annimmt.
// Koordinaten wie in der Studie: x nach rechts, y nach oben, z vom Betrachter weg [m].

import { rad } from '../core/math.js';
import { Track } from '../world/terrain.js';

/** Höhe der Astspitze über dem gedachten Boden [m]. */
export const CANOPY_HEIGHT = 4;

/** Dürrer Ast der linken Krone: Spitze, Neigung und Länge bis in die Krone. */
export const LANDING_BRANCH = Object.freeze({
  tip: Object.freeze([0, CANOPY_HEIGHT]),
  /** Neigung gegen die Waagrechte; der Ast fällt von der Spitze nach links unten ab. */
  slope: rad(55),
  length: 0.82,
  /** Halbmesser an der Spitze und am Ansatz in der Krone [m]. */
  radiusTip: 0.006,
  radiusBase: 0.022,
});

/** Waagrechter Zweig am Rand der rechten Krone, von dem das Tier abspringt. */
export const LAUNCH_TWIG = Object.freeze({
  /** Vorderes (linkes) Ende und hinteres Ende der Oberseite [m]. */
  from: Object.freeze([0.86, CANOPY_HEIGHT + 0.02]),
  to: Object.freeze([1.48, CANOPY_HEIGHT + 0.035]),
  radius: 0.014,
});

/** Blickrichtung des Tiers in der ganzen Szene: nach links (−x). */
export const HEADING = -1;

const branchBase = () => {
  const { tip, slope, length } = LANDING_BRANCH;
  return [tip[0] - Math.cos(slope) * length, tip[1] - Math.sin(slope) * length];
};

/**
 * Gelände für die Simulation. Bahnen werden so durchlaufen, dass die Oberfläche rechts
 * liegt: Der Ast läuft deshalb vom Ansatz zur Spitze (+s nach rechts oben), die
 * Flächennormale zeigt nach links oben; das Tier blickt auf beiden Bahnen gegen +s.
 */
export function createBranchLayout() {
  const branch = new Track({
    id: 'branch',
    vertices: [branchBase(), LANDING_BRANCH.tip.slice()],
    kinds: ['level'],
    halfDepths: [LANDING_BRANCH.radiusBase],
  });
  branch.limits = { hind: [0.03, branch.length - 0.012], front: [0.03, branch.length - 0.01] };

  const launch = new Track({
    id: 'launch',
    vertices: [LAUNCH_TWIG.from.slice(), LAUNCH_TWIG.to.slice()],
    kinds: ['level'],
    halfDepths: [LAUNCH_TWIG.radius * 2],
  });
  launch.limits = { hind: [0.02, launch.length - 0.02], front: [0.012, launch.length - 0.1] };

  const jump = Object.freeze({
    id: 'video-jump',
    from: 'launch',
    to: 'branch',
    heading: HEADING,
    takeoffFront: [0.012, 0.05],
    /** Die Vorderpfoten fassen kurz unterhalb der Spitze. */
    landingFront: branch.length - 0.03,
    /** Scheitel der Flugbahn über dem höheren Endpunkt; ergibt ≈ 0,42 s Flugzeit. */
    apexClearance: 0.2,
  });

  return {
    tracks: [launch, branch],
    jumpLinks: [jump],
    obstacles: [],
    start: { trackId: 'launch', s: 0.15, heading: HEADING },
  };
}

/** Punkt der Astoberseite im Abstand `fromTip` von der Spitze [m]. */
export function branchPointFromTip(fromTip) {
  const { tip, slope } = LANDING_BRANCH;
  return [tip[0] - Math.cos(slope) * fromTip, tip[1] - Math.sin(slope) * fromTip];
}

export { branchBase };
