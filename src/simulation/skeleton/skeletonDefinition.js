// Maße und Gelenkgrenzen des Skeletts von Sciurus vulgaris.
//
// Web-Studie: Kopf-Rumpf-Länge ≈ 0,22 m, Schwanzwirbelsäule ≈ 0,175 m, Hinterfuß ≈ 0,060 m
// (Čanády et al., Mediane adulter Tiere). Langknochen und Wirbelsäulenabschnitte sind aus
// den Messreihen von Thorington (1972) für Sciurus carolinensis mit dem Faktor 0,85 auf
// die kleinere Art übertragen; Wirbelformel 7 C / 12 T / 7 L / 3 S. Schulterblatt-, Becken-
// und Fußabschnitte sind aus Skelettabbildungen abgeschätzt.
//
// Alle Längen in Metern, alle Winkel in Radiant.

import { rad } from '../../core/math.js';

export const SEGMENT_LENGTH_M = Object.freeze({
  skull: 0.052,
  /** Luftlinie Halsansatz–Hinterhaupt; die Halswirbelsäule (23 mm) verläuft S-förmig. */
  neck: 0.019,
  /** Brust- und Lendenwirbelsäule T1–L7 (53 mm + 52 mm). */
  spine: 0.105,
  scapula: 0.027,
  humerus: 0.0365,
  forearm: 0.036,
  palm: 0.012,
  fingers: 0.017,
  femur: 0.047,
  tibia: 0.0535,
  /** Ferse bis Zehengrundgelenke (Fußwurzel und Mittelfuß). */
  metatarsus: 0.033,
  toes: 0.026,
  tail: 0.175,
});

// Vázquez Molinero, FU Berlin, IP-FUB 28 (Sciurus vulgaris), Kap. VII.
// Alle Gliedmaßen auf die vorhandene Länge der Brust- und Lendenwirbelsäule
// normieren. Die Desktop-Schwanzkette behält ihre individuelle Länge.
const specimen = mm => mm * SEGMENT_LENGTH_M.spine / (57.3 + 59.0);
export const DESKTOP_LENGTH_M = Object.freeze({
  ...SEGMENT_LENGTH_M,
  neck: specimen(21.8),
  sacrum: specimen(19.5),
  scapula: specimen(26.3),
  humerus: specimen(39.9),
  forearm: specimen(38.0),
  palm: specimen(3.7 + 8.6),
  fingers: specimen(9.4 + 8.4 + 6.5),
  femur: specimen(52.7),
  tibia: specimen(60.6),
  metatarsus: specimen(16.3 + 23.4),
  toes: specimen(10.8 + 9.0 + 7.9),
  tail: 0.19,
});

/**
 * Lage der Gürtelgelenke relativ zu ihrem Wirbelsäulenknoten, im Körpersystem
 * (forward = kopfwärts, dorsal = zum Rücken, lateral = Abstand zur Mittelebene).
 */
export const GIRDLE_OFFSET_M = Object.freeze({
  /** Hüftpfanne relativ zum Lumbosakralgelenk: hinter und unter dem Darmbeinansatz. */
  hip: Object.freeze({ forward: -0.022, dorsal: -0.013, lateral: 0.017 }),
  /** Erster freier Schwanzwirbel hinter Kreuzbein und Beckenausgang. */
  tailBase: Object.freeze({ forward: -0.04, dorsal: 0.001 }),
  /** Drehpunkt des Schulterblatts nahe seinem Rückenrand, etwa auf Höhe von T4. */
  scapulaPivot: Object.freeze({ forward: -0.02, dorsal: 0.004, lateral: 0.012 }),
  /** Ansatz des Halses vor dem ersten Brustwirbel. */
  neckBase: Object.freeze({ forward: 0.008, dorsal: -0.003 }),
});

/**
 * Markante Punkte des Schädels im Kopfsystem, Ursprung am Hinterhaupt
 * (forward = zur Nase, dorsal = zum Scheitel, lateral = Abstand zur Mittelebene).
 */
export const HEAD_LANDMARK_M = Object.freeze({
  noseTip: Object.freeze({ forward: 0.052, dorsal: -0.007 }),
  /** Greifpunkt zwischen oberen und unteren Schneidezähnen. */
  incisors: Object.freeze({ forward: 0.0475, dorsal: -0.0145 }),
  jawHinge: Object.freeze({ forward: 0.013, dorsal: -0.011 }),
  /** Augenmitte: etwa auf halber Kopflänge, 26 mm hinter der Nasenspitze. */
  eye: Object.freeze({ forward: 0.027, dorsal: 0.0046, lateral: 0.0123 }),
  /** Ohrwurzel: seitlich am Hinterkopf, unterhalb der Scheitellinie. */
  earBase: Object.freeze({ forward: 0.0055, dorsal: 0.0125, lateral: 0.0125 }),
});

// Lokale Passung des Desktop-Modells an BOUM-2022.2.12 (MorphoMuseuM
// M3#1937). Gelenkachse zwischen den Kondylen. Nasenspiegel, Augen und
// Ohransatz sind am lebenden Tier geschätzte Weichteilmarken.
export const DESKTOP_HEAD_M = Object.freeze({
  ...HEAD_LANDMARK_M,
  noseTip: Object.freeze({ forward: 0.0555, dorsal: -0.0065 }),
  jawHinge: Object.freeze({ forward: 0.0145, dorsal: 0.0004 }),
  eye: Object.freeze({ forward: 0.0295, dorsal: 0.0042, lateral: 0.015 }),
  earBase: Object.freeze({ forward: 0.011, dorsal: 0.0105, lateral: 0.0125 }),
});

/** Größte Entfernung des Hinterhaupts vom Halsansatz bei gestrecktem Hals [m]. */
export const NECK_REACH_MAX_M = 0.033;

/** Höhe des Gelenkmittelpunkts über der Sohle bei aufgesetzter Pfote [m]. */
export const PAD_HEIGHT_M = Object.freeze({ hind: 0.005, fore: 0.006 });

export const JOINT_LIMITS_RAD = Object.freeze({
  /** Gesamtbeugung T1–S1 nach bauchwärts (Rundrücken) bzw. rückenwärts (Hohlkreuz). */
  spineFlexionMax: rad(110),
  spineExtensionMax: rad(85),
  /** Winkel des Mittelfußes zur Auflagefläche: 0 = Sohle liegt auf, 90° = Zehenspitzenstand. */
  heelLiftStance: Object.freeze([rad(3), rad(80)]),
  heelLiftSwing: Object.freeze([rad(-30), rad(115)]),
  /**
   * Neigung des Schulterblatts gegen die Bauchrichtung des Brustkorbs, positiv = kopfwärts.
   * Sein Schwenken über dem Brustkorb trägt bei kleinen Säugern den größten Teil der
   * Schrittlänge des Vorderlaufs (Fischer et al. 2002), daher der weite Bereich.
   */
  scapulaTilt: Object.freeze([rad(-35), rad(52)]),
  /** Kopfneigung relativ zum Brustkorb (negativ = Nase zum Bauch). */
  headPitch: Object.freeze([rad(-80), rad(65)]),
  /** Größte Kieferöffnung; 30° entsprechen etwa 15 mm Schneidezahnabstand. */
  jawGapeMax: rad(31),
});

/**
 * Verteilung der Rumpfbiegung auf die acht Segmente der Brust-Lenden-Wirbelsäule,
 * vom Becken (Index 0) zum ersten Brustwirbel. Annahme nach Schilling & Hackert (2006):
 * Die sagittale Beugung kleiner Säuger entsteht fast ganz in den letzten sieben
 * präsakralen Gelenken; der Brustkorb mit seinen Rippen bleibt nahezu starr.
 */
export const SPINE_BEND_SHARE = Object.freeze([0.13, 0.2, 0.21, 0.18, 0.13, 0.08, 0.05, 0.02]);
export const SPINE_SEGMENT_COUNT = SPINE_BEND_SHARE.length;

/** Lage jedes Wirbelsäulenknotens entlang des Körpers: 0 = Schwanzansatz, 1 = Nasenspitze. */
/**
 * Anteil, zu dem die Achse des Schwanzansatzes der Rumpfachse statt dem nickenden Becken
 * folgt. Die ersten Schwanzwirbel gleichen einen Teil der Beckendrehung aus; ohne diesen
 * Ausgleich würde der Schwanz bei jedem Sprung des Laufs auf- und abgeschlagen.
 */
export const TAIL_AXIS_STABILISATION = 0.6;

export const BODY_FRACTION = Object.freeze({
  pelvis: 0.14,
  thorax: 0.68,
  head: 1.0,
});
