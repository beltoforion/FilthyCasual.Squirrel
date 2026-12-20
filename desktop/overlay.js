// Schreibtischfassung: Das Eichhörnchen läuft auf dem unteren Bildschirmrand, klettert an
// Fensterkanten und springt von Fenster zu Fenster, um zum Mauszeiger zu kommen. Ruht der
// Zeiger, holt es sich herabfallende Nüsse und frisst sie (simulation/behaviour/foraging.js).
// Sind zwei Tiere eingestellt, jagen sie sich bei ruhendem Zeiger (behaviour/chase.js).
//
// Die Seite verbindet Gastgeber → Simulation → Darstellung:
//   – Der Gastgeber (Electron-Ebene, sonst der Ersatz in demoHost.js) meldet die
//     Arbeitsfläche, die sichtbaren Fenster, den Mauszeiger und die Anzahl der Tiere.
//   – Daraus entsteht das Gelände der Simulation in Metern (world/desktopTerrain.js).
//   – Jedes Tier bekommt eine eigene kleine Zeichenfläche, die mit ihm wandert; der Rest
//     der Ebene bleibt unberührt und kostet den Fenstermanager nichts.
//
// Jedes Tier hat ein eigenes Terrain: applyTerrain tauscht das Layout im Terrain aus und
// verankert das Tier daran neu – ein geteiltes Terrain würde dem zweiten Tier den Boden
// unter den Pfoten wegziehen.

import { loadAssets } from '../src/assets.js';
import { loadModel } from '../src/render/squirrel/blenderModel.js';
import { Camera } from '../src/render/camera.js';
import { SceneRenderer } from '../src/render/sceneRenderer.js';
import { Chase } from '../src/simulation/behaviour/chase.js';
import { Forager } from '../src/simulation/behaviour/foraging.js';
import { NUT_REST_ORIENTATION } from '../src/simulation/nut/nutInteraction.js';
import { DESKTOP_GAIT, SECOND_DESKTOP_GAIT, SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
import { buildDesktopLayout, deskFromPixels } from '../src/world/desktopTerrain.js';
import { Terrain } from '../src/world/terrain.js';
import { createDemoHost } from './demoHost.js';

/** Größe der mitwandernden Zeichenfläche [m]: Tier samt gestrecktem Schwanz und Fellnachlauf. */
const STAGE_SIZE_M = Object.freeze({ width: 0.96, height: 0.82 });
/** Die Fläche sitzt etwas über der Rumpfmitte, weil der Schwanz nach oben steht [m]. */
const STAGE_RAISE_M = 0.05;
/** Längster Zeitschritt, den ein einzelnes Bild simuliert [s]. */
const MAX_FRAME_TIME = 0.05;
const FIXED_STEP = 1 / 240;
/**
 * Ruhen alle Tiere länger als IDLE_AFTER_S, läuft die Schleife nur noch alle IDLE_FRAME_MS:
 * Kopf und Ohren bewegen sich weiter, die Ebene kostet aber kaum noch Rechenzeit. Jede
 * Bewegung des Zeigers oder eines Fensters weckt sie sofort.
 */
const IDLE_AFTER_S = 1.2;
const IDLE_FRAME_MS = 90;
/** Kantenlänge des Nussbilds über die Nuss hinaus [m] (Platz für Drehung und Glanzlicht). */
const NUT_SPRITE_SIZE_M = 0.036;
/** So weit neben dem ersten Tier beginnt das zweite [m], damit sie nicht übereinander stehen. */
const SECOND_START_OFFSET_M = 0.9;
/** So viele Tiere sind höchstens möglich. */
const MAX_SQUIRRELS = 2;

async function start() {
  const host = window.desktopHost ?? createDemoHost();
  const stageHolder = document.getElementById('squirrels');
  const terrainCanvas = document.getElementById('terrain');
  const [assets, model] = await Promise.all([loadAssets('../assets/'), loadModel('../assets/sciurus.bin')]);
  const view = { manualClock: false, pixelRatio: null };

  /** Letzter Stand des Gastgebers und daraus abgeleitete Maße. */
  let desk = null;
  let layout = null;
  /** Ein Eintrag je Tier: Simulation, Eigenleben, eigene Zeichenfläche und Kamera. */
  let animals = [];
  /** Die Jagd, sobald zwei Tiere unterwegs sind; sonst null. */
  let chase = null;
  let cursor = null;
  let terrainDirty = true;

  const toWorld = (point) => [
    (point[0] - desk.area.x) / desk.pixelsPerMeter,
    (desk.area.y + desk.area.height - point[1]) / desk.pixelsPerMeter,
  ];
  const toScreen = (point) => [
    desk.area.x + point[0] * desk.pixelsPerMeter,
    desk.area.y + desk.area.height - point[1] * desk.pixelsPerMeter,
  ];

  /** Ein Tier mit eigenem Gelände, eigener Zeichenfläche, Kamera und Nussbild. */
  function createAnimal(index) {
    const canvas = document.createElement('canvas');
    canvas.className = 'scene';
    canvas.setAttribute('aria-label', 'Eichhörnchen');
    const nutCanvas = document.createElement('canvas');
    nutCanvas.className = 'nut';
    nutCanvas.setAttribute('aria-hidden', 'true');
    // Erst die Nuss, dann das Tier: Liegt die Nuss am Rand der Zeichenfläche, deckt das
    // Tier sie ab und nicht umgekehrt.
    stageHolder.append(nutCanvas, canvas);
    const camera = new Camera();
    const simulation = new SquirrelSimulation(new Terrain(layout), index ? SECOND_DESKTOP_GAIT : DESKTOP_GAIT);
    const animal = {
      index,
      simulation,
      forager: null,
      camera,
      canvas,
      nutCanvas,
      renderer: new SceneRenderer(canvas, camera, { ...assets, model: index ? model.black : model }, { transparent: true }),
      stage: { width: 1, height: 1, left: 0, top: 0 },
      nutSpriteSize: 0,
    };
    // Das Eigenleben lässt sich für Prüfaufnahmen abschalten (?forage=0).
    if (desk.forage !== false) animal.forager = new Forager(simulation);
    else simulation.nut.vanish();
    spreadOut(animal);
    return animal;
  }

  /** Das zweite Tier ein Stück neben dem ersten absetzen, damit es nicht in ihm steht. */
  function spreadOut(animal) {
    if (!animal.index) return;
    const terrain = animal.simulation.terrain;
    const start = terrain.start;
    const track = terrain.track(start.trackId);
    if (!track) return;
    const [low, high] = track.limits.hind;
    const s = Math.min(Math.max(start.s + animal.index * SECOND_START_OFFSET_M, low), high);
    animal.simulation.placeAt(start.trackId, s, start.heading);
  }

  /** Zeichenfläche und Kamera eines Tiers auf das aktuelle Maß bringen. */
  function resizeAnimal(animal) {
    // Feine Haare vor der Verkleinerung mit bis zu zwei Abtastungen je Achse zeichnen.
    const pixelRatio = view.pixelRatio ?? Math.min(2, Math.max(window.devicePixelRatio || 1, 1200 / desk.pixelsPerMeter));
    animal.stage = {
      width: Math.round(STAGE_SIZE_M.width * desk.pixelsPerMeter),
      height: Math.round(STAGE_SIZE_M.height * desk.pixelsPerMeter),
      left: 0,
      top: 0,
    };
    animal.nutSpriteSize = 0;
    animal.canvas.style.width = `${animal.stage.width}px`;
    animal.canvas.style.height = `${animal.stage.height}px`;
    animal.camera.resize(animal.stage.width, animal.stage.height);
    animal.renderer.resize(animal.stage.width, animal.stage.height, pixelRatio);
  }

  function resizeStage() {
    const pixelRatio = view.pixelRatio ?? Math.min(window.devicePixelRatio || 1, 2);
    for (const animal of animals) resizeAnimal(animal);
    terrainCanvas.width = Math.round(window.innerWidth * pixelRatio);
    terrainCanvas.height = Math.round(window.innerHeight * pixelRatio);
    terrainDirty = true;
  }

  /** Ein Tier samt seinen Zeichenflächen entfernen und den Grafikspeicher freigeben. */
  function removeAnimal(animal) {
    animal.renderer.gl.getExtension('WEBGL_lose_context')?.loseContext();
    animal.canvas.remove();
    animal.nutCanvas.remove();
  }

  /** Anzahl der Tiere angleichen; die vorhandenen laufen dabei weiter. */
  function setCount(count) {
    const wanted = Math.min(Math.max(Math.round(count) || 1, 1), MAX_SQUIRRELS);
    if (wanted === animals.length) return;
    while (animals.length > wanted) removeAnimal(animals.pop());
    while (animals.length < wanted) {
      const animal = createAnimal(animals.length);
      animals.push(animal);
      resizeAnimal(animal);
    }
    chase = animals.length === 2 ? new Chase(animals, {}) : null;
  }

  /** Alle Tiere auf ihren Ausgangsplatz am Bildschirmrand zurücksetzen. */
  function restart() {
    for (const animal of animals) {
      animal.simulation.reset();
      animal.renderer.reset();
      spreadOut(animal);
      if (animal.forager) animal.forager.reset();
      else animal.simulation.nut.vanish();
    }
    chase?.reset();
  }

  host.onDesk((next) => {
    const rescaled = !desk || desk.pixelsPerMeter !== next.pixelsPerMeter;
    desk = next;
    layout = buildDesktopLayout(deskFromPixels(desk.windows, desk.area, desk.pixelsPerMeter));
    if (!animals.length) {
      setCount(desk.squirrels ?? 1);
      resizeStage();
    } else if (rescaled) {
      for (const animal of animals) animal.simulation.terrain.setLayout(layout);
      restart();
      resizeStage();
    } else {
      // Erst das Gelände der bestehenden Tiere nachführen, dann die Anzahl angleichen:
      // ein neues Tier baut sein Terrain ohnehin aus dem frischen Layout.
      for (const animal of animals) animal.simulation.applyTerrain(layout);
      const before = animals.length;
      setCount(desk.squirrels ?? animals.length);
      if (animals.length !== before) resizeStage();
    }
    terrainDirty = true;
    wake();
  });
  host.onCursor((point) => {
    cursor = point;
    wake();
  });
  // Im Untätigkeits-Modus erscheint die Ebene neu: Die Tiere kommen dann vom Rand herein.
  host.onRestart?.(() => {
    if (!animals.length) return;
    cursor = null;
    restart();
    wake();
  });

  /** Einen Zeitschritt rechnen: erst entscheiden, was die Tiere wollen, dann bewegen. */
  function tick(dt) {
    const pointer = cursor ? toWorld(cursor) : null;
    if (chase) {
      chase.update(dt, pointer);
    } else {
      for (const { simulation, forager } of animals) {
        if (forager) forager.update(dt, pointer);
        else if (pointer) simulation.setPointer(pointer);
      }
    }
    for (const { simulation } of animals) simulation.step(dt);
  }
  window.addEventListener('resize', () => desk && resizeStage());

  /** Zeichenfläche auf das Tier setzen und die Kamera genau auf ihren Ausschnitt einstellen. */
  function placeStage(animal) {
    const { pelvis, thorax } = animal.simulation.pose;
    const stage = animal.stage;
    const centre = toScreen([
      (pelvis.origin[0] + thorax.origin[0]) / 2,
      (pelvis.origin[1] + thorax.origin[1]) / 2 + STAGE_RAISE_M,
    ]);
    // Ganze Pixel, damit das Bild nicht zwischen zwei Pixeln verschwimmt.
    const left = Math.round(centre[0] - stage.width / 2);
    const top = Math.round(centre[1] - stage.height / 2);
    stage.left = left;
    stage.top = top;
    animal.canvas.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    const middle = toWorld([left + stage.width / 2, top + stage.height / 2]);
    animal.camera.setView({ centerX: middle[0], centerY: middle[1], width: stage.width / desk.pixelsPerMeter });
  }

  /**
   * Bild der Nuss aufnehmen. Die Zeichenfläche wandert mit dem Tier; liegt die Nuss
   * woanders, zeigt die Seite stattdessen dieses Bild. Dafür wird die Nuss einmal allein
   * gezeichnet – weit weg vom Tier, die Kamera auf ihr – und aus der Zeichenfläche kopiert.
   */
  function captureNutSprite(animal) {
    const { simulation, camera, renderer, canvas, nutCanvas, stage } = animal;
    const pixelsPerMeter = desk.pixelsPerMeter;
    const ratio = canvas.width / stage.width;
    const size = Math.ceil(NUT_SPRITE_SIZE_M * pixelsPerMeter);
    const far = [simulation.pose.pelvis.origin[0], simulation.pose.pelvis.origin[1] + 40];
    camera.setView({ centerX: far[0], centerY: far[1], width: stage.width / pixelsPerMeter });
    const alone = { position: [far[0], far[1], 0], axis: NUT_REST_ORIENTATION.axis, up: NUT_REST_ORIENTATION.up, scale: 1 };
    renderer.render({ pose: simulation.pose, tailFrames: simulation.tail.frames, nut: alone }, 0, false);
    const pixels = Math.round(size * ratio);
    nutCanvas.width = pixels;
    nutCanvas.height = pixels;
    nutCanvas.style.width = `${size}px`;
    nutCanvas.style.height = `${size}px`;
    nutCanvas
      .getContext('2d')
      .drawImage(canvas, (canvas.width - pixels) / 2, (canvas.height - pixels) / 2, pixels, pixels, 0, 0, pixels, pixels);
    animal.nutSpriteSize = size;
  }

  /** Nussbild zeigen, solange die Nuss frei liegt oder fällt und außerhalb der Zeichenfläche ist. */
  function placeNutSprite(animal) {
    const { simulation, nutCanvas, stage, nutSpriteSize } = animal;
    const nut = simulation.nut;
    let visible = false;
    if (!nut.held && (nut.state === 'rest' || nut.state === 'falling')) {
      const [x, y] = toScreen(nut.position);
      const margin = nutSpriteSize;
      const onStage = x > stage.left + margin && x < stage.left + stage.width - margin && y > stage.top + margin && y < stage.top + stage.height - margin;
      visible = !onStage;
      if (visible) {
        const half = nutSpriteSize / 2;
        // Am Bildschirm läuft y nach unten, daher dreht das Bild entgegengesetzt zur Nuss im Gelände.
        nutCanvas.style.transform = `translate3d(${Math.round(x - half)}px, ${Math.round(y - half)}px, 0) rotate(${-nut.spin}rad)`;
      }
    }
    nutCanvas.style.visibility = visible ? 'visible' : 'hidden';
  }

  /** Bahnen und Sprünge einzeichnen (zum Prüfen; über das Menü bzw. ?terrain=1). */
  function drawTerrain() {
    terrainDirty = false;
    const context = terrainCanvas.getContext('2d');
    const ratio = terrainCanvas.width / window.innerWidth;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, window.innerWidth, window.innerHeight);
    if (!desk.showTerrain) return;
    // Alle Tiere sehen dasselbe Gelände; das erste steht stellvertretend für alle.
    const terrain = animals[0].simulation.terrain;
    context.lineWidth = 3;
    for (const track of Object.values(terrain.tracks)) {
      for (const segment of track.segments) {
        const a = toScreen(segment.a);
        const b = toScreen(segment.b);
        context.strokeStyle = segment.kind === 'level' ? 'rgba(60, 200, 110, 0.9)' : 'rgba(70, 150, 255, 0.9)';
        context.beginPath();
        context.moveTo(a[0], a[1]);
        context.lineTo(b[0], b[1]);
        context.stroke();
      }
    }
    context.lineWidth = 1.5;
    context.setLineDash([5, 5]);
    context.strokeStyle = 'rgba(255, 190, 60, 0.9)';
    for (const link of terrain.jumpLinks) {
      const from = terrain.track(link.from);
      const takeoff = toScreen(from.surfaceAt((link.takeoffFront[0] + link.takeoffFront[1]) / 2).point);
      const landing = toScreen(terrain.track(link.to).surfaceAt(link.landingFront).point);
      context.beginPath();
      context.moveTo(takeoff[0], takeoff[1]);
      context.quadraticCurveTo((takeoff[0] + landing[0]) / 2, Math.min(takeoff[1], landing[1]) - 40, landing[0], landing[1]);
      context.stroke();
    }
    context.setLineDash([]);
  }

  let frameCount = 0;
  let stillFor = 0;
  let idleTimer = null;
  /** Aus der Ruhe sofort wieder mit voller Bildrate laufen. */
  function wake() {
    stillFor = 0;
    if (idleTimer !== null) {
      clearTimeout(idleTimer);
      idleTimer = null;
      requestAnimationFrame(frame);
    }
  }
  function draw(dt) {
    for (const animal of animals) {
      if (!animal.nutSpriteSize) captureNutSprite(animal);
      placeStage(animal);
      const { simulation } = animal;
      animal.renderer.render({ pose: simulation.pose, tailFrames: simulation.tail.frames, nut: simulation.nut }, dt, false);
      placeNutSprite(animal);
    }
    if (terrainDirty) drawTerrain();
  }

  /** Ruhe heißt: Alle Tiere stehen, die Schwänze sind ausgeschwungen, keine Nuss fällt. */
  function allStill() {
    return animals.every(
      ({ simulation }) => simulation.activity === 'stand' && simulation.tail.tipSpeed() < 0.03 &&
        // Vor dem ersten Schlag aus dem langsamen Ruhetakt aufwachen.
        (!simulation.flick || simulation.flick.inSeconds > 2 * IDLE_FRAME_MS / 1000) &&
        simulation.nut.state !== 'falling',
    );
  }

  /** Stand eines Tiers für die Prüfausgabe. */
  function statusOf(animal) {
    const { simulation, forager, index } = animal;
    const pelvis = toScreen(simulation.pose.pelvis.origin);
    return {
      mode: chase ? chase.modeOf(index) : (forager?.mode ?? 'follow'),
      nut: simulation.nut.held ? 'held' : simulation.nut.state,
      activity: simulation.activity,
      track: simulation.locomotion.trackId,
      pelvis: pelvis.map(Math.round),
      hold: simulation.hold?.trackId ?? null,
    };
  }

  let last = performance.now();
  function frame(now) {
    // Der Zeitstempel des ersten Bildes kann vor dem Start der Seite liegen; in der Ruhe
    // liegen die Bilder weiter auseinander als sonst.
    const idle = stillFor > IDLE_AFTER_S;
    const elapsed = Math.min(Math.max((now - last) / 1000, 0), idle ? 2 * IDLE_FRAME_MS / 1000 : MAX_FRAME_TIME);
    last = now;
    if (animals.length && !view.manualClock) {
      tick(elapsed);
      stillFor = allStill() ? stillFor + elapsed : 0;
      frameCount++;
      draw(elapsed);
      // Zum Prüfen meldet die Seite alle 30 Bilder, wo die Tiere sind, was sie tun und wie
      // viele Bilder je Sekunde gezeichnet wurden.
      if (desk.debug && frameCount % 30 === 0) {
        const fps = Math.round(30000 / (now - (frame.reportedAt ?? now - 500)));
        frame.reportedAt = now;
        const terrain = animals[0].simulation.terrain;
        host.report({
          status: {
            fps,
            phase: chase?.phase ?? 'solo',
            squirrels: animals.map(statusOf),
            tracks: Object.keys(terrain.tracks).length,
            links: terrain.jumpLinks.length,
          },
        });
      }
    }
    if (stillFor > IDLE_AFTER_S && !view.manualClock) {
      idleTimer = setTimeout(() => {
        idleTimer = null;
        requestAnimationFrame(frame);
      }, IDLE_FRAME_MS);
    } else {
      requestAnimationFrame(frame);
    }
  }

  host.ready();
  // Der Gastgeber meldet den ersten Stand; erst danach gibt es Gelände und Tiere.
  while (!animals.length) await new Promise((resolve) => setTimeout(resolve, 20));
  requestAnimationFrame(frame);

  // Schnittstelle für reproduzierbare Prüfaufnahmen und die Konsole (wie in der Studie).
  // simulation und forager zeigen auf das erste Tier, damit die Werkzeuge weiterlaufen.
  window.squirrelStudy = {
    get simulation() {
      return animals[0].simulation;
    },
    get forager() {
      return animals[0].forager;
    },
    get camera() {
      return animals[0].camera;
    },
    get squirrels() {
      return animals;
    },
    get chase() {
      return chase;
    },
    host,
    setManualClock: (manual) => (view.manualClock = manual),
    advance(seconds) {
      const steps = Math.max(0, Math.round(seconds / FIXED_STEP));
      for (let i = 0; i < steps; i++) tick(FIXED_STEP);
      draw(steps * FIXED_STEP);
      return { ...animals[0].simulation.snapshot(), mode: chase ? chase.modeOf(0) : (animals[0].forager?.mode ?? 'follow') };
    },
    setPixelRatio(ratio) {
      view.pixelRatio = ratio;
      resizeStage();
      draw(0);
    },
    snapshot: () => animals[0].simulation.snapshot(),
  };
  document.documentElement.dataset.ready = 'true';
  host.report({ ready: true });
}

start().catch((error) => {
  console.error(error);
  const notice = document.getElementById('notice');
  notice.hidden = false;
  notice.textContent = `Das Eichhörnchen konnte nicht gestartet werden: ${error.message}`;
  document.documentElement.dataset.ready = 'error';
  window.desktopHost?.report({ error: error.message });
});
