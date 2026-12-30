"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DuelGame } from "../components/duel-game";
import { Sun, Moon, Crosshair, UserRound, UsersRound, Volume2, VolumeX, Play } from "lucide-react";
import { RifleCards } from "../components/rifle-cards";
import { MarksmanPreview } from "../components/marksman-preview";
import { RangeSky } from "../components/range-sky";
import { MAGAZINE, AMMO, GameMessage, MAPS, MapId, WEAPONS, WeaponId } from "../lib/duel-config";

type Mode="duel"|"teams"|"coop";
const labels={duel:"1’e 1",teams:"2’ye 2",coop:"2’ye 10 Avcı"};
type Player={name:string;weapon:WeaponId};
type Room = { mode?:Mode; seat?:number; code: string; token: string; role: "host" | "guest" };
const levels = [
  { id: "normal", label: "Normal", hint: "Avcı siper değiştirir. Namlu parlamasını izle, bir sonraki çıkışını yakala." },
  { id: "hard", label: "Zor", hint: "Avcı daha hızlı nişan alır, daha isabetli ateş eder ve daha çabuk saklanır." },
  { id: "swarm", label: "1’e 10", hint: "Senin 200, her Avcı’nın 100 canı var. 10 Avcı’yı yen." },
] as const;
type Difficulty = typeof levels[number]["id"];
export type Match = { night?:boolean; seed?: number; practice?: import("../lib/field").Practice; difficulty?: Difficulty; map: MapId; wind: number; round: number; scores: [number, number]; mode?:Mode; players?:string[]; weapons: WeaponId[]; names: [string, string] };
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
  const [mode,setMode]=useState<Mode>("duel");
  const [players,setPlayers]=useState<Record<number,Player>>({});
  const format=room?.mode??mode;
  const count=format==="teams"?4:2;
  const seat=room?.seat??(room?.role==="guest"?1:0);
  const connected=Array.from({length:count},(_,i)=>i).every(i=>i===seat||players[i]);
  const [status, setStatus] = useState("");
  const [match, setMatch] = useState<Match | null>(null);
  const channels = useRef(new Map<number,RTCDataChannel>());
  const gameHandlerRef = useRef<((message: GameMessage) => void) | null>(null);
  const nameRef = useRef(name);
  const weaponRef = useRef(weapon);
  const [night,setNight]=useState(false);
  const mapRef = useRef({map,night});
  const roomRequest = useRef(0);
  useEffect(() => {
    nameRef.current = name;
    weaponRef.current = weapon;
    mapRef.current = {map,night};
  }, [name,weapon,map,night]);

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
          if (parsed.code === code) {setRoom(parsed);setMode(parsed.mode??"duel")}
        } catch { /* no saved room */ }
      }
    });
    return () => {current=false};
  }, []);

  const send = useCallback((message: GameMessage) => {
    for(const channel of channels.current.values()){
      if(channel.readyState==="open")channel.send(JSON.stringify(message));
    }
  }, []);
  const registerGame = useCallback((handler: ((message: GameMessage) => void) | null) => {
    gameHandlerRef.current = handler;
  }, []);

  useEffect(() => {
    if (!room) return;
    const host=room.role==="host";
    const peers=host&&room.mode==="teams"?3:1;
    const cleanup=Array.from({length:peers},(_,index)=>{
      const slot=host?index+1:0;
      let closed = false;
      let timer: ReturnType<typeof setTimeout>;
      let working = false;
      let offered = false;
      let answered = false;
      const peer = new RTCPeerConnection({ iceServers: [{ urls: "stun:stun.l.google.com:19302" }] });

      const setupChannel = (channel: RTCDataChannel) => {
        channels.current.set(slot,channel);
        channel.onopen = () => {
          if (closed) return;

          setStatus("");
          channel.send(JSON.stringify({ type: "hello", name: nameRef.current, weapon: weaponRef.current }));
          if (room.role === "host") channel.send(JSON.stringify({ type: "map", ...mapRef.current }));
        };
        channel.onclose = () => {
          if (!closed) {
            channels.current.delete(slot);
            setPlayers({});
            if(host)send({type:"lost"});
            setMatch(null);
            setStatus("Bağlantı koptu. Yeni oda bağlantısıyla tekrar deneyin.");
          }
        };
        channel.onmessage = (event) => {
          if (closed) return;
          let message: GameMessage;
          try { message = JSON.parse(event.data) as GameMessage; } catch { return; }
          if (message.type==="hello" || message.type==="loadout") {
            if(typeof message.name!=="string"||typeof message.weapon!=="string"||!Object.hasOwn(WEAPONS,message.weapon))return;
            const player={name:message.name.slice(0,24)||"Oyuncu",weapon:message.weapon as WeaponId};
            setPlayers(old=>({...old,[slot]:player}));
          } else if(host){
            if(["pose","shoot","supply","reload"].includes(message.type))gameHandlerRef.current?.({...message,actor:slot});
          } else if(message.type==="roster"){
            setPlayers(message.players as Record<number,Player>);
          } else if(message.type==="lost"){
            setPlayers({});setMatch(null);setStatus("Bağlantı koptu. Yeni oda açın.");
          } else if(message.type==="map"&&typeof message.map==="string"&&Object.hasOwn(MAPS,message.map)){
            setMap(message.map as MapId);
            setNight(message.night===true);
          } else if(message.type==="start"){
            setMatch(message.match as Match);
          } else gameHandlerRef.current?.(message);
        };
      };

      peer.ondatachannel = (event) => setupChannel(event.channel);
      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "failed" && !closed) {
          setPlayers({});
          setMatch(null);
          setStatus("Doğrudan bağlantı kurulamadı. Yeni oda açıp tekrar deneyin.");
        }
      };

      async function poll() {
        if (closed || working || channels.current.get(slot)?.readyState === "open") return;
        working = true;
        try {
          const result = await roomApi({ action: "poll", seat:slot, code: room!.code, token: room!.token });
          if (closed) return;
          if (room!.role === "host") {
            if (!result.joined) setStatus("Davet bağlantısını arkadaşına gönder. Bekleniyor…");
            if (result.joined && !offered) {
              offered = true;
              setStatus("Arkadaşın bulundu. Bağlantı hazırlanıyor…");
              setupChannel(peer.createDataChannel("duel"));
              await peer.setLocalDescription(await peer.createOffer());
              await waitForIce(peer);
              await roomApi({ action: "offer", seat:slot, code: room!.code, token: room!.token, sdp: JSON.stringify(peer.localDescription) });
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
              await roomApi({ action: "answer", seat:slot, code: room!.code, token: room!.token, sdp: JSON.stringify(peer.localDescription) });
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
        channels.current.delete(slot);
        peer.close();
      };
    });
    return ()=>cleanup.forEach(close=>close());
  }, [room,send]);

  useEffect(()=>{
    if(room?.role==="host")send({type:"roster",players:{...players,0:{name,weapon}}});
  },[players,name,weapon,room,send]);

  useEffect(() => { send({ type: "loadout", name, weapon }); }, [name, weapon, send]);
  useEffect(() => { if (room?.role === "host") send({ type: "map", map, night }); }, [map,night, room?.role, send]);

  async function createRoom() {
    const request = ++roomRequest.current;
    try {
      setStatus("Oda açılıyor…");
      const next = await roomApi({ action: "create", mode:format }) as Room;
      if (request !== roomRequest.current) return;
      sessionStorage.setItem("duel-room", JSON.stringify(next));
      setGameUrl(`/?oda=${next.code}`);
      setStatus("");
      setPlayers({});setMode(next.mode??"duel");setRoom(next);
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
      setPlayers({});setMode(next.mode??"duel");setRoom(next);
    } catch (error) { if (request === roomRequest.current) setStatus(error instanceof Error ? error.message : "Odaya girilemedi."); }
  }

  function selectSolo() {
    roomRequest.current++;
    if (room) sessionStorage.removeItem("duel-room");
    setGameUrl("/?mod=tek");
    setRoom(null);
    setPlayers({});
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
      seed: Math.floor(Math.random()*8), map, night, wind: randomWind(map), round: 1, scores: [0, 0],
      mode:format,players:[name,...Array.from({length:count-1},(_,i)=>players[i+1].name)],
      weapons:[weapon,...Array.from({length:count-1},(_,i)=>players[i+1].weapon)],
      names:format==="teams"?["A Takımı","B Takımı"]:format==="coop"?["İkili","Avcılar"]:[name,players[1].name],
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
    return <DuelGame seat={seat} initial={match} solo={!room} sound={sound} toggleSound={toggleSound} role={room?.role ?? "host"} send={send} register={registerGame} onLeave={room ? leave : () => setMatch(null)} />;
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
          </div> : <div className="setup-grid light-grid">
            <label>İsmin<input value={name} maxLength={24} onChange={(event) => setName(event.target.value)} /></label>
            <label>Harita<select value={map} disabled={room?.role === "guest"} onChange={(event) => setMap(event.target.value as MapId)}>{Object.entries(MAPS).map(([id, item]) => <option key={id} value={id}>{item.name} · {item.description.split(" · ")[0]}</option>)}</select></label>
            <div className="day-choice" role="group" aria-label="Günün saati"><span>Vakit</span><div>{[false,true].map(value=><button key={String(value)} disabled={room?.role==="guest"} aria-pressed={night===value} onClick={()=>setNight(value)}>{value?<Moon size={15}/>:<Sun size={15}/>}{value?"Gece":"Gündüz"}</button>)}</div></div>
          </div>}
        </div>
        <MarksmanPreview night={!range&&night} map={range?"industrial":map} weapon={weapon} metres={range?metres:undefined}/>
        <div className="lobby-gear">
          {!solo&&!room&&<div className="difficulty" role="group" aria-label="Oda modu"><span>Oda modu</span>
            {(Object.keys(labels) as Mode[]).map(m=><button key={m} aria-pressed={mode===m} onClick={()=>setMode(m)}>{labels[m]}</button>)}
          </div>}
          {!solo&&!room&&<p className="mode-hint">{mode==="teams"?"İlk iki oyuncu A, sonraki iki oyuncu B takımında.":mode==="coop"?"İki arkadaş, kişi başına 100 can. Birlikte 10 Avcı’yı yenin.":"Bir arkadaşınla düello yap."} Kodla katılırsan odanın modu geçerli olur.</p>}
          <h2>Tüfeğini seç</h2>
          <RifleCards map={range?"industrial":map} value={weapon} choose={setWeapon}/>
          {!range&&<p className="mode-hint">{MAGAZINE[weapon].size} mermi + {AMMO[weapon]-MAGAZINE[weapon].size} yedek · T şarjör ({MAGAZINE[weapon].seconds.toFixed(1).replace(".",",")} sn) · F ikmal (20 sn)</p>}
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
              seed: Math.floor(Math.random()*8), map, night, difficulty, wind: randomWind(map), round: 1, scores: [0,0], weapons: [weapon,"balanced"], names: [name.trim() || "Oyuncu", difficulty === "swarm" ? "Avcılar" : difficulty === "hard" ? "Zor Avcı" : "Avcı"],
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
              <p>{labels[format]} · {Array.from({length:count},(_,i)=>i).filter(i=>i===seat||players[i]).length}/{count} oyuncu</p>
              {Array.from({length:count},(_,i)=><p key={i}>{format==="teams"?(i<2?"A · ":"B · "):""}{i===seat?name+" (Sen)":players[i]?.name??"Bekleniyor…"}</p>)}
              {status&&<p>{status}</p>}
              {!connected && (status.includes("kurulamadı") || status.includes("koptu")) && <button onClick={room.role === "host" ? createRoom : leave}>{room.role === "host" ? "Yeni oda aç" : "Ana menüye dön"}</button>}
            </div>
          )}
          {room && <button className="leave-room" onClick={leave}>Odadan çık</button>}
          {room?.role === "host" && <button className="primary-button start-button" onClick={startMatch} disabled={!connected}>Maçı başlat</button>}
          {room?.role === "guest" && connected && <p className="waiting-note">Oda sahibi düelloyu başlatacak.</p>}
          {status && !room && <p className="status-note" role="status">{status}</p>}
          <p className="controls-note"><span><kbd>WASD</kbd> Hareket</span><span><kbd>E</kbd> Zıpla</span><span><kbd>R</kbd> Çömel / yat / kalk</span><span><kbd>Sağ tık</kbd> Dürbün</span><span><kbd>Tekerlek</kbd> Zoom</span><span><kbd>Sol tık</kbd> Ateş</span><span><kbd>Space</kbd> Nefes tut</span><span><kbd>T</kbd> Şarjör</span><span><kbd>F</kbd> İkmal</span><span><kbd>M</kbd> Ses</span></p>
        </div>
      </section>
    </main>
  );
}
