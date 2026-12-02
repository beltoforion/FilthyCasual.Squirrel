#!/usr/bin/env node
// Kleiner statischer Webserver ohne Abhängigkeiten, damit die ES-Module und
// Shader-Dateien der Studie lokal geladen werden können.
//   node tools/serve.mjs [Port]

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.glsl': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

export function startServer(port = 0) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const relative = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      let file = resolve(join(ROOT, relative));
      if (file !== ROOT && !file.startsWith(ROOT + '/')) throw Object.assign(new Error('forbidden'), { code: 403 });
      if ((await stat(file)).isDirectory()) file = join(file, 'index.html');
      const body = await readFile(file);
      response.writeHead(200, {
        'Content-Type': MIME[extname(file)] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      response.end(body);
    } catch (error) {
      response.writeHead(error.code === 403 ? 403 : 404, { 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error.code === 403 ? 'Zugriff verweigert' : 'Nicht gefunden');
    }
  });
  return new Promise((resolveStart) => {
    server.listen(port, '127.0.0.1', () => resolveStart({ server, port: server.address().port }));
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const requested = Number(process.argv[2] ?? process.env.PORT ?? 5173);
  const { port } = await startServer(requested);
  console.log(`Bewegungsstudie läuft unter http://127.0.0.1:${port}/  (Beenden mit Strg+C)`);
}
