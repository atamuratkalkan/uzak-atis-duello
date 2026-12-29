export type WeaponId = "heavy" | "balanced" | "rapid";
export type MapId = "canyon" | "mountain" | "industrial";
export type Zone = "head" | "body" | "arm" | "leg";

export const MAGAZINE:Record<WeaponId,{size:number;seconds:number}>={
  heavy:{size:5,seconds:3.8}, balanced:{size:5,seconds:2.6}, rapid:{size:9,seconds:2.1},
};

export const AMMO:Record<WeaponId,number>={heavy:10,balanced:15,rapid:30};

export const WEAPONS: Record<WeaponId, {
  name: string;
  description: string;
  speed: number;
  drag: number;
  shotsPerCycle: number;
  interval: number; // Seconds to wait after the final shot of a cycle.
  scopeFov: number;
  maxZoom: number;
  recoil: number;
  damage: Record<Zone, number>;
}> = {
  heavy: { name: "Ağır", description: "Yüksek güç · güçlü sekme", speed: 1600, drag: 0.00023, shotsPerCycle: 1, interval: 3, scopeFov: 5.5, maxZoom: 32, recoil: 0.024, damage: { head: 85, body: 60, arm: 35, leg: 30 } },
  balanced: { name: "Dengeli", description: "Kontrollü ve güvenilir", speed: 1100, drag: 0.0003, shotsPerCycle: 1, interval: 1.8, scopeFov: 6.2, maxZoom: 26, recoil: 0.012, damage: { head: 70, body: 45, arm: 25, leg: 20 } },
  rapid: { name: "Seri", description: "3 atış · 1,5 sn bekleme", speed: 900, drag: 0.00039, shotsPerCycle: 3, interval: 1.5, scopeFov: 7.2, maxZoom: 20, recoil: 0.0006, damage: { head: 50, body: 32, arm: 18, leg: 15 } },
};

export const MAPS: Record<MapId, {
  name: string;
  description: string;
  wind: [number, number];
  colors: { sky: number; ground: number; floor: number; cover: number; accent: number };
}> = {
  canyon: { name: "Kanyon", description: "Kayalık sırtlar · yan rüzgâr", wind: [5, 10], colors: { sky: 0xb5dce2, ground: 0xba9672, floor: 0x915442, cover: 0x7b5a40, accent: 0xe6c291 } },
  mountain: { name: "Dağ Geçidi", description: "Kar kamuflajı · güçlü rüzgâr", wind: [10, 16], colors: { sky: 0xe0edf8, ground: 0xdbe5ed, floor: 0xb1cadd, cover: 0xa1b4cd, accent: 0x87abc6 } },
  industrial: { name: "Sanayi Bölgesi", description: "Çatılar, 250 m · siperler", wind: [1, 4], colors: { sky: 0xb3ccd2, ground: 0x96988b, floor: 0x5f6866, cover: 0x555d58, accent: 0xd2b477 } },
};

export type GameMessage = { type: string; [key: string]: unknown };
