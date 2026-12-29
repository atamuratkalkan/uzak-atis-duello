import * as THREE from "three";
import { MAPS, WEAPONS, type MapId, type WeaponId, type Zone } from "./duel-config";

export type Practice = { metres:number; moving:boolean };
export type Replay = { path:number[][]; time:number; distance:number; zone:Zone; actor:number };
export const newStats = () => ({shots:0,hits:0,head:0,damage:0,longest:0,streak:0,best:0});
export type Stats = ReturnType<typeof newStats>;

// Local coordinates, mirrored with each bank. Both supply routes leave cover.
export const supplySites:Record<MapId,[x:number,advance:number][]> = {
  industrial:[[-12,55],[13,55]],
  canyon:[[-4,50],[4,50]],
  mountain:[[-9,38],[11,54]],
};

type Flight = {pos:THREE.Vector3;vel:THREE.Vector3;weapon:WeaponId};
export function advanceShot(shot:Flight, wind:THREE.Vector3, step:number, relative:THREE.Vector3) {
  relative.copy(shot.vel).sub(wind);
  shot.vel.addScaledVector(relative,-WEAPONS[shot.weapon].drag*relative.length()*step);
  shot.vel.y-=9.81*step;
  shot.pos.addScaledVector(shot.vel,step);
}

// Forecast only for the HUD. Stop at solid cover and never mutate the live round.
export function returnPath(shot:Flight & {ttl:number}, wind:THREE.Vector3, cover:THREE.Object3D[], farZ:number) {
  const copy={pos:shot.pos.clone(),vel:shot.vel.clone(),weapon:shot.weapon};
  const path=[copy.pos.clone()], ray=new THREE.Raycaster(), relative=new THREE.Vector3();
  const sign=Math.sign(copy.vel.z);
  for(let left=shot.ttl;left>0 && sign*(farZ-copy.pos.z)>0;left-=1/120){
    const from=path[path.length-1];
    advanceShot(copy,wind,Math.min(left,1/120),relative);
    ray.ray.origin.copy(from);
    ray.ray.direction.subVectors(copy.pos,from);
    ray.far=ray.ray.direction.length();
    ray.ray.direction.normalize();
    const block=ray.intersectObjects(cover,false)[0];
    path.push(block?.point ?? copy.pos.clone());
    if(block)break;
  }
  return path;
}

// Check current hitboxes so a sidestep can cancel the warning.
export function returnTarget(path:THREE.Vector3[],shot:Flight,targets:THREE.Mesh[]){
  const ray=new THREE.Raycaster();
  for(let i=1;i<path.length;i++){
    if((path[i].z-shot.pos.z)*shot.vel.z<=0)continue;
    const start=(path[i-1].z-shot.pos.z)*shot.vel.z<0 ? shot.pos : path[i-1];
    ray.ray.origin.copy(start);
    ray.ray.direction.subVectors(path[i],start);
    ray.far=ray.ray.direction.length();
    ray.ray.direction.normalize();
    const hit=ray.intersectObjects(targets,false)[0];
    if(hit){
      const {actor,zone}=hit.object.userData;
      return {actor:Number(actor),amount:WEAPONS[shot.weapon].damage[zone as Zone]};
    }
  }
}

// Bound the network payload at any frame rate, always preserving the impact.
export function replayPath(path:number[][],impact:number[]){
  const stride=Math.max(1,Math.ceil(path.length/300));
  return [...path.filter((_,i)=>i%stride===0),impact];
}

const positions:Record<MapId,number[][]>={
  industrial:[[0,0],[3.2,-5.5],[-4,-8.5],[8.2,-10],[-8.6,-12.5],[9.7,-26],[-11.7,-31],[0,-15]],
  mountain:[[0,0],[3.45,-3.35],[-3.7,-4.25],[-7.45,-9.35],[7.4,-11.15],[-5.8,-2],[5,-3],[0,-9]],
  canyon:[[0,0],[-8.6,-4],[6.4,-2],[0,-11],[-11.4,-4],[-1.8,-14],[3.4,-2],[-5,-3]],
};
export function spawn(map:MapId,seed:number,round:number,d:number){
  const [x,z]=positions[map][(seed+round*5)%8];
  return {x,z:d+z,yaw:Math.atan2(x,d+z)};
}

// Each host chooses a new target after a 10–20 s dwell, then blends to it.
export class Climate {
  clock=0;
  next=10+Math.random()*10;
  from=0;
  goal=0;
  since=-10;
  constructor(public map:MapId,public wind:number){this.from=this.goal=wind}
  step(dt:number){
    this.clock+=dt;
    if(this.clock>=this.next){
      const [low,high]=MAPS[this.map].wind;
      this.from=this.wind;
      this.since=this.clock;
      const calm=this.wind!==0 && Math.random()<0.21;
      this.goal=calm?0:(Math.sign(this.wind)||1)*(Math.random()<0.16?-1:1)*(low+Math.random()*(high-low));
      this.next=this.clock+(calm?5:10+Math.random()*10);
    }
    const t=Math.min(1,(this.clock-this.since)/2.5);
    this.wind=this.from+(this.goal-this.from)*t*t*(3-2*t);
  }
  get intensity(){
    const t=this.clock%38;
    return Math.max(0,Math.min(1,(t-16)/4,(29-t)/5));
  }
}

export function rangeScene(scene:THREE.Scene,practice:Practice){
  scene.background=new THREE.Color(0xb8d4df);
  scene.fog=new THREE.Fog(0xb8d4df,1050,1700);
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,color:number)=>{
    const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),new THREE.MeshBasicMaterial({color}));
    m.position.set(x,y,z);scene.add(m);
  };
  box(0,-.2,-500,1800,.4,1800,0x899580);
  for(let i=0;i<22;i++){
    box(0,.014,-50*i,36,.02,.24,0xced0b5);
    for(const s of [-1,1]){
      box(18*s,.65,-50*i,.25,1.3,.25,0xf4b449);
      box(s*(90+i%4*10),4,-50*i,85,8+i%6*4,52,0x4b6865);
    }
  }
  const board=new THREE.Group();
  board.position.set(0,1.62,-practice.metres);
  scene.add(board);
  for(let i=0;i<6;i++){
    const ring=new THREE.Mesh(new THREE.RingGeometry(i===5?0:1.2-i*.25,1.45-i*.25,64),new THREE.MeshBasicMaterial({color:i===5?0xf2431b:i%2?0xfff9df:0x142531}));
board.add(ring);
  }
  const post=new THREE.Mesh(new THREE.BoxGeometry(.18,1.6,.18),new THREE.MeshBasicMaterial({color:0x342e2a}));
  post.position.set(0,-1,-.16);board.add(post);
  return board;
}

export function effects(scene:THREE.Scene,map:MapId){
  const fog=scene.fog as THREE.Fog;
  const far=fog.far,near=fog.near,base=fog.color.clone();
  const color=map==="industrial"?0xaab8c0:map==="canyon"?0xd6ad80:0xe3edf5;
  const particles=new THREE.BufferGeometry();
  const data=new Float32Array(900*3);
  for(let i=0;i<data.length;i++)data[i]=Math.random()*42-21;
  particles.setAttribute("position",new THREE.BufferAttribute(data,3));
  const rain=map==="industrial";
  const veil=new THREE.Points(particles,new THREE.PointsMaterial({color:map==="mountain"?0xffffff:color,size:rain?.052:.105,transparent:true,depthWrite:false}));
  scene.add(veil);
  // Rain streaks track the camera and drift with the same wind as the shots.
  const streaks=new THREE.BufferGeometry();
  const ends=new Float32Array(data.length*2);
  streaks.setAttribute("position",new THREE.BufferAttribute(ends,3));
  const drops=new THREE.LineSegments(streaks,new THREE.LineBasicMaterial({color:0xe2f4ff,transparent:true,depthWrite:false}));
  drops.visible=false;
  scene.add(drops);
  const mist=new THREE.Group();
  if(rain){
    for(let i=0;i<16;i++){
      const puff=new THREE.Mesh(new THREE.IcosahedronGeometry(1,1),new THREE.MeshBasicMaterial({color:0x64717e,transparent:true,depthWrite:false}));
      puff.scale.set(9+i%4,3+i%5,5);
      mist.add(puff);
    }
    scene.add(mist);
    veil.visible=false;
  }
  let age=0;
  const bursts:{mesh:THREE.InstancedMesh;age:number;speed:THREE.Vector3[]}[]=[];
  const matrix=new THREE.Matrix4();
  function burst(p:THREE.Vector3,kind:string){
    const colors:Record<string,number>={glass:0xb5edff,snow:0xf6fcff,rock:0x946244,soil:0x89623f,wood:0xc28b51,metal:0xffbe44};
    const mesh=new THREE.InstancedMesh(kind==="glass"?new THREE.TetrahedronGeometry():new THREE.BoxGeometry(),new THREE.MeshBasicMaterial({color:colors[kind]??colors.soil,transparent:true,fog:false}),22);
    mesh.position.copy(p);mesh.frustumCulled=false;
    const speed=Array.from({length:22},()=>new THREE.Vector3(Math.random()-.5,Math.random(),Math.random()-.5).multiplyScalar(kind==="metal"?7:3.6));
    mesh.userData.kind=kind;
    bursts.push({mesh,age:0,speed});scene.add(mesh);
  }
  function tick(dt:number,camera:THREE.Camera,intensity:number,wind:number){
    fog.far=far+(map==="mountain"?925-far:map==="canyon"?660-far:430-far)*intensity;
    fog.near=near*(1-.65*intensity);
    fog.color.copy(base).lerp(new THREE.Color(color),intensity*.7);
    age+=dt;
    mist.visible=intensity>0;
    if(rain&&mist.visible)mist.children.forEach((item,i)=>{
      const puff=item as THREE.Mesh<THREE.IcosahedronGeometry,THREE.MeshBasicMaterial>;
      puff.position.set((i*8+age*2)%70-35,1.6+Math.sin(i+age*.45)*2,(i%2?1:-1)*(54+i%3*4));
      puff.material.opacity=intensity*.18;
    });
    drops.visible=rain&&intensity>0;
    veil.visible=!rain&&intensity>0;
    if(intensity>0){
      veil.position.copy(camera.position);veil.material.opacity=intensity*.52;
      for(let i=0;i<data.length;i+=3){
        data[i]=(data[i]+63+dt*wind*.7)%42-21;
        data[i+1]=(data[i+1]+63-dt*(rain?19:map==="mountain"?3:.2))%42-21;
      }
      if(rain){
        drops.position.copy(camera.position);
        drops.material.opacity=intensity*.42;
        for(let i=0;i<data.length;i+=3){
          const j=2*i;
          ends[j]=data[i];ends[j+1]=data[i+1];ends[j+2]=data[i+2];
          ends[j+3]=data[i]+wind*.012;ends[j+4]=data[i+1]-.36;ends[j+5]=data[i+2];
        }
        streaks.attributes.position.needsUpdate=true;
      }
      particles.attributes.position.needsUpdate=true;
    }
    for(let i=bursts.length-1;i>=0;i--){
      const b=bursts[i],m=b.mesh,t=b.age+=dt;
      if(t>.72){scene.remove(m);m.geometry.dispose();(m.material as THREE.Material).dispose();m.dispose();bursts.splice(i,1);continue}
      (m.material as THREE.Material).opacity=1-t/.72;
      const k=m.userData.kind;
      b.speed.forEach((v,j)=>{
        const r=k==="snow"||k==="soil"?.12+t*.2:k==="metal"?.034:.072;
        matrix.makeRotationZ(j+t*7).scale(new THREE.Vector3(r,k==="metal"?.32:k==="wood"?.21:k==="glass"?.14:r,k==="glass"?.015:r));
        matrix.setPosition(v.x*t,v.y*t-3*t*t,v.z*t);
        m.setMatrixAt(j,matrix);
      });
      m.instanceMatrix.needsUpdate=true;
    }
  }
  return {tick,burst};
}

export function lens(scene:THREE.Scene){
  const mesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader: `
      #include <logdepthbuf_pars_vertex>
      varying vec2 p;void main(){p=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `
      #include <logdepthbuf_pars_fragment>
      varying vec2 p;
      void main(){
        #include <logdepthbuf_fragment>
        float d=length(p);float a=exp(-d*5.)+exp(-d*d*95.)+0.5*exp(-38.*min(abs(p.x),abs(p.y)))*max(0.,1.-d);gl_FragColor=vec4(1.,.93,.64,a);}`
  }));
  scene.add(mesh);
  mesh.visible=false;
  return mesh;
}
