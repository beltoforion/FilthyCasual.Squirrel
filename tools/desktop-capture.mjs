#!/usr/bin/env node
// Prüfaufnahmen der Schreibtischfassung: spielt im Browser mit nachgebauten Fenstern
// (desktop/demoHost.js) eine Folge von Zeiger- und Fensterereignissen mit fester
// Schrittweite ab und schreibt Einzelbilder.
//
// Aufruf:  node tools/desktop-capture.mjs <ordner> <name> '<JSON>' [breite höhe]
//   JSON:  { "windows": [{ "id", "x", "y", "width", "height" }],        Fenster zu Beginn [px]
//            "events":  [{ "t": 0.05, "cursor": [x, y] }, { "t": 4, "windows": [...] },
//                        { "t": 1, "run": "sim.dropNut([1.2, 1.5])" }],   beliebiger Befehl an die Simulation
//            "times":   [1.0, 1.2, ...],                                  Aufnahmezeitpunkte [s]
//            "terrain": true, "scale": 600, "forage": false }       forage: Eigenleben (Nüsse) an oder aus
// Braucht wie tools/capture.mjs Google Chrome oder Chromium.

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { launchChrome, openStudy } from './capture.mjs';
import { startServer } from './serve.mjs';

const [outDir, name, specText, w = '1500', h = '900'] = process.argv.slice(2);
if (!outDir || !name || !specText) {
  console.error("Aufruf: node tools/desktop-capture.mjs <ordner> <name> '<JSON>' [breite höhe]");
  process.exit(1);
}
const spec = JSON.parse(specText);
const width = Number(w);
const height = Number(h);
await mkdir(resolve(outDir), { recursive: true });
const { server, port } = await startServer(0);
const { browser, close } = await launchChrome(width, height);
try {
  const query = new URLSearchParams({
    terrain: spec.terrain === false ? '0' : '1',
    scale: String(spec.scale ?? 600),
    forage: spec.forage ? '1' : '0',
    windows: JSON.stringify(spec.windows ?? []),
  });
  const page = await openStudy(browser, `http://127.0.0.1:${port}/desktop/overlay.html?${query}`, width, height);
  const events = spec.events ?? [];
  let time = 0;
  let next = 0;
  for (const target of spec.times) {
    while (time + 1e-9 < target) {
      while (next < events.length && events[next].t <= time + 1e-9) {
        const event = events[next++];
        if (event.cursor) await page.evaluate(`squirrelStudy.host.setCursor(${JSON.stringify(event.cursor)}); true`);
        if (event.windows) await page.evaluate(`squirrelStudy.host.setWindows(${JSON.stringify(event.windows)}); true`);
        if (event.run) await page.evaluate(`((sim) => { ${event.run}; })(squirrelStudy.simulation); true`);
      }
      const step = Math.min(target, next < events.length ? events[next].t : Infinity) - time;
      await page.evaluate(`squirrelStudy.advance(${step}); true`);
      time += step;
    }
    const snapshot = await page.evaluate('squirrelStudy.advance(0)');
    const file = join(resolve(outDir), `${name}_${target.toFixed(2)}.png`);
    await writeFile(file, Buffer.from(await page.screenshot(), 'base64'));
    console.log(`${target.toFixed(2)} s  ${snapshot.mode}  ${snapshot.activity}  auf ${snapshot.trackId}  Becken ${snapshot.pelvis.slice(0, 2).map((v) => v.toFixed(2))}  Nuss ${snapshot.nut.held ? 'im Maul' : snapshot.nut.position.slice(0, 2).map((v) => v.toFixed(2))}`);
  }
} finally {
  await close();
  server.close();
}
