#!/usr/bin/env node
// Prüft, dass die Schreibtischebene und ihr Blender-Modell zusammen geladen werden können.
// Läuft im Bau auf GitHub auf Linux und Windows (dort mit Rückstrich-Pfaden).

import { loadModel } from '../src/render/squirrel/blenderModel.js';
import { startServer } from './serve.mjs';

const { server, port } = await startServer(0);
try {
  const overlay = new URL(`http://127.0.0.1:${port}/desktop/overlay.html`);
  const response = await fetch(overlay);
  if (!response.ok) throw new Error(`overlay.html: HTTP ${response.status}`);
  await response.text();
  console.log('overlay.html', response.status);
  const model = await loadModel(new URL('../assets/sciurus.bin', overlay));
  console.log('sciurus.bin', model.strands.count, 'Fellsträhnen');
} finally {
  server.close();
}
