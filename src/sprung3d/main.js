// Einstieg der 3D-Seite: das Eichhörnchen der Studie springt von Krone zu Krone wie im
// Video "Hüpfendes Eichhörnchen in Zeitlupe". Darstellung mit three.js.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadAssets } from '../assets.js';
import { BranchJumpScene } from './branchJumpScene.js';
import { buildCanopyWorld } from './canopyWorld.js';
import { ThreeSquirrel } from './threeSquirrel.js';

/** Längster Zeitschritt, den ein einzelnes Bild simuliert [s]. */
const MAX_FRAME_TIME = 0.05;
/** Tempo der Durchläufe in der Videofolge: Echtzeit, 50 %, 10 % – wie im Video. */
const VIDEO_SEQUENCE = Object.freeze([1, 0.5, 0.1]);

/**
 * Licht der Szene: Sonne von rechts oben, etwas hinter der Bildebene (Richtung zur Sonne),
 * wie im Video: Die rechte Krone leuchtet, das Tier steht von unten gesehen im Gegenlicht.
 * Blauer Himmel als Umgebungslicht. Werte linear. Die Kamera steht auf der Seite +z,
 * damit das Tier wie im Video von rechts nach links springt.
 */
const LIGHT = Object.freeze({
  direction: new THREE.Vector3(0.45, 0.8, -0.35).normalize().toArray(),
  color: [1.05, 0.95, 0.8],
  sky: [0.27, 0.34, 0.48],
  bounce: [0.12, 0.13, 0.09],
  rim: [0.5, 0.36, 0.2],
  sunColor: [1.0, 0.93, 0.8],
  skyColor: [0.62, 0.74, 1.0],
  groundColor: [0.22, 0.24, 0.16],
});

/** Kamera wie im Video: schräg von unten, auf den Sprung gerichtet; folgt dem Tier sanft. */
const VIDEO_VIEW = Object.freeze({
  position: new THREE.Vector3(0.36, 3.8, 1.38),
  target: new THREE.Vector3(0.36, 4.05, 0),
  follow: 0.45,
  fov: 36,
});

async function start() {
  const canvas = document.getElementById('scene');
  const fadeLayer = document.getElementById('fade');
  const tempoLabel = document.getElementById('tempo-label');
  const assets = await loadAssets('assets/');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  const scene = new THREE.Scene();
  scene.add(buildCanopyWorld(LIGHT));
  const squirrel = new ThreeSquirrel(assets, LIGHT);
  scene.add(squirrel.group);

  const camera = new THREE.PerspectiveCamera(VIDEO_VIEW.fov, 1, 0.02, 200);
  camera.position.copy(VIDEO_VIEW.position);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(VIDEO_VIEW.target);
  controls.enableDamping = true;
  controls.minDistance = 0.25;
  controls.maxDistance = 8;
  controls.enabled = false;
  camera.lookAt(VIDEO_VIEW.target);

  const branchScene = new BranchJumpScene();
  const view = { tempoMode: 'video', tempo: 1, cameraMode: 'video', manualClock: false, pixelRatio: null };
  const focus = new THREE.Vector3().copy(VIDEO_VIEW.target);

  const resize = () => {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const pixelRatio = view.pixelRatio ?? Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    // Auf schmalen Bildschirmen den Bildwinkel öffnen, damit beide Kronen zu sehen sind.
    camera.fov = VIDEO_VIEW.fov * Math.max(1, 1.5 / camera.aspect);
    camera.updateProjectionMatrix();
    squirrel.setViewport(width * pixelRatio, height * pixelRatio);
  };
  window.addEventListener('resize', resize);
  resize();

  /** Mitte des Rumpfs, auf die die Kamera schaut. */
  const bodyCentre = () => {
    const pose = branchScene.pose;
    const a = pose.pelvis.origin;
    const b = pose.thorax.origin;
    return new THREE.Vector3((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  };

  const currentTempo = () =>
    view.tempoMode === 'video' ? VIDEO_SEQUENCE[branchScene.loops % VIDEO_SEQUENCE.length] : view.tempo;

  const updateCamera = (dt) => {
    const centre = bodyCentre();
    const follow = 1 - Math.exp(-dt * 2.5);
    if (view.cameraMode === 'video') {
      const wanted = VIDEO_VIEW.target.clone().lerp(centre, VIDEO_VIEW.follow);
      focus.lerp(wanted, follow);
      // Die Kamera schwenkt mit, ohne zu kippen (wie die Handkamera im Video).
      camera.position.copy(VIDEO_VIEW.position).add(focus).sub(VIDEO_VIEW.target);
      camera.lookAt(focus);
    } else {
      // Frei: um das Tier kreisen; der Drehpunkt folgt ihm.
      const shift = centre.clone().sub(controls.target).multiplyScalar(follow);
      controls.target.add(shift);
      camera.position.add(shift);
      controls.update();
    }
  };

  const draw = (simDt, realDt) => {
    squirrel.update(branchScene, simDt);
    updateCamera(realDt);
    fadeLayer.style.opacity = String(branchScene.fade);
    const tempo = currentTempo();
    tempoLabel.textContent = tempo < 1 ? `${Math.round(tempo * 100)}%` : '';
    renderer.render(scene, camera);
  };

  // --- Bedienung ------------------------------------------------------------------------
  const tempoButtons = [...document.querySelectorAll('[data-tempo]')];
  const cameraButtons = [...document.querySelectorAll('[data-camera]')];
  const jumpButtons = [...document.querySelectorAll('[data-jump]')];
  const setTempo = (mode) => {
    view.tempoMode = mode === 'video' ? 'video' : 'fixed';
    if (mode !== 'video') view.tempo = Number(mode);
    for (const button of tempoButtons) button.setAttribute('aria-pressed', String(button.dataset.tempo === String(mode)));
  };
  const setCamera = (mode) => {
    view.cameraMode = mode;
    controls.enabled = mode === 'free';
    if (mode === 'free') {
      // Vom aktuellen Standpunkt aus weiter; gedreht wird um das Tier.
      controls.target.copy(bodyCentre());
      controls.update();
    }
    canvas.classList.toggle('orbit', mode === 'free');
    for (const button of cameraButtons) button.setAttribute('aria-pressed', String(button.dataset.camera === mode));
  };
  const restart = () => {
    branchScene.reset(true);
    squirrel.reset();
  };
  /** Sprungart wechseln: Die Szene beginnt neu, das Tempo der Videofolge bleibt. */
  const setJump = (style) => {
    branchScene.setJumpStyle(style);
    squirrel.reset();
    for (const button of jumpButtons) button.setAttribute('aria-pressed', String(button.dataset.jump === style));
  };
  for (const button of tempoButtons) button.addEventListener('click', () => setTempo(button.dataset.tempo));
  for (const button of cameraButtons) button.addEventListener('click', () => setCamera(button.dataset.camera));
  for (const button of jumpButtons) button.addEventListener('click', () => setJump(button.dataset.jump));
  document.getElementById('restart').addEventListener('click', restart);
  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'r') restart();
    else if (key === 'v') setCamera('video');
    else if (key === 'f') setCamera('free');
    else if (key === 'j') setJump(branchScene.jumpStyle === 'video' ? 'study' : 'video');
    else if (key >= '1' && key <= String(tempoButtons.length)) setTempo(tempoButtons[Number(key) - 1].dataset.tempo);
  });
  // Mit dem ersten Ziehen auf der Bühne wird die Kamera frei.
  canvas.addEventListener('pointerdown', () => {
    if (view.cameraMode !== 'free') setCamera('free');
  });

  let last = performance.now();
  let previousLoops = branchScene.loops;
  const frame = (now) => {
    const elapsed = Math.min(Math.max((now - last) / 1000, 0), MAX_FRAME_TIME);
    last = now;
    if (!view.manualClock) {
      const simDt = elapsed * currentTempo();
      branchScene.step(simDt);
      if (branchScene.loops !== previousLoops) {
        previousLoops = branchScene.loops;
        squirrel.reset();
      }
      draw(simDt, elapsed);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  // Schnittstelle für Prüfungen und die Konsole.
  window.sprung3d = {
    scene: branchScene,
    camera,
    renderer,
    setTempo,
    setCamera,
    setJump,
    restart,
    /** true hält die Echtzeituhr an; die Zeit läuft dann nur über advance(). */
    setManualClock: (manual) => (view.manualClock = manual),
    /** Szene um `seconds` vorrücken und ein Bild zeichnen (Kamera ohne Nachlauf). */
    advance(seconds) {
      branchScene.step(seconds);
      if (branchScene.loops !== previousLoops) {
        previousLoops = branchScene.loops;
        squirrel.reset();
      }
      draw(seconds, 1);
      return { time: branchScene.time, activity: branchScene.activity };
    },
    setPixelRatio(ratio) {
      view.pixelRatio = ratio;
      resize();
    },
  };
  document.documentElement.dataset.ready = 'true';
}

start().catch((error) => {
  console.error(error);
  const notice = document.getElementById('notice');
  notice.hidden = false;
  notice.textContent = `Die Szene konnte nicht gestartet werden: ${error.message}`;
  document.documentElement.dataset.ready = 'error';
});
