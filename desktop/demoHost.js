// Ersatz für die Electron-Ebene, wenn die Seite in einem gewöhnlichen Browser läuft:
// nachgebaute Fenster als Rechtecke, der Mauszeiger der Seite als Ziel. Damit lässt sich
// das Verhalten ohne Schreibtisch ansehen und für Prüfaufnahmen fernsteuern.
//
//   desktop/overlay.html?terrain=1&scale=600&windows=[{"id":"a","x":300,"y":400,"width":500,"height":350}]
//   desktop/overlay.html?squirrels=2   zwei Tiere, die sich bei ruhendem Zeiger jagen

const DEFAULT_WINDOWS = [
  { id: 'a', x: 260, y: 470, width: 520, height: 330 },
  { id: 'b', x: 900, y: 260, width: 480, height: 420 },
  { id: 'c', x: 620, y: 150, width: 420, height: 260 },
];

export function createDemoHost() {
  const params = new URLSearchParams(location.search);
  const backdrop = document.getElementById('backdrop');
  backdrop.hidden = false;
  let windows = params.has('windows') ? JSON.parse(params.get('windows')) : DEFAULT_WINDOWS;
  let deskListener = () => {};
  let cursorListener = () => {};
  const desk = () => ({
    area: { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight },
    windows,
    pixelsPerMeter: Number(params.get('scale') ?? 600),
    showTerrain: params.get('terrain') === '1',
    forage: params.get('forage') !== '0',
    squirrels: Number(params.get('squirrels') ?? 1),
  });
  const publish = () => {
    backdrop.replaceChildren(
      ...windows.map((win) => {
        const element = document.createElement('div');
        element.className = 'window';
        Object.assign(element.style, { left: `${win.x}px`, top: `${win.y}px`, width: `${win.width}px`, height: `${win.height}px` });
        return element;
      }),
    );
    deskListener(desk());
  };
  window.addEventListener('resize', publish);
  window.addEventListener('pointermove', (event) => cursorListener([event.clientX, event.clientY]));
  return {
    demo: true,
    onDesk: (listener) => (deskListener = listener),
    onCursor: (listener) => (cursorListener = listener),
    ready: publish,
    report: () => {},
    /** Fernsteuerung für Prüfaufnahmen. */
    setWindows(list) {
      windows = list;
      publish();
    },
    setCursor: (point) => cursorListener(point),
  };
}
