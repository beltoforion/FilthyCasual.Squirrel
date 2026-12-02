// Fensterquelle je Betriebssystem: X11 unter Linux, user32/dwmapi unter Windows. Jede Quelle
// liefert dasselbe: die sichtbaren Fenster von hinten nach vorn als Rechtecke
// { id, x, y, width, height } in Electrons Maß, und sie meldet sich, sobald sich etwas
// ändert. Wer ein weiteres System anbindet, braucht nur eine weitere Quelle mit dieser
// Schnittstelle.

/**
 * @param {object} options
 * @param {(windows:Array<{id:string,x:number,y:number,width:number,height:number}>) => void} options.onWindows
 * @param {number} [options.ownPid]  Fenster dieses Prozesses (die eigene Ebene) auslassen
 * @param {(rect:{x:number,y:number,width:number,height:number}) => object} [options.toDip]
 *        rechnet ein Rechteck aus Bildschirmpixeln in Electrons Maß (DIP) um. Gemeldet wird
 *        bereits umgerechnet; wer meldet, kennt die Eigenheiten seines Systems.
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
  if (process.platform === 'win32') {
    const { createWin32WindowSource } = await import('./win32.mjs');
    return createWin32WindowSource(options);
  }
  throw new Error(`Für ${process.platform} gibt es noch keine Fensterquelle.`);
}
