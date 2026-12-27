"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { Match } from "../app/page";
import { BASE_FOV, ScopeZoom, tickSpacing, baseZoom, zoomLabel } from "../lib/scope";
import { Hunter, squadPosts } from "../lib/hunter";
import { Breath } from "../lib/breath";
import { Tracer, tracerTexture } from "../lib/tracer";
import { DuelSound, type Surface } from "../lib/duel-sound";
import { Movement, poseBody, SPEED, STANCES } from "../lib/posture";
import { buildMountain, plantForest, snowSuit, snowFlurries } from "../lib/mountain";
import { buildCanyon } from "../lib/canyon";
import { buildYard, floorAt, MAX_ROOF, YARD_DISTANCE, type Block } from "../lib/industrial";
import { GameMessage, MAPS, MapId, WEAPONS, WeaponId, Zone } from "../lib/duel-config";

type Props = {
  solo: boolean;
  sound: boolean;
  toggleSound: () => void;
  initial: Match;
  role: "host" | "guest";
  send: (message: GameMessage) => void;
  register: (handler: ((message: GameMessage) => void) | null) => void;
  onLeave: () => void;
};
type Pose = { x: number; z: number; yaw: number };
const zoneNames: Record<Zone,string> = {head:"Kafa",body:"Gövde",arm:"Kol",leg:"Bacak"};
type Bullet = { pos: THREE.Vector3; vel: THREE.Vector3; owner: number; weapon: WeaponId; tracer: Tracer; ttl: number; authoritative: boolean; passed: boolean };
const OPENING_SECONDS = 3;
type Hud = { remaining: number; hp: [number, number]; scores: [number, number]; round: number; seconds: number; wind: number; distance: number; aimed: boolean; zoom: number; notice: string; overlay: string; running: boolean; finished: boolean };

function startDistance(map: MapId) {
  return map === "mountain" ? 350 : map === "industrial" ? YARD_DISTANCE : 250;
}

function makePlayer(color: number, hidden: boolean, winter: boolean) {
  const group = new THREE.Group();
  const material = winter ? snowSuit(hidden) : new THREE.MeshLambertMaterial({ color, visible: !hidden });
  const headMaterial = winter ? material : new THREE.MeshLambertMaterial({ color: hidden ? 0xffffff : 0xf0c9a5, visible: !hidden });
  const parts: THREE.Mesh[] = [];
  const add = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, zone: Zone, head = false) => {
    const mesh = new THREE.Mesh(geometry, head ? headMaterial : material);
    mesh.position.set(x, y, z);
    mesh.userData.zone = zone;
    group.add(mesh);
    parts.push(mesh);
  };
  add(new THREE.SphereGeometry(0.29, 8, 6), 0, 1.63, 0, "head", true);
  add(new THREE.BoxGeometry(0.64, 0.78, 0.32), 0, 1.08, 0, "body");
  add(new THREE.BoxGeometry(0.18, 0.66, 0.24), -0.43, 1.05, 0, "arm");
  add(new THREE.BoxGeometry(0.18, 0.66, 0.24), 0.43, 1.05, 0, "arm");
  add(new THREE.BoxGeometry(0.23, 0.69, 0.27), -0.18, 0.37, 0, "leg");
  add(new THREE.BoxGeometry(0.23, 0.69, 0.27), 0.18, 0.37, 0, "leg");
  return { group, parts };
}

export function DuelGame({ initial, role, send, register, onLeave, solo, sound, toggleSound }: Props) {
  const swarm = solo && initial.difficulty === "swarm";
  const soundRef = useRef<DuelSound | null>(null);
  const settings = useRef({sound,toggleSound});
  settings.current = {sound,toggleSound};
  useEffect(() => {
    soundRef.current?.enable(sound);
    if (sound && document.pointerLockElement) soundRef.current?.unlock(initial.map);
  }, [sound,initial.map]);
  const mountRef = useRef<HTMLDivElement>(null);
  const rematchRef = useRef<() => void>(() => {});
  const [hud, setHud] = useState<Hud>({
    remaining: swarm ? 10 : 1, hp: [100, 100], scores: initial.scores, round: initial.round, seconds: 180,
    wind: initial.wind, distance: 0, aimed: false, zoom: 1, notice: "", overlay: "Düello başlıyor", running: true, finished: false,
  });
  const [locked, setLocked] = useState(false);
  const [hits, setHits] = useState({dealt:"", taken:""});
  const [fireLabel, setFireLabel] = useState("");
  const [stanceLabel, setStanceLabel] = useState<string>(STANCES[0]);
  const [breathing, setBreathing] = useState(() => new Breath().sample(0));

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    const local = role === "host" ? 0 : 1;
    const enemy = 1 - local;
    const isHost = role === "host";
    const map = initial.map;
    const audio = new DuelSound();
    soundRef.current = audio;
    audio.enable(settings.current.sound);
    const distance = startDistance(map);
    const winter = map === "mountain";
    const startingPitch = Math.atan2(1.05 - 1.62, 2 * distance);
    const palette = MAPS[map].colors;
    const guns = initial.weapons;
    const gun = WEAPONS[guns[local]];
    const scope = new ScopeZoom(gun);
    const state = {
      hp: [100, 100] as [number, number],
      scores: [...initial.scores] as [number, number],
      round: initial.round,
      seconds: 180,
      wind: initial.wind,
      running: true,
      finished: false,
      shotsLeft: gun.shotsPerCycle,
      readyAt: 0,
      fireUnlockAt: 0,
      countdown: 0,
      timeAccum: 0,
      poseAccum: 0,
      aim: false,
      noticeTimer: 0 as ReturnType<typeof setTimeout> | number,
    };
    let yaw = local === 0 ? 0 : Math.PI;
    let pitch = startingPitch;
    const panAt = (point: THREE.Vector3) => {
      const dx = point.x-camera.position.x, dz = point.z-camera.position.z;
      return (Math.cos(yaw)*dx-Math.sin(yaw)*dz)/Math.max(0.1,Math.hypot(dx,dz));
    };
    let fallbackLook = false;
    let disposed = false;
    let frame = 0;
    let lastFrame = performance.now();
    const keys = new Set<string>();
    let breath = new Breath();
    const bullets: Bullet[] = [];
    const fading: Tracer[] = [];
    const textures = [tracerTexture(local === 0), tracerTexture(local === 1)];
    const coverMeshes: THREE.Object3D[] = [];
    const coverBoxes: Block[] = [];
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(palette.sky);
    scene.fog = winter ? new THREE.Fog(palette.sky, 600, 1390) : map === "canyon" ? new THREE.Fog(0xffd6af,110,960) : new THREE.Fog(palette.sky, 850, 1550);
    const camera = new THREE.PerspectiveCamera(BASE_FOV, 1, 0.05, 1700);
    camera.rotation.order = "YXZ";
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = false;
    renderer.domElement.className = "world-canvas";
    mount.appendChild(renderer.domElement);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x41505b, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2);
    sun.position.set(-170, 260, 120);
    scene.add(sun);

    const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, solid = false) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
      mesh.userData.surface = map === "industrial" && y > -30 ? "metal" : "ground";
      mesh.position.set(x, y, z);
      scene.add(mesh);
      if (solid) {
        coverMeshes.push(mesh);
        coverBoxes.push({ x, z, w, d, top: y+h/2 });
      }
      return mesh;
    };
    const valley = box(0, winter ? -60 : -38, 0, winter ? 2400 : 1200, 6, winter ? 2400 : 800, palette.floor);
    coverMeshes.push(valley);
    const terrainAt = winter ? buildMountain(scene,coverMeshes,distance)
      : map === "canyon" ? buildCanyon(scene,coverMeshes,distance) : null;
    const forest = winter && terrainAt ? plantForest(scene,coverMeshes,distance,terrainAt) : null;
    const snow = winter ? snowFlurries(scene) : null;
    if (map === "industrial") {
      for (const sign of [1,-1]) {
        coverMeshes.push(box(0,-17.5,sign*distance,250,35,175,palette.ground));
        buildYard(scene,sign,box);
      }
    }

    const posts = swarm ? squadPosts[map] : [undefined];
    const avatars = [
      makePlayer(0xf3ad76, local === 0, winter),
      ...posts.map(() => makePlayer(0x62d9e2, local === 1, winter)),
    ];
    avatars.forEach(({ group, parts }, index) => {
      scene.add(group);
      for (const part of parts) part.userData.actor = index;
    });
    const poses: Pose[] = avatars.map((_,i) => ({ x: 0, z: i ? -distance : distance, yaw: i ? Math.PI : 0 }));
    const movement = avatars.map(() => new Movement());
    // Bullets belong to a side. Each mesh identifies the individual actor hit.
    const targets = [avatars[0].parts, avatars[1].parts];
    const refreshTargets = () => {
      targets[1] = avatars.slice(1).flatMap(a => a.group.visible ? a.parts : []);
    };
    const updateAvatar = (player: number) => {
      const base = movement[player].height;
      const eye = poseBody(avatars[player].parts, movement[player].bend);
      if (player === local) camera.position.set(poses[player].x,base+eye,poses[player].z);
      avatars[player].group.position.set(poses[player].x, base, poses[player].z);
      avatars[player].group.rotation.y = poses[player].yaw;
      avatars[player].group.updateMatrixWorld(true);
    };
    const raycaster = new THREE.Raycaster();
    let lastDistance = Math.round(2 * distance);
    const direction = new THREE.Vector3();
    const windVector = new THREE.Vector3();
    const temp = new THREE.Vector3();
    const flash = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), new THREE.MeshBasicMaterial({color:0xffe799, transparent:true, fog:false}));
    flash.visible = false;
    scene.add(flash);
    let flashTime = 0;
    const sightObstacles = forest ? coverMeshes.concat(forest.foliage) : coverMeshes;
    const clearSight = (eye: THREE.Vector3, target: THREE.Vector3) => {
      raycaster.set(eye, direction.copy(target).sub(eye).normalize());
      raycaster.far = eye.distanceTo(target);
      return !raycaster.intersectObjects(sightObstacles,false).length;
    };
    const hunters = solo ? posts.map((post,i) => ({
      actor: i+1,
      hp: 100,
      brain: new Hunter(map, distance, WEAPONS[guns[1]].interval,
        terrainAt ?? ((x,z) => floorAt(coverBoxes,x,z)), clearSight, initial.difficulty === "hard", post),
    })) : [];
    let squadCooldown = 0;

    const updateHud = (extra: Partial<Hud> = {}) => {
      setHud({
        remaining: hunters.filter(h => h.hp > 0).length,
        hp: [...state.hp] as [number, number],
        scores: [...state.scores] as [number, number],
        round: state.round,
        seconds: state.seconds,
        wind: state.wind,
        distance: extra.distance ?? lastDistance,
        aimed: state.aim, zoom: state.aim ? scope.power : 1,
        notice: extra.notice ?? "",
        overlay: extra.overlay ?? "",
        running: state.running,
        finished: state.finished,
      });
    };
    const notice = (message: string) => {
      clearTimeout(state.noticeTimer);
      setHud((current) => ({ ...current, notice: message }));
      state.noticeTimer = setTimeout(() => setHud((current) => ({ ...current, notice: "" })), 1300);
    };
    // Independent timers keep return fire and round-end messages from erasing a hit.
    const hitTimers = {dealt:0, taken:0};
    const clearHits = () => {
      window.clearTimeout(hitTimers.dealt);
      window.clearTimeout(hitTimers.taken);
    };
    const showDamage = (victim: number, zone: Zone, amount: number) => {
      const kind = victim === local ? "taken" : "dealt";
      const label = kind === "taken" ? "Hasar aldın" : "İsabet";
      const text = `${label} · ${zoneNames[zone]} · ${amount} hasar`;
      window.clearTimeout(hitTimers[kind]);
      setHits(current => ({...current, [kind]:text}));
      hitTimers[kind] = window.setTimeout(() => {
        setHits(current => ({...current, [kind]:""}));
      }, 1300);
    };
    const impact = (point: THREE.Vector3) => {
      const puff = new THREE.Mesh(new THREE.SphereGeometry(0.35, 6, 4), new THREE.MeshBasicMaterial({ color: palette.accent, transparent: true, opacity: 0.8 }));
      puff.position.copy(point);
      scene.add(puff);
      setTimeout(() => { scene.remove(puff); puff.geometry.dispose(); (puff.material as THREE.Material).dispose(); }, 750);
    };
    const clearBullets = () => {
      for (const bullet of bullets) bullet.tracer.dispose();
      for (const tracer of fading) tracer.dispose();
      fading.length = 0;
      bullets.length = 0;
    };
    const closeScope = () => {
      state.aim = false;
      scope.reset();
      breath.release(performance.now());
      setHud(current => current.aimed ? { ...current, aimed: false, zoom: 1 } : current);
    };
    const updateFireLabel = (now: number) => {
      if (gun.shotsPerCycle === 1) return;
      const tenths = Math.min(gun.interval * 10, Math.ceil((state.readyAt - now) / 100));
      if (tenths > 0) {
        setFireLabel(`Bekle · ${(tenths / 10).toFixed(1).replace(".", ",")} sn`);
      } else {
        setFireLabel(`Atış · ${state.shotsLeft}/${gun.shotsPerCycle}`);
      }
    };
    const resetRound = (round: number, wind: number, scores: [number, number]) => {
      closeScope();
      clearHits();
      setHits({dealt:"", taken:""});
      state.shotsLeft = gun.shotsPerCycle;
      state.readyAt = 0;
      updateFireLabel(performance.now());
      breath = new Breath();
      setBreathing(breath.sample(performance.now()));
      keys.clear();
      movement.forEach((_,i) => { movement[i] = new Movement(); });
      setStanceLabel(STANCES[0]);
      lastDistance = 2*distance;
      state.hp = [100, 100];
      state.scores = [...scores] as [number, number];
      state.round = round;
      state.seconds = 180;
      state.wind = wind;
      state.running = true;
      state.finished = false;
      state.timeAccum = 0;
      clearBullets();
      poses[0] = { x: 0, z: distance, yaw: 0 };
      poses[1] = { x: 0, z: -distance, yaw: Math.PI };
      squadCooldown = 0;
      for (const hunter of hunters) {
        hunter.hp = 100;
        avatars[hunter.actor].group.visible = true;
        hunter.brain.reset(poses[hunter.actor],movement[hunter.actor]);
      }
      refreshTargets();
      if (terrainAt) {
        poses.forEach(({x,z},p) => {
          movement[p].ground = movement[p].height = terrainAt(x,z);
        });
      }
      flash.visible = false;
      flashTime = 0;
      yaw = local === 0 ? 0 : Math.PI;
      pitch = startingPitch;
      poses.forEach((_,i) => updateAvatar(i));
      state.fireUnlockAt = performance.now() + OPENING_SECONDS * 1000;
      state.countdown = OPENING_SECONDS;
      updateHud({ overlay: `Atışa ${OPENING_SECONDS} sn` });
    };
    const endRound = (winner: number | null) => {
      if (!isHost || !state.running) return;
      state.running = false;
      closeScope();
      if (winner !== null) state.scores[winner]++;
      const finished = Math.max(...state.scores) >= 3;
      state.finished = finished;
      const label = winner === null ? "Berabere" : `${initial.names[winner]} turu kazandı`;
      const display = finished ? `${initial.names[winner ?? 0]} maçı kazandı` : label;
      updateHud({ overlay: display });
      send({ type: "round_end", winner, scores: state.scores, finished, label: display });
      if (finished) {
        if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
        fallbackLook = false;
        setLocked(false);
      }
      if (!finished) {
        setTimeout(() => {
          if (disposed) return;
          const [min, max] = MAPS[map].wind;
          const value = Math.round((min + Math.random() * (max - min)) * 10) / 10 * (Math.random() < 0.5 ? -1 : 1);
          resetRound(state.round + 1, value, state.scores);
          send({ type: "new_round", round: state.round, wind: value, scores: state.scores });
        }, 3200);
      }
    };
    rematchRef.current = () => {
      if (!isHost || !state.finished) return;
      const [min, max] = MAPS[map].wind;
      const value = Math.round((min + Math.random() * (max - min)) * 10) / 10 * (Math.random() < 0.5 ? -1 : 1);
      resetRound(1, value, [0, 0]);
      send({ type: "new_round", round: 1, wind: value, scores: [0, 0] });
    };

    const addBullet = (owner: number, origin: number[], aim: number[], authoritative: boolean) => {
      // The host also rejects early shots arriving from the other player.
      if (!state.running || (authoritative && performance.now() < state.fireUnlockAt)) return;
      const gun = WEAPONS[guns[owner]];
      const pos = new THREE.Vector3(origin[0], origin[1], origin[2]);
      const vel = new THREE.Vector3(aim[0], aim[1], aim[2]).normalize();
      vel.y += 9.81 * 300 / (2 * gun.speed * gun.speed);
      vel.normalize().multiplyScalar(gun.speed);
      const tracer = new Tracer(scene, textures[owner], owner === local);
      bullets.push({ pos, vel, owner, weapon: guns[owner], tracer, ttl: 2.4, authoritative, passed:false });
      const remote = owner !== local;
      audio.shot(guns[owner],remote ? pos.distanceTo(camera.position) : 0,remote ? panAt(pos) : 0,map);
      if (remote) {
        flash.position.copy(pos).addScaledVector(vel, 0.7/gun.speed);
        flash.visible = true;
        flashTime = 0.18;
      }
    };

    const hitBullet = (bullet: Bullet, point: THREE.Vector3, object: THREE.Object3D) => {
      if (!bullet.authoritative || !state.running) return;
      const zone = object.userData.zone as Zone | undefined;
      const surface: Surface = zone ? "body" : object.userData.surface ?? "ground";
      audio.impact(surface,point.distanceTo(camera.position),panAt(point));
      if (zone) {
        const victim = 1 - bullet.owner;
        const hunter = victim === 1 ? hunters[object.userData.actor - 1] : undefined;
        const amount = WEAPONS[bullet.weapon].damage[zone];
        if (hunter) {
          hunter.hp = Math.max(0, hunter.hp - amount);
          if (hunter.hp === 0) {
            avatars[hunter.actor].group.visible = false;
            refreshTargets();
          } else hunter.brain.hit();
          state.hp[1] = hunters.reduce((sum,h) => sum+h.hp, 0) / hunters.length;
        } else {
          state.hp[victim] = Math.max(0, state.hp[victim] - amount);
        }
        updateHud();
        showDamage(victim, zone, amount);
        send({ type: "damage", victim, hp: state.hp[victim], amount, zone, point: point.toArray() });
        if (state.hp[victim] <= 0) endRound(bullet.owner);
      } else {
        impact(point);
        send({ type: "impact", point: point.toArray(), surface });
      }
    };

    const stepBullets = (dt: number) => {
      for (let i = fading.length - 1; i >= 0; i--) {
        if (!fading[i].draw(dt)) {
          fading[i].dispose();
          fading.splice(i, 1);
        }
      }
      windVector.set(state.wind, 0, 0);
      for (let i = bullets.length - 1; i >= 0; i--) {
        const bullet = bullets[i];
        bullet.ttl -= dt;
        let remove = bullet.ttl <= 0;
        let remaining = dt;
        while (remaining > 0 && !remove) {
          const step = Math.min(remaining, 1 / 120);
          remaining -= step;
          const previous = bullet.pos.clone();
          temp.copy(bullet.vel).sub(windVector);
          const drag = WEAPONS[bullet.weapon].drag;
          bullet.vel.addScaledVector(temp, -drag * temp.length() * step);
          bullet.vel.y -= 9.81 * step;
          bullet.pos.addScaledVector(bullet.vel, step);
          direction.copy(bullet.pos).sub(previous);
          const length = direction.length();
          // Both players clip the visual to cover. Only the host resolves damage.
          raycaster.set(previous, direction.normalize());
          raycaster.far = length;
          const hits = raycaster.intersectObjects([...targets[1 - bullet.owner], ...coverMeshes], false);
          if (hits.length) {
            bullet.pos.copy(hits[0].point);
            hitBullet(bullet, hits[0].point, hits[0].object);
            remove = true;
          }
          if (!bullet.passed && bullet.owner !== local && !hits[0]?.object.userData.zone) {
            const near = new THREE.Line3(previous,bullet.pos).closestPointToPoint(camera.position,true,temp);
            if (near.distanceToSquared(camera.position)<12.25 && near.distanceToSquared(bullet.pos)>0.00001) {
              bullet.passed = true;
              audio.flyBy(panAt(near));
            }
          }
          if (bullet.pos.y < -45 || bullet.pos.length() > 2000) remove = true;
          bullet.tracer.record(bullet.pos, step);
        }
        bullet.tracer.draw();
        if (remove) {
          bullet.tracer.stop();
          fading.push(bullet.tracer);
          bullets.splice(i, 1);
        }
      }
    };

    const shoot = () => {
      if (!state.running || (document.pointerLockElement !== renderer.domElement && !fallbackLook)) return;
      const now = performance.now();
      if (now < state.fireUnlockAt || now < state.readyAt) return;
      state.shotsLeft--;
      if (state.shotsLeft === 0) {
        state.readyAt = now + gun.interval * 1000;
        state.shotsLeft = gun.shotsPerCycle;
      } else {
        state.readyAt = 0;
      }
      updateFireLabel(now);
      camera.getWorldDirection(direction);
      const origin = camera.position.toArray();
      const aim = direction.toArray();
      addBullet(local, origin, aim, isHost);
      if (isHost) send({ type: "shot", owner: local, origin, aim });
      else send({ type: "shoot", origin, aim });
      pitch = Math.min(0.5, pitch + gun.recoil);
      notice("Atış");
    };

    const onMessage = (message: GameMessage) => {
      if (message.type === "pose" && Array.isArray(message.pose)) {
        const [x, z, nextYaw, bend = 0, elevation = 0] = message.pose as number[];
        if ([x, z, nextYaw, bend, elevation].every(Number.isFinite)) {
          movement[enemy].bend = THREE.MathUtils.clamp(bend,0,2);
          movement[enemy].height = terrainAt
            ? THREE.MathUtils.clamp(elevation,-12,24)
            : THREE.MathUtils.clamp(elevation,0,MAX_ROOF+0.78);
          poses[enemy] = { x: THREE.MathUtils.clamp(x, -103, 103), z: THREE.MathUtils.clamp(z, -distance - 80, distance + 80), yaw: nextYaw };
          updateAvatar(enemy);
        }
      } else if (message.type === "shoot" && isHost && Array.isArray(message.origin) && Array.isArray(message.aim)) {
        addBullet(enemy, message.origin as number[], message.aim as number[], true);
      } else if (message.type === "shot" && !isHost && Array.isArray(message.origin) && Array.isArray(message.aim)) {
        addBullet(enemy, message.origin as number[], message.aim as number[], false);
      } else if (message.type === "damage" && !isHost) {
        const victim = Number(message.victim);
        if (victim === 0 || victim === 1) {
          state.hp[victim] = Number(message.hp);
          updateHud();
          showDamage(victim, message.zone as Zone, Number(message.amount));
        }
        if (Array.isArray(message.point)) {
          const point = new THREE.Vector3(...(message.point as [number,number,number]));
          impact(point);
          audio.impact("body",point.distanceTo(camera.position),panAt(point));
        }
      } else if (message.type === "impact" && !isHost && Array.isArray(message.point)) {
        const point = new THREE.Vector3(...(message.point as [number, number, number]));
        impact(point);
        audio.impact(message.surface === "metal" ? "metal" : "ground",point.distanceTo(camera.position),panAt(point));
      } else if (message.type === "time" && !isHost) {
        state.seconds = Number(message.seconds);
        setHud((current) => ({ ...current, seconds: state.seconds }));
      } else if (message.type === "round_end" && !isHost) {
        state.running = false;
        closeScope();
        state.finished = Boolean(message.finished);
        state.scores = message.scores as [number, number];
        updateHud({ overlay: String(message.label ?? "Tur bitti") });
        if (state.finished) {
          if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
          fallbackLook = false;
          setLocked(false);
        }
      } else if (message.type === "new_round" && !isHost) {
        resetRound(Number(message.round), Number(message.wind), message.scores as [number, number]);
      }
    };
    register(onMessage);

    const tryMove = (x: number, z: number) => {
      const low = distance - 76;
      const high = distance + 76;
      if (Math.abs(x) > 103 || Math.abs(z) < low || Math.abs(z) > high || Math.sign(z) !== (local === 0 ? 1 : -1)) return false;
      if (forest?.blocked(x,z)) return false;
      if (terrainAt) {
        const move = movement[local];
        const dx = x-poses[local].x, dz = z-poses[local].z;
        const travel = Math.hypot(dx,dz);
        const floor = terrainAt(x,z);
        // Limit climbing by slope, independently of frame rate and stance.
        if (!move.airborne && floor-move.height > travel*1.1+0.0001) return false;
        if (travel && terrainAt(x+dx*0.24/travel,z+dz*0.24/travel) > Math.max(move.height,floor)+0.35) return false;
        if (!move.airborne && move.height-floor > travel*1.35+0.0001) {
          move.ground = floor;
          return true;
        }
        return move.tryFloor(floor);
      }
      return movement[local].tryFloor(floorAt(coverBoxes,x,z));
    };
    const updateMovement = (dt: number) => {
      if (!state.running || dt <= 0) return;
      const move = movement[local];
      const changing = move.airborne || move.stance !== move.bend;
      if (move.step(dt)) {
        setStanceLabel(STANCES[move.stance]);
        audio.land(map);
      }
      if (changing) updateAvatar(local);
      if (!hasControl()) return;
      const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
      const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
      const motion = new THREE.Vector3();
      if (keys.has("KeyW")) motion.add(forward);
      if (keys.has("KeyS")) motion.sub(forward);
      if (keys.has("KeyD")) motion.add(right);
      if (keys.has("KeyA")) motion.sub(right);
      if (motion.lengthSq() > 0) {
        motion.normalize().multiplyScalar((state.aim ? 4.3 : 8) * SPEED[move.stance] * dt);
        const pose = poses[local];
        const steps = Math.ceil(motion.length()/0.15);
        motion.divideScalar(steps);
        for (let step=0;step<steps;step++) {
          if (motion.x && tryMove(pose.x + motion.x, pose.z)) pose.x += motion.x;
          if (motion.z && tryMove(pose.x, pose.z + motion.z)) pose.z += motion.z;
        }
        if (move.airborne && !changing) setStanceLabel("Havada");
        updateAvatar(local);
      }
    };
    const observePlayer = (eye: THREE.Vector3) => {
      for (const part of [avatars[0].parts[1], avatars[0].parts[0]]) {
        const point = part.getWorldPosition(new THREE.Vector3());
        if (clearSight(eye,point)) return point;
      }
    };
    const hunterShot = (hunter: Hunter, origin: THREE.Vector3, target: THREE.Vector3) => {
      const aim = target.clone().sub(origin);
      const range = aim.length();
      // The hunter estimates drop and drift, then fires a normal simulated round.
      const gun = WEAPONS[guns[1]];
      const flight = Math.expm1(gun.drag*range)/(gun.drag*gun.speed);
      const first = hunter.attempts === 0;
      const spread = swarm ? 2.25+Math.random()*1.5
        : initial.difficulty === "hard" ? (first ? 1.35 : 0.43+Math.random()*0.55)
        : first ? 2.5 : 0.65+Math.random()*0.85;
      aim.x += (Math.random()*2-1)*spread - state.wind*(flight-range/gun.speed);
      aim.y += 4.905*flight*flight*(1-gun.drag*range/3) - range*9.81*300/(2*gun.speed**2) + (Math.random()-0.5)*spread;
      addBullet(1,origin.toArray(),aim.normalize().toArray(),true);
    };
    const updateDistance = () => {
      camera.getWorldDirection(direction);
      raycaster.set(camera.position, direction);
      raycaster.far = 1100;
      const hits = raycaster.intersectObjects([...targets[enemy], ...coverMeshes], false);
      if (hits[0]) lastDistance = Math.round(hits[0].distance);
      else if (winter) lastDistance = 0;
      setHud((current) => ({ ...current, distance: lastDistance, aimed: state.aim }));
    };
    const render = (now: number) => {
      if (disposed) return;
      const paused = solo && (!hasControl() || document.hidden);
      if (state.running && state.countdown > 0) {
        if (paused) state.fireUnlockAt += Math.max(0, now - lastFrame);
        const seconds = Math.min(OPENING_SECONDS, Math.max(0, Math.ceil((state.fireUnlockAt - performance.now()) / 1000)));
        if (seconds !== state.countdown) {
          state.countdown = seconds;
          setHud(current => ({ ...current, overlay: seconds ? `Atışa ${seconds} sn` : "" }));
        }
      }
      const dt = paused ? 0 : Math.min((now - lastFrame) / 1000, 0.05);
      lastFrame = now;
      const oldX = poses[local].x, oldZ = poses[local].z;
      updateMovement(dt);
      if (solo && !paused && state.running) {
        squadCooldown -= dt;
        const unlocked = performance.now() >= state.fireUnlockAt;
        for (const { actor, brain, hp } of hunters) {
          if (!hp) continue;
          // Let everyone peek independently, but stagger shots across the squad.
          brain.step(dt,poses[actor],movement[actor],unlocked,observePlayer,(eye,target) => {
            hunterShot(brain,eye,target);
            if (swarm) squadCooldown = 2.4 + Math.random()*1.6;
          }, squadCooldown <= 0);
          updateAvatar(actor);
        }
      }
      const offset = state.aim && state.running ? breath.sample(now) : null;
      camera.rotation.y = yaw + (offset?.x ?? 0);
      camera.rotation.x = pitch + (offset?.y ?? 0);
      camera.zoom = state.aim ? scope.power : 1;
      camera.updateProjectionMatrix();
      if (state.running && hasControl() && !paused) audio.tick(state.wind,!movement[local].airborne && (oldX !== poses[local].x || oldZ !== poses[local].z),offset?.phase === "hold",state.aim,map,movement[local].stance);
      if (!paused) stepBullets(dt);
      if (flashTime>0) {
        flashTime = Math.max(0,flashTime-dt);
        flash.visible = flashTime>0;
        flash.material.opacity = Math.sqrt(flashTime/0.18);
        flash.scale.setScalar((state.aim ? 0.65 : 3.4)*(0.4+flashTime*4));
      }
      state.poseAccum += dt;
      if (state.poseAccum >= 0.05) {
        state.poseAccum = 0;
        if (gun.shotsPerCycle > 1 && state.readyAt > 0 && state.running) {
          if (now >= state.readyAt) state.readyAt = 0;
          updateFireLabel(now);
        }
        send({ type: "pose", pose: [poses[local].x, poses[local].z, yaw, movement[local].bend, movement[local].height] });
        if (offset) {
          updateDistance();
          setBreathing(offset);
        }
      }
      if (isHost && state.running) {
        state.timeAccum += dt;
        if (state.timeAccum >= 1) {
          state.timeAccum -= 1;
          state.seconds--;
          setHud((current) => ({ ...current, seconds: state.seconds }));
          send({ type: "time", seconds: state.seconds });
          if (state.seconds <= 0) endRound(swarm ? 1 : state.hp[0] === state.hp[1] ? null : state.hp[0] > state.hp[1] ? 0 : 1);
        }
      }
      snow?.update(state.wind, dt, state.aim);
      renderer.render(scene, camera);
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);

    const onResize = () => {
      const width = mount.clientWidth;
      const height = mount.clientHeight;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);
    };
    onResize();
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(mount);
    const hasControl = () => document.pointerLockElement === renderer.domElement || fallbackLook;
    const clearInput = () => {
      keys.clear();
      closeScope();
    };
    const onPointerLock = () => {
      if (!hasControl()) { clearInput(); audio.pause(); }
      setLocked(hasControl());
    };
    const onBlur = () => {
      clearInput();
      if (fallbackLook) fallbackLook = false;
      if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
      onPointerLock();
    };
    const onMouseMove = (event: MouseEvent) => {
      if (document.pointerLockElement !== renderer.domElement && !(fallbackLook && event.target === renderer.domElement)) return;
      const sensitivity = state.aim ? scope.sensitivity : 0.00207;
      yaw -= event.movementX * sensitivity;
      pitch = THREE.MathUtils.clamp(pitch - event.movementY * sensitivity, -0.58, 0.58);
      poses[local].yaw = yaw;
      updateAvatar(local);
    };
    const onMouseDown = (event: MouseEvent) => {
      if (event.target !== renderer.domElement) return;
      if (state.finished) return;
      audio.unlock(map);
      if (document.pointerLockElement !== renderer.domElement && !fallbackLook) {
        const fallback = () => {
          if (disposed) return;
          fallbackLook = true;
          setLocked(true);
        };
        if (!renderer.domElement.requestPointerLock) fallback();
        else renderer.domElement.requestPointerLock()?.catch(fallback);
        return;
      }
      if (event.button === 2 && state.running) {
        if (state.aim) {
          closeScope();
        } else {
          state.aim = true;
          scope.reset();
          const now = performance.now();
          if (keys.has("Space") && !movement[local].airborne) breath.hold(now);
          setBreathing(breath.sample(now));
          const zoom = scope.power;
          setHud(current => ({ ...current, aimed: true, zoom }));
        }
      }
      if (event.button === 0) shoot();
    };
    const onWheel = (event: WheelEvent) => {
      if (!state.aim || !state.running || !hasControl() || event.ctrlKey || event.metaKey) return;
      event.preventDefault();
      const previous = scope.power;
      scope.scroll(event.deltaY, event.deltaMode, event.timeStamp);
      const zoom = scope.power;
      if (zoom !== previous) setHud(current => ({ ...current, zoom }));
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "KeyM" && !event.repeat) {
        audio.enable(!settings.current.sound);
        if (hasControl() && !settings.current.sound) audio.unlock(map);
        settings.current.toggleSound();
        notice(settings.current.sound ? "Ses kapalı" : "Ses açık");
        return;
      }
      if (event.code === "Escape" && fallbackLook) { fallbackLook = false; onPointerLock(); }
      if (!hasControl() || !state.running || event.target instanceof HTMLButtonElement) return;
      if (event.code === "KeyE" || event.code === "KeyR") {
        event.preventDefault();
        const move = movement[local];
        if (event.repeat || move.airborne) return;
        if (event.code === "KeyE") {
          move.jump();
          breath.release(performance.now());
          setStanceLabel("Havada");
        } else {
          move.cycle();
          setStanceLabel(STANCES[move.stance]);
        }
        return;
      }
      if (event.code === "Space") {
        event.preventDefault();
        if (event.repeat || keys.has("Space")) return;
        if (state.aim && !movement[local].airborne) breath.hold(performance.now());
      }
      keys.add(event.code);
    };
    const onKeyUp = (event: KeyboardEvent) => {
      keys.delete(event.code);
      if (event.code === "Space") breath.release(performance.now());
    };
    const onContext = (event: MouseEvent) => event.preventDefault();
    document.addEventListener("pointerlockchange", onPointerLock);
    document.addEventListener("mousemove", onMouseMove);
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("wheel", onWheel, { passive: false });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    document.addEventListener("pointerlockerror", onLockError);
    function onLockError() {
      if (!disposed && !state.finished) { fallbackLook = true; setLocked(true); }
    }
    renderer.domElement.addEventListener("contextmenu", onContext);
    resetRound(initial.round, initial.wind, initial.scores);

    return () => {
      disposed = true;
      register(null);
      cancelAnimationFrame(frame);
      clearTimeout(state.noticeTimer);
      clearHits();
      resizeObserver.disconnect();
      if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
      document.removeEventListener("pointerlockchange", onPointerLock);
      document.removeEventListener("mousemove", onMouseMove);
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("wheel", onWheel);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("pointerlockerror",onLockError);
      snow?.dispose();
      audio.close();
      soundRef.current = null;
      renderer.domElement.removeEventListener("contextmenu", onContext);
      clearBullets();
      textures.forEach((texture) => texture.dispose());
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh) {
          if (object instanceof THREE.InstancedMesh) object.dispose();
          object.geometry.dispose();
          const materials = Array.isArray(object.material) ? object.material : [object.material];
          materials.forEach((material) => material.dispose());
        }
      });
      renderer.dispose();
      mount.removeChild(renderer.domElement);
    };
  }, [initial, role, send, register, solo, swarm]);

  const local = role === "host" ? 0 : 1;
  const enemy = 1 - local;
  const windRight = hud.wind * (local === 0 ? 1 : -1);
  const milStep = tickSpacing(hud.zoom);
  const { maxZoom, scopeFov } = WEAPONS[initial.weapons[local]];
  const mins = Math.floor(Math.max(0, hud.seconds) / 60);
  const secs = String(Math.max(0, hud.seconds) % 60).padStart(2, "0");

  return (
    <main className="game-shell">
      <div className="game-canvas" ref={mountRef} />
      <div className="game-topbar">
        <div className="game-brand">◎ UZAK ATIŞ <span>{MAPS[initial.map].name} · M {sound ? "Ses açık" : "Ses kapalı"}</span></div>
        <div className="game-score">{initial.names[0]} <strong>{hud.scores[0]} : {hud.scores[1]}</strong> {initial.names[1]}</div>
        <div className="game-timer">{mins}:{secs} <span>· {hud.round}. TUR</span></div>
      </div>
      <div className="health-panels">
        <div className="health-panel"><span>CAN</span><strong>{hud.hp[local]}</strong><div className="health-track"><i style={{ width: `${hud.hp[local]}%` }} /></div><div className="stance">{stanceLabel}</div>
          {fireLabel && hud.running && <div className="fire-label">{fireLabel}</div>}
        </div>
        <div className="enemy-health"><span>{swarm ? `Kalan Avcı · ${hud.remaining}/10` : initial.names[enemy]}</span><div className="health-track"><i style={{ width: `${hud.hp[enemy]}%` }} /></div></div>
      </div>
      {hud.aimed ? (
        <div className="scope-ui">
          <div className="scope-frame">
            {!hud.overlay && hud.zoom === baseZoom(scopeFov) && <span className="zoom-hint">Tekerlekle yakınlaştır</span>}
            <div className="scope-crosshair" aria-hidden="true">
              <span className="scope-h" /><span className="scope-v" /><span className="scope-center" />
              {[1, 2, 3, 4, 5].map(n => <span key={n} className="scope-tick" style={{ top: `calc(50% + ${n * milStep}vh)` }} />)}
              {[-3, -2, -1, 1, 2, 3].map(n => <span key={n} className="scope-tick-horizontal" style={{ left: `calc(50% + ${n * milStep}vh)` }} />)}
            </div>
          </div>
          {hud.running && <div className="breath-meter" data-phase={breathing.phase}>
            <span>{breathing.phase === "ready" ? "Space · Nefes tut" : breathing.phase === "hold" ? "Nefes" : "Toparlanma"}</span>
            {breathing.phase !== "ready" && <b>{(Math.ceil(breathing.remaining / 100) / 10).toFixed(1).replace(".", ",")} sn</b>}
            <div><i style={{ transform: `scaleX(${breathing.fraction})` }} /></div>
          </div>}
          <div className="scope-info"><span>MESAFE <strong>{hud.distance ? `${hud.distance} m` : "—"}</strong></span><span className="scope-power">ZOOM<strong>{zoomLabel(hud.zoom)}× <small>/ {maxZoom}×</small></strong></span><span>RÜZGÂR <strong>{windRight > 0 ? "→" : "←"} {Math.abs(hud.wind).toFixed(1)} m/sn</strong></span></div>
        </div>
      ) : <div className="plain-crosshair" aria-hidden="true">·</div>}
      <div className="game-bottom"><div>{WEAPONS[initial.weapons[local]].name.toLocaleUpperCase("tr-TR")} <span>300 m sıfırlama</span></div><div>WASD hareket · E zıpla · R çömel / yat / kalk · sağ tık dürbün · tekerlek zoom · sol tık ateş · Space nefes tut</div></div>
      <div className="hit-notice" role="status">
        {hits.dealt && <span className="hit-dealt">{hits.dealt}</span>}
        {hits.taken && <span className="hit-taken">{hits.taken}</span>}
        {!hits.dealt && !hits.taken && hud.notice && <span>{hud.notice}</span>}
      </div>
      {hud.overlay && <div className={hud.running ? "round-overlay countdown" : "round-overlay"}>{hud.overlay}</div>}
      {hud.finished && role === "host" && <button className="rematch-button" onClick={() => rematchRef.current()}>Yeni maç</button>}
      {hud.finished && role === "guest" && <div className="rematch-wait">Yeni maç için oda sahibi bekleniyor</div>}
      {!locked && !hud.finished && <div className="lock-overlay"><div><strong>Oynamak için ekrana tıkla</strong>
        {initial.weapons[local] === "rapid" && <span>Her tık bir atış. Üç atıştan sonra 1,5 saniye bekle.</span>}
        {initial.map === "mountain" && <span>Kalın gövdeler mermiyi durdurur. Çalıların arkasında R ile çömel veya yere yat.</span>}
        {initial.map === "canyon" && <span>Kayaların eğimli yüzünden yürüyerek zirveye çık.</span>}
        {initial.map === "industrial" && <span>Sarı kenarlı merdivenlerden yürüyerek çatıya çık.</span>}
        <span>{swarm ? "3 dakikada 10 Avcı’yı yen · Sağ tıkla dürbünü aç · Esc ile duraklat" : solo ? "Sağ tıkla dürbünü aç · Karşıda Avcı’yı bul · Esc ile duraklat" : "Fare hareketiyle bak · ESC ile fareyi serbest bırak"}</span><button onClick={onLeave}>{solo ? "Ana menü" : "Odadan çık"}</button></div></div>}
      {hud.finished && <button className="rematch-button return-home" onClick={onLeave}>Ana menü</button>}
    </main>
  );
}
