// Maße des Testraums. Alle Längen in Metern.
// Ursprung: Boden an der linken Raumgrenze, x nach rechts, y nach oben,
// z vom Betrachter weg. Das Tier bewegt sich in der Ebene z = 0.

export const ROOM = Object.freeze({
  /** Sichtbarer Ausschnitt, den die Kamera immer vollständig zeigt. */
  view: Object.freeze({ xMin: -0.06, xMax: 3.06, yMin: -0.2, yMax: 1.18 }),
  /** Abstand der Rückwand hinter der Bewegungsebene. */
  wallZ: 0.6,
  /** Linkes Ende der freien Laufstrecke. */
  runStartX: 0.06,
});

/** Senkrechter, griffiger Pfosten am Ende der Laufstrecke. */
export const POST = Object.freeze({
  xLeft: 1.4,
  xRight: 1.52,
  height: 0.75,
  halfDepth: 0.06,
});

/** Zwei versetzte Podeste; zwischen ihnen liegt eine 0,30 m breite Lücke. */
export const PODESTS = Object.freeze([
  Object.freeze({ id: 'podestA', xLeft: 1.86, xRight: 2.2, height: 0.28, halfDepth: 0.16 }),
  Object.freeze({ id: 'podestB', xLeft: 2.5, xRight: 2.84, height: 0.44, halfDepth: 0.16 }),
]);

/** Startposition: x des Beckens, Blickrichtung +1 = nach rechts. */
export const START = Object.freeze({ trackId: 'ground', x: 0.3, heading: 1 });

/** Ruhepunkt der Haselnuss auf der Laufstrecke. */
export const NUT_HOME = Object.freeze({ x: 0.88 });

/**
 * Haselnuss (Corylus avellana) in der Schale: etwa 18 mm lang und 15 mm dick.
 * Sie liegt auf der Seite, ihr Mittelpunkt also einen halben Durchmesser über dem Boden.
 */
export const HAZELNUT = Object.freeze({ length: 0.018, diameter: 0.015 });

/** Achsparallele Quader aller festen Hindernisse (für Schwanzkontakte und Schatten). */
export const OBSTACLE_BOXES = Object.freeze([
  Object.freeze({
    id: 'post',
    min: [POST.xLeft, 0, -POST.halfDepth],
    max: [POST.xRight, POST.height, POST.halfDepth],
  }),
  ...PODESTS.map((podest) =>
    Object.freeze({
      id: podest.id,
      min: [podest.xLeft, 0, -podest.halfDepth],
      max: [podest.xRight, podest.height, podest.halfDepth],
    }),
  ),
]);
