import type { Mesh } from "three";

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

// Hit detection uses the same articulated parts as the visible avatar.
// Keep the head over the camera anchor and extend the legs behind it when prone.
export function poseBody(parts: Mesh[], bend: number) {
  const [head,body,leftArm,rightArm,leftLeg,rightLeg] = parts;
  const down = Math.min(bend,1);
  const flat = Math.max(0,bend-1);
  head.position.y = 1.63 - 0.51*down - 0.78*flat;
  body.position.set(0, 1.08-0.45*down-0.43*flat,0.08*down+0.51*flat);
  body.rotation.x = -flat*Math.PI/2;
  for (const arm of [leftArm,rightArm]) {
    arm.position.y = 1.05-0.42*down-0.46*flat;
    arm.position.z = -0.11*down+0.28*flat;
    arm.rotation.x = (down-flat)*0.45 - flat*Math.PI/2;
  }
  for (const leg of [leftLeg,rightLeg]) {
    leg.position.y = 0.37-0.16*down-0.05*flat;
    leg.position.z = 0.09*down+1.22*flat;
    leg.scale.y = 1-0.45*down+0.45*flat;
    leg.rotation.x = -flat*Math.PI/2;
  }
  return head.position.y - 0.01;
}
