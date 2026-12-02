#!/usr/bin/env node
// Startet die Electron-Ebene (desktop/main.mjs) mit den Umgebungseinstellungen, die schon
// beim Start von Electron stehen müssen – der Grafikprozess entsteht, bevor main.mjs läuft.
//
//   npm run desktop        (entspricht: node desktop/start.mjs)

import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import electronBinary from 'electron';

const env = { ...process.env };
// Der Nvidia-Treiber wartet auf das nächste Bild sonst in einer Schleife, die einen ganzen
// Prozessorkern belegt. So legt er sich stattdessen schlafen: Gemessen fiel die Last des
// Grafikprozesses bei rennendem Tier von rund 100 % auf rund 15 % eines Kerns. Andere
// Treiber beachten die Einstellung nicht.
env.__GL_YIELD ??= 'USLEEP';

const main = fileURLToPath(new URL('./main.mjs', import.meta.url));
const child = spawn(electronBinary, [main, ...process.argv.slice(2)], { stdio: 'inherit', env });
child.on('exit', (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
// Strg+C erreicht Electron direkt; dieser Prozess wartet nur, bis es sich beendet hat.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
