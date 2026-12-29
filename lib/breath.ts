const HOLD_MS = 5000;
const NORMAL_SWAY = 0.0012;
const smooth = (n: number) => {
  const t = Math.min(1, Math.max(0, n));
  return t * t * (3 - 2 * t);
};

// All times are monotonic milliseconds. The camera and the shot share this offset.
export class Breath {
  private start: number | null = null;
  private end = -Infinity;
  private recovery = 1;
  private effort = 0;

  hold(now: number) {
    if (this.start === null && now >= this.end + this.recovery) this.start = now;
  }

  release(now: number) {
    if (this.start === null) return;
    this.end = Math.min(now, this.start + HOLD_MS);
    this.effort = Math.max(0, this.end - this.start) / HOLD_MS;
    this.recovery = 200 + 3800 * this.effort ** 1.5;
    this.start = null;
  }

  sample(now: number) {
    if (this.start !== null && now >= this.start + HOLD_MS) this.release(now);
    const holding = this.start !== null;
    const sinceRelease = Math.max(0, now - this.end);
    const recovering = !holding && sinceRelease < this.recovery;
    const elapsed = this.start === null ? this.effort * HOLD_MS : Math.max(0, now - this.start);
    const settle = smooth(elapsed / 320) * (holding ? 1 : 1 - smooth(sinceRelease / 350));
    const fatigue = smooth((elapsed - 4000) / 1000);
    const sway = NORMAL_SWAY - 0.00102 * settle;
    // A single damped exhale, with a greater movement after a long hold.
    const phase = recovering ? Math.min(1, sinceRelease / (200 + 700 * this.effort)) : 0;
    const exhale = 0.0033 * this.effort ** 1.35 * (1 - phase) ** 2;
    const tremor = 0.00024 * fatigue * settle;
    return {
      x: Math.sin(now * 0.0015) * sway + Math.sin(now * 0.027) * tremor + Math.sin(phase * 10) * exhale * 0.42,
      y: Math.cos(now * 0.0012) * sway + Math.sin(now * 0.035) * tremor - Math.sin(phase * 8) * exhale,
      phase: holding ? "hold" : recovering ? "recover" : "ready",
      fraction: holding ? 1 - elapsed / HOLD_MS : recovering ? sinceRelease / this.recovery : 1,
      remaining: holding ? HOLD_MS - elapsed : recovering ? this.recovery - sinceRelease : 0,
    };
  }
}
