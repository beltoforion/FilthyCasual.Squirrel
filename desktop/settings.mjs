// Entscheidet, welche Einstellungen des Leistenmenüs gelten: die gemerkte Datei, von der
// Umgebung übersteuert. Ohne Electron, damit es sich prüfen lässt.

/** Größte Anzahl Tiere, die das Menü anbietet. */
export const MAX_SQUIRRELS = 2;
/** Was beim allerersten Start gilt. */
export const DEFAULT_SETTINGS = Object.freeze({ squirrels: 1, idleOnly: false });

const clampCount = (value) => Math.min(Math.max(Math.round(value), 1), MAX_SQUIRRELS);

/**
 * @param {string|null} stored  Inhalt der gemerkten Datei, oder null beim ersten Start
 * @param {object} [env]        Umgebung; SQUIRREL_COUNT und SQUIRREL_IDLE_ONLY stechen das Gemerkte
 * @returns {{squirrels: number, idleOnly: boolean}}
 */
export function readSettings(stored, env = {}) {
  const settings = { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(stored ?? '');
    const count = Number(parsed.squirrels);
    if (Number.isFinite(count)) settings.squirrels = clampCount(count);
    settings.idleOnly = parsed.idleOnly === true;
  } catch {
    // Keine oder beschädigte Datei: Es gelten die Vorgaben.
  }
  const wanted = Number(env.SQUIRREL_COUNT);
  if (env.SQUIRREL_COUNT !== undefined && Number.isFinite(wanted)) settings.squirrels = clampCount(wanted);
  if (env.SQUIRREL_IDLE_ONLY !== undefined) settings.idleOnly = env.SQUIRREL_IDLE_ONLY === '1';
  return settings;
}
