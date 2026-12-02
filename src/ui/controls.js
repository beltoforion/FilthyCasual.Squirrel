// Bedienelemente: Zeitlupe, Skelettansicht und Rücksprung zur Startposition.
// Tasten: 1–4 Zeitlupenstufe, Leertaste Zeitlupe an/aus, S Skelett, R Start.

/**
 * @param {object} handlers
 * @param {(scale:number) => void} handlers.onTimeScale
 * @param {(visible:boolean) => void} handlers.onSkeleton
 * @param {() => void} handlers.onReset
 */
export function bindControls(handlers) {
  const tempoButtons = [...document.querySelectorAll('[data-time-scale]')];
  const skeletonButton = document.getElementById('toggle-skeleton');
  const resetButton = document.getElementById('reset');
  let timeScale = 1;
  let slowScale = 0.25;

  const setTimeScale = (scale) => {
    timeScale = scale;
    if (scale < 1) slowScale = scale;
    for (const button of tempoButtons) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.timeScale) === scale));
    }
    handlers.onTimeScale(scale);
  };
  const setSkeleton = (visible) => {
    skeletonButton.setAttribute('aria-pressed', String(visible));
    handlers.onSkeleton(visible);
  };

  for (const button of tempoButtons) {
    button.addEventListener('click', () => setTimeScale(Number(button.dataset.timeScale)));
  }
  skeletonButton.addEventListener('click', () => {
    setSkeleton(skeletonButton.getAttribute('aria-pressed') !== 'true');
  });
  resetButton.addEventListener('click', () => handlers.onReset());

  window.addEventListener('keydown', (event) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === ' ') {
      event.preventDefault();
      setTimeScale(timeScale < 1 ? 1 : slowScale);
    } else if (key === 's') {
      setSkeleton(skeletonButton.getAttribute('aria-pressed') !== 'true');
    } else if (key === 'r') {
      handlers.onReset();
    } else if (key >= '1' && key <= String(tempoButtons.length)) {
      setTimeScale(Number(tempoButtons[Number(key) - 1].dataset.timeScale));
    }
  });

  return { setTimeScale, setSkeleton };
}
