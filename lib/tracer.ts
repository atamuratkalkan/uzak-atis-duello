import * as THREE from "three";

const LIFE = 0.32;
const SAMPLE = 1 / 120;
const CAPACITY = Math.ceil(LIFE / SAMPLE) + 3;

// Shared by all shots of one player. A pale core stays visible against dark
// terrain and the coloured rim stays visible against the sky.
export function tracerTexture(local: boolean) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  const glow = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  glow.addColorStop(0, "#ffffff");
  glow.addColorStop(0.17, local ? "#fffbd1" : "#ecffff");
  glow.addColorStop(0.26, local ? "#ffbe24" : "#57e8ff");
  glow.addColorStop(0.34, local ? "#bc4d0bcc" : "#006da3cc");
  glow.addColorStop(0.56, local ? "#ffad1855" : "#31dfff55");
  glow.addColorStop(1, local ? "#ffb40000" : "#00daff00");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 64, 64);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export class Tracer {
  private readonly points = new THREE.BufferAttribute(new Float32Array(CAPACITY * 3), 3);
  private readonly colors = new THREE.BufferAttribute(new Float32Array(CAPACITY * 4), 4);
  private readonly times = new Float64Array(CAPACITY);
  private readonly trail: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  private readonly tip: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private count = 0;
  private time = 0;
  private stoppedAt: number | null = null;

  constructor(scene: THREE.Scene, texture: THREE.Texture, local: boolean) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", this.points.setUsage(THREE.DynamicDrawUsage));
    geometry.setAttribute("color", this.colors.setUsage(THREE.DynamicDrawUsage));
    geometry.setDrawRange(0, 0);
    this.trail = new THREE.Line(geometry, new THREE.LineBasicMaterial({
      color: local ? 0xffb21d : 0x65eaff, vertexColors: true, transparent: true,
      depthWrite: false, fog: false, toneMapped: false,
    }));
    this.tip = new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3()]),
      new THREE.PointsMaterial({ map: texture, size: local ? 17 : 14, sizeAttenuation: false,
        transparent: true, depthWrite: false, fog: false, toneMapped: false }));
    this.trail.frustumCulled = false;
    this.tip.visible = false;
    this.tip.renderOrder = 2;
    scene.add(this.trail, this.tip);
  }

  // Keep the newest vertex at the simulated position between samples.
  record(position: THREE.Vector3, dt: number) {
    this.time += dt;
    if (this.count && Math.floor(this.time / SAMPLE) === Math.floor(this.times[this.count - 1] / SAMPLE)) this.count--;
    if (this.count === CAPACITY) {
      this.points.array.copyWithin(0, 3);
      this.times.copyWithin(0, 1);
      this.count--;
    }
    this.times[this.count] = this.time;
    this.points.setXYZ(this.count++, position.x, position.y, position.z);
    this.tip.position.copy(position);
    this.tip.visible = true;
  }

  stop() { this.stoppedAt = this.time; }

  draw(fadeDt = 0) {
    this.time += fadeDt;
    const age = this.stoppedAt === null ? 0 : this.time - this.stoppedAt;
    if (age >= LIFE) return false;
    this.tip.material.opacity = Math.max(0, 1 - age / 0.12);
    for (let i = 0; i < this.count; i++) {
      const brightness = Math.max(0, 1 - (this.time - this.times[i]) / LIFE);
      this.colors.setXYZW(i, 1, 1, 1, brightness * 0.95);
    }
    this.trail.geometry.setDrawRange(0, this.count);
    this.points.needsUpdate = this.colors.needsUpdate = true;
    return true;
  }

  dispose() {
    for (const part of [this.tip, this.trail]) {
      part.removeFromParent();
      part.geometry.dispose();
      part.material.dispose();
    }
  }
}
