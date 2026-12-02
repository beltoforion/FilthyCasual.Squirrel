#!/usr/bin/env node
// Einzelbilder einer Prüfsequenz zu frei gewählten Zeitpunkten – für die genaue
// Betrachtung einer Bewegungsphase.
//
// Aufruf:  node tools/snapshot.mjs --sequence pfosten --times 0.9,1.0,1.1
//          [--view follow|head|room] [--width 0.5] [--skeleton] [--size 1100x700] [--out ordner]

import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { PAGE_HELPERS, launchChrome, openStudy, viewFor } from './capture.mjs';
import { SEQUENCES } from './sequences.mjs';
import { startServer } from './serve.mjs';

const options = { sequence: 'lauf-sprint-stopp', times: [0.1], view: 'follow', width: 0.5, skeleton: false, size: [1100, 700], out: 'captures/einzelbilder' };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const arg = argv[i];
  if (arg === '--sequence') options.sequence = argv[++i];
  else if (arg === '--times') options.times = argv[++i].split(',').map(Number);
  else if (arg === '--view') options.view = argv[++i];
  else if (arg === '--width') options.width = Number(argv[++i]);
  else if (arg === '--skeleton') options.skeleton = true;
  else if (arg === '--size') options.size = argv[++i].split('x').map(Number);
  else if (arg === '--out') options.out = argv[++i];
}

const sequence = SEQUENCES[options.sequence];
if (!sequence) throw new Error(`Unbekannte Sequenz "${options.sequence}". Vorhanden: ${Object.keys(SEQUENCES).join(', ')}`);
const outDir = resolve(options.out);
await mkdir(outDir, { recursive: true });
const { server, port } = await startServer(0);
const { browser, close } = await launchChrome(options.size[0], options.size[1]);
try {
  const page = await openStudy(browser, `http://127.0.0.1:${port}/index.html`, options.size[0], options.size[1]);
  await page.evaluate(PAGE_HELPERS);
  await page.evaluate(`__sequence.begin(${JSON.stringify(sequence)}); squirrelStudy.setSkeleton(${options.skeleton}); true`);
  for (const time of [...options.times].sort((a, b) => a - b)) {
    const snapshot = await page.evaluate(`__sequence.to(${time})`);
    // Zwei Bilder Vorlauf, damit die Überblendung der Skelettansicht abgeschlossen ist.
    for (let i = 0; i < 24; i++) await page.evaluate('squirrelStudy.advance(0); true');
    await page.evaluate(`squirrelStudy.setView(${JSON.stringify(viewFor(options, snapshot))}); true`);
    const file = join(outDir, `${options.sequence}_${time.toFixed(3)}${options.skeleton ? '_skelett' : ''}.png`);
    await writeFile(file, Buffer.from(await page.screenshot(), 'base64'));
    console.log(`${file}  ${snapshot.activity}  ${Math.abs(snapshot.speed).toFixed(2)} m/s`);
  }
} finally {
  await close();
  server.close();
}
