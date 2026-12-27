export const STANCES = ["Ayakta", "Çömelmiş", "Yüzüstü"] as const;
export const SPEED = [1, 0.56, 0.23];

export class Movement {
  stance = 0;
  bend = 0;
  height = 0;
  ground = 0;
  velocity = 0;
  get airborne() { return this.height > this.ground || this.velocity > 0; }

  // Each stair rises 20 cm. Off a ledge, keep the current height and fall.
  tryFloor(next: number) {
    const rise = next - this.height;
    if (rise > (this.airborne ? 0.001 : 0.21)) return false;
    if (!this.airborne && rise >= -0.21) this.height = next;
    this.ground = next;
    return true;
  }

  jump() {
    if (this.airborne) return;
    this.stance = 0;
    this.velocity = 3.9;
  }
  cycle() {
    if (!this.airborne) this.stance = (this.stance + 1) % STANCES.length;
  }
  step(dt: number) {
    const limit = dt * 4.5;
    this.bend += Math.max(-limit, Math.min(limit, this.stance-this.bend));
    if (!this.airborne) return false;
    this.height += this.velocity*dt - 4.905*dt*dt;
    this.velocity -= 9.81*dt;
    if (this.height > this.ground || this.velocity > 0) return false;
    this.height = this.ground;
    this.velocity = 0;
    return true;
  }
}

export function eyeHeight(bend: number) {
  return 1.62 - .51*Math.min(1,bend) - .78*Math.max(0,bend-1);
}
