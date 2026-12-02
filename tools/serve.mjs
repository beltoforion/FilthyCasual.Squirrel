#!/usr/bin/env node
// Kleiner statischer Webserver ohne Abhängigkeiten, damit die ES-Module und
// Shader-Dateien der Studie lokal geladen werden können.
//   node tools/serve.mjs [Port]

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path, { extname, join, normalize, resolve } from 'node:path';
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

/**
 * Liegt `file` im Ordner `root` (oder ist er es selbst)? Vergleicht über den relativen Weg
 * statt über Zeichenketten, damit es auch mit Windows-Pfaden (Rückstrich) stimmt.
 * @param {object} [pathApi]  node:path oder path.win32/path.posix (für Prüfungen)
 */
export function isInsideRoot(root, file, pathApi = path) {
  const relative = pathApi.relative(root, file);
  return relative === '' || (!relative.startsWith('..') && !pathApi.isAbsolute(relative));
}

export function startServer(port = 0) {
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost');
      const relative = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
      let file = resolve(join(ROOT, relative));
      if (!isInsideRoot(ROOT, file)) throw Object.assign(new Error('forbidden'), { code: 403 });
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
