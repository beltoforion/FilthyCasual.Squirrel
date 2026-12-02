// Eingabesteuerung: Der Mauszeiger liefert das Bewegungsziel.
//
// Zeigerbewegungen werden in Weltkoordinaten der Bewegungsebene umgerechnet und als
// Zielpunkt gemeldet; ein Klick auf die Nuss löst das Aufnehmen aus. Welcher Halt aus
// dem Zielpunkt wird, entscheidet die Simulation.

/** Fangradius um die Nuss in Bildschirmpixeln und in Metern (der größere Wert gilt). */
const NUT_PICK_RADIUS_PX = 14;
const NUT_PICK_RADIUS_M = 0.02;

export class PointerTarget {
  /**
   * @param {HTMLElement} element   Fläche, auf der der Zeiger verfolgt wird
   * @param {Camera} camera
   * @param {object} handlers
   * @param {(world:number[]) => void} handlers.onTarget   neuer Zielpunkt [x, y] in Metern
   * @param {() => void} handlers.onNut                    Klick auf die Nuss
   * @param {() => number[]|null} handlers.nutPosition      Lage der Nuss, solange sie am Boden liegt
   */
  constructor(element, camera, handlers) {
    this.element = element;
    this.camera = camera;
    this.handlers = handlers;
    element.addEventListener('pointermove', (event) => this.#move(event));
    element.addEventListener('pointerdown', (event) => this.#press(event));
  }

  #toWorld(event) {
    const bounds = this.element.getBoundingClientRect();
    return this.camera.screenToWorld(event.clientX - bounds.left, event.clientY - bounds.top);
  }

  #overNut(world) {
    const nut = this.handlers.nutPosition();
    if (!nut) return false;
    const radius = Math.max(NUT_PICK_RADIUS_M, NUT_PICK_RADIUS_PX / this.camera.pixelsPerMeter);
    return Math.hypot(world[0] - nut[0], world[1] - nut[1]) < radius;
  }

  #move(event) {
    const world = this.#toWorld(event);
    this.element.classList.toggle('over-nut', this.#overNut(world));
    this.handlers.onTarget(world);
  }

  #press(event) {
    const world = this.#toWorld(event);
    if (this.#overNut(world)) this.handlers.onNut();
    else this.handlers.onTarget(world);
  }
}
