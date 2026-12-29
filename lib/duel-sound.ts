import type { MapId, WeaponId } from "./duel-config";

export type Surface = "metal" | "ground" | "body";

// All cues are synthesized locally. The audio graph is opened by a player gesture.
export class DuelSound {
  private ctx: AudioContext | null = null;
  private mix!: GainNode;
  private noise!: AudioBuffer;
  private wind!: GainNode;
  private enabled = true;
  private holding = false;
  private beat = 0;
  private inhale = 0;
  private foot = 0;
  private left = false;

  enable(on: boolean) {
    this.enabled = on;
    if (this.ctx) this.mix.gain.setTargetAtTime(on ? 0.58 : 0, this.ctx.currentTime, 0.018);
  }

  unlock(map: MapId) {
    if (!this.enabled || !window.AudioContext) return;
    if (!this.ctx) {
      const c = this.ctx = new AudioContext();
      this.mix = c.createGain();
      this.mix.gain.value = 0.58;
      const compressor = c.createDynamicsCompressor();
      compressor.threshold.value = -15;
      compressor.ratio.value = 6;
      this.mix.connect(compressor).connect(c.destination);
      this.noise = c.createBuffer(1, c.sampleRate * 3, c.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      const air = c.createBufferSource();
      air.buffer = this.noise;
      air.loop = true;
      const filter = c.createBiquadFilter();
      filter.type = "bandpass";
      filter.frequency.value = { canyon: 310, mountain: 670, industrial: 190 }[map];
      filter.Q.value = 0.75;
      this.wind = c.createGain();
      this.wind.gain.value = 0.06;
      air.connect(filter).connect(this.wind).connect(this.mix);
      const gust = c.createOscillator(), depth = c.createGain();
      gust.frequency.value = map === "mountain" ? 0.17 : 0.11;
      depth.gain.value = 95;
      gust.connect(depth).connect(filter.frequency);
      gust.start();
      air.start();
      if (map === "industrial") {
        const hum = c.createOscillator(), level = c.createGain();
        hum.frequency.value = 83;
        level.gain.value = 0.022;
        hum.connect(level).connect(this.mix);
        hum.start();
      }
    }
    void this.ctx.resume().catch(()=>{});
  }

  private cue(noisy: boolean, hz: number, endHz: number, volume: number, duration: number, pan = 0, delay = 0, attack = 0.003) {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    const t = c.currentTime + delay;
    const level = c.createGain(), stereo = c.createStereoPanner();
    stereo.pan.value = Math.min(1, Math.max(-1,pan));
    level.gain.setValueAtTime(0, t);
    level.gain.linearRampToValueAtTime(volume, t + attack);
    level.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    level.connect(stereo).connect(this.mix);
    if (noisy) {
      const node = c.createBufferSource(), band = c.createBiquadFilter();
      node.buffer = this.noise;
      band.type = "bandpass";
      band.Q.value = 0.8;
      band.frequency.setValueAtTime(hz, t);
      band.frequency.exponentialRampToValueAtTime(endHz, t + duration);
      node.connect(band).connect(level);
      node.start(t, Math.random());
      node.stop(t + duration);
    } else {
      const tone = c.createOscillator();
      tone.frequency.setValueAtTime(hz,t);
      tone.frequency.exponentialRampToValueAtTime(endHz, t+duration);
      tone.connect(level);
      tone.start(t);
      tone.stop(t+duration);
    }
  }

  shot(gun: WeaponId, distance: number, pan: number, map: MapId) {
    const [pitch, tail, power] = {heavy:[115,0.72,1],balanced:[165,0.48,0.85],rapid:[220,0.29,0.72]}[gun];
    const delay = distance / 343;
    const volume = power / (1 + distance / 245);
    this.cue(true, distance ? 1450 : 4600, 560, volume, 0.14, pan, delay);
    this.cue(false, pitch, 38, volume * 0.72, tail, pan, delay);
    this.cue(true, pitch * 5, 100, volume * 1.15, tail, pan, delay + 0.016);
    const echo = { canyon:0.28, mountain:0.43, industrial:0.13 }[map];
    for (const n of [1,2]) this.cue(true, 840, 170, volume * 0.36/n, tail, -pan*0.55, delay+echo*n, 0.024);
    if (!distance) this.cue(true, 3300, 1300, 0.12, 0.095, 0.18, tail + 0.09);
  }

  flyBy(pan: number) {
    this.cue(true, 7300, 1200, 0.46, 0.23, pan, 0, 0.012);
    this.cue(false, 1850, 370, 0.085, 0.16, pan);
  }

  impact(surface: Surface, distance: number, pan: number) {
    const delay = distance / 343, gain = 1 / (1 + distance / 120);
    if (surface === "metal") {
      this.cue(false, 2180, 1700, gain*0.17, 0.48, pan, delay);
      this.cue(false, 3640, 3280, gain*0.09, 0.24, pan, delay);
      this.cue(true, 4700, 1100, gain*0.6, 0.13, pan, delay);
    } else {
      this.cue(true, surface === "body" ? 540 : 2100, 130, gain*0.85, 0.29, pan, delay);
      this.cue(false, surface === "body" ? 136 : 94, 45, gain*0.46, 0.19, pan, delay);
    }
  }

  glass(distance:number,pan:number){
    const gain=.56/(1+distance/135), delay=distance/343;
    this.cue(true,6800,1350,gain,.19,pan,delay);
    for(let i=0;i<12;i++){
      const hz=2100+Math.random()*5300;
      const t=delay+.012+i*i*.0035;
      this.cue(false,hz,hz*.91,gain*.15/(1+i*.14),.08+Math.random()*.16,pan,t);
      this.cue(true,hz,1800,gain*.2,.055,pan,t);
    }
  }

  magazine(ready:boolean) {
    this.cue(true,ready?4400:2600,700,.19,.085,-.12);
    this.cue(true,ready?1800:1100,420,.16,.09,.08,ready?.08:.2);
  }

  land(map: MapId) {
    this.cue(false,112,43,0.23,0.22);
    this.cue(true,map === "industrial" ? 1650 : 740,160,0.35,0.24);
    this.foot = (this.ctx?.currentTime ?? 0) + 0.25;
  }

  tick(wind: number, moving: boolean, holding: boolean, scoped: boolean, map: MapId, stance: number, effort=0) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    this.wind.gain.setTargetAtTime(0.04 + Math.abs(wind)*0.012, now, 0.4);
    if (moving && now >= this.foot) {
      this.foot = now + (scoped ? 0.46 : 0.32) + stance * 0.12;
      this.left = !this.left;
      const pan = this.left ? -0.19 : 0.19;
      this.cue(true, map === "industrial" ? 1700 : 840, 185, 0.28/(1+stance), stance === 2 ? 0.42 : 0.19, pan);
      if (stance !== 2) this.cue(false, 114, 57, 0.15/(1+stance), 0.12, pan);
    }
    if (holding !== this.holding) {
      this.holding = holding;
      this.cue(true, holding ? 480 : 1250, holding ? 1460 : 420, holding ? 0.12 : 0.23, holding ? 0.34 : 0.98, 0, 0, 0.09);
      this.inhale = now + 1.4;
      this.beat = now + 0.09;
    }
    if (scoped && now >= this.beat) {
      this.cue(false, 86, 46, holding ? 0.22 : 0.10+effort*.08, 0.19);
      this.cue(false, 104, 49, holding ? 0.15 : 0.07, 0.17, 0, 0.16);
      this.beat = now + 0.92 - effort*.47 + stance*.045;
    } else if (!holding && scoped && now >= this.inhale) {
      this.cue(true, 500, 920, 0.065, 1.25, 0, 0, 0.48);
      this.inhale = now + 3.5;
    }
  }
  pause() { if (this.ctx) void this.ctx.suspend().catch(()=>{}); }
  close() { if (this.ctx) void this.ctx.close().catch(()=>{}); this.ctx = null; }
}
