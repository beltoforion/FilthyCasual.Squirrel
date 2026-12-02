// Entscheidet, ob und womit sich das installierte Paket für die Nvidia-Einstellung neu
// startet (siehe relaunchForDriver in main.mjs). Ohne Electron, damit es sich prüfen lässt.

/**
 * @param {object} p
 * @param {string} p.platform     process.platform
 * @param {boolean} p.isPackaged  app.isPackaged
 * @param {object} p.env          Umgebung
 * @param {string} p.execPath     laufende Programmdatei
 * @param {(file:string) => boolean} p.exists
 * @returns {string|null}  zu startende Datei, oder null für „nicht neu starten“
 */
export function relaunchTarget({ platform, isPackaged, env, execPath, exists }) {
  if (platform !== 'linux' || !isPackaged || env.__GL_YIELD) return null;
  // Eine AppImage wird beim Beenden ausgehängt und muss über ihre eigene Datei neu starten.
  // APPIMAGE erben aber auch Programme, die aus einer anderen AppImage heraus gestartet
  // wurden; es gilt nur, wenn die laufende Datei in deren Einhängeordner liegt.
  const insideAppImage = env.APPIMAGE && env.APPDIR && execPath.startsWith(`${env.APPDIR}/`);
  const target = insideAppImage ? env.APPIMAGE : execPath;
  return exists(target) ? target : null;
}
