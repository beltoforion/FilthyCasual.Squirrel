#!/usr/bin/env node
// Nimmt die Prüfsequenzen der Studie reproduzierbar auf.
//
// Das Werkzeug startet den lokalen Webserver und ein Chrome ohne Fenster, lässt die
// Simulation mit fester Schrittweite laufen und schreibt je Sequenz
//   – Bildtafeln (Einzelbilder mit Zeitstempel, in Echtzeit-Abstand und in Zeitlupe),
//   – eine JSON-Datei mit Messwerten (Pfotenhalt, Gelenkreichweite, Schwanzbiegung, Nuss).
//
// Aufruf:  node tools/capture.mjs [--out ordner] [--only name,name] [--list]
//          [--shots teilname] [--no-sheets]
// Braucht Google Chrome oder Chromium sowie ImageMagick ("montage") für die Tafeln.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEQUENCES } from './sequences.mjs';
import { startServer } from './serve.mjs';

const TILE = { follow: [560, 350], head: [560, 350], room: [1180, 520] };
const GRID = { follow: [4, 3], head: [4, 3], room: [2, 4] };

function parseArguments(argv) {
  const options = { out: 'captures', only: null, shots: null, list: false, sheets: true };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--out') options.out = argv[++i];
    else if (arg === '--only') options.only = argv[++i].split(',');
    else if (arg === '--shots') options.shots = argv[++i];
    else if (arg === '--list') options.list = true;
    else if (arg === '--no-sheets') options.sheets = false;
  }
  return options;
}

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ];
  const found = candidates.find((path) => path && existsSync(path));
  if (!found) throw new Error('Kein Chrome gefunden. Pfad über CHROME_PATH angeben.');
  return found;
}

/** Minimale Anbindung an das Chrome-DevTools-Protokoll über den eingebauten WebSocket. */
class DevTools {
  static async connect(url) {
    const socket = new WebSocket(url);
    await new Promise((ok, fail) => {
      socket.addEventListener('open', ok, { once: true });
      socket.addEventListener('error', () => fail(new Error('DevTools-Verbindung fehlgeschlagen')), { once: true });
    });
    return new DevTools(socket);
  }

  constructor(socket) {
    this.socket = socket;
    this.nextId = 1;
    this.pending = new Map();
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data);
      const waiting = this.pending.get(message.id);
      if (!waiting) return;
      this.pending.delete(message.id);
      if (message.error) waiting.fail(new Error(message.error.message));
      else waiting.ok(message.result);
    });
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    this.socket.send(JSON.stringify({ id, method, params, sessionId }));
    return new Promise((ok, fail) => this.pending.set(id, { ok, fail }));
  }
}

export async function launchChrome(width, height) {
  const profile = await mkdtemp(join(tmpdir(), 'bewegungsstudie-chrome-'));
  const child = spawn(
    findChrome(),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-scrollbars',
      '--mute-audio',
      '--ignore-gpu-blocklist',
      '--enable-webgl',
      // Ohne Fenster rendert Chrome sonst in Software (etwa 300-mal langsamer). Unter Linux
      // schaltet --use-angle=gl die Grafikkarte ein; andere Schalter über CAPTURE_CHROME_FLAGS.
      ...(process.env.CAPTURE_CHROME_FLAGS ?? (process.platform === 'linux' ? '--use-angle=gl' : ''))
        .split(' ')
        .filter(Boolean),
      `--window-size=${width},${height}`,
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  const portFile = join(profile, 'DevToolsActivePort');
  let exited = false;
  child.once('exit', () => (exited = true));
  for (let i = 0; i < 200 && !existsSync(portFile) && !exited; i++) await new Promise((ok) => setTimeout(ok, 50));
  if (!existsSync(portFile)) {
    child.kill();
    throw new Error(
      'Chrome ließ sich nicht starten. Häufige Ursache: Der Pfad des temporären Ordners (TMPDIR) ist zu lang.',
    );
  }
  const [port, path] = (await readFile(portFile, 'utf8')).trim().split('\n');
  const browser = await DevTools.connect(`ws://127.0.0.1:${port}${path}`);
  const close = async () => {
    try {
      await browser.send('Browser.close');
    } catch {
      child.kill();
    }
    await new Promise((ok) => setTimeout(ok, 300));
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
  };
  return { browser, close };
}

/** Eine Seite mit fester Größe öffnen und warten, bis die Studie bereit ist. */
export async function openStudy(browser, url, width, height) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url });
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  };
  for (let i = 0; i < 400; i++) {
    const state = await evaluate('document.documentElement?.dataset.ready ?? ""');
    if (state === 'true') break;
    if (state === 'error') throw new Error(await evaluate('document.getElementById("notice").textContent'));
    await new Promise((ok) => setTimeout(ok, 50));
  }
  await evaluate(`document.body.classList.add('capture'); squirrelStudy.setManualClock(true); squirrelStudy.setPixelRatio(1); true`);
  const screenshot = async () => (await send('Page.captureScreenshot', { format: 'png' })).data;
  const close = () => browser.send('Target.closeTarget', { targetId });
  return { evaluate, screenshot, close };
}

/**
 * Hilfsfunktionen, die in der Seite laufen: Sequenz starten, bis zu einem Zeitpunkt
 * vorrücken (Ereignisse werden zur richtigen Zeit ausgelöst) und Messwerte sammeln.
 */
export const PAGE_HELPERS = `
window.__sequence = {
  begin(spec) {
    const study = squirrelStudy, sim = study.simulation;
    const track = sim.terrain.track(spec.start.trackId);
    const point = track.closestS([spec.start.x, track.surfaceAt(0).point[1]]);
    sim.placeAt(spec.start.trackId, point.s, spec.start.heading);
    study.simulation.pointer = null;
    this.spec = spec; this.time = 0; this.next = 0;
    this.metrics = { steps: 0, stretchedSteps: 0, stretchedByLimb: {}, maxTailBend: 0, maxFootDrift: 0,
      minContactsOnTrunk: 4, trunkSteps: 0, nut: { grippedAt: null, liftAt: null, gripError: null,
      heightAtGrip: null, maxMouthGap: 0 }, timeline: [], maxSpeed: 0 };
    this.anchors = new Map(); this.lastActivity = null;
    study.advance(0);
  },
  to(time) {
    const study = squirrelStudy, sim = study.simulation, step = 1 / 240, m = this.metrics;
    while (this.time + 1e-9 < time) {
      const events = this.spec.events;
      while (this.next < events.length && events[this.next].t <= this.time + 1e-9) {
        const event = events[this.next++];
        if (event.pointer) sim.setPointer(event.pointer);
        if (event.nut) sim.requestNut();
      }
      sim.step(step);
      this.time += step;
      // --- Messwerte ---
      m.steps++;
      const snap = sim.snapshot();
      m.maxSpeed = Math.max(m.maxSpeed, Math.abs(snap.speed));
      if (snap.stretched.length) { m.stretchedSteps++; for (const n of snap.stretched) m.stretchedByLimb[n] = (m.stretchedByLimb[n] || 0) + 1; }
      m.maxTailBend = Math.max(m.maxTailBend, snap.tailMaxBend);
      let planted = 0;
      for (const foot of sim.feet) {
        if (foot.mode === 'stance') {
          planted++;
          const key = foot.name, p = foot.surfacePoint;
          const anchor = this.anchors.get(key);
          if (anchor && anchor.id === foot.contact.s + ':' + foot.contact.trackId + ':' + foot.contact.z) {
            m.maxFootDrift = Math.max(m.maxFootDrift, Math.hypot(p[0] - anchor.p[0], p[1] - anchor.p[1], p[2] - anchor.p[2]));
          } else this.anchors.set(key, { id: foot.contact.s + ':' + foot.contact.trackId + ':' + foot.contact.z, p: p.slice() });
        } else this.anchors.delete(foot.name);
      }
      if (sim.locomotion.surface.trunk > 0.6 && !sim.maneuver?.airborne) { m.trunkSteps++; m.minContactsOnTrunk = Math.min(m.minContactsOnTrunk, planted); }
      const nut = sim.nut;
      if (nut.held) {
        if (m.nut.grippedAt === null) { m.nut.grippedAt = this.time; m.nut.gripError = sim.lastGripError ?? null; m.nut.heightAtGrip = nut.position[1]; }
        if (m.nut.liftAt === null && nut.position[1] > 0.0075 + 0.004) m.nut.liftAt = this.time;
        const mouth = sim.pose.head.incisors;
        m.nut.maxMouthGap = Math.max(m.nut.maxMouthGap, Math.hypot(nut.position[0] - mouth[0], nut.position[1] - mouth[1], nut.position[2] - mouth[2]));
      }
      if (snap.activity !== this.lastActivity) { m.timeline.push([Number(this.time.toFixed(3)), snap.activity]); this.lastActivity = snap.activity; }
    }
    study.advance(0);
    return sim.snapshot();
  },
};
true`;

export function viewFor(shot, snapshot) {
  if (shot.view === 'room') return null;
  const width = shot.width;
  if (shot.view === 'head') return { centerX: snapshot.nose[0], centerY: snapshot.nose[1] + 0.01, width };
  // Bildmitte = Mitte des Rechtecks um Nase, Becken, Pfoten und Schwanzspitze.
  const points = [snapshot.nose, snapshot.head, snapshot.pelvis, snapshot.tailTip, ...snapshot.feet.map((foot) => foot.point)];
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return {
    centerX: (Math.min(...xs) + Math.max(...xs)) / 2,
    centerY: (Math.min(...ys) + Math.max(...ys)) / 2 + 0.01,
    width,
  };
}

function montage(files, labels, output, columns, title) {
  const args = ['-background', '#1b1b1b', '-fill', '#e8e6df', '-pointsize', '15', '-font', 'DejaVu-Sans'];
  files.forEach((file, i) => args.push('-label', labels[i], file));
  args.push('-tile', `${columns}x`, '-geometry', '+3+3', '-title', title, output);
  const result = spawnSync('montage', args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`montage fehlgeschlagen: ${result.stderr}`);
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  if (options.list) {
    for (const [name, sequence] of Object.entries(SEQUENCES)) {
      console.log(`${name}: ${sequence.title}`);
      for (const shot of sequence.shots) console.log(`    ${shot.name} (${shot.view}, ${shot.from}–${shot.to} s)`);
    }
    return;
  }
  const outDir = resolve(options.out);
  await mkdir(outDir, { recursive: true });
  const { server, port } = await startServer(0);
  const url = `http://127.0.0.1:${port}/index.html`;
  const { browser, close } = await launchChrome(1300, 800);
  const summary = {};
  try {
    const names = Object.keys(SEQUENCES).filter((name) => !options.only || options.only.includes(name));
    for (const name of names) {
      const sequence = SEQUENCES[name];
      // --- Messlauf über die ganze Sequenz ---
      let page = await openStudy(browser, url, 640, 360);
      await page.evaluate(PAGE_HELPERS);
      await page.evaluate(`__sequence.begin(${JSON.stringify(sequence)}); true`);
      await page.evaluate(`__sequence.to(${sequence.duration}); true`);
      const metrics = await page.evaluate('__sequence.metrics');
      metrics.maxTailBendDeg = Number(((metrics.maxTailBend * 180) / Math.PI).toFixed(1));
      metrics.maxFootDriftMm = Number((metrics.maxFootDrift * 1000).toFixed(3));
      summary[name] = metrics;
      await writeFile(join(outDir, `${name}.json`), JSON.stringify({ title: sequence.title, ...metrics }, null, 2));
      await page.close();
      console.log(`${name}: Messlauf fertig (${metrics.steps} Schritte)`);
      if (!options.sheets) continue;

      // --- Bildtafeln ---
      for (const shot of sequence.shots) {
        if (options.shots && !shot.name.includes(options.shots)) continue;
        const [tileWidth, tileHeight] = TILE[shot.view];
        const [columns, rows] = GRID[shot.view];
        page = await openStudy(browser, url, tileWidth, tileHeight);
        await page.evaluate(PAGE_HELPERS);
        await page.evaluate(`__sequence.begin(${JSON.stringify(sequence)}); squirrelStudy.setSkeleton(${Boolean(shot.skeleton)}); true`);
        const frameDir = join(outDir, 'frames', name, shot.name);
        await rm(frameDir, { recursive: true, force: true });
        await mkdir(frameDir, { recursive: true });
        const files = [];
        const labels = [];
        for (let time = shot.from, index = 0; time <= shot.to + 1e-9; time += shot.every, index++) {
          const snapshot = await page.evaluate(`__sequence.to(${time})`);
          await page.evaluate(`squirrelStudy.setView(${JSON.stringify(viewFor(shot, snapshot))}); true`);
          const file = join(frameDir, `${String(index).padStart(3, '0')}.png`);
          await writeFile(file, Buffer.from(await page.screenshot(), 'base64'));
          files.push(file);
          labels.push(`${time.toFixed(3)} s · ${snapshot.activity} · ${Math.abs(snapshot.speed).toFixed(2)} m/s`);
        }
        await page.close();
        const perSheet = columns * rows;
        for (let start = 0, sheet = 1; start < files.length; start += perSheet, sheet++) {
          const output = join(outDir, `${name}__${shot.name}__${String(sheet).padStart(2, '0')}.png`);
          const pace = shot.every <= 1 / 30 ? `Zeitlupe, Bildabstand ${(shot.every * 1000).toFixed(1)} ms` : `Bildabstand ${(shot.every * 1000).toFixed(0)} ms`;
          montage(
            files.slice(start, start + perSheet),
            labels.slice(start, start + perSheet),
            output,
            columns,
            `${sequence.title} — ${shot.name} (${pace})`,
          );
        }
        console.log(`${name}: ${shot.name} (${files.length} Bilder)`);
      }
    }
    await writeFile(join(outDir, 'messwerte.json'), JSON.stringify(summary, null, 2));
  } finally {
    await close();
    server.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
