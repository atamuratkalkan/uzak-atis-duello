import { WEAPONS, type MapId, type WeaponId } from "./duel-config";

const mountainZoom: Record<WeaponId,number> = {heavy:40, balanced:32, rapid:28};

export function scopeFor(map:MapId, id:WeaponId) {
  const {scopeFov,maxZoom}=WEAPONS[id];
  return {scopeFov,maxZoom:map==="mountain"?mountainZoom[id]:maxZoom};
}

export const BASE_FOV = 70;

// Preserve the original vertical field of view at the first detent.
export function baseZoom(scopeFov: number) {
  return Math.tan(BASE_FOV * Math.PI / 360) / Math.tan(scopeFov * Math.PI / 360);
}

export function zoomLabel(power: number) {
  return String(Math.round(power * 10) / 10).replace(".", ",");
}

// The projection scales with camera.zoom. Use the full viewport height,
// not the diameter of the scope mask, to keep reticle angles accurate.
export function tickSpacing(zoom: number) {
  return 100 * Math.tan(0.003) * zoom / (2 * Math.tan(BASE_FOV * Math.PI / 360));
}

export class ScopeZoom {
  private readonly levels: number[];
  private index = 0;
  get power() { return this.levels[this.index]; }
  get sensitivity() { return 0.00035 * this.levels[0] / this.power; }
  private travel = 0;
  private lastWheel = -Infinity;

  constructor({ scopeFov, maxZoom }: { scopeFov: number; maxZoom: number }) {
    const start = baseZoom(scopeFov);
    this.levels = [start];
    for (let value = 2 * Math.ceil(start / 2); value < maxZoom; value += 2) {
      if (value > start) this.levels.push(value);
    }
    if (maxZoom > start) this.levels.push(maxZoom);
  }

  reset() {
    this.index = 0;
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
    const step = this.travel < 0 ? 1 : -1;
    this.travel = 0;
    this.index = Math.max(0, Math.min(this.levels.length - 1, this.index + step));
  }
}
