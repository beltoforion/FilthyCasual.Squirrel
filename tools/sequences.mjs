// Prüfsequenzen für die Bewertung der Animation.
//
// Jede Sequenz beginnt an einer festen Stelle und spielt zeitgesteuerte Zeigerereignisse
// ab. "shots" legen fest, welche Zeitfenster wie dicht und in welchem Ausschnitt als
// Bildtafeln aufgenommen werden:
//   view 'room'   – ganzer Raum
//   view 'follow' – Nahaufnahme, die dem Tier folgt (width = Bildbreite in Metern)
//   every         – Abstand der Bilder in Sekunden simulierter Zeit
//                   (1/15 ≈ Eindruck in Echtzeit, 1/120 = achtfache Zeitlupe)
//
// Koordinaten in Metern: x nach rechts, y nach oben, Boden bei y = 0.

/** Startpunkte: Bahn, Welt-x des Beckens und Blickrichtung. */
const START = {
  run: { trackId: 'ground', x: 0.3, heading: 1 },
  beforePost: { trackId: 'ground', x: 0.95, heading: 1 },
  onPodestA: { trackId: 'podestA', x: 1.93, heading: 1 },
};

export const SEQUENCES = {
  'lauf-sprint-stopp': {
    title: 'Ruhiger Lauf, Übergang zum Sprint, abrupter Stopp',
    start: START.run,
    duration: 2.7,
    events: [
      { t: 0.15, pointer: [0.78, 0.02] },
      { t: 0.8, pointer: [1.33, 0.02] },
    ],
    shots: [
      { name: 'echtzeit-raum', view: 'room', from: 0.1, to: 2.5, every: 0.2 },
      { name: 'echtzeit-nah', view: 'follow', width: 0.75, from: 0.15, to: 2.55, every: 1 / 10 },
      { name: 'zeitlupe-ruhiger-lauf', view: 'follow', width: 0.62, from: 0.3, to: 0.8, every: 1 / 40 },
      { name: 'zeitlupe-sprint', view: 'follow', width: 0.75, from: 0.82, to: 1.3, every: 1 / 60 },
      { name: 'zeitlupe-stopp-schwanz', view: 'follow', width: 0.75, from: 1.2, to: 2.0, every: 1 / 30 },
      { name: 'zeitlupe-sprint-skelett', view: 'follow', width: 0.62, from: 0.85, to: 1.35, every: 1 / 40, skeleton: true },
    ],
  },

  'sprung-luecke': {
    title: 'Sprung über die Lücke zwischen den Podesten und zurück',
    start: START.onPodestA,
    duration: 4.2,
    events: [
      { t: 0.15, pointer: [2.74, 0.48] },
      { t: 2.0, pointer: [1.96, 0.3] },
    ],
    shots: [
      { name: 'echtzeit-raum', view: 'room', from: 0.1, to: 4.1, every: 0.25 },
      { name: 'echtzeit-nah', view: 'follow', width: 0.95, from: 0.15, to: 1.95, every: 1 / 10 },
      { name: 'zeitlupe-absprung', view: 'follow', width: 0.75, from: 0.62, to: 0.94, every: 1 / 72 },
      { name: 'zeitlupe-flug-landung', view: 'follow', width: 0.75, from: 0.9, to: 1.45, every: 1 / 60 },
      { name: 'zeitlupe-ruecksprung', view: 'follow', width: 0.85, from: 2.0, to: 3.75, every: 1 / 20 },
      { name: 'zeitlupe-sprung-skelett', view: 'follow', width: 0.75, from: 0.62, to: 1.42, every: 1 / 30, skeleton: true },
    ],
  },

  pfosten: {
    title: 'Aufstieg, Wende, Abstieg kopfvoran, Überstieg über die Oberkante',
    start: START.beforePost,
    duration: 10.5,
    events: [
      { t: 0.15, pointer: [1.37, 0.5] },
      { t: 2.0, pointer: [1.37, 0.17] },
      { t: 3.9, pointer: [1.46, 0.8] },
      { t: 6.6, pointer: [0.8, 0.02] },
    ],
    shots: [
      { name: 'echtzeit-raum', view: 'room', from: 0.1, to: 10.3, every: 0.5 },
      { name: 'echtzeit-nah', view: 'follow', width: 0.95, from: 0.15, to: 10.3, every: 0.3 },
      { name: 'zeitlupe-einstieg', view: 'follow', width: 0.8, from: 0.4, to: 1.4, every: 1 / 30 },
      { name: 'zeitlupe-wende-abstieg', view: 'follow', width: 0.85, from: 2.0, to: 3.4, every: 1 / 20 },
      { name: 'zeitlupe-wende-aufstieg-ueberstieg', view: 'follow', width: 0.85, from: 3.9, to: 5.7, every: 1 / 16 },
      { name: 'zeitlupe-abstieg-von-oben', view: 'follow', width: 0.85, from: 6.6, to: 9.7, every: 1 / 8 },
      { name: 'zeitlupe-klettern-skelett', view: 'follow', width: 0.75, from: 0.5, to: 3.4, every: 1 / 8, skeleton: true },
      { name: 'zeitlupe-ueberstieg-skelett', view: 'follow', width: 0.75, from: 4.4, to: 8.4, every: 1 / 6, skeleton: true },
    ],
  },

  nuss: {
    title: 'Nuss aufnehmen, tragen, wenden und anhalten',
    start: START.run,
    duration: 6.0,
    events: [
      { t: 0.15, nut: true },
      { t: 2.3, pointer: [1.3, 0.02] },
      { t: 3.5, pointer: [0.3, 0.02] },
    ],
    shots: [
      { name: 'echtzeit-raum', view: 'room', from: 0.1, to: 5.9, every: 0.4 },
      { name: 'echtzeit-nah', view: 'follow', width: 0.75, from: 0.15, to: 5.9, every: 1 / 5 },
      { name: 'zeitlupe-aufnahme', view: 'head', width: 0.28, from: 0.8, to: 1.75, every: 1 / 30 },
      { name: 'zeitlupe-tragen-wende', view: 'follow', width: 0.62, from: 3.45, to: 4.5, every: 1 / 24 },
      { name: 'zeitlupe-tragen-kopf', view: 'head', width: 0.3, from: 2.3, to: 5.3, every: 1 / 6 },
    ],
  },

  'pfosten-podest': {
    title: 'Vom Boden über den Pfosten auf die Podeste und zurück zum Boden',
    start: START.beforePost,
    duration: 13,
    events: [
      { t: 0.15, pointer: [2.03, 0.31] },
      { t: 5.2, pointer: [2.7, 0.46] },
      { t: 7.4, pointer: [1.7, 0.02] },
      { t: 10.0, pointer: [1.55, 0.45] },
    ],
    shots: [
      { name: 'echtzeit-raum', view: 'room', from: 0.1, to: 12.9, every: 0.5 },
      { name: 'zeitlupe-pfostensprung', view: 'follow', width: 1.0, from: 1.9, to: 3.1, every: 1 / 16 },
    ],
  },
};
