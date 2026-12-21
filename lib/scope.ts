export const BASE_FOV = 70;

// The projection scales with camera.zoom. Use the full viewport height,
// not the diameter of the scope mask, to keep reticle angles accurate.
export function tickSpacing(zoom: number) {
  return 100 * Math.tan(0.003) * zoom / (2 * Math.tan(BASE_FOV * Math.PI / 360));
}

export class ScopeZoom {
  power = 1;
  private travel = 0;
  private lastWheel = -Infinity;
  readonly max: number;

  constructor(max: number) {
    this.max = max;
  }

  reset() {
    this.power = 1;
    this.travel = 0;
    this.lastWheel = -Infinity;
  }

  scroll(deltaY: number, mode: number, time: number) {
    if (!deltaY || !Number.isFinite(deltaY)) return;
    // One notch per wheel event. Accumulate small trackpad deltas so a
    // single swipe doesn't jump straight to the highest magnification.
    if (time - this.lastWheel > 180 || this.travel * deltaY < 0) this.travel = 0;
    this.lastWheel = time;
    this.travel += mode === 0 ? deltaY : Math.sign(deltaY) * 40;
    if (Math.abs(this.travel) < 40) return;
    const step = this.travel < 0 ? 2 : -2;
    this.travel = 0;
    this.power = Math.max(1, Math.min(this.max, this.power === 1 && step > 0 ? 2 : this.power + step));
  }
}
