#!/usr/bin/env node
// Prüft, dass der eingebaute Webserver die Seite der Schreibtischebene ausliefert.
// Läuft im Bau auf GitHub auf Linux und Windows (dort mit Rückstrich-Pfaden).
//   node tools/serve-check.mjs   → "overlay.html 200" (Exit 0), sonst Exit 1

import { startServer } from './serve.mjs';

const { server, port } = await startServer(0);
const response = await fetch(`http://127.0.0.1:${port}/desktop/overlay.html`);
server.close();
console.log('overlay.html', response.status);
process.exit(response.status === 200 ? 0 : 1);
