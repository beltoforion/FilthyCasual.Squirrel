// Schreibtischfassung: Das Eichhörnchen läuft auf dem unteren Bildschirmrand, klettert an
// Fensterkanten und springt von Fenster zu Fenster, um zum Mauszeiger zu kommen. Ruht der
// Zeiger, holt es sich herabfallende Nüsse und frisst sie (simulation/behaviour/foraging.js).
//
// Die Seite verbindet Gastgeber → Simulation → Darstellung:
//   – Der Gastgeber (Electron-Ebene, sonst der Ersatz in demoHost.js) meldet die
//     Arbeitsfläche, die sichtbaren Fenster und den Mauszeiger in Pixeln.
//   – Daraus entsteht das Gelände der Simulation in Metern (world/desktopTerrain.js).
//   – Gezeichnet wird auf eine kleine Fläche, die mit dem Tier wandert; der Rest der
//     Ebene bleibt unberührt und kostet den Fenstermanager nichts.

import { loadAssets } from '../src/assets.js';
import { Camera } from '../src/render/camera.js';
import { SceneRenderer } from '../src/render/sceneRenderer.js';
import { Forager } from '../src/simulation/behaviour/foraging.js';
import { NUT_REST_ORIENTATION } from '../src/simulation/nut/nutInteraction.js';
import { SquirrelSimulation } from '../src/simulation/squirrelSimulation.js';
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
 * Ruht das Tier länger als IDLE_AFTER_S, läuft die Schleife nur noch alle IDLE_FRAME_MS:
 * Kopf und Ohren bewegen sich weiter, die Ebene kostet aber kaum noch Rechenzeit. Jede
 * Bewegung des Zeigers oder eines Fensters weckt sie sofort.
 */
const IDLE_AFTER_S = 1.2;
const IDLE_FRAME_MS = 90;
/** Kantenlänge des Nussbilds über die Nuss hinaus [m] (Platz für Drehung und Glanzlicht). */
const NUT_SPRITE_SIZE_M = 0.036;

async function start() {
  const host = window.desktopHost ?? createDemoHost();
  const sceneCanvas = document.getElementById('scene');
  const terrainCanvas = document.getElementById('terrain');
  const nutCanvas = document.getElementById('nut');
  const assets = await loadAssets('../assets/');
  const camera = new Camera();
  const renderer = new SceneRenderer(sceneCanvas, camera, assets, { transparent: true });
  const view = { manualClock: false, pixelRatio: null };

  /** Letzter Stand des Gastgebers und daraus abgeleitete Maße. */
  let desk = null;
  let simulation = null;
  let forager = null;
  let cursor = null;
  let stage = { width: 1, height: 1, left: 0, top: 0 };
  let terrainDirty = true;
  /** Kantenlänge des Nussbilds in Pixeln; 0, solange es noch nicht aufgenommen ist. */
  let nutSpriteSize = 0;

  const toWorld = (point) => [
    (point[0] - desk.area.x) / desk.pixelsPerMeter,
    (desk.area.y + desk.area.height - point[1]) / desk.pixelsPerMeter,
  ];
  const toScreen = (point) => [
    desk.area.x + point[0] * desk.pixelsPerMeter,
    desk.area.y + desk.area.height - point[1] * desk.pixelsPerMeter,
  ];

  function resizeStage() {
    const pixelRatio = view.pixelRatio ?? Math.min(window.devicePixelRatio || 1, 2);
    stage = {
      width: Math.round(STAGE_SIZE_M.width * desk.pixelsPerMeter),
      height: Math.round(STAGE_SIZE_M.height * desk.pixelsPerMeter),
      left: 0,
      top: 0,
    };
    nutSpriteSize = 0;
    sceneCanvas.style.width = `${stage.width}px`;
    sceneCanvas.style.height = `${stage.height}px`;
    camera.resize(stage.width, stage.height);
    renderer.resize(stage.width, stage.height, pixelRatio);
    terrainCanvas.width = Math.round(window.innerWidth * pixelRatio);
    terrainCanvas.height = Math.round(window.innerHeight * pixelRatio);
    terrainDirty = true;
  }

  host.onDesk((next) => {
    const rescaled = !desk || desk.pixelsPerMeter !== next.pixelsPerMeter;
    desk = next;
    const layout = buildDesktopLayout(deskFromPixels(desk.windows, desk.area, desk.pixelsPerMeter));
    if (!simulation) {
      simulation = new SquirrelSimulation(new Terrain(layout));
      // Das Eigenleben lässt sich für Prüfaufnahmen abschalten (?forage=0).
      if (desk.forage !== false) forager = new Forager(simulation);
      else simulation.nut.vanish();
    } else if (rescaled) {
      simulation.terrain.setLayout(layout);
      simulation.reset();
      renderer.reset();
      if (forager) forager.reset();
      else simulation.nut.vanish();
    } else {
      simulation.applyTerrain(layout);
    }
    if (rescaled) resizeStage();
    terrainDirty = true;
    wake();
  });
  host.onCursor((point) => {
    cursor = point;
    wake();
  });

  /** Einen Zeitschritt rechnen: erst entscheiden, was das Tier will, dann bewegen. */
  function tick(dt) {
    const pointer = cursor ? toWorld(cursor) : null;
    if (forager) forager.update(dt, pointer);
    else if (pointer) simulation.setPointer(pointer);
    simulation.step(dt);
  }
  window.addEventListener('resize', () => desk && resizeStage());

  /** Zeichenfläche auf das Tier setzen und die Kamera genau auf ihren Ausschnitt einstellen. */
  function placeStage() {
    const { pelvis, thorax } = simulation.pose;
    const centre = toScreen([
      (pelvis.origin[0] + thorax.origin[0]) / 2,
      (pelvis.origin[1] + thorax.origin[1]) / 2 + STAGE_RAISE_M,
    ]);
    // Ganze Pixel, damit das Bild nicht zwischen zwei Pixeln verschwimmt.
    const left = Math.round(centre[0] - stage.width / 2);
    const top = Math.round(centre[1] - stage.height / 2);
    stage.left = left;
    stage.top = top;
    sceneCanvas.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    const middle = toWorld([left + stage.width / 2, top + stage.height / 2]);
    camera.setView({ centerX: middle[0], centerY: middle[1], width: stage.width / desk.pixelsPerMeter });
  }

  /**
   * Bild der Nuss aufnehmen. Die Zeichenfläche wandert mit dem Tier; liegt die Nuss
   * woanders, zeigt die Seite stattdessen dieses Bild. Dafür wird die Nuss einmal allein
   * gezeichnet – weit weg vom Tier, die Kamera auf ihr – und aus der Zeichenfläche kopiert.
   */
  function captureNutSprite() {
    const pixelsPerMeter = desk.pixelsPerMeter;
    const ratio = sceneCanvas.width / stage.width;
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
      .drawImage(sceneCanvas, (sceneCanvas.width - pixels) / 2, (sceneCanvas.height - pixels) / 2, pixels, pixels, 0, 0, pixels, pixels);
    nutSpriteSize = size;
  }

  /** Nussbild zeigen, solange die Nuss frei liegt oder fällt und außerhalb der Zeichenfläche ist. */
  function placeNutSprite() {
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
    const terrain = simulation.terrain;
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
    if (!nutSpriteSize) captureNutSprite();
    placeStage();
    renderer.render({ pose: simulation.pose, tailFrames: simulation.tail.frames, nut: simulation.nut }, dt, false);
    placeNutSprite();
    if (terrainDirty) drawTerrain();
  }

  let last = performance.now();
  function frame(now) {
    // Der Zeitstempel des ersten Bildes kann vor dem Start der Seite liegen; in der Ruhe
    // liegen die Bilder weiter auseinander als sonst.
    const idle = stillFor > IDLE_AFTER_S;
    const elapsed = Math.min(Math.max((now - last) / 1000, 0), idle ? 2 * IDLE_FRAME_MS / 1000 : MAX_FRAME_TIME);
    last = now;
    if (simulation && !view.manualClock) {
      tick(elapsed);
      // Ruhe heißt: Das Tier steht, der Schwanz ist ausgeschwungen, und keine Nuss fällt.
      const still = simulation.activity === 'stand' && simulation.tail.tipSpeed() < 0.03 && simulation.nut.state !== 'falling';
      stillFor = still ? stillFor + elapsed : 0;
      frameCount++;
      draw(elapsed);
      // Zum Prüfen meldet die Seite alle 30 Bilder, wo das Tier ist, was es tut und wie
      // viele Bilder je Sekunde gezeichnet wurden.
      if (desk.debug && frameCount % 30 === 0) {
        const pelvis = toScreen(simulation.pose.pelvis.origin);
        const fps = Math.round(30000 / (now - (frame.reportedAt ?? now - 500)));
        frame.reportedAt = now;
        host.report({
          status: {
            fps,
            mode: forager?.mode ?? 'follow',
            nut: simulation.nut.held ? 'held' : simulation.nut.state,
            activity: simulation.activity,
            track: simulation.locomotion.trackId,
            pelvis: pelvis.map(Math.round),
            hold: simulation.hold?.trackId ?? null,
            tracks: Object.keys(simulation.terrain.tracks).length,
            links: simulation.terrain.jumpLinks.length,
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
  // Der Gastgeber meldet den ersten Stand; erst danach gibt es Gelände und Tier.
  while (!simulation) await new Promise((resolve) => setTimeout(resolve, 20));
  requestAnimationFrame(frame);

  // Schnittstelle für reproduzierbare Prüfaufnahmen und die Konsole (wie in der Studie).
  window.squirrelStudy = {
    simulation,
    forager,
    camera,
    host,
    setManualClock: (manual) => (view.manualClock = manual),
    advance(seconds) {
      const steps = Math.max(0, Math.round(seconds / FIXED_STEP));
      for (let i = 0; i < steps; i++) tick(FIXED_STEP);
      draw(steps * FIXED_STEP);
      return { ...simulation.snapshot(), mode: forager?.mode ?? 'follow' };
    },
    setPixelRatio(ratio) {
      view.pixelRatio = ratio;
      resizeStage();
      draw(0);
    },
    snapshot: () => simulation.snapshot(),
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
