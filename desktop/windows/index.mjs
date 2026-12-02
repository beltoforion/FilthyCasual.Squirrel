// Fensterquelle je Betriebssystem. Jede Quelle liefert dasselbe: die sichtbaren Fenster von
// hinten nach vorn als Rechtecke { id, x, y, width, height } in Bildschirmpixeln, und sie
// meldet sich, sobald sich etwas ändert. Wer ein weiteres System anbindet (Windows: die
// Fensterfunktionen von user32), braucht nur eine weitere Quelle mit dieser Schnittstelle.

/**
 * @param {object} options  onWindows(windows), ownPid
 * @returns {Promise<{refresh:() => void, close:() => void}>}
 */
export async function createWindowSource(options) {
  if (process.platform === 'linux') {
    if (process.env.XDG_SESSION_TYPE === 'wayland' && !process.env.DISPLAY) {
      throw new Error('Unter Wayland lassen sich fremde Fenster nicht auslesen.');
    }
    const { createX11WindowSource } = await import('./x11.mjs');
    return createX11WindowSource(options);
  }
  throw new Error(`Für ${process.platform} gibt es noch keine Fensterquelle.`);
}
