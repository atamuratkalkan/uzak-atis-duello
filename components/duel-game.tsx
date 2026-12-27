"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import type { Match } from "../app/page";
import { BASE_FOV, ScopeZoom, tickSpacing, baseZoom, zoomLabel } from "../lib/scope";
import { Climate, effects, lens, newStats, rangeScene, spawn, type Stats, type Replay } from "../lib/field";
import { Hunter, squadPosts } from "../lib/hunter";
import { Breath } from "../lib/breath";
import { Tracer, tracerTexture } from "../lib/tracer";
import { DuelSound, type Surface } from "../lib/duel-sound";
import { makeMarksman } from "../lib/marksman";
import { Movement, eyeHeight, SPEED, STANCES } from "../lib/posture";
import { buildMountain, plantForest, snowFlurries } from "../lib/mountain";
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
type Bullet = { path:number[][]; elapsed:number; hit?:boolean; pos: THREE.Vector3; vel: THREE.Vector3; owner: number; weapon: WeaponId; tracer: Tracer; ttl: number; authoritative: boolean; passed: boolean };
const OPENING_SECONDS = 3;
type Hud = { remaining: number; hp: [number, number]; scores: [number, number]; round: number; seconds: number; wind: number; distance: number; aimed: boolean; zoom: number; notice: string; overlay: string; running: boolean; finished: boolean };

function startDistance(map: MapId) {
  return map === "mountain" ? 350 : map === "industrial" ? YARD_DISTANCE : 250;
}

export function DuelGame({ initial, role, send, register, onLeave, solo, sound, toggleSound }: Props) {
  const practice=solo ? initial.practice : undefined;
  const [result,setResult]=useState("");
  const [film,setFilm]=useState<Replay|null>(null);
  const [totals,setTotals]=useState<Stats[]>([]);
  const [weather,setWeather]=useState("");
  const skip=useRef(()=>{});
  const swarm = solo && initial.difficulty === "swarm";
  const maxHealth = swarm ? 200 : 100;
  const soundRef = useRef<DuelSound | null>(null);
  const settings = useRef({sound,toggleSound});
  useEffect(() => { settings.current = {sound,toggleSound}; }, [sound,toggleSound]);
  useEffect(() => {
    soundRef.current?.enable(sound);
    if (sound && document.pointerLockElement) soundRef.current?.unlock(initial.map);
  }, [sound,initial.map]);
  const mountRef = useRef<HTMLDivElement>(null);
  const rematchRef = useRef<() => void>(() => {});
  const [hud, setHud] = useState<Hud>({
    remaining: swarm ? 10 : 1, hp: [maxHealth, 100], scores: initial.scores, round: initial.round, seconds: 180,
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
    const distance = practice ? 0 : startDistance(map);
    const winter = map === "mountain";
    const startingPitch = practice ? 0 : Math.atan2(1.05 - 1.62, 2 * distance);
    const palette = MAPS[map].colors;
    const guns = initial.weapons;
    const gun = WEAPONS[guns[local]];
    const scope = new ScopeZoom(gun);
    const state = {
      hp: [maxHealth, 100] as [number, number],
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
    // Keep simulation running after a lethal hit until return fire resolves.
    const settling = () => state.hp[0] <= 0 || state.hp[1] <= 0;
    let lastKill: Replay | undefined;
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
    const board=practice ? rangeScene(scene,practice) : null;
    let elapsed=0, climate=new Climate(map,initial.wind), effort=0;
    let stats=[newStats(),newStats()];
    let seed=initial.seed??0;
    const valley = box(0, winter ? -60 : -38, 0, winter ? 2400 : 1200, 6, winter ? 2400 : 800, palette.floor);
    if(!practice)coverMeshes.push(valley);
    else valley.visible=false;
    const terrainAt = winter ? buildMountain(scene,coverMeshes,distance)
      : map === "canyon" ? buildCanyon(scene,coverMeshes,distance) : null;
    const forest = winter && terrainAt ? plantForest(scene,coverMeshes,distance,terrainAt) : null;
    const snow = winter ? snowFlurries(scene) : null;
    if (!practice && map === "industrial") {
      for (const sign of [1,-1]) {
        coverMeshes.push(box(0,-17.5,sign*distance,250,35,175,palette.ground));
        buildYard(scene,sign,box);
      }
    }

    const posts = swarm ? squadPosts[map] : [undefined];
    const avatars = [
      makeMarksman(map,guns[0],local===0),
      ...posts.map(() => makeMarksman(map,guns[1],local===1)),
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
      targets[1] = avatars.slice(1).flatMap(a => a.group.visible && !a.dead ? a.parts : []);
    };
    const updateAvatar = (player: number) => {
      const base = movement[player].height;
      const eye = eyeHeight(movement[player].bend);
      if (player === local) camera.position.set(poses[player].x,base+eye,poses[player].z);
      if(avatars[player].dead)return;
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
    const hunters = solo && !practice ? posts.map((post,i) => ({
      actor: i+1,
      hp: 100,
      brain: new Hunter(map, distance, WEAPONS[guns[1]].interval,
        terrainAt ?? ((x,z) => floorAt(coverBoxes,x,z)), clearSight, initial.difficulty === "hard", post),
    })) : [];
    let squadCooldown = 0;

    const fx=effects(scene,map);
    const glints=avatars.map(()=>lens(scene));
    let scopedFor=0,remotePower=0,remotePitch=0,remoteAim=false,remoteHold=false;
    const botScope=avatars.map(()=>0);
    let replay:Replay|null=null, filmStart=0;
    const roundMesh=new THREE.Mesh(new THREE.SphereGeometry(.065,12,8),new THREE.MeshBasicMaterial({color:0xffbf53,fog:false}));
    scene.add(roundMesh);roundMesh.visible=false;
    const finishReplay=()=>{
      if(!replay)return;
      avatars[replay.actor].replayFall(1);
      updateAvatar(local);
      camera.rotation.z=0;
      replay=null;setFilm(null);roundMesh.visible=false;
      avatars[local].rig.visible=false;
    };
    skip.current=finishReplay;
    const play=(clip?:Replay)=>{
      if(!clip || !Array.isArray(clip.path)||clip.path.length<2||clip.path.length>600||!avatars[clip.actor])return;
      replay=clip;filmStart=performance.now();setFilm(clip);
      avatars[clip.actor].replayFall(0);
      avatars[local].rig.visible=true;
      glints.forEach(g=>g.visible=false);
      flash.visible=false;flashTime=0;
    };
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
    const clearBullets = () => {
      for (const bullet of bullets) bullet.tracer.dispose();
      for (const tracer of fading) tracer.dispose();
      fading.length = 0;
      bullets.length = 0;
    };
    const closeScope = () => {
      state.aim = false;
      scopedFor=0;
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
      finishReplay();
      if(round===1){stats=[newStats(),newStats()];setTotals([])}
      climate=new Climate(map,wind);elapsed=effort=remotePower=0;
      remotePitch=0;remoteAim=remoteHold=false;
      botScope.fill(0);setWeather("");
      avatars.forEach(({group},i)=>group.visible=!practice||i===0);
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
      lastKill = undefined;
      state.hp = [maxHealth, 100];
      state.scores = [...scores] as [number, number];
      state.round = round;
      state.seconds = 180;
      state.wind = wind;
      state.running = true;
      state.finished = false;
      state.timeAccum = 0;
      clearBullets();
      const opening=practice?{x:0,z:0,yaw:0}:spawn(map,seed,round,distance);
      poses[0]=opening;
      poses[1]={x:-opening.x,z:-opening.z,yaw:opening.yaw+Math.PI};
      squadCooldown = 0;
      for (const hunter of hunters) {
        hunter.hp = 100;
        avatars[hunter.actor].group.visible = true;
        hunter.brain.reset(poses[hunter.actor],movement[hunter.actor]);
      }
      if (terrainAt) {
        poses.forEach(({x,z},p) => {
          movement[p].ground = movement[p].height = terrainAt(x,z);
        });
      }
      flash.visible = false;
      flashTime = 0;
      if(map==="industrial"&&!practice)poses.forEach(({x,z},i)=>{
        movement[i].ground=movement[i].height=floorAt(coverBoxes,x,z);
      });
      yaw = poses[local].yaw;
      pitch = startingPitch;
      poses.forEach((_,i) => {
        avatars[i].reset(movement[i].bend);
        updateAvatar(i);
        avatars[i].animate(0,movement[i].bend);
      });
      refreshTargets();
      state.fireUnlockAt = performance.now() + OPENING_SECONDS * 1000;
      state.countdown = OPENING_SECONDS;
      updateHud({ overlay: `Atışa ${OPENING_SECONDS} sn` });
    };
    const endRound = (winner: number | null,clip?:Replay) => {
      if (!isHost || !state.running) return;
      state.running = false;
      closeScope();
      if (winner !== null) state.scores[winner]++;
      const finished = Math.max(...state.scores) >= 3;
      state.finished = finished;
      const label = winner === null ? (state.hp.every(hp=>hp<=0) ? "Çifte ölüm · Berabere" : "Berabere") : `${initial.names[winner]} turu kazandı`;
      const display = finished ? `${initial.names[winner ?? 0]} maçı kazandı` : label;
      updateHud({ overlay: display });
      if(finished)setTotals(stats.slice());
      send({ type: "round_end", winner, scores: state.scores, finished, label: display,clip,stats });
      play(clip);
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
          seed=(seed+Math.floor(Math.random()*7)+4)%8;
          resetRound(state.round + 1, value, state.scores);
          send({ type: "new_round", seed, round: state.round, wind: value, scores: state.scores });
        }, clip ? 4100 : 3200);
      }
    };
    rematchRef.current = () => {
      if (!isHost || !state.finished) return;
      const [min, max] = MAPS[map].wind;
      const value = Math.round((min + Math.random() * (max - min)) * 10) / 10 * (Math.random() < 0.5 ? -1 : 1);
      seed=Math.floor(Math.random()*8);
      resetRound(1, value, [0, 0]);
      send({ type: "new_round", seed, round: 1, wind: value, scores: [0, 0] });
    };

    const addBullet = (owner: number, origin: number[], aim: number[], authoritative: boolean, actor=owner) => {
      // The host also rejects early shots arriving from the other player.
      if (!state.running || settling() || (authoritative && performance.now() < state.fireUnlockAt)) return;
      const gun = WEAPONS[guns[owner]];
      const pos = new THREE.Vector3(origin[0], origin[1], origin[2]);
      const vel = new THREE.Vector3(aim[0], aim[1], aim[2]).normalize();
      vel.y += 9.81 * 300 / (2 * gun.speed * gun.speed);
      vel.normalize().multiplyScalar(gun.speed);
      const tracer = new Tracer(scene, textures[owner], owner === local);
      if(authoritative)stats[owner].shots++;
      bullets.push({ path:[pos.toArray()],elapsed:0,pos, vel, owner, weapon: guns[owner], tracer, ttl: 2.4, authoritative, passed:false });
      avatars[actor].fire();
      const remote = owner !== local;
      audio.shot(guns[owner],remote ? pos.distanceTo(camera.position) : 0,remote ? panAt(pos) : 0,map);
      if (remote) {
        avatars[actor].muzzle.getWorldPosition(flash.position);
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
        if (state.hp[victim] <= 0) return;
        const hunter = victim === 1 ? hunters[object.userData.actor - 1] : undefined;
        const amount = WEAPONS[bullet.weapon].damage[zone];
        const stat=stats[bullet.owner],range=point.distanceTo(new THREE.Vector3().fromArray(bullet.path[0]));
        bullet.hit=true;
        stat.hits++;stat.damage+=Math.min(amount,hunter?.hp??state.hp[victim]);
        if(zone==="head")stat.head++;
        stat.longest=Math.max(stat.longest,Math.round(range));
        stat.best=Math.max(stat.best,++stat.streak);
        if (hunter) {
          hunter.hp = Math.max(0, hunter.hp - amount);
          if (hunter.hp>0) hunter.brain.hit();
          state.hp[1] = hunters.reduce((sum,h) => sum+h.hp, 0) / hunters.length;
        } else {
          state.hp[victim] = Math.max(0, state.hp[victim] - amount);
        }
        const fall = (hunter?.hp ?? state.hp[victim])===0 ? bullet.vel.clone().normalize() : null;
        if(fall){
          avatars[hunter?.actor ?? victim].fall(fall);
          refreshTargets();
        }
        updateHud();
        showDamage(victim, zone, amount);
        send({ type: "damage", victim, fall:fall?.toArray(), hp: state.hp[victim], amount, zone, point: point.toArray() });
        if (state.hp[victim] <= 0) {
          lastKill = {path:[...bullet.path,point.toArray()],time:bullet.elapsed,distance:range,zone,actor:object.userData.actor};
        }
      } else {
        const effect=object.userData.effect??(winter?"snow":surface==="metal"?"metal":"soil");
        fx.burst(point,effect);
        send({ type: "impact", point: point.toArray(), surface,effect });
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
          if(board && previous.z>board.position.z && bullet.pos.z<=board.position.z){
            const sample=previous.clone().lerp(bullet.pos,(board.position.z-previous.z)/(bullet.pos.z-previous.z));
            const crossing=elapsed-remaining-step*bullet.pos.distanceTo(sample)/length;
            const dx=sample.x-(practice?.moving?5*Math.sin(.85*crossing):0),dy=sample.y-board.position.y;
            const miss=Math.hypot(dx,dy);
            setResult((miss<=1.45?"İsabet":"Iska")+" · "+Math.round(miss*100)+" cm · "+(dx<0?"←":"→")+Math.round(Math.abs(dx)*100)+" "+(dy<0?"↓":"↑")+Math.round(Math.abs(dy)*100));
            bullet.tracer.record(sample,step);
            fx.burst(sample,miss<=1.45?"metal":"soil");remove=true;break;
          }
          bullet.elapsed+=step;
          // Both players clip the visual to cover. Only the host resolves damage.
          raycaster.set(previous, direction.normalize());
          raycaster.far = length;
          const hits = raycaster.intersectObjects([...targets[1 - bullet.owner], ...coverMeshes], false);
          if (hits.length) {
            bullet.pos.copy(hits[0].point);
            bullet.elapsed-=step*(1-hits[0].distance/length);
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
          if (!board && (bullet.pos.y < -45 || bullet.pos.length() > 2000)) remove = true;
          if(!remove&&bullet.authoritative)bullet.path.push(bullet.pos.toArray());
          bullet.tracer.record(bullet.pos, step);
        }
        bullet.tracer.draw();
        if (remove) {
          if(board&&bullet.ttl<=0)setResult("Hedef düzlemine ulaşmadı");
          if(bullet.authoritative && !bullet.hit)stats[bullet.owner].streak=0;
          bullet.tracer.stop();
          fading.push(bullet.tracer);
          bullets.splice(i, 1);
        }
      }
      if (isHost && state.running && lastKill) {
        const [a,b] = state.hp;
        if (a<=0 && b<=0) endRound(null,lastKill);
        else {
          const defeated = a<=0 ? 0 : 1;
          if (!bullets.some(bullet=>bullet.owner===defeated && bullet.authoritative)) {
            endRound(1-defeated,lastKill);
          }
        }
      }
    };

    const shoot = () => {
      if (settling()) return;
      if(practice && camera.getWorldDirection(direction).z>-.68){notice("Hedefe dön");return}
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
      if (!state.running && message.type==="pose")return;
      if (message.type === "pose" && Array.isArray(message.pose)) {
        remotePower=Number(message.glint)||0;
        remotePitch=THREE.MathUtils.clamp(Number(message.pitch)||0,-.58,.58);
        remoteAim=message.aiming===true;
        remoteHold=message.holding===true;
        if(!isHost&&Number.isFinite(message.wind)){state.wind=Number(message.wind);climate.clock=Number(message.clock)||0}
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
          if(state.hp[victim]===0 && Array.isArray(message.fall) && message.fall.length===3 && message.fall.every(Number.isFinite)){
            avatars[victim].fall(new THREE.Vector3().fromArray(message.fall));
            refreshTargets();
          }
          updateHud();
          showDamage(victim, message.zone as Zone, Number(message.amount));
        }
        if (Array.isArray(message.point)) {
          const point = new THREE.Vector3(...(message.point as [number,number,number]));

          audio.impact("body",point.distanceTo(camera.position),panAt(point));
        }
      } else if (message.type === "impact" && !isHost && Array.isArray(message.point)) {
        const point = new THREE.Vector3(...(message.point as [number, number, number]));
        fx.burst(point,String(message.effect??"soil"));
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
        if(state.finished && Array.isArray(message.stats))setTotals(message.stats as Stats[]);
        play(message.clip as Replay);
        if (state.finished) {
          if (document.pointerLockElement === renderer.domElement) document.exitPointerLock();
          fallbackLook = false;
          setLocked(false);
        }
      } else if (message.type === "new_round" && !isHost) {
        seed=Number(message.seed) || 0;
        resetRound(Number(message.round), Number(message.wind), message.scores as [number, number]);
      }
    };
    register(onMessage);

    const tryMove = (x: number, z: number) => {
      if(practice)return false;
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
      if (!state.running || state.hp[local]<=0 || dt <= 0) return;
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
      // Visibility drops in bad weather for the hunter too. A prolonged glint
      // gives away the position only if there is an unobstructed line of sight.
      if(climate.intensity>.68 && scopedFor<=.65 && Math.sin(climate.clock*2.4+eye.x)>.15)return;
      for (const part of [avatars[0].parts[1], avatars[0].parts[0]]) {
        const point = part.getWorldPosition(new THREE.Vector3());
        if (clearSight(eye,point)) return point;
      }
    };
    const hunterShot = (actor:number, hunter: Hunter, origin: THREE.Vector3, target: THREE.Vector3) => {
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
      addBullet(1,origin.toArray(),aim.normalize().toArray(),true,actor);
    };
    const updateDistance = () => {
      camera.getWorldDirection(direction);
      raycaster.set(camera.position, direction);
      raycaster.far = 1100;
      const hits = raycaster.intersectObjects([...targets[enemy], ...coverMeshes], false);
      if(practice)lastDistance=practice.metres;
      else if (hits[0]) lastDistance = Math.round(hits[0].distance);
      else if (winter) lastDistance = 0;
      setHud((current) => ({ ...current, distance: lastDistance, wind:state.wind, aimed: state.aim }));
    };
    const render = (now: number) => {
      if (disposed) return;
      if(replay){
        const age=Math.max(0,now-filmStart);
        const progress=Math.min(1,age/2420);
        const path=replay.path,index=Math.max(0,progress*(path.length-1));
        const i=Math.min(path.length-2,Math.floor(index));
        const start=new THREE.Vector3().fromArray(path[i]),end=new THREE.Vector3().fromArray(path[i+1]);
        const along=end.clone().sub(start).normalize();
        roundMesh.visible=progress<1;
        roundMesh.position.copy(start).lerp(end,index-i);
        const side=new THREE.Vector3(-along.z,0,along.x);
        camera.position.copy(roundMesh.position).addScaledVector(along,-2.6).addScaledVector(side,.7);
        camera.position.y+=.39;
        camera.zoom=1.7;
        const focus=roundMesh.position.clone().addScaledVector(along,1);
        if(progress===1){
          const actor=avatars[replay.actor];
          actor.replayFall((age-2420)/1000);
          actor.parts[1].getWorldPosition(focus);
          camera.position.addScaledVector(side,.47);
          camera.position.y+=.22;
          camera.zoom=1.45;
        }
        camera.lookAt(focus);
        camera.updateProjectionMatrix();
        renderer.render(scene,camera);
        if(age>=3200)finishReplay();
        lastFrame=now;
        frame=requestAnimationFrame(render);return;
      }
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
      if(state.running){
        elapsed+=dt;
        if(board && practice)board.position.x=practice.moving?Math.sin(elapsed*.85)*5:0;
        if(isHost&&!practice){climate.step(dt);state.wind=climate.wind}
      }
      const oldX = poses[local].x, oldZ = poses[local].z;
      updateMovement(dt);
      if (solo && !paused && state.running && state.hp[1]>0) {
        squadCooldown -= dt;
        const unlocked = performance.now() >= state.fireUnlockAt;
        for (const { actor, brain, hp } of hunters) {
          if (!hp) continue;
          // Let everyone peek independently, but stagger shots across the squad.
          brain.step(dt,poses[actor],movement[actor],unlocked,observePlayer,(eye,target) => {
            hunterShot(actor,brain,eye,target);
            if (swarm) squadCooldown = 2.4 + Math.random()*1.6;
          }, !settling() && squadCooldown <= 0);
          updateAvatar(actor);
        }
      }
      const stance=movement[local].stance;
      const active=oldX!==poses[local].x||oldZ!==poses[local].z;
      effort=THREE.MathUtils.clamp(effort+dt*(movement[local].airborne?1:active&&stance===0?(state.aim?.12:.44):-.18-.13*stance),0,1);
      scopedFor=state.aim?scopedFor+dt:0;
      const offset = state.aim && state.running ? breath.sample(now) : null;
      if(offset){
        const shake=(1+effort*1.65)*[1,.73,.46][stance];
        offset.x*=shake;
        offset.y=offset.y*shake+effort*.00035*Math.sin(elapsed*11);
      }
      camera.rotation.y = yaw + (offset?.x ?? 0);
      camera.rotation.x = pitch + (offset?.y ?? 0);
      for(let i=0;i<avatars.length;i++){
        const actor=avatars[i], brain=hunters[i-1]?.brain;
        if(i===local){
          actor.animate(dt,movement[i].bend,state.aim,camera.rotation.x,offset?.phase==="hold");
          continue;
        }
        if(brain){
          const incline=Math.atan2(camera.position.y-movement[i].height-eyeHeight(movement[i].bend),
            Math.hypot(poses[i].x-poses[local].x,poses[i].z-poses[local].z));
          actor.animate(dt,movement[i].bend,brain.scoped,incline,brain.scoped,brain.peek,brain.hiding);
        }else actor.animate(dt,movement[i].bend,remoteAim,remotePitch,remoteHold);
        const g=glints[i];
        botScope[i]=hunters[i-1]?.brain.scoped?botScope[i]+dt:0;
        const power=solo?(botScope[i]>.65?15:0):remotePower;
        g.visible=!!power&&actor.group.visible&&!actor.dead&&state.running;
        if(!g.visible)continue;
        actor.lens.getWorldPosition(g.position);
        g.position.addScaledVector(camera.position.clone().sub(g.position).normalize(),.32);
        g.quaternion.copy(camera.quaternion);
        g.scale.setScalar((.7+Math.min(32,power)*.055)*(1+.16*Math.cos(elapsed*9)));
      }
      camera.zoom = state.aim ? scope.power : 1;
      camera.updateProjectionMatrix();
      if (state.running && hasControl() && !paused) audio.tick(state.wind,!movement[local].airborne && (oldX !== poses[local].x || oldZ !== poses[local].z),offset?.phase === "hold",state.aim,map,stance,effort);
      if (!paused && state.running) stepBullets(dt);
      fx.tick(dt,camera,practice?0:climate.intensity,state.wind);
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
        setWeather(climate.intensity>.12?(winter?"Kar fırtınası":map==="industrial"?"Yağmur ve duman":"Toz fırtınası"):"");
        send({ type: "pose", aiming:state.aim, pitch, holding:offset?.phase==="hold", glint:scopedFor>.65?scope.power:0, wind:state.wind,clock:climate.clock,pose: [poses[local].x, poses[local].z, yaw, movement[local].bend, movement[local].height] });
        if (offset) {
          updateDistance();
          setBreathing(offset);
        }
      }
      if (isHost && state.running && !settling() && !practice) {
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
      if(replay){event.preventDefault();finishReplay();return}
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
      if(replay && event.code==="Space"){event.preventDefault();finishReplay();return}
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
  }, [initial, role, send, register, solo, swarm, practice, maxHealth]);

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
      {film ? <div className="film"><div>{hud.hp.every(hp=>hp<=0) ? "Çifte ölüm · Berabere" : "Son atış"} · {Math.round(film.distance)} m · {film.time.toFixed(2)} sn · {zoneNames[film.zone]}</div><button onClick={()=>skip.current()}>Geç · Space</button></div> : <>
      <div className="game-topbar">
        <div className="game-brand">◎ UZAK ATIŞ <span>{practice?"Poligon":MAPS[initial.map].name} {weather} · M {sound ? "Ses açık" : "Ses kapalı"}</span></div>
        {practice?<div className="game-score">{practice.metres} m · {practice.moving?"Hareketli":"Sabit"}</div>:<div className="game-score">{initial.names[0]} <strong>{hud.scores[0]} : {hud.scores[1]}</strong> {initial.names[1]}</div>}
        <div className="game-timer">{practice?"Poligon":<>{mins}:{secs} <span>· {hud.round}. TUR</span></>}</div>
      </div>
      {practice ? <div className="range-result">{result||"Merkezi hedefle"}{fireLabel&&<small>{fireLabel}</small>}</div> : <div className="health-panels">
        <div className="health-panel"><span>CAN</span><strong>{hud.hp[local]}</strong><div className="health-track"><i style={{ width: `${100 * hud.hp[local] / maxHealth}%` }} /></div><div className="stance">{stanceLabel}</div>
          {fireLabel && hud.running && <div className="fire-label">{fireLabel}</div>}
        </div>
        <div className="enemy-health"><span>{swarm ? `Kalan Avcı · ${hud.remaining}/10` : initial.names[enemy]}</span><div className="health-track"><i style={{ width: `${hud.hp[enemy]}%` }} /></div></div>
      </div>}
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
          <div className="scope-info"><span>MESAFE <strong>{hud.distance ? `${hud.distance} m` : "—"}</strong></span><span className="scope-power">ZOOM<strong>{zoomLabel(hud.zoom)}× <small>/ {maxZoom}×</small></strong></span><span>RÜZGÂR <strong>{Math.abs(windRight)<.05?"·":windRight > 0 ? "→" : "←"} {Math.abs(hud.wind).toFixed(1)} m/sn</strong></span></div>
        </div>
      ) : <div className="plain-crosshair" aria-hidden="true">·</div>}
      <div className="game-bottom"><div>{WEAPONS[initial.weapons[local]].name.toLocaleUpperCase("tr-TR")} <span>300 m sıfırlama</span></div><div>WASD hareket · E zıpla · R çömel / yat / kalk · sağ tık dürbün · tekerlek zoom · sol tık ateş · Space nefes tut</div></div>
      {hud.running && hud.hp.some(hp=>hp<=0) && <div className="round-overlay countdown">Mermi havada</div>}
      <div className="hit-notice" role="status">
        {hits.dealt && <span className="hit-dealt">{hits.dealt}</span>}
        {hits.taken && <span className="hit-taken">{hits.taken}</span>}
        {!hits.dealt && !hits.taken && hud.notice && <span>{hud.notice}</span>}
      </div>
      {hud.overlay && !hud.finished && <div className={hud.running ? "round-overlay countdown" : "round-overlay"}>{hud.overlay}</div>}
      {hud.finished && <div className="results"><section><h2>{hud.overlay}</h2>
        <table><thead><tr><th>Maç özeti</th>{initial.names.map((name,i)=><th key={i}>{name}</th>)}</tr></thead>
        <tbody>{["Tur","Atış","İsabet","Kafa","En uzak isabet","Hasar","En iyi seri"].map((title,j)=><tr key={title}><td>{title}</td>{totals.map((t,i)=><td key={i}>{[hud.scores[i],t.shots,t.hits+" (%"+Math.round(100*t.hits/Math.max(1,t.shots))+")",t.head,t.longest+" m",t.damage,t.best][j]}</td>)}</tr>)}</tbody></table>
        {role==="host"?<button onClick={()=>rematchRef.current()}>Yeni maç</button>:<p>Oda sahibi bekleniyor</p>}
        <button onClick={onLeave}>{solo?"Ana menü":"Odadan çık"}</button></section></div>}
      {!locked && !hud.finished && <div className="lock-overlay"><div><strong>Oynamak için ekrana tıkla</strong>
        {initial.weapons[local] === "rapid" && <span>Her tık bir atış. Üç atıştan sonra 1,5 saniye bekle.</span>}
        {initial.map === "mountain" && <span>Kalın gövdeler mermiyi durdurur. Çalıların arkasında R ile çömel veya yere yat.</span>}
        {initial.map === "canyon" && <span>Kayaların eğimli yüzünden yürüyerek zirveye çık.</span>}
        {practice && <span>Sağ tıkla dürbünü aç. Sol tıkla ateş et. Ayarları değiştirmek için Esc ile menüye dön.</span>}
        {!practice && initial.map === "industrial" && <span>Sarı kenarlı merdivenlerden yürüyerek çatıya çık.</span>}
        <span>{practice ? "Merkezden sapma santimetreyle gösterilir." : swarm ? "3 dakikada 10 Avcı’yı yen · Sağ tıkla dürbünü aç · Esc ile duraklat" : solo ? "Sağ tıkla dürbünü aç · Karşıda Avcı’yı bul · Esc ile duraklat" : "Fare hareketiyle bak · ESC ile fareyi serbest bırak"}</span><button onClick={onLeave}>{solo ? "Ana menü" : "Odadan çık"}</button></div></div>}
      </>}
    </main>
  );
}
