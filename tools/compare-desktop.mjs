#!/usr/bin/env node
// Zwei lokale Arbeitskopien mit den gleichen Zeigerbefehlen und fester Uhr aufnehmen.
// node tools/compare-desktop.mjs <alte-Arbeitskopie> <Ausgabeordner> [Szenennummern ab 0]
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchChrome, openStudy } from './capture.mjs';
import { startServer } from './serve.mjs';

const [baseline, output] = process.argv.slice(2);
if (!baseline || !output) throw new Error('Arbeitskopie und Ausgabeordner angeben.');
const original = await import(pathToFileURL(resolve(baseline, 'tools/serve.mjs')).href);
const clips = [
  { title: 'Bodenlauf und Wende', start: 0.6, frames: 192, scale: 1460, targets: [[12, 1410, 1140], [100, 480, 1150]] },
  { title: 'Sprung auf die Fensterkante', start: 1.06, frames: 144, scale: 1100, targets: [[12, 1960, 860]],
    windows: [{ id: 'a', x: 1550, y: 860, width: 950, height: 260 }] },
  { title: 'Aufstieg und Abstieg', start: 2.28, frames: 282, scale: 830, targets: [[12, 2980, 550], [130, 2990, 1100]] },
  { title: 'Schwanzbewegung im Stand', start: 1.5, frames: 150, scale: 1510, targets: [] },
  { title: 'Hinsetzen, Nagen und Aufstehen', start: 1.5, frames: 624, scale: 1580, targets: [], meal: true },
];

// Läuft auf der jeweiligen Overlay-Seite. Nur der Hintergrund, die mitfahrende
// Kamera und die Messwerte sind für den Vergleich ergänzt.
function compose(clip, index, version) {
  const study = window.squirrelStudy;
  // Die ursprüngliche Einzeltierversion stellt nur das Canvas im DOM bereit.
  const animal = study.squirrels?.[0];
  const canvas = animal?.canvas ?? document.getElementById('scene');
  const sim = study.simulation;
  if (index === 0) {
    sim.placeAt('ground', sim.locomotion.track.segments[1].s0 + clip.start, 1);
    if (clip.meal) {
      sim.nut.held = true;
      sim.nut.follow(sim.pose.head);
    } else {
      sim.nut.vanish();
      if (!clip.targets.length) sim.gaze = [1.95, 0.18];
    }
    animal?.renderer.reset();
    study.setPixelRatio(Math.max(1.5, clip.scale / 900));
  }
  for (const [frame, x, y] of clip.targets) if (index === frame) study.host.setCursor([x, y]);
  if (clip.meal && index === 18 && !sim.startEating()) throw new Error('Fressen konnte nicht beginnen.');
  const pose = study.advance(1 / 60);
  if (Math.abs(pose.time - (index + 1) / 60) > 1e-6) throw new Error('Die Simulationszeit weicht ab.');
  const c = document.createElement('canvas');
  c.width = 880;
  c.height = 720;
  const ctx = c.getContext('2d');
  const accent = version ? '#8de3be' : '#f6c995';
  const label = (txt, x, y, font, color, align = 'left') => {
    ctx.fillStyle = color;
    ctx.font = font;
    ctx.textAlign = align;
    ctx.fillText(txt, x, y);
  };
  ctx.fillStyle = '#142027';
  ctx.fillRect(0, 0, c.width, c.height);
  const scale = clip.scale;
  const [x, y] = pose.pelvis;
  const ox = clip.meal ? 460 - clip.start * scale
    : 440 - x * scale + (scale > 1400 ? sim.pose.pelvis.forward[0] * 38 : 0);
  // Platz für den tief hängenden Schwanz im alten Sitzmodell lassen.
  const oy = clip.meal ? 480 : Math.max(557, 353 + y * scale);
  const X = v => Math.round(ox + v * scale);
  const Y = v => Math.round(oy - v * scale);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 92, 880, 528);
  ctx.clip();
  const g = ctx.createLinearGradient(0, 92, 0, 620);
  g.addColorStop(0, '#758892');
  g.addColorStop(1, '#a4b4ba');
  ctx.fillStyle = g;
  ctx.fillRect(0, 92, 880, 528);
  ctx.fillStyle = '#293940';
  ctx.fillRect(0, Y(0), 880, 530);
  ctx.fillRect(X(3), 92, 880, 530);
  if (clip.windows) ctx.fillRect(X(1.55), Y(.34), scale * .95, scale * .26);
  ctx.fillStyle = '#779098';
  for (let i = 0; i <= 60; i++) {
    ctx.fillRect(X(i / 20), Y(0), 2, i % 2 ? 5 : 10);
    ctx.fillRect(X(3), Y(i / 20), i % 2 ? 5 : 10, 2);
  }
  const offset = new DOMMatrixReadOnly(canvas.style.transform);
  const stage = animal?.stage ?? { left: offset.m41, top: offset.m42, width: canvas.clientWidth, height: canvas.clientHeight };
  ctx.drawImage(canvas, X(stage.left / 1000), Y(1.2 - stage.top / 1000),
    stage.width * scale / 1000, stage.height * scale / 1000);
  ctx.restore();
  label(version ? 'Neu' : 'Alt', 36, 57, 'bold 34px Lato', accent);
  label(clip.title, 842, 55, 'bold 24px Lato', '#e4edf0', 'right');
  ctx.fillStyle = accent;
  ctx.fillRect(0, 88, 880, 4);
  const names = { stand: 'Stand', bound: 'Sprunglauf', hop: 'Hüpfen', turn: 'Wende',
    eat: { sit: 'Hinsetzen', eat: 'Nagen', rise: 'Aufstehen' }[sim.maneuver?.phase] ?? 'Fressen',
    creep: 'Schritt', 'climb-up': 'Aufstieg', 'climb-down': 'Abstieg', 'back-up': 'Rückwärts',
    'jump:crouch': 'Ducken', 'jump:push': 'Abdruck', 'jump:flight': 'Flug', 'jump:landing': 'Landung' };
  const time = ((index + 1) / 60).toFixed(2).replace('.', ',');
  label(time + ' s', 36, 680, '22px DejaVu Sans Mono', '#b9c9cf');
  label(names[pose.activity] ?? pose.activity, 164, 680, 'bold 22px Lato', '#f3f6f7');
  label('Pfotenkontakt', 419, 680, '20px Lato', '#b9c9cf');
  for (const [n, k] of [2, 3, 0, 1].entries()) {
    const on = pose.feet[k].mode === 'stance';
    const px = 625 + n * 59;
    ctx.beginPath();
    ctx.arc(px, 672, 21, 0, Math.PI * 2);
    ctx.fillStyle = on ? accent : '#31434d';
    ctx.fill();
    label(['VL', 'VR', 'HL', 'HR'][n], px, 678, 'bold 16px Lato', on ? '#142027' : '#bed0d6', 'center');
  }
  ctx.fillStyle = '#132026';
  ctx.fillRect(version ? 0 : 877, 0, 3, 720);
  return { png: c.toDataURL('image/png').split(',')[1], activity: names[pose.activity] ?? pose.activity };
}

const servers = [await original.startServer(0), await startServer(0)];
const { browser, close } = await launchChrome(1200, 600);
try {
  for (const [id, clip] of clips.entries()) {
    if (process.argv.length > 4 && !process.argv.slice(4).includes(String(id))) continue;
    const last = [];
    const query = new URLSearchParams({ scale: 1000, forage: 0, windows: JSON.stringify(clip.windows ?? []) });
    const pages = await Promise.all(servers.map(({ port }) =>
      openStudy(browser, `http://127.0.0.1:${port}/desktop/overlay.html?${query}`, 3000, 1200)));
    const dir = join(output, String(id));
    await mkdir(dir, { recursive: true });
    for (let i = 0; i < clip.frames; i++) {
      await Promise.all(pages.map(async (page, version) => {
        const { png, activity } = await page.evaluate(`(${compose})(${JSON.stringify(clip)},${i},${version})`);
        if (last[version] !== activity) console.log(clip.title, version, i, activity);
        last[version] = activity;
        await writeFile(join(dir, `${version}-${String(i).padStart(3, '0')}.png`), Buffer.from(png, 'base64'));
      }));
    }
    await Promise.all(pages.map(page => page.close()));
  }
} finally {
  await close();
  for (const { server } of servers) server.close();
}
