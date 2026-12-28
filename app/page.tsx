"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DuelGame } from "../components/duel-game";
import { Crosshair, UserRound, UsersRound, Volume2, VolumeX, Play } from "lucide-react";
import { RifleCards } from "../components/rifle-cards";
import { MarksmanPreview } from "../components/marksman-preview";
import { RangeSky } from "../components/range-sky";
import { GameMessage, MAPS, MapId, WEAPONS, WeaponId } from "../lib/duel-config";

type Room = { code: string; token: string; role: "host" | "guest" };
const levels = [
  { id: "normal", label: "Normal", hint: "Avcı siper değiştirir. Namlu parlamasını izle, bir sonraki çıkışını yakala." },
  { id: "hard", label: "Zor", hint: "Avcı daha hızlı nişan alır, daha isabetli ateş eder ve daha çabuk saklanır." },
  { id: "swarm", label: "1’e 10", hint: "Senin 200, her Avcı’nın 100 canı var. 10 Avcı’yı yen." },
] as const;
type Difficulty = typeof levels[number]["id"];
export type Match = { seed?: number; practice?: import("../lib/field").Practice; difficulty?: Difficulty; map: MapId; wind: number; round: number; scores: [number, number]; weapons: [WeaponId, WeaponId]; names: [string, string] };
type RoomApiResult = Room & { error?: string; joined?: boolean; offer?: string; answer?: string };

async function roomApi(payload: Record<string, unknown>) {
  const response = await fetch("/api/room", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json() as RoomApiResult;
  if (!response.ok) throw new Error(result.error || "Bağlantı kurulamadı.");
  return result;
}

function waitForIce(peer: RTCPeerConnection) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();
  return new Promise<void>((resolve) => {
    const done = () => {
      peer.removeEventListener("icegatheringstatechange", check);
      clearTimeout(timeout);
      resolve();
    };
    const check = () => { if (peer.iceGatheringState === "complete") done(); };
    const timeout = setTimeout(done, 8000);
    peer.addEventListener("icegatheringstatechange", check);
  });
}

function randomWind(map: MapId) {
  const [min, max] = MAPS[map].wind;
  const value = min + Math.random() * (max - min);
  return Math.round(value * 10) / 10 * (Math.random() < 0.5 ? -1 : 1);
}

const portfolio = "https://atamuratkalkan.art";
function setGameUrl(path: string) {
  history.replaceState(null, "", path);
  if (window.parent !== window) {
    window.parent.postMessage({type: "duello-route", search: location.search}, portfolio);
  }
}

export default function Home() {
  const [range,setRange]=useState(false);
  const [metres,setMetres]=useState(500);
  const [wind,setWind]=useState(0);
  const [moving,setMoving]=useState(false);
  const [solo, setSolo] = useState(true);
  const [difficulty, setDifficulty] = useState<Difficulty>("normal");
  const [sound, setSound] = useState(true);
  const [inviteCode, setInviteCode] = useState("");
  const [room, setRoom] = useState<Room | null>(null);
  const [name, setName] = useState("Oyuncu");
  const [weapon, setWeapon] = useState<WeaponId>("balanced");
  const [map, setMap] = useState<MapId>("canyon");
  const [remoteName, setRemoteName] = useState("Arkadaş");
  const [remoteWeapon, setRemoteWeapon] = useState<WeaponId>("balanced");
  const [connected, setConnected] = useState(false);
  const [status, setStatus] = useState("");
  const [match, setMatch] = useState<Match | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const gameHandlerRef = useRef<((message: GameMessage) => void) | null>(null);
  const nameRef = useRef(name);
  const weaponRef = useRef(weapon);
  const mapRef = useRef(map);
  const roomRequest = useRef(0);
  useEffect(() => {
    nameRef.current = name;
    weaponRef.current = weapon;
    mapRef.current = map;
  }, [name,weapon,map]);

  useEffect(() => {
    // Read client-only route and storage after hydration, before the first interaction.
    let current = true;
    queueMicrotask(() => {
      if (!current) return;
      const params = new URLSearchParams(window.location.search);
      if (params.get("harita") === "sanayi") setMap("industrial");
      if (params.get("harita") === "dag") setMap("mountain");
      if(params.get("mod")==="poligon"&&!params.has("oda"))setRange(true);
      const code = params.get("mod") === "tek" ? null : params.get("oda");
      if (code) {
        if (/^(?:[0-9]{4}|[A-HJ-NP-Z2-9]{8})$/i.test(code)) setInviteCode(code.toUpperCase());
        setSolo(false);
      }
      setSound(localStorage.getItem("duel-sound") !== "off");
      const saved = sessionStorage.getItem("duel-room");
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as Room;
          if (parsed.code === code) setRoom(parsed);
        } catch { /* no saved room */ }
      }
    });
    return () => {current=false};
  }, []);

  const send = useCallback((message: GameMessage) => {
    if (channelRef.current?.readyState === "open") {
      channelRef.current.send(JSON.stringify(message));
    }
  }, []);
  const registerGame = useCallback((handler: ((message: GameMessage) => void) | null) => {
    gameHandlerRef.current = handler;
  }, []);

  useEffect(() => {
    if (!room) return;
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    let working = false;
    let offered = false;
    let answered = false;
    const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });

    const setupChannel = (channel: RTCDataChannel) => {
      channelRef.current = channel;
      channel.onopen = () => {
        if (closed) return;
        setConnected(true);
        setStatus("Arkadaşın bağlandı. Düelloya hazırsınız.");
        channel.send(JSON.stringify({ type: "hello", name: nameRef.current, weapon: weaponRef.current }));
        if (room.role === "host") channel.send(JSON.stringify({ type: "map", map: mapRef.current }));
      };
      channel.onclose = () => {
        if (!closed) {
          setConnected(false);
          setMatch(null);
          setStatus("Bağlantı koptu. Yeni oda bağlantısıyla tekrar deneyin.");
        }
      };
      channel.onmessage = (event) => {
        if (closed) return;
        let message: GameMessage;
        try { message = JSON.parse(event.data) as GameMessage; } catch { return; }
        if (message.type === "hello" || message.type === "loadout") {
          if (typeof message.name === "string") setRemoteName(message.name.slice(0, 24));
          if (typeof message.weapon === "string" && message.weapon in WEAPONS) setRemoteWeapon(message.weapon as WeaponId);
        } else if (message.type === "map" && room.role === "guest" && typeof message.map === "string" && message.map in MAPS) {
          setMap(message.map as MapId);
        } else if (message.type === "start") {
          setMatch(message.match as Match);
        } else {
          gameHandlerRef.current?.(message);
        }
      };
    };

    peer.ondatachannel = (event) => setupChannel(event.channel);
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === "failed" && !closed) {
        setConnected(false);
        setMatch(null);
        setStatus("Doğrudan bağlantı kurulamadı. Yeni oda açıp tekrar deneyin.");
      }
    };

    async function poll() {
      if (closed || working || channelRef.current?.readyState === "open") return;
      working = true;
      try {
        const result = await roomApi({ action: "poll", code: room!.code, token: room!.token });
        if (closed) return;
        if (room!.role === "host") {
          if (!result.joined) setStatus("Davet bağlantısını arkadaşına gönder. Bekleniyor…");
          if (result.joined && !offered) {
            offered = true;
            setStatus("Arkadaşın bulundu. Bağlantı hazırlanıyor…");
            setupChannel(peer.createDataChannel("duel"));
            await peer.setLocalDescription(await peer.createOffer());
            await waitForIce(peer);
            await roomApi({ action: "offer", code: room!.code, token: room!.token, sdp: JSON.stringify(peer.localDescription) });
          }
          if (result.answer && offered && !peer.remoteDescription) {
            await peer.setRemoteDescription(JSON.parse(result.answer));
          }
        } else {
          if (!result.offer) setStatus("Oda sahibinin bağlantısı bekleniyor…");
          if (result.offer && !answered) {
            answered = true;
            setStatus("Bağlantı hazırlanıyor…");
            await peer.setRemoteDescription(JSON.parse(result.offer));
            await peer.setLocalDescription(await peer.createAnswer());
            await waitForIce(peer);
            await roomApi({ action: "answer", code: room!.code, token: room!.token, sdp: JSON.stringify(peer.localDescription) });
          }
        }
      } catch (error) {
        if (!closed) setStatus(error instanceof Error ? error.message : "Oda bağlantı hatası.");
      } finally {
        working = false;
        if (!closed) timer = setTimeout(poll, 1100);
      }
    }

    void poll();
    return () => {
      closed = true;
      clearTimeout(timer);
      channelRef.current = null;
      peer.close();
    };
  }, [room]);

  useEffect(() => { send({ type: "loadout", name, weapon }); }, [name, weapon, send]);
  useEffect(() => { if (room?.role === "host") send({ type: "map", map }); }, [map, room?.role, send]);

  async function createRoom() {
    const request = ++roomRequest.current;
    try {
      setStatus("Oda açılıyor…");
      const next = await roomApi({ action: "create" }) as Room;
      if (request !== roomRequest.current) return;
      sessionStorage.setItem("duel-room", JSON.stringify(next));
      setGameUrl(`/?oda=${next.code}`);
      setStatus("");
      setRoom(next);
    } catch (error) { if (request === roomRequest.current) setStatus(error instanceof Error ? error.message : "Oda açılamadı."); }
  }

  const canJoin = /^(?:[0-9]{4}|[A-HJ-NP-Z2-9]{8})$/.test(inviteCode);
  async function joinRoom() {
    if (!canJoin) return;
    const request = ++roomRequest.current;
    try {
      setStatus("Odaya giriliyor…");
      const code = inviteCode.trim().toUpperCase();
      const saved = sessionStorage.getItem("duel-room");
      const prior = saved ? JSON.parse(saved) as Room : null;
      const next = await roomApi({ action: "join", code, token: prior?.code === code ? prior.token : undefined }) as Room;
      if (request !== roomRequest.current) return;
      sessionStorage.setItem("duel-room", JSON.stringify(next));
      setGameUrl(`/?oda=${next.code}`);
      setStatus("");
      setRoom(next);
    } catch (error) { if (request === roomRequest.current) setStatus(error instanceof Error ? error.message : "Odaya girilemedi."); }
  }

  function selectSolo() {
    roomRequest.current++;
    if (room) sessionStorage.removeItem("duel-room");
    setGameUrl("/?mod=tek");
    setRoom(null);
    setConnected(false);
    setInviteCode("");
    setStatus("");
    setSolo(true);
  }

  async function copyInvite(code: string) {
    const link = `${portfolio}/duello/?oda=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(link);
      setStatus("Davet bağlantısı kopyalandı.");
    } catch {
      window.prompt("Davet bağlantısını kopyala", link);
    }
  }

  function startMatch() {
    if (!room || room.role !== "host" || !connected) return;
    const next: Match = {
      seed: Math.floor(Math.random()*8), map, wind: randomWind(map), round: 1, scores: [0, 0],
      weapons: [weapon, remoteWeapon], names: [name, remoteName],
    };
    setMatch(next);
    send({ type: "start", match: next });
  }

  function leave() {
    sessionStorage.removeItem("duel-room");
    setGameUrl("/");
    location.reload();
  }

  function toggleSound() {
    localStorage.setItem("duel-sound", sound ? "off" : "on");
    setSound(!sound);
  }
  if (match && (room || solo)) {
    return <DuelGame initial={match} solo={!room} sound={sound} toggleSound={toggleSound} role={room?.role ?? "host"} send={send} register={registerGame} onLeave={room ? leave : () => setMatch(null)} />;
  }

  return (
    <main className="lobby-shell">
      <RangeSky />
      <section className="lobby-card">
        <div className="lobby-setup">
          <header className="title-row"><h1><Crosshair aria-hidden="true"/> UZAK <em>ATIŞ</em></h1>
            <button className="sound-switch" aria-pressed={sound} onClick={toggleSound}>{sound ? <Volume2/> : <VolumeX/>} Ses {sound ? "açık" : "kapalı"}</button>
          </header>
          <div className="modes">
            <button aria-pressed={!room && solo && !range} onClick={()=>{selectSolo();setRange(false)}}><UserRound/>{room ? "Tek kişilik · Odadan çık" : "Tek kişilik"}</button>
            <button aria-pressed={!!room || !solo} onClick={()=>{setRange(false); if (solo) setGameUrl("/"); setSolo(false);}}><UsersRound/>Arkadaşla oyna</button>
            {!room && <button aria-pressed={range} onClick={()=>{selectSolo();setRange(true);setGameUrl("/?mod=poligon")}}><Crosshair/>Poligon</button>}
          </div>
          {range ? <div className="range-settings">
            <label>Mesafe<select value={metres} onChange={e=>setMetres(+e.target.value)}>{Array.from({length:10},(_,i)=><option key={i} value={(i+1)*100}>{(i+1)*100} m</option>)}</select></label>
            <label>Hedef<select value={Number(moving)} onChange={e=>setMoving(!!+e.target.value)}><option value={0}>Sabit</option><option value={1}>Hareketli</option></select></label>
            <label>Rüzgâr · {wind===0?"Sakin":(wind>0?"→ ":"← ")+Math.abs(wind)+" m/sn"}<input type="range" min="-16" max="16" value={wind} onChange={e=>setWind(+e.target.value)}/></label>
          </div> : <div className="setup-grid">
            <label>İsmin<input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} /></label>
            <label>Harita<select value={map} disabled={room?.role === "guest"} onChange={(event) => setMap(event.target.value as MapId)}>{Object.entries(MAPS).map(([id, item]) => <option key={id} value={id}>{item.name} · {item.description.split(" · ")[0]}</option>)}</select></label>
          </div>}
        </div>
        <MarksmanPreview map={range?"industrial":map} weapon={weapon} metres={range?metres:undefined}/>
        <div className="lobby-gear">
          <h2>Tüfeğini seç</h2>
          <RifleCards value={weapon} choose={setWeapon}/>
          {range ? <>
            <p className="mode-hint">Süre sınırı yok. Her atıştan sonra merkezden sapmanı santimetre olarak gör.</p>
            <button className="primary-button solo-start" onClick={()=>setMatch({map:"industrial",wind,practice:{metres,moving},round:1,scores:[0,0],weapons:[weapon,"balanced"],names:["Sen","Hedef"]})}><Play size={17}/> Poligona gir</button>
          </> : !room && solo ? <>
            <div className="difficulty" role="group" aria-label="Avcı zorluğu">
              <span>Avcı zorluğu</span>
              {levels.map(level => (
                <button key={level.id} aria-pressed={difficulty === level.id} onClick={() => setDifficulty(level.id)}>
                  {level.label}
                </button>
              ))}
            </div>
            <p className="mode-hint" aria-live="polite">{levels.find(level => level.id === difficulty)?.hint} 3 tur kazanan maçı alır.</p>
            <button className="primary-button solo-start" onClick={() => setMatch({
              seed: Math.floor(Math.random()*8), map, difficulty, wind: randomWind(map), round: 1, scores: [0,0], weapons: [weapon,"balanced"], names: [name.trim() || "Oyuncu", difficulty === "swarm" ? "Avcılar" : difficulty === "hard" ? "Zor Avcı" : "Avcı"],
            })}><Play size={17} fill="currentColor"/> Tek kişilik oyna</button>
          </> : !room ? (
            <div className="join-box">
              <button className="primary-button" onClick={createRoom}>Oda kur</button>
              <div className="join-row">
                <input aria-label="Oda kodu" placeholder="4 haneli kod" inputMode="numeric" maxLength={4}
                  value={inviteCode} onChange={event => setInviteCode(event.target.value.replace(/\D/g, "").slice(0,4))}
                  onKeyDown={event => { if (event.key === "Enter") void joinRoom(); }} />
                <button onClick={joinRoom} disabled={!canJoin}>Odaya gir</button>
              </div>
            </div>
          ) : (
            <div className="room-box">
              <div className="room-code"><span>ODA KODU</span><strong>{room.code}</strong></div>
              <button onClick={() => void copyInvite(room.code)}>Bağlantıyı kopyala</button>
              <p>{connected ? `${remoteName} bağlandı` : status || (room.role === "host" ? "Arkadaş bekleniyor…" : "Odaya bağlanılıyor…")}</p>
              {!connected && (status.includes("kurulamadı") || status.includes("koptu")) && <button onClick={room.role === "host" ? createRoom : leave}>{room.role === "host" ? "Yeni oda aç" : "Ana menüye dön"}</button>}
            </div>
          )}
          {room && <button className="leave-room" onClick={leave}>Odadan çık</button>}
          {room?.role === "host" && <button className="primary-button start-button" onClick={startMatch} disabled={!connected}>Düelloyu başlat</button>}
          {room?.role === "guest" && connected && <p className="waiting-note">Oda sahibi düelloyu başlatacak.</p>}
          {status && !room && <p className="status-note" role="status">{status}</p>}
          <p className="controls-note"><span><kbd>WASD</kbd> Hareket</span><span><kbd>E</kbd> Zıpla</span><span><kbd>R</kbd> Çömel / yat / kalk</span><span><kbd>Sağ tık</kbd> Dürbün</span><span><kbd>Tekerlek</kbd> Zoom</span><span><kbd>Sol tık</kbd> Ateş</span><span><kbd>Space</kbd> Nefes tut</span><span><kbd>M</kbd> Ses</span></p>
        </div>
      </section>
    </main>
  );
}
