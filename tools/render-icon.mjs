#!/usr/bin/env node
// Rendert das Programmsymbol: das Eichhörnchen sitzt und hält eine Nuss, auf durchsichtigem
// Grund, quadratisch in 512 × 512 Pixeln.
//
//   node tools/render-icon.mjs [ausgabe.png]        (Vorgabe: build/icon.png)
//
// Braucht wie tools/capture.mjs Chrome oder Chromium und ImageMagick (convert, identify).
// Ohne Grafikbeschleunigung: CAPTURE_CHROME_FLAGS="--use-angle=swiftshader --enable-unsafe-swiftshader"

import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { launchChrome } from './capture.mjs';
import { startServer } from './serve.mjs';

const OUTPUT = resolve(process.argv[2] ?? 'build/icon.png');
const SIZE = 512;
/**
 * Bildgröße und Bildschirmpixel je Meter: Das sitzende Tier wird damit gut 600 Pixel hoch,
 * und die Arbeitsfläche bleibt mit 1,2 m breit genug, dass die Nuss vor dem Tier landet.
 */
const VIEW = { width: 3600, height: 1600 };
const SCALE = 3000;

const { server, port } = await startServer(0);
const { browser, close } = await launchChrome(VIEW.width, VIEW.height);
const work = await mkdtemp(join(tmpdir(), 'symbol-'));
try {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  };
  await send('Emulation.setDeviceMetricsOverride', { ...VIEW, deviceScaleFactor: 1, mobile: false });
  await send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } });
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/desktop/overlay.html?scale=${SCALE}&windows=%5B%5D&terrain=0&forage=0` });
  for (let i = 0; i < 400 && (await evaluate('document.documentElement?.dataset.ready ?? ""')) !== 'true'; i++) {
    await new Promise((ok) => setTimeout(ok, 50));
  }
  // Nuss vor das Tier legen, holen lassen, hinsetzen und ein Stück fressen.
  await evaluate(`(() => {
    document.getElementById('backdrop').hidden = true;
    const study = squirrelStudy, sim = study.simulation;
    study.setManualClock(true);
    study.setPixelRatio(1);
    const x = sim.pose.head.noseTip[0] + 0.08;
    sim.dropNut([x, 0.03]);
    study.advance(0.5);
    sim.requestNut();
    for (let t = 0; t < 8 && !(sim.nut.held && sim.canSit); t += 0.1) study.advance(0.1);
    if (!sim.startEating()) throw new Error(\`Das Tier konnte sich nicht setzen (\${sim.activity}, Nuss \${sim.nut.held ? 'im Maul' : sim.nut.state}).\`);
    study.advance(1.2);
    return true;
  })()`);
  const raw = join(work, 'roh.png');
  await writeFile(raw, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
  // Auf das Tier zuschneiden, quadratisch mit etwas Rand auffüllen, verkleinern.
  const trimmed = join(work, 'zugeschnitten.png');
  execFileSync('convert', [raw, '-trim', '+repage', trimmed]);
  const [w, h] = execFileSync('identify', ['-format', '%w %h', trimmed], { encoding: 'utf8' }).split(' ').map(Number);
  const side = Math.round(Math.max(w, h) * 1.06);
  execFileSync('convert', [trimmed, '-background', 'none', '-gravity', 'center', '-extent', `${side}x${side}`, '-resize', `${SIZE}x${SIZE}`, OUTPUT]);
  console.log(`${OUTPUT} (${SIZE} × ${SIZE}, Tier ${w} × ${h} Pixel vor dem Verkleinern)`);
} finally {
  await close();
  server.close();
  await rm(work, { recursive: true, force: true });
}
