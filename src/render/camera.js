// Kamera der Studie: orthografische Seitenansicht mit leichter Aufsicht.
//
// Die Bewegungsebene (z = 0) wird unverzerrt abgebildet. Tiefe verschiebt einen Punkt
// nur ein wenig nach oben (Kavalierprojektion), sodass der Boden als Fläche, die
// Oberkanten von Pfosten und Podesten als schmale Bänder und die abgewandten Pfoten
// knapp über den zugewandten erscheinen.

import { ROOM } from '../world/testRoom.js';

/** Bildhöhe je Meter Tiefe [m/m]; entspricht einem Blick von etwa 9° oberhalb der Waagrechten. */
export const OBLIQUE_LIFT = 0.16;
/** Tiefenbereich, der auf den Tiefenpuffer abgebildet wird [m]. */
const DEPTH_RANGE = 4;

export class Camera {
  constructor() {
    this.widthPx = 1;
    this.heightPx = 1;
    this.customView = null;
    this.#update();
  }

  /** Größe der Zeichenfläche in CSS-Pixeln. */
  resize(widthPx, heightPx) {
    this.widthPx = Math.max(1, widthPx);
    this.heightPx = Math.max(1, heightPx);
    this.#update();
  }

  /**
   * Bildausschnitt festlegen (für Nahaufnahmen der Prüfsequenzen); null zeigt den Raum.
   * @param {{centerX:number, centerY:number, width:number}|null} view  Maße in Metern
   */
  setView(view) {
    this.customView = view;
    this.#update();
  }

  #update() {
    const aspect = this.widthPx / this.heightPx;
    if (this.customView) {
      this.widthM = this.customView.width;
      this.heightM = this.widthM / aspect;
      this.centerX = this.customView.centerX;
      this.centerY = this.customView.centerY;
    } else {
      // Den festgelegten Raumausschnitt vollständig zeigen; überschüssige Fläche geht
      // bei breiten Fenstern an die Seiten, bei hohen an die Wand über dem Geschehen.
      const view = ROOM.view;
      const viewWidth = view.xMax - view.xMin;
      const viewHeight = view.yMax - view.yMin;
      const scale = Math.min(this.widthPx / viewWidth, this.heightPx / viewHeight);
      this.widthM = this.widthPx / scale;
      this.heightM = this.heightPx / scale;
      this.centerX = (view.xMin + view.xMax) / 2;
      this.centerY = view.yMin + Math.min(viewHeight / 2, this.heightM / 2) + Math.max(0, (this.heightM - viewHeight) * 0.42);
    }
    this.pixelsPerMeter = this.widthPx / this.widthM;
    const sx = 2 / this.widthM;
    const sy = 2 / this.heightM;
    // Spaltenweise 4×4-Matrix Welt → Clipraum.
    this.matrix = new Float32Array([
      sx, 0, 0, 0,
      0, sy, 0, 0,
      0, sy * OBLIQUE_LIFT, 2 / DEPTH_RANGE, 0,
      -this.centerX * sx, -this.centerY * sy, 0, 1,
    ]);
  }

  /** Weltpunkt → CSS-Pixel. */
  worldToScreen(point) {
    const x = (point[0] - this.centerX) * this.pixelsPerMeter + this.widthPx / 2;
    const y =
      this.heightPx / 2 - (point[1] + OBLIQUE_LIFT * (point[2] ?? 0) - this.centerY) * this.pixelsPerMeter;
    return [x, y];
  }

  /** CSS-Pixel → Punkt der Bewegungsebene z = 0. */
  screenToWorld(xPx, yPx) {
    return [
      (xPx - this.widthPx / 2) / this.pixelsPerMeter + this.centerX,
      (this.heightPx / 2 - yPx) / this.pixelsPerMeter + this.centerY,
    ];
  }
}
