"use client";

import { useEffect, useRef } from "react";
import { Rotate3D } from "lucide-react";
import * as THREE from "three";
import { MAPS, WEAPONS, type MapId, type WeaponId } from "../lib/duel-config";
import { makeMarksman } from "../lib/marksman";

const scenery = {
  canyon: {sky:"#455d73", haze:"#fdba78", ground:"#713f36", range:500},
  mountain: {sky:"#244564", haze:"#c8ebf5", ground:"#99b7cd", range:700},
  industrial: {sky:"#243245", haze:"#ea9666", ground:"#38404b", range:250},
};

function Skyline({map}:{map:MapId}) {
  const {sky,haze,ground}=scenery[map];
  return <svg className="loadout-art" viewBox="0 0 360 600" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <linearGradient id="loadout-sky" x2="0" y2="1">
        <stop stopColor={sky}/><stop offset=".57" stopColor={haze}/><stop offset="1" stopColor={ground}/>
      </linearGradient>
      <linearGradient id="loadout-ground" x2="0" y2="1">
        <stop stopColor={ground}/><stop offset="1" stopColor="#09151f"/>
      </linearGradient>
    </defs>
    <path fill="url(#loadout-sky)" d="M0 0h360v600H0z"/>
    <g fill="#fff6dd" opacity=".48">
      <path d="M12 134h91v2H12zm53 5h78v1H65zm159 42h108v2H224zm-11 6h46v1h-46zM0 211h135v2H0z"/>
    </g>
    {map==="mountain" ? <>
      <path fill="#829fb7" d="M0 293 60 200 119 285 172 240 217 290 281 172 333 252 360 223V448H0Z"/>
      <path fill="#ecf9ff" d="M0 293 60 200 119 285 70 238 75 260 52 237ZM217 290 281 172 333 252 295 217 303 246 275 215Z"/>
      <path fill="#486983" d="M0 238 91 323 173 279 228 329 360 254V438H0Z"/>
      <path fill="#d7eaf1" d="M0 238 91 323 35 289 39 307 0 279ZM228 329 360 254V301L329 300 335 288Z"/>
      {Array.from({length:32},(_,i)=><path key={i} fill={i%2?"#385369":"#253e53"}
        transform={`translate(${i*12} ${418+13*Math.sin(i*.4)}) scale(${.56+.46*Math.cos(i*11)})`}
        d="M-2 0v-12h-27l14-25h-8l14-26h-6L0-101l15 38h-6l14 26h-8l14 25H2V0Z"/>)}
      <path fill="#dcebf4" d="M0 389Q93 414 182 394T360 376V451H0Z"/>
    </> : map==="industrial" ? <>
      <path fill="#525464" d="M0 328V216H12V295H38V267H62V317H95V269H113V308H165V286H203V323H223V223H234V298H281V311H322V249H360V445H0Z"/>
      <g fill="#2a3646">
        <path d="M0 283H21V202H40V282H56V315H97V282H104V332H160V280H181V335H253V291H276V188H297V283H316V252H360V454H0Z"/>
        <path d="M16 200h29v6H16zm255-15h31v6h-31z"/>
      </g>
      <path fill="#b57557" d="M21 218h19v9H21zm255-10h21v10h-21zm0 22h21v10h-21z"/>
      <path fill="#162834" d="M0 313 64 344V320L115 345V325L170 348V367H248V314H325V352H360V459H0Z"/>
      {[14,36,58,92,136,262,284,306,338].map(x=><path key={x} fill="#ffb969" opacity=".72" d={`M${x} 369h11v16h-11z`}/>)}
    </> : <>
      <path fill="#c27d5b" d="M0 305 38 295 49 244 68 244 74 255 104 255 113 309 166 324 211 301 224 264 245 264 257 291 283 283 315 221 360 219V434H0Z"/>
      <path fill="#945042" d="M0 206H49L61 224 57 238 66 253 72 306 94 316 107 349 184 357 225 333 260 326 278 269 289 269 301 231 356 231 360 223V441H0Z"/>
      <path fill="#663d3c" d="M0 222 29 221 34 279 49 294 51 320 95 355 128 369 151 404H0ZM217 389 246 348 302 306 311 256 324 251 326 239H360V429Z"/>
      <path fill="#3d3034" d="M0 318 54 368 135 407 249 383 294 362 360 320V462H0Z"/>
      <path fill="#d8905a" d="M0 281h45v3H0zm319-8h41v4h-41zM12 303h40v2H12zm279 14h56v2h-56z"/>
    </>}
    <path fill="url(#loadout-ground)" d="M0 425 46 419 104 424 183 417 241 424 308 415 360 420V600H0Z"/>
    <path stroke="#ffefd6" opacity=".3" d="M12 449h66m-39 6h65m174-16h37m-44 37h76M0 501h62m155-3h38"/>
  </svg>;
}

function createStage(host:HTMLDivElement) {
  const canvas=document.createElement("canvas");
  const context=canvas.getContext("webgl2",{alpha:true,antialias:true});
  if(!context)return null;
  const renderer=new THREE.WebGLRenderer({canvas,context,alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  host.appendChild(canvas);
  const scene=new THREE.Scene();
  const camera=new THREE.OrthographicCamera(-1,1,1,-1,.01,30);
  const key=new THREE.DirectionalLight(0xffedce,2.65);
  key.position.set(-3,5,-4);
  const rim=new THREE.DirectionalLight(0xffddad,3);
  rim.position.set(1,3,4);
  scene.add(key,rim,new THREE.HemisphereLight(0xf2fbff,0xd2c0b7,1.92));
  const ground=new THREE.Mesh(new THREE.CircleGeometry(1,48),
    new THREE.MeshBasicMaterial({color:0x081422,transparent:true,opacity:.43}));
  ground.rotation.x=-Math.PI/2;
  ground.scale.set(.62,.49,1);
  scene.add(ground);

  let actor:ReturnType<typeof makeMarksman>|undefined;
  let angle=-.84, goal=angle, last=0, frame=0, visible=true, raised=0;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  function draw(now:number){
    frame=0;
    if(!actor || !visible || document.hidden)return;
    const dt=Math.min(.05,(now-last)/1000);
    if(dt<1/35 && !reduced.matches){request();return}
    last=now;
    angle=reduced.matches?goal:THREE.MathUtils.damp(angle,goal,17,dt);
    actor.group.rotation.y=angle;
    // Frame the body and barrel together, including when viewed side-on.
    const center=-.34*Math.sin(angle);
    camera.position.set(center,1.91,-8);
    camera.lookAt(center,.886,0);
    raised=Math.max(0,raised-dt);
    actor.animate(reduced.matches?0:dt,0,raised>0,-.085);
    renderer.render(scene,camera);
    if(!reduced.matches)request();
  }
  function request(){if(!frame)frame=requestAnimationFrame(draw)}
  const resize=new ResizeObserver(()=>{
    const w=Math.max(1,host.clientWidth),h=Math.max(1,host.clientHeight);
    const height=Math.max(2.67,2.09*h/w);
    camera.top=height/2;camera.bottom=-camera.top;
    camera.right=camera.top*w/h;camera.left=-camera.right;
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    request();
  });
  resize.observe(host);
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;request()});
  observer.observe(host);
  reduced.addEventListener("change",request);
  document.addEventListener("visibilitychange",request);

  function clear(){
    if(!actor)return;
    scene.remove(actor.group);
    actor.group.traverse(child=>{if(child instanceof THREE.Mesh)child.geometry.dispose()});
    (actor.parts[0].material as THREE.Material).dispose();
  }
  return {
    equip(map:MapId,weapon:WeaponId){
      clear();
      actor=makeMarksman(map,weapon);
      scene.add(actor.group);
      raised=1.15;
      request();
    },
    turn(delta:number){goal+=delta;request()},
    dispose(){
      resize.disconnect();observer.disconnect();
      reduced.removeEventListener("change",request);
      document.removeEventListener("visibilitychange",request);
      cancelAnimationFrame(frame);
      clear();
      ground.geometry.dispose();ground.material.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}

export function MarksmanPreview({map,weapon,metres,night}:{night:boolean;map:MapId;weapon:WeaponId;metres?:number}){
  const host=useRef<HTMLDivElement>(null);
  const stage=useRef<ReturnType<typeof createStage>>(null);
  const start=useRef(0);
  useEffect(()=>{
    const mount=host.current!;
    const instance=createStage(mount);
    stage.current=instance;
    mount.dataset.supported=String(!!instance);
    return ()=>{instance?.dispose();stage.current=null};
  },[]);
  useEffect(()=>{stage.current?.equip(map,weapon)},[map,weapon]);
  const name=metres?"Poligon":MAPS[map].name;
  return <aside className="loadout" data-night={night} data-map={map}>
    <Skyline map={map}/>
    <div className="loadout-model" ref={host} tabIndex={0} role="group"
      aria-label={`${name}, ${WEAPONS[weapon].name} tüfek. Sürükleyerek veya sağ ve sol ok tuşlarıyla döndür.`}
      onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);start.current=e.clientX}}
      onPointerMove={e=>{
        if(!e.currentTarget.hasPointerCapture(e.pointerId))return;
        stage.current?.turn((e.clientX-start.current)*.014);
        start.current=e.clientX;
      }}
      onKeyDown={e=>{
        if(e.key==="ArrowRight" || e.key==="ArrowLeft"){
          e.preventDefault();
          stage.current?.turn(e.key==="ArrowRight"?.36:-.36);
        }
      }}><span>3B görünüm için WebGL 2 gerekli.</span></div>
    <div className="loadout-top"><strong>{name}</strong><span>{metres??scenery[map].range} m</span></div>
    <div className="loadout-bottom"><strong>{WEAPONS[weapon].name}</strong><span><Rotate3D size={17}/> Döndür</span></div>
  </aside>;
}
