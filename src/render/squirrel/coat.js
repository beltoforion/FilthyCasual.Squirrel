// Fellzeichnung: Farbe und Länge des Haars je Körperstelle.
//
// Sommerfell von Sciurus vulgaris: Oberseite fuchsrot mit dunklerem Aalstrich, Flanken
// heller orange, Kehle, Brust und Bauch scharf abgesetzt weiß, Schwanz dunkel fuchsrot
// mit helleren Spitzen, dunkle Ohrpinsel.
//
// Gesicht: Wangen leuchtend orange bis hinunter zur Kieferlinie, Scheitel etwas dunkler,
// Schnauze ab dem Mundwinkel graubeige, schmaler heller Augenring. Weiß sind nur Oberlippe,
// Kinn und Kehle – in der Seitenansicht ein schmaler Saum unter dem Kiefer, der erst zum
// Hals hin breiter wird.

import { clamp, mix, smoothstep } from '../../core/math.js';
import { toLinear } from '../gl.js';
import { HEAD_MARKS, JAW_LIP_LINE_M } from './bodyShape.js';

const blend = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const tint = (color, factor) => [color[0] * factor, color[1] * factor, color[2] * factor];

/**
 * @param {object} palette  Abschnitt "coat" der Farbpalette (sRGB)
 * @returns {(region:string, at:object) => {root:number[], tip:number[], length:number}}
 *   at: u (0…1 entlang des Körperteils), up (Kosinus des Winkels zur Rückenlinie:
 *   1 = Rücken, -1 = Bauch), local (Punkt im Rahmen), noise (-1…1),
 *   outward (Vorzeichen der Außenseite in z, nur bei den Ohren von Belang)
 */
export function createCoat(palette) {
  const c = Object.fromEntries(
    Object.entries(palette).filter(([, value]) => Array.isArray(value)).map(([name, value]) => [name, toLinear(value)]),
  );
  const shaded = (color, length = 1, rootShade = 0.62, tipShade = 1.12) => ({
    root: tint(color, rootShade),
    tip: tint(color, tipShade),
    length,
  });

  return function coat(region, at) {
    switch (region) {
      case 'trunk': {
        // Die weiße Unterseite reicht an der Brust weit hinauf und läuft zur Leiste schmal aus.
        const edge = mix(mix(-0.82, -0.5, smoothstep(0.08, 0.3, at.u)), -0.28, smoothstep(0.68, 0.95, at.u));
        const belly = smoothstep(edge + 0.1, edge - 0.06, at.up + 0.07 * at.noise);
        const back = smoothstep(0.25, 0.92, at.up);
        const upper = blend(c.flank, c.back, back);
        const result = shaded(blend(upper, c.belly, belly), mix(1, 0.85, belly));
        if (belly > 0.5) result.root = tint(result.tip, 0.72);
        return result;
      }
      case 'head': {
        const [x, y, z] = at.local;
        const eye = HEAD_MARKS.eye;
        const toEye = Math.hypot(x - eye[0], y - eye[1], Math.abs(z) - eye[2]);
        const ring = 1 - smoothstep(HEAD_MARKS.eyeRadius + 0.0006, HEAD_MARKS.eyeRadius + 0.0034, toEye);
        // Schnauze: Der Nasenrücken bleibt rotbraun, die Seiten mit den Vibrissenpolstern
        // sind hell graubeige, Oberlippe und Kinn weiß.
        const snout = smoothstep(0.034, 0.045, x);
        const pale = snout * (1 - smoothstep(0.2, 0.75, at.up));
        // Weiß nur auf der Unterseite; zum Hals hin steigt die Grenze an und trifft dort
        // auf die weiße Kehle des Rumpfs.
        const rear = 1 - smoothstep(0.002, 0.024, x);
        const edge = mix(-0.8, -0.5, rear);
        const under = 1 - smoothstep(edge - 0.14, edge, at.up + 0.05 * at.noise);
        const lip = snout * (1 - smoothstep(-0.0112, -0.0078, y));
        const crown = smoothstep(0.35, 0.92, at.up) * (1 - snout);
        let color = blend(c.cheek, c.back, crown * 0.6);
        color = blend(color, c.muzzle, pale * 0.85);
        color = blend(color, c.belly, Math.max(under, lip * 0.9));
        color = blend(color, c.eyeRing, ring * 0.9);
        // Kurzes Haar an Schnauze und um die Augen, längeres an Wangen und Kehle.
        // Auf dem Augapfel selbst wächst kein Haar.
        const bare = toEye < HEAD_MARKS.eyeRadius ? 0 : 1;
        const cheek = (1 - smoothstep(0.012, 0.032, x)) * (1 - smoothstep(-0.45, 0.35, at.up));
        const length = bare * mix(1, 0.6, Math.max(snout, ring)) * mix(1, 1.35, cheek);
        return shaded(color, length, 0.66);
      }
      case 'jaw': {
        // Über der Lippenlinie liegt die Mundhöhle: dunkel und unbehaart. Unmittelbar
        // darunter zeichnet der dunkle Lippensaum die Maulspalte.
        const belowLip = JAW_LIP_LINE_M - at.local[1];
        if (belowLip < 0) return { root: c.mouth, tip: c.mouth, length: 0 };
        const seam = 1 - smoothstep(0.0002, 0.0011, belowLip);
        return shaded(blend(c.belly, c.mouth, seam * 0.7), mix(1, 0.4, seam), 0.74);
      }
      case 'ear': {
        // Die Außenseite der Muschel zeigt in ihre Höhlung: dünn und kurz behaart, die Haut
        // scheint graurosa durch. Rand und Rückseite tragen das rote Kopffell.
        const facesOut = at.local[2] * (at.outward ?? 1) > 0 ? 1 : 0;
        const hollow =
          facesOut * (1 - smoothstep(0.3, 0.72, Math.abs(at.up + 0.12))) * (1 - smoothstep(0.5, 0.78, at.u)) * smoothstep(0.1, 0.24, at.u);
        const rim = blend(c.cheek, c.earTuft, smoothstep(0.55, 1, at.u) * 0.5);
        return shaded(blend(rim, c.earInner, hollow * 0.8), mix(1, 0.5, hollow), 0.66);
      }
      case 'earTuft':
        return shaded(c.earTuft, 1, 0.7, 1.25);
      case 'thigh':
      case 'shoulder':
        // Oben wie die Flanke, zur Gliedmaße hin etwas heller und wärmer.
        return shaded(blend(c.flank, c.limb, smoothstep(0.25, 0.9, at.u) * 0.7 + 0.1 * at.noise), 1);
      case 'shank':
      case 'upperArm':
      case 'forearm':
        return shaded(blend(c.limb, c.paw, smoothstep(0.4, 1, at.u) * 0.6));
      case 'foot':
      case 'hand':
        return shaded(c.paw, 1, 0.7);
      case 'tail': {
        // Fahne: an der Wurzel kürzer, in der Mitte am längsten; die Spitzen hellen auf.
        const length = mix(0.5, 1, smoothstep(0, 0.22, at.u)) * mix(1, 0.86, smoothstep(0.75, 1, at.u));
        const tip = blend(c.flank, c.tailTip, clamp(0.55 + 0.35 * at.noise, 0, 1));
        return { root: tint(c.tailCore, 0.8), tip: tint(tip, 1.05), length };
      }
      case 'whisker':
        return { root: c.whisker, tip: tint(c.whisker, 1.6), length: 1 };
      default:
        return shaded(c.limb);
    }
  };
}

/** Farben der unbehaarten Teile nach Material bzw. Region. */
export function createSkinColors(palette) {
  const linear = (name) => toLinear(palette.coat[name]);
  return {
    eye: linear('eye'),
    nose: linear('nose'),
    claw: linear('claw'),
    incisor: linear('incisor'),
    digit: linear('skinPad'),
    nutShell: toLinear(palette.nut.shell),
    nutDark: toLinear(palette.nut.shellDark),
    nutBase: toLinear(palette.nut.base),
  };
}
