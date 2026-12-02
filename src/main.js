// Einstieg der Bewegungsstudie: lädt die Ressourcen und verbindet
// Eingabe → Simulation → Darstellung.

import { loadAssets } from './assets.js';
import { PointerTarget } from './input/pointerTarget.js';
import { Camera } from './render/camera.js';
import { SceneRenderer } from './render/sceneRenderer.js';
import { StudyOverlay } from './render/studyOverlay.js';
import { SquirrelSimulation } from './simulation/squirrelSimulation.js';
import { bindControls } from './ui/controls.js';

/** Längster Zeitschritt, den ein einzelnes Bild simuliert [s] (z. B. nach einem Tabwechsel). */
const MAX_FRAME_TIME = 0.05;
/** Schrittweite, mit der Prüfsequenzen reproduzierbar gerechnet werden [s]. */
const FIXED_STEP = 1 / 240;

async function start() {
  const sceneCanvas = document.getElementById('scene');
  const overlayCanvas = document.getElementById('overlay');
  const assets = await loadAssets();

  const simulation = new SquirrelSimulation();
  const camera = new Camera();
  const renderer = new SceneRenderer(sceneCanvas, camera, assets);
  const overlay = new StudyOverlay(overlayCanvas, camera);
  const view = { timeScale: 1, showSkeleton: false, manualClock: false, pixelRatio: null };

  const resize = () => {
    const width = sceneCanvas.clientWidth;
    const height = sceneCanvas.clientHeight;
    const pixelRatio = view.pixelRatio ?? Math.min(window.devicePixelRatio || 1, 2);
    camera.resize(width, height);
    renderer.resize(width, height, pixelRatio);
    overlay.resize(width, height, pixelRatio);
  };
  window.addEventListener('resize', resize);
  resize();

  const draw = (dt) => {
    const state = { pose: simulation.pose, tailFrames: simulation.tail.frames, nut: simulation.nut };
    renderer.render(state, dt, view.showSkeleton);
    overlay.draw({
      pose: simulation.pose,
      tailNodes: simulation.tail.nodes,
      hold: simulation.hold,
      showSkeleton: view.showSkeleton,
    });
  };
  const reset = () => {
    simulation.reset();
    renderer.reset();
  };

  new PointerTarget(sceneCanvas, camera, {
    onTarget: (world) => simulation.setPointer(world),
    onNut: () => simulation.requestNut(),
    nutPosition: () => (simulation.nut.held ? null : simulation.nut.position),
  });
  const controls = bindControls({
    onTimeScale: (scale) => (view.timeScale = scale),
    onSkeleton: (visible) => (view.showSkeleton = visible),
    onReset: reset,
  });

  let last = performance.now();
  const frame = (now) => {
    // Der Zeitstempel des ersten Bildes kann vor dem Start der Seite liegen.
    const elapsed = Math.min(Math.max((now - last) / 1000, 0), MAX_FRAME_TIME);
    last = now;
    if (!view.manualClock) {
      const dt = elapsed * view.timeScale;
      simulation.step(dt);
      draw(dt);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Schnittstelle für reproduzierbare Prüfsequenzen (tools/capture.mjs) und die Konsole.
  window.squirrelStudy = {
    simulation,
    camera,
    /** true hält die Echtzeituhr an; die Zeit läuft dann nur über advance(). */
    setManualClock: (manual) => (view.manualClock = manual),
    /** Simulation um `seconds` vorrücken (feste Schrittweite) und ein Bild zeichnen. */
    advance(seconds) {
      const steps = Math.max(0, Math.round(seconds / FIXED_STEP));
      for (let i = 0; i < steps; i++) simulation.step(FIXED_STEP);
      draw(steps * FIXED_STEP);
      return simulation.snapshot();
    },
    setPointer: (x, y) => simulation.setPointer([x, y]),
    clickNut: () => simulation.requestNut(),
    reset,
    setTimeScale: (scale) => controls.setTimeScale(scale),
    setSkeleton: (visible) => controls.setSkeleton(visible),
    /** Bildausschnitt {centerX, centerY, width} in Metern oder null für den ganzen Raum. */
    setView(rect) {
      camera.setView(rect);
      draw(0);
    },
    setPixelRatio(ratio) {
      view.pixelRatio = ratio;
      resize();
      draw(0);
    },
    snapshot: () => simulation.snapshot(),
  };
  document.documentElement.dataset.ready = 'true';
}

start().catch((error) => {
  console.error(error);
  const notice = document.getElementById('notice');
  notice.hidden = false;
  notice.textContent = `Die Studie konnte nicht gestartet werden: ${error.message}`;
  document.documentElement.dataset.ready = 'error';
});
