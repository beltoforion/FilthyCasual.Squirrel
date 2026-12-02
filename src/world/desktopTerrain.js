// Gelände der Schreibtischfassung: Der Bildschirmrand und die Fenster werden zu Bahnen.
//
// Annahmen:
//   – Das Tier bewegt sich vor allen Fenstern. Der untere Bildschirmrand ist der Boden,
//     die seitlichen Ränder sind kletterbare Wände.
//   – Ein Fenster ist ein Rahmen vor der Wand: Auf seiner Oberkante läuft das Tier, an
//     seinen Seitenkanten klettert es. Die Unterkante trägt nicht.
//   – Es zählt nur, was sichtbar ist: Wo ein weiter vorn liegendes Fenster eine Kante
//     verdeckt, endet die Bahn.
//   – Von Bahn zu Bahn führen Sprünge. Abgesprungen wird immer von einer waagrechten
//     Fläche; gelandet wird auf einer Oberkante oder als Klammersprung an einer
//     Seitenkante. Ob ein Sprung möglich ist, entscheidet die nötige Absprunggeschwindigkeit.
//   – Eine Seitenkante zählt auch ohne begehbare Oberkante (etwa bei einem Fenster, das bis
//     an den oberen Bildschirmrand reicht). Von ihrem unteren Ende lässt sich das Tier auf
//     die nächste Fläche darunter fallen.
//
// Alle Maße in Metern, y nach oben, Boden bei y = 0, linker Bildschirmrand bei x = 0.

import { Track, findLandingBelow } from './terrain.js';

/** Einstellgrößen des Schreibtischgeländes. Längen in m, Geschwindigkeiten in m/s. */
export const DESKTOP = Object.freeze({
  /** Freier Raum über einer Oberkante, den das stehende Tier samt Ohren braucht. */
  headroom: 0.13,
  /** Kürzeste sichtbare Oberkante bzw. Seitenkante, die als Bahn zählt. */
  minTopLength: 0.32,
  minSideLength: 0.26,
  /** Halbe Tiefe einer Fensterkante quer zur Bildebene (Griffbreite der Pfoten). */
  edgeHalfDepth: 0.045,
  /** Abstand des Aufsetzpunkts der Vorderpfoten vom Ende einer Oberkante. */
  landingInset: 0.18,
  /** Beim Klammersprung greifen die Vorderpfoten mindestens so weit über dem unteren Kantenende … */
  clingAboveEnd: 0.17,
  /** … und so weit unter der oberen Ecke. */
  clingBelowCorner: 0.1,
  /** Länge des Bereichs am unteren Ende einer Seitenkante, in dem sich das Tier fallen lässt. */
  dropZoneLength: 0.3,
  /** Geschwindigkeit, mit der es sich dabei von der Kante abstößt. */
  dropPushSpeed: 0.4,
  /** Abstand von den Bildschirmwänden, in dem am Boden weder abgesprungen noch gelandet wird. */
  wallMargin: 0.3,
  /**
   * Größte Absprunggeschwindigkeit. Baumhörnchen erreichen beim Absprung 3–4 m/s und mehr
   * (Boulinguez-Ambroise et al. 2023); das ergibt hier etwa 0,85 m Höhe oder 1,6 m Weite.
   */
  launchSpeedMax: 4.2,
  /** Scheitel der Flugbahn über dem höheren Endpunkt: mindestens dies, bei weiten Sprüngen ein Anteil der Weite. */
  apexClearanceMin: 0.04,
  apexPerDistance: 0.16,
  /** So hoch fliegt die Rumpfmitte mindestens über eine Kante, auf deren Fläche sie landet. */
  edgeClearance: 0.085,
  gravity: 9.81,
});

const EPS = 0.002;

/** Teile von [low, high], die von keinem der Abschnitte in `covers` überdeckt werden. */
function visibleParts(low, high, covers) {
  let parts = [[low, high]];
  for (const [c0, c1] of covers) {
    const next = [];
    for (const [a, b] of parts) {
      if (c1 <= a || c0 >= b) next.push([a, b]);
      else {
        if (c0 > a) next.push([a, c0]);
        if (c1 < b) next.push([c1, b]);
      }
    }
    parts = next;
  }
  return parts;
}

const round3 = (value) => Math.round(value * 1000) / 1000;

/**
 * Bahnen eines Fensters aus seinen sichtbaren Kanten. `above` sind die Fenster, die vor ihm
 * liegen. Jeder Abschnitt einer Seitenkante trägt `face`: -1 für die linke, +1 für die
 * rechte Kante (Richtung, in die ihre Fläche zeigt).
 */
function windowTracks(win, above, desk) {
  const D = DESKTOP;
  const top = win.top;
  const box = { min: [win.left, win.bottom, -D.edgeHalfDepth], max: [win.right, top, D.edgeHalfDepth] };
  const make = (suffix, vertices, kinds, faces, limits) => {
    const track = new Track({
      id: `win:${win.id}:${suffix}`,
      vertices,
      kinds,
      halfDepths: kinds.map(() => D.edgeHalfDepth),
      perch: 0.45,
      obstacles: [box],
      anchor: [win.left, top],
      // Form relativ zur Fensterecke: bleibt beim bloßen Verschieben gleich.
      shapeKey: kinds.join() + '|' + vertices.map(([x, y]) => `${round3(x - win.left)},${round3(y - top)}`).join(';'),
    });
    track.segments.forEach((segment, i) => (segment.face = faces[i]));
    if (limits) track.limits = limits(track.length);
    return track;
  };

  // Sichtbare Abschnitte der Oberkante; sie trägt nur, wenn darüber Platz für das Tier ist.
  const tops =
    top > desk.height - D.headroom || top < D.headroom
      ? []
      : visibleParts(
          Math.max(win.left, 0),
          Math.min(win.right, desk.width),
          above.filter((o) => o.bottom < top - EPS && o.top > top + EPS).map((o) => [o.left, o.right]),
        ).filter(([a, b]) => b - a >= D.minTopLength);
  // Sichtbare Abschnitte einer Seitenkante als [unten, oben].
  const sideParts = (x) =>
    x < 0.03 || x > desk.width - 0.03 // fällt mit der Bildschirmwand zusammen
      ? []
      : visibleParts(
          Math.max(win.bottom, 0),
          Math.min(top, desk.height - 0.02),
          above.filter((o) => o.left < x - EPS && o.right > x + EPS).map((o) => [o.bottom, o.top]),
        ).filter(([a, b]) => b - a >= D.minSideLength);
  const leftParts = sideParts(win.left);
  const rightParts = sideParts(win.right);
  const reachesCorner = (parts) => parts.find(([, b]) => Math.abs(b - top) < EPS) ?? null;
  const used = new Set();

  // Oberkanten, an den Fensterecken samt der anschließenden Seitenkante.
  const tracks = tops.map(([a, b], index) => {
    const left = Math.abs(a - win.left) < EPS ? reachesCorner(leftParts) : null;
    const right = Math.abs(b - win.right) < EPS ? reachesCorner(rightParts) : null;
    const vertices = [];
    const kinds = [];
    const faces = [];
    if (left) {
      used.add(left);
      vertices.push([a, left[0]]);
      kinds.push('trunk');
      faces.push(-1);
    }
    vertices.push([a, top], [b, top]);
    kinds.push('level');
    faces.push(0);
    if (right) {
      used.add(right);
      vertices.push([b, right[0]]);
      kinds.push('trunk');
      faces.push(1);
    }
    return make(String(index), vertices, kinds, faces);
  });

  // Übrige Seitenkanten als eigene Bahnen. Am oberen Ende bleibt Platz für den Kopf.
  const headSpace = 0.09;
  leftParts.forEach(([low, high], index) => {
    if (used.has(leftParts[index])) return;
    tracks.push(
      make(`L${index}`, [[win.left, low], [win.left, high]], ['trunk'], [-1], (length) => ({
        hind: [0.02, length - 0.02],
        front: [0.02, length - headSpace],
      })),
    );
  });
  rightParts.forEach(([low, high], index) => {
    if (used.has(rightParts[index])) return;
    tracks.push(
      make(`R${index}`, [[win.right, high], [win.right, low]], ['trunk'], [1], (length) => ({
        hind: [0.02, length - 0.02],
        front: [headSpace, length - 0.02],
      })),
    );
  });
  return tracks;
}

/** Boden und Bildschirmwände als eine Bahn: linke Wand hinab, Boden, rechte Wand hinauf. */
function groundTrack(desk) {
  const wallTop = desk.height - DESKTOP.headroom;
  const track = new Track({
    id: 'ground',
    vertices: [
      [0, wallTop],
      [0, 0],
      [desk.width, 0],
      [desk.width, wallTop],
    ],
    kinds: ['trunk', 'level', 'trunk'],
    halfDepths: [DESKTOP.edgeHalfDepth, Infinity, DESKTOP.edgeHalfDepth],
    obstacles: [],
    anchor: [0, 0],
    shapeKey: `ground|${round3(desk.width)}x${round3(desk.height)}`,
  });
  track.limits = { hind: [0.06, track.length - 0.06], front: [0.1, track.length - 0.1] };
  return track;
}

/**
 * Flug von (0, 0) nach (dx, dy) mit dem Scheitel `clearance` über dem höheren Endpunkt.
 * @returns {{speed:number, vx:number, vy:number, duration:number}}
 */
function ballistic(dx, dy, clearance) {
  const g = DESKTOP.gravity;
  const apex = Math.max(0, dy) + clearance;
  const rise = Math.sqrt((2 * apex) / g);
  const fall = Math.sqrt((2 * (apex - dy)) / g);
  const duration = rise + fall;
  const vx = dx / duration;
  const vy = g * rise;
  return { speed: Math.hypot(vx, vy), vx, vy, duration };
}

/**
 * Kleinste Scheitelüberhöhung, mit der ein Sprung gelingt: Die Absprunggeschwindigkeit
 * bleibt im Rahmen, und die Rumpfmitte fliegt hoch genug über die Kante `edge`.
 * @param {number[]} start  Rumpfmitte beim Abheben
 * @param {number[]} end    Rumpfmitte beim ersten Kontakt
 * @param {number} heading  Flugrichtung (+1/-1)
 * @param {number[]|null} edge  Kante, über die der Flug führt
 * @returns {{clearance:number, speed:number}|null}
 */
function solveJump(start, end, heading, edge) {
  const D = DESKTOP;
  const dx = heading * (end[0] - start[0]);
  const dy = end[1] - start[1];
  if (dx < 0.08) return null;
  const least = Math.max(D.apexClearanceMin, D.apexPerDistance * dx);
  for (let clearance = least; clearance <= least + 0.5; clearance += 0.03) {
    const flight = ballistic(dx, dy, clearance);
    if (flight.speed > D.launchSpeedMax) continue;
    if (edge) {
      const t = (heading * (edge[0] - start[0])) / flight.vx;
      if (t > 0 && t < flight.duration) {
        const y = start[1] + flight.vy * t - 0.5 * D.gravity * t * t;
        if (y < edge[1] + D.edgeClearance) continue;
      }
    }
    return { clearance, speed: flight.speed };
  }
  return null;
}

/** Ungefähre Lage der Rumpfmitte über dem Aufsetzpunkt der Vorderpfoten beim Abheben und Landen. */
const TAKEOFF_CENTRE = Object.freeze([0, 0.11]);
const LANDING_CENTRE_LEVEL = Object.freeze([-0.07, 0.09]); // hinter und über dem Aufsetzpunkt
const LANDING_CENTRE_TRUNK = Object.freeze([-0.09, -0.07]); // vor der Wand und unter den Vorderpfoten

/** Waagrechte Abschnitte und sichtbare Seitenkanten aller Bahnen als Absprung- und Landestellen. */
function collectSites(tracks, desk) {
  const levels = [];
  const sides = [];
  for (const track of tracks) {
    track.segments.forEach((segment) => {
      if (segment.kind === 'level') {
        const ground = track.id === 'ground';
        levels.push({
          track,
          segment,
          y: segment.a[1],
          x0: segment.a[0],
          x1: segment.b[0],
          // Bereich, in dem die Schulter stehen darf.
          free: ground
            ? [DESKTOP.wallMargin, desk.width - DESKTOP.wallMargin]
            : [segment.a[0] + 0.015, segment.b[0] - 0.015],
          ground,
        });
      } else if (segment.face) {
        // Linke Seitenkante: Bahn läuft aufwärts, Anflug von links. Rechte: abwärts, Anflug von rechts.
        sides.push({
          track,
          segment,
          x: segment.a[0],
          low: Math.min(segment.a[1], segment.b[1]),
          high: Math.max(segment.a[1], segment.b[1]),
          face: segment.face,
          heading: -segment.face,
          sAtY: (y) => segment.s0 + Math.abs(y - segment.a[1]),
        });
      }
    });
  }
  return { levels, sides };
}

const sAtX = (site, x) => site.segment.s0 + (x - site.segment.a[0]);

/** Sprungverbindungen zwischen allen Bahnen des Schreibtischs. */
function buildJumpLinks(tracks, desk) {
  const D = DESKTOP;
  const { levels, sides } = collectSites(tracks, desk);
  const links = [];

  /** Besten der Kandidaten { takeoffX, landingS, start, end, edge } als Verbindung eintragen. */
  const connect = (from, toTrack, heading, name, candidates) => {
    let best = null;
    for (const candidate of candidates) {
      const jump = solveJump(candidate.start, candidate.end, heading, candidate.edge ?? null);
      if (jump && (!best || jump.speed < best.jump.speed)) best = { candidate, jump };
    }
    if (!best) return;
    const s = sAtX(from, best.candidate.takeoffX);
    // Am Ende einer Oberkante steht die Schulter kurz vor der Kante, sonst frei auf der Fläche.
    const zone = best.candidate.atEnd
      ? heading > 0
        ? [s - 0.035, s]
        : [s, s + 0.035]
      : [s - 0.03, s + 0.03];
    links.push(
      Object.freeze({
        id: `${from.track.id}>${toTrack.id}:${name}`,
        from: from.track.id,
        to: toTrack.id,
        heading,
        takeoffFront: zone,
        landingFront: best.candidate.landingS,
        apexClearance: best.jump.clearance,
      }),
    );
  };

  /** Mögliche Absprungstellen auf `from`, um einen Punkt bei x = `targetX` in Richtung `heading` anzufliegen. */
  const takeoffs = (from, heading, targetX, distances) => {
    const options = [];
    const end = heading > 0 ? from.free[1] : from.free[0];
    // Vom Ende der Fläche, wenn es vor dem Ziel liegt …
    if (!from.ground && heading * (targetX - end) > 0.06) options.push({ x: end, atEnd: true });
    // … oder aus passendem Abstand, wenn die Fläche unter dem Ziel durchläuft.
    for (const distance of distances) {
      const x = targetX - heading * distance;
      if (x >= from.free[0] && x <= from.free[1] && heading * (end - x) > 0.02) options.push({ x, atEnd: false });
    }
    return options;
  };

  for (const from of levels) {
    const startOf = (x) => [x + TAKEOFF_CENTRE[0], from.y + TAKEOFF_CENTRE[1]];

    // --- auf eine andere waagrechte Fläche ---------------------------------------------
    for (const to of levels) {
      if (to.track === from.track) continue;
      for (const heading of [1, -1]) {
        const candidates = [];
        // (a) über das nahe Ende der Zielfläche hinweg auf ihre Oberkante
        if (!to.ground) {
          const nearEnd = heading > 0 ? to.x0 : to.x1;
          const landingX = nearEnd + heading * D.landingInset;
          if (to.x1 - to.x0 >= 2 * D.landingInset - EPS) {
            for (const takeoff of takeoffs(from, heading, nearEnd, [0.16, 0.24, 0.34, 0.46, 0.6, 0.8])) {
              candidates.push({
                takeoffX: takeoff.x,
                atEnd: takeoff.atEnd,
                landingS: sAtX(to, landingX),
                start: startOf(takeoff.x),
                end: [landingX + heading * LANDING_CENTRE_LEVEL[0], to.y + LANDING_CENTRE_LEVEL[1]],
                edge: [nearEnd, to.y],
              });
            }
          }
        }
        // (b) vom Ende der eigenen Fläche hinab auf eine tiefer liegende, die darunter durchläuft
        if (!from.ground && to.y < from.y - 0.03) {
          const end = heading > 0 ? from.free[1] : from.free[0];
          const low = (to.ground ? D.wallMargin : to.x0 + D.landingInset) - EPS;
          const high = (to.ground ? desk.width - D.wallMargin : to.x1 - D.landingInset) + EPS;
          for (const distance of [0.22, 0.32, 0.45, 0.6, 0.8]) {
            const landingX = end + heading * distance;
            if (landingX < low || landingX > high) continue;
            candidates.push({
              takeoffX: end,
              atEnd: true,
              landingS: sAtX(to, landingX),
              start: startOf(end),
              end: [landingX + heading * LANDING_CENTRE_LEVEL[0], to.y + LANDING_CENTRE_LEVEL[1]],
            });
          }
        }
        connect(from, to.track, heading, heading > 0 ? 'rechts' : 'links', candidates);
      }
    }

    // --- als Klammersprung an eine Seitenkante ----------------------------------------
    for (const side of sides) {
      if (side.track === from.track) continue;
      const heading = side.heading;
      const low = side.low + D.clingAboveEnd;
      const high = side.high - D.clingBelowCorner;
      if (high < low) continue;
      const candidates = [];
      const heights = new Set([Math.min(Math.max(from.y + 0.22, low), high), low]);
      for (const y of heights) {
        for (const takeoff of takeoffs(from, heading, side.x, [0.16, 0.22, 0.3, 0.42, 0.56])) {
          candidates.push({
            takeoffX: takeoff.x,
            atEnd: takeoff.atEnd,
            landingS: side.sAtY(y),
            start: startOf(takeoff.x),
            end: [side.x + heading * LANDING_CENTRE_TRUNK[0], y + LANDING_CENTRE_TRUNK[1]],
          });
        }
      }
      connect(from, side.track, heading, heading > 0 ? 'seite-links' : 'seite-rechts', candidates);
    }
  }

  // --- von einer Seitenkante fallen lassen -------------------------------------------
  // Am unteren Ende der Kante stößt sich das Tier leicht ab und fällt auf die Fläche
  // darunter. Die Blickrichtung ist dabei gleichgültig (heading 0).
  for (const side of sides) {
    const length = Math.min(D.dropZoneLength, side.high - side.low - 0.05);
    const zone = [side.sAtY(side.low + 0.03), side.sAtY(side.low + length)].sort((a, b) => a - b);
    const from = [side.x + side.face * 0.055, side.low + length / 2];
    const landing = findLandingBelow(
      tracks.filter((track) => track !== side.track),
      from,
      [side.face * D.dropPushSpeed, 0],
      0,
      D.gravity,
    );
    if (!landing) continue;
    links.push(
      Object.freeze({
        id: `${side.track.id}>${landing.trackId}:fallen-${side.face < 0 ? 'links' : 'rechts'}`,
        from: side.track.id,
        to: landing.trackId,
        heading: 0,
        drop: Object.freeze({ velocity: Object.freeze([side.face * D.dropPushSpeed, 0]) }),
        takeoffFront: zone,
        landingFront: landing.s,
      }),
    );
  }
  return links;
}

/**
 * Layout aus Bildschirm und Fenstern.
 * @param {object} desk
 * @param {number} desk.width   Breite der Arbeitsfläche [m]
 * @param {number} desk.height  Höhe der Arbeitsfläche über dem Boden [m]
 * @param {Array<{id:string|number, left:number, right:number, bottom:number, top:number}>} desk.windows
 *        sichtbare Fenster von hinten nach vorn
 * @returns {{tracks:Track[], jumpLinks:object[], obstacles:object[], start:object}}
 */
export function buildDesktopLayout(desk) {
  const ground = groundTrack(desk);
  const tracks = [ground];
  desk.windows.forEach((win, index) => {
    if (win.right - win.left < DESKTOP.minTopLength || win.top - win.bottom < 0.05) return;
    tracks.push(...windowTracks(win, desk.windows.slice(index + 1), desk));
  });
  const floor = ground.segments[1];
  return {
    tracks,
    jumpLinks: buildJumpLinks(tracks, desk),
    obstacles: [],
    start: { trackId: 'ground', s: floor.s0 + (desk.startX ?? desk.width / 2), heading: 1 },
    freeApproach: true,
  };
}

/**
 * Bildschirmrechtecke (Pixel, y nach unten) in das Maß des Geländes umrechnen.
 * @param {Array<{id, x, y, width, height}>} rects  Fenster von hinten nach vorn [px]
 * @param {{x:number, y:number, width:number, height:number}} area  Arbeitsfläche [px]
 * @param {number} pixelsPerMeter
 */
export function deskFromPixels(rects, area, pixelsPerMeter) {
  const floor = area.y + area.height;
  return {
    width: area.width / pixelsPerMeter,
    height: area.height / pixelsPerMeter,
    windows: rects.map((rect) => ({
      id: rect.id,
      left: (rect.x - area.x) / pixelsPerMeter,
      right: (rect.x + rect.width - area.x) / pixelsPerMeter,
      bottom: (floor - (rect.y + rect.height)) / pixelsPerMeter,
      top: (floor - rect.y) / pixelsPerMeter,
    })),
  };
}
