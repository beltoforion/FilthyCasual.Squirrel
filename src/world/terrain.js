// Begehbares Gelände als Profilkurven in der Bewegungsebene (x, y).
//
// Eine Bahn ("Track") ist ein Polygonzug, den das Tier zu Fuß abläuft. Sie wird so
// durchlaufen, dass die feste Oberfläche rechts liegt; die Flächennormale zeigt daher
// immer nach links von der Laufrichtung +s. Bahnen sind untereinander nur über
// Sprungverbindungen erreichbar.
//
// Das Gelände selbst ist austauschbar: Ein "Layout" nennt Bahnen, Sprungverbindungen,
// Hindernisse und den Startpunkt. Ohne Angabe gilt der Testraum der Studie; dort führt
// die Hauptbahn vom Boden die linke Pfostenseite hinauf, über die Oberkante, die rechte
// Seite hinab und weiter bis vor das erste Podest. Die Schreibtischfassung baut ihr
// Layout aus den Fenstern (world/desktopTerrain.js) und tauscht es zur Laufzeit aus.

import { clamp, hermite, smoothstep } from '../core/math.js';
import { OBSTACLE_BOXES, POST, PODESTS, ROOM, START } from './testRoom.js';

/** Halbe Länge der Übergangszone an einer Außenkante (z. B. Pfostenoberkante) [m]. */
const CONVEX_ZONE_M = 0.06;
/** Halbe Länge der Übergangszone an einer Innenkante (Boden trifft Pfosten) [m]. */
const CONCAVE_ZONE_M = 0.12;
/** Stützstellen, mit denen die Bogenlänge einer Eckrundung abgetastet wird. */
const CORNER_SAMPLES = 16;

export class Track {
  /**
   * @param {object} spec
   * @param {string} spec.id
   * @param {number[][]} spec.vertices  Eckpunkte [x, y] in Metern
   * @param {('level'|'trunk')[]} spec.kinds  Art jedes Abschnitts: waagrecht begehbar oder senkrecht kletterbar
   * @param {{hind:number[], front:number[]}} spec.limits  zulässige s-Bereiche für Becken und Schulter
   * @param {number[]} [spec.halfDepths]  halbe Tiefe jedes Abschnitts quer zur Bildebene [m];
   *                                      Pfoten greifen nur innerhalb dieser Breite
   * @param {number} [spec.perch]         0…1: wie aufgerichtet das Tier hier im Stand sitzt
   * @param {object[]} [spec.obstacles]   Quader, mit denen der Schwanz auf dieser Bahn Kontakt hat
   *                                      (ohne Angabe gelten die Hindernisse des Geländes)
   * @param {number[]} [spec.anchor]      Bezugspunkt eines beweglichen Trägers (Fensterecke) [m]
   * @param {string} [spec.shapeKey]      Form relativ zum Bezugspunkt; bleibt sie gleich, hat sich
   *                                      der Träger nur verschoben und das Tier fährt mit
   */
  constructor({ id, vertices, kinds, limits, halfDepths, perch = 0, obstacles, anchor, shapeKey }) {
    this.id = id;
    this.perch = perch;
    this.obstacles = obstacles;
    this.anchor = anchor;
    this.shapeKey = shapeKey;
    this.segments = [];
    let s = 0;
    for (let i = 0; i < vertices.length - 1; i++) {
      const a = vertices[i];
      const b = vertices[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy);
      const tangent = [dx / len, dy / len];
      this.segments.push({
        index: i,
        a,
        b,
        s0: s,
        s1: s + len,
        length: len,
        tangent,
        normal: [-tangent[1], tangent[0]],
        angle: Math.atan2(tangent[1], tangent[0]),
        kind: kinds[i],
        halfDepth: halfDepths?.[i] ?? Infinity,
      });
      s += len;
    }
    this.length = s;

    this.corners = [];
    for (let i = 1; i < this.segments.length; i++) {
      const before = this.segments[i - 1];
      const after = this.segments[i];
      const turn = before.tangent[0] * after.tangent[1] - before.tangent[1] * after.tangent[0];
      const concave = turn > 0; // Linksknick = Innenkante, weil die Normale links liegt
      const zone = Math.min(
        concave ? CONCAVE_ZONE_M : CONVEX_ZONE_M,
        before.length / 2,
        after.length / 2,
      );
      this.corners.push({ s: after.s0, point: after.a, before, after, concave, zone });
    }
    this.limits = limits ?? { hind: [0.02, s - 0.02], front: [0.02, s - 0.02] };
  }

  segmentAt(s) {
    const clamped = clamp(s, 0, this.length);
    for (const segment of this.segments) {
      if (clamped <= segment.s1) return segment;
    }
    return this.segments[this.segments.length - 1];
  }

  /** Punkt auf der Oberfläche samt Tangente (+s), Normale und Art des Abschnitts. */
  surfaceAt(s) {
    const segment = this.segmentAt(s);
    const along = clamp(s, 0, this.length) - segment.s0;
    return {
      point: [segment.a[0] + segment.tangent[0] * along, segment.a[1] + segment.tangent[1] * along],
      tangent: segment.tangent,
      normal: segment.normal,
      angle: segment.angle,
      kind: segment.kind,
      segment,
    };
  }

  /** Ecke, in deren Übergangszone s liegt, sonst null. */
  cornerZoneAt(s) {
    for (const corner of this.corners) {
      if (Math.abs(s - corner.s) < corner.zone) return corner;
    }
    return null;
  }

  /** Abstand entlang +s bis zur nächsten Ecke vor bzw. hinter s (Infinity, falls keine). */
  nextCorner(s, direction) {
    let best = null;
    for (const corner of this.corners) {
      const ahead = (corner.s - s) * direction;
      if (ahead > 0 && (!best || ahead < best.distance)) best = { corner, distance: ahead };
    }
    return best;
  }

  /**
   * Position eines Rumpfpunkts (Becken oder Schulter), der im Abstand `clearance`
   * über der Oberfläche geführt wird.
   *
   * Annahme: An Kanten läuft der Rumpf nicht um die scharfe Ecke, sondern auf einer
   * gerundeten Bahn. An einer Innenkante schneidet er die Ecke, an einer Außenkante
   * schwenkt er im Bogen um sie herum, sodass der Bauch die Kante nicht durchdringt.
   *
   * @param {number} s  Bahnparameter
   * @param {{level:number, trunk:number}} clearance  Abstand je Abschnittsart [m]
   * @returns {{point:number[], angle:number, trunk:number, inZone:boolean}}
   *   angle = Richtung der Bahn in +s, trunk = 0 (waagrecht) … 1 (am Stamm)
   */
  anchorAt(s, clearance) {
    const corner = this.cornerZoneAt(s);
    if (!corner) {
      const surface = this.surfaceAt(s);
      const d = clearance[surface.kind];
      return {
        point: [surface.point[0] + surface.normal[0] * d, surface.point[1] + surface.normal[1] * d],
        angle: surface.angle,
        trunk: surface.kind === 'trunk' ? 1 : 0,
        inZone: false,
      };
    }

    const { before, after, zone, point } = corner;
    const d1 = clearance[before.kind];
    const d2 = clearance[after.kind];
    // Start- und Endpunkt der Rundung auf den beiden versetzten Geraden …
    const start = [
      point[0] - before.tangent[0] * zone + before.normal[0] * d1,
      point[1] - before.tangent[1] * zone + before.normal[1] * d1,
    ];
    const end = [
      point[0] + after.tangent[0] * zone + after.normal[0] * d2,
      point[1] + after.tangent[1] * zone + after.normal[1] * d2,
    ];
    // … und ihr Schnittpunkt als doppelter Kontrollpunkt der kubischen Bézierkurve.
    const knee = [
      point[0] + before.normal[0] * d1 + after.normal[0] * d2,
      point[1] + before.normal[1] * d1 + after.normal[1] * d2,
    ];
    const bezier = (u) => {
      const a = (1 - u) ** 3;
      const b = 3 * u * (1 - u);
      const c = u ** 3;
      return [a * start[0] + b * knee[0] + c * end[0], a * start[1] + b * knee[1] + c * end[1]];
    };

    // Bogenlänge abtasten, damit der Rumpfpunkt die Rundung gleichmäßig durchläuft.
    const lengths = [0];
    let previous = start;
    for (let i = 1; i <= CORNER_SAMPLES; i++) {
      const p = bezier(i / CORNER_SAMPLES);
      lengths.push(lengths[i - 1] + Math.hypot(p[0] - previous[0], p[1] - previous[1]));
      previous = p;
    }
    const total = lengths[CORNER_SAMPLES];
    const tau = (s - (corner.s - zone)) / (2 * zone);
    // An den Zonenrändern soll die Geschwindigkeit an die Gerade anschließen (Steigung 1).
    const edgeSlope = Math.min(2 * zone, 2.5 * total);
    const arc = clamp(hermite(0, edgeSlope, total, edgeSlope, tau), 0, total);
    let k = 1;
    while (k < CORNER_SAMPLES && lengths[k] < arc) k++;
    const span = lengths[k] - lengths[k - 1] || 1;
    const u = (k - 1 + (arc - lengths[k - 1]) / span) / CORNER_SAMPLES;
    const p = bezier(u);
    const derivative = [
      -3 * (1 - u) ** 2 * start[0] + 3 * (1 - 2 * u) * knee[0] + 3 * u * u * end[0],
      -3 * (1 - u) ** 2 * start[1] + 3 * (1 - 2 * u) * knee[1] + 3 * u * u * end[1],
    ];
    const blend = smoothstep(0, 1, tau);
    const trunkBefore = before.kind === 'trunk' ? 1 : 0;
    const trunkAfter = after.kind === 'trunk' ? 1 : 0;
    return {
      point: p,
      angle: Math.atan2(derivative[1], derivative[0]),
      trunk: trunkBefore + (trunkAfter - trunkBefore) * blend,
      inZone: true,
    };
  }

  /** Nächster Punkt der Bahn zu einer Weltposition. */
  closestS(position) {
    let best = { s: 0, distance: Infinity };
    for (const segment of this.segments) {
      const along = clamp(
        (position[0] - segment.a[0]) * segment.tangent[0] +
          (position[1] - segment.a[1]) * segment.tangent[1],
        0,
        segment.length,
      );
      const px = segment.a[0] + segment.tangent[0] * along;
      const py = segment.a[1] + segment.tangent[1] * along;
      const distance = Math.hypot(position[0] - px, position[1] - py);
      if (distance < best.distance) best = { s: segment.s0 + along, distance };
    }
    return best;
  }

  /** Bahnparameter eines Punkts, der auf dem Abschnitt `index` bei Welt-x liegt. */
  sAtX(index, x) {
    const segment = this.segments[index];
    return segment.s0 + (x - segment.a[0]) * segment.tangent[0];
  }
}

// ---------------------------------------------------------------------------
// Aufbau des Testraums
// ---------------------------------------------------------------------------

const [podestA] = PODESTS;

/** Abschnitte der Hauptbahn in Laufrichtung +s. */
export const GROUND_SEGMENT = Object.freeze({
  run: 0,
  postLeft: 1,
  postTop: 2,
  postRight: 3,
  beyondPost: 4,
});

function buildTracks() {
  const ground = new Track({
    id: 'ground',
    vertices: [
      [ROOM.runStartX, 0],
      [POST.xLeft, 0],
      [POST.xLeft, POST.height],
      [POST.xRight, POST.height],
      [POST.xRight, 0],
      [podestA.xLeft, 0],
    ],
    kinds: ['level', 'trunk', 'level', 'trunk', 'level'],
    halfDepths: [Infinity, POST.halfDepth, POST.halfDepth, POST.halfDepth, Infinity],
  });
  // Vor der Podestwand braucht der Kopf Platz, hinter dem Becken das Hinterteil.
  ground.limits = {
    hind: [0.1, ground.length - 0.04],
    front: [0.1, ground.length - 0.1],
  };

  const tracks = { ground };
  for (const podest of PODESTS) {
    const track = new Track({
      id: podest.id,
      vertices: [
        [podest.xLeft, podest.height],
        [podest.xRight, podest.height],
      ],
      kinds: ['level'],
      halfDepths: [podest.halfDepth],
    });
    track.limits = { hind: [0.015, track.length - 0.015], front: [0.015, track.length - 0.015] };
    tracks[podest.id] = track;
  }
  return tracks;
}

/**
 * Sprungverbindungen zwischen den Bahnen. `takeoffFront` ist der Bereich, in dem die
 * Schulter beim Absprung stehen darf, `landingFront` der Punkt, an dem die Vorderpfoten
 * aufsetzen. Lücke A→B: 0,30 m weit und 0,16 m hoch; Pfostenkante→A: 0,34 m weit, 0,47 m tief.
 */
function buildJumpLinks(tracks) {
  const { ground } = tracks;
  const widthA = podestA.xRight - podestA.xLeft;
  const topEnd = ground.segments[GROUND_SEGMENT.postTop].s1;
  const floorBeyond = (x) => ground.sAtX(GROUND_SEGMENT.beyondPost, x);
  return [
    {
      id: 'floor-to-A',
      from: 'ground',
      to: 'podestA',
      heading: 1,
      takeoffFront: [floorBeyond(podestA.xLeft - 0.2), floorBeyond(podestA.xLeft - 0.1)],
      landingFront: 0.135,
    },
    {
      id: 'A-to-floor',
      from: 'podestA',
      to: 'ground',
      heading: -1,
      takeoffFront: [0.015, 0.05],
      landingFront: floorBeyond(podestA.xLeft - 0.17),
    },
    {
      id: 'post-to-A',
      from: 'ground',
      to: 'podestA',
      heading: 1,
      takeoffFront: [topEnd - 0.03, topEnd - 0.012],
      landingFront: 0.15,
    },
    {
      id: 'A-to-B',
      from: 'podestA',
      to: 'podestB',
      heading: 1,
      takeoffFront: [widthA - 0.05, widthA - 0.015],
      landingFront: 0.135,
    },
    {
      id: 'B-to-A',
      from: 'podestB',
      to: 'podestA',
      heading: -1,
      takeoffFront: [0.015, 0.05],
      landingFront: widthA - 0.135,
    },
  ].map((link) => Object.freeze(link));
}

/**
 * Standfläche unter einem Punkt: die höchste waagrechte Fläche, die ein fallendes Tier mit
 * seiner Seitwärtsgeschwindigkeit erreicht.
 * @param {Track[]} tracks
 * @param {number[]} point     Rumpfmitte [m]
 * @param {number[]} velocity  Geschwindigkeit beim Loslassen [m/s]
 * @param {number} heading     Blickrichtung des Tiers (+1/-1; 0, wenn sie noch offen ist)
 * @param {number} gravity     Erdbeschleunigung [m/s²]
 * @returns {{trackId:string, s:number}|null}  Aufsetzpunkt der Vorderpfoten
 */
export function findLandingBelow(tracks, point, velocity, heading, gravity) {
  const inset = 0.16; // die Schulter landet so weit vom Ende, dass der Rumpf dahinter Platz findet
  let best = null;
  for (const track of tracks) {
    for (const segment of track.segments) {
      if (segment.kind !== 'level' || segment.length < 2 * inset) continue;
      const y = segment.a[1];
      const drop = point[1] - y;
      if (drop < 0.03) continue;
      const time = (velocity[1] + Math.sqrt(velocity[1] ** 2 + 2 * gravity * drop)) / gravity;
      const wanted = point[0] + velocity[0] * time + heading * 0.06;
      const low = Math.min(segment.a[0], segment.b[0]) + inset;
      const high = Math.max(segment.a[0], segment.b[0]) - inset;
      const x = clamp(wanted, low, high);
      // Seitlich höchstens so weit ausweichen, wie das Tier im Fall noch steuern kann.
      if (Math.abs(x - wanted) > 0.12 + 0.25 * time) continue;
      if (!best || y > best.y) best = { trackId: track.id, s: segment.s0 + (x - segment.a[0]) * segment.tangent[0], y };
    }
  }
  return best && { trackId: best.trackId, s: best.s };
}

/** Layout des Testraums der Studie. */
export function createTestRoomLayout() {
  const tracks = buildTracks();
  const { ground } = tracks;
  // Auf der schmalen Pfostenoberkante setzt sich das Tier mit allen vier Pfoten hin;
  // auf den Podesten sitzt es etwas aufgerichtet.
  const postTop = ground.segments[GROUND_SEGMENT.postTop];
  postTop.narrowPerch = true;
  postTop.perch = 1;
  for (const podest of PODESTS) tracks[podest.id].perch = 0.45;
  return {
    tracks: Object.values(tracks),
    jumpLinks: buildJumpLinks(tracks),
    obstacles: OBSTACLE_BOXES,
    start: { trackId: START.trackId, s: ground.sAtX(GROUND_SEGMENT.run, START.x), heading: START.heading },
  };
}

/** Aufwand eines Sprungs gegenüber gelaufener Strecke bei der Wegwahl [m]. */
const JUMP_COST_M = 0.35;
/** Aufwand einer Wende vor dem ersten Sprung, wo Absprungstellen frei auf einer Fläche liegen [m]. */
const TURN_COST_M = 0.3;

export class Terrain {
  /**
   * @param {object} [layout]  { tracks: Track[], jumpLinks, obstacles, start }; ohne Angabe der Testraum
   */
  constructor(layout = createTestRoomLayout()) {
    /** Zählt jeden Austausch des Layouts; Zwischenergebnisse gelten nur für einen Stand. */
    this.revision = 0;
    this.setLayout(layout);
  }

  /** Gelände austauschen (Schreibtischfassung: Fenster wurden bewegt, geöffnet, geschlossen). */
  setLayout({ tracks, jumpLinks = [], obstacles = [], start = null, freeApproach = false }) {
    /**
     * true: Absprungstellen liegen frei auf einer Fläche und können von beiden Seiten
     * erreicht werden (Schreibtisch). Dann zählt bei der Wegwahl auch, wie oft das Tier
     * wenden muss, und es läuft sie so an, dass es in Sprungrichtung ankommt. Im Testraum
     * liegen alle Absprungstellen an einem Bahnende; dort genügt die einfache Regel.
     */
    this.freeApproach = freeApproach;
    this.tracks = Object.fromEntries(tracks.map((track) => [track.id, track]));
    this.jumpLinks = jumpLinks;
    this.obstacles = obstacles;
    this.start = start;
    this.linksFrom = new Map();
    jumpLinks.forEach((link, index) => {
      if (!this.linksFrom.has(link.from)) this.linksFrom.set(link.from, []);
      this.linksFrom.get(link.from).push(index);
    });
    this.reachable = new Map();
    this.revision++;
  }

  track(id) {
    return this.tracks[id];
  }

  /** Hindernisse, mit denen der Schwanz auf der angegebenen Bahn Kontakt haben kann. */
  obstaclesFor(trackId) {
    return this.tracks[trackId]?.obstacles ?? this.obstacles;
  }

  /** Alle Bahnen, die von `trackId` aus zu Fuß und über Sprünge erreichbar sind. */
  reachableFrom(trackId) {
    let found = this.reachable.get(trackId);
    if (found) return found;
    found = new Set([trackId]);
    const queue = [trackId];
    while (queue.length) {
      for (const index of this.linksFrom.get(queue.pop()) ?? []) {
        const next = this.jumpLinks[index].to;
        if (!found.has(next)) {
          found.add(next);
          queue.push(next);
        }
      }
    }
    this.reachable.set(trackId, found);
    return found;
  }

  /**
   * Erreichbarer Halt, der einer Zeigerposition am nächsten liegt. Liegt der Zeiger
   * in der Luft oder außerhalb des Geländes, ist das der nächste Punkt einer Bahn.
   * @param {number[]} position
   * @param {string} [fromTrackId]  nur Bahnen berücksichtigen, die von hier aus erreichbar sind
   */
  resolveHold(position, fromTrackId) {
    const allowed = fromTrackId && this.tracks[fromTrackId] ? this.reachableFrom(fromTrackId) : null;
    let best = null;
    for (const track of Object.values(this.tracks)) {
      if (allowed && !allowed.has(track.id)) continue;
      const hit = track.closestS(position);
      const s = clamp(hit.s, track.limits.front[0], track.limits.front[1]);
      const point = track.surfaceAt(s).point;
      const distance = Math.hypot(position[0] - point[0], position[1] - point[1]);
      if (!best || distance < best.distance) best = { trackId: track.id, s, point, distance };
    }
    return best;
  }

  /**
   * Kürzeste Folge aus Laufstrecken und Sprüngen vom aktuellen Standort zum Halt.
   * Knoten der Suche sind der Standort und die Landepunkte der Sprungverbindungen;
   * auf einer Bahn ist der Weg zwischen zwei Punkten ihr Abstand im Bahnparameter.
   * @param {{trackId:string, sFront:number, heading?:number}} from  heading wird nur bei
   *        freiem Anlauf gebraucht: Wenden vor dem ersten Sprung kosten dann zusätzlich
   * @returns {Array<{type:'travel'|'jump', ...}>}
   */
  planRoute(from, hold) {
    const links = this.jumpLinks;
    const cost = new Array(links.length).fill(Infinity);
    const via = new Array(links.length).fill(-1);
    const takeoff = new Array(links.length).fill(0);
    const settled = new Array(links.length).fill(false);
    const relax = (trackId, s, base, origin) => {
      for (const index of this.linksFrom.get(trackId) ?? []) {
        const link = links[index];
        const at = clamp(s, link.takeoffFront[0], link.takeoffFront[1]);
        let total = base + Math.abs(at - s) + JUMP_COST_M;
        if (origin < 0 && this.freeApproach && from.heading) {
          // Erst zur Absprungstelle laufen, dann in Sprungrichtung stehen: je Richtungswechsel eine Wende.
          // Zum Loslassen von einer Seitenkante (heading 0) ist die Blickrichtung gleichgültig.
          const travel = Math.abs(at - s) > 0.02 ? Math.sign(at - s) : from.heading;
          total += TURN_COST_M * ((travel !== from.heading ? 1 : 0) + (link.heading && travel !== link.heading ? 1 : 0));
        }
        if (total < cost[index]) {
          cost[index] = total;
          via[index] = origin;
          takeoff[index] = at;
        }
      }
    };
    let goalCost = from.trackId === hold.trackId ? Math.abs(hold.s - from.sFront) : Infinity;
    let goalVia = -1;
    relax(from.trackId, from.sFront, 0, -1);
    for (;;) {
      let next = -1;
      for (let i = 0; i < links.length; i++) {
        if (!settled[i] && cost[i] < Infinity && (next < 0 || cost[i] < cost[next])) next = i;
      }
      if (next < 0 || cost[next] >= goalCost) break;
      settled[next] = true;
      const link = links[next];
      if (link.to === hold.trackId) {
        const total = cost[next] + Math.abs(hold.s - link.landingFront);
        if (total < goalCost) {
          goalCost = total;
          goalVia = next;
        }
      }
      relax(link.to, link.landingFront, cost[next], next);
    }
    if (goalCost === Infinity) return [];
    const chain = [];
    for (let index = goalVia; index >= 0; index = via[index]) chain.unshift(index);
    const legs = [];
    let trackId = from.trackId;
    for (const index of chain) {
      const link = links[index];
      legs.push(
        { type: 'travel', trackId, sFront: takeoff[index], zone: link.takeoffFront, heading: link.heading },
        { type: 'jump', link },
      );
      trackId = link.to;
    }
    legs.push({ type: 'travel', trackId, sFront: hold.s, heading: 0 });
    return legs;
  }

  /** Standfläche, auf der ein fallendes Tier landet (siehe findLandingBelow). */
  landingBelow(point, velocity, heading, gravity) {
    return findLandingBelow(Object.values(this.tracks), point, velocity, heading, gravity);
  }
}
