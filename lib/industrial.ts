import * as THREE from "three";

export const YARD_DISTANCE = 125;
export const MAX_ROOF = 6;
export type Block = { x:number; z:number; w:number; d:number; bottom?:number; top:number };
type Box = (x:number, y:number, z:number, w:number, h:number, d:number, color:number, solid?:boolean) => THREE.Mesh;

// Coordinates are relative to each spawn. The two yards rotate 180° around the gap.
export const houses = [
  [-11, -26, 12, 4, 12], [13, -31, 14, 5, 14],
  [-39, -54, 16, 6, 14], [43, -49, 16, 4, 12],
  [-33, 26, 14, 5, 12], [37, 30, 16, 6, 14],
];

export function floorAt(blocks: Block[], x: number, z: number, feet=Infinity) {
  let top = 0;
  for (const b of blocks) {
    // Ignore overhead slabs and rooftop props when walking inside.
    if ((b.bottom??0)>feet+1.83) continue;
    if (Math.abs(x-b.x) < b.w/2+0.30 && Math.abs(z-b.z) < b.d/2+0.30) top = Math.max(top,b.top);
  }
  return top;
}

export function buildYard(scene: THREE.Scene, sign: number, box: Box) {
  // Keep individual hitboxes for raycasting, render their surfaces in the trim batch.
  const solid = (x:number, y:number, z:number, w:number, h:number, d:number, color:number) => {
    const hitbox=box(sign*x,y,sign*(YARD_DISTANCE+z),w,h,d,color,true);
    hitbox.visible=false;
    trim(x,y,z,w,h,d,color);
  };
  // Batch trim, paint and recessed windows. Only structural pieces need ray tests.
  const details: number[][] = [];
  const panes: number[][] = [];
  const trim = (x:number,y:number,z:number,w:number,h:number,d:number,color:number) =>
    details.push([sign*x,y,sign*(YARD_DISTANCE+z),w,h,d,color]);
  const iron = 0x303d43, gold = 0xffbe47, chalk = 0xe9dfc0;
  // Reinforced quay faces across the gap, visible from the rooftops.
  trim(0,-17.6,-87.51,250,34.8,0.06,0x56646b);
  trim(0,-0.45,-87.58,250,0.42,0.16,gold);
  for(let col=-10;col<=10;col++) {
    trim(col*12,-18,-87.75,1.6,34,0.6,0x394751);
    trim(col*12,-1.15,-87.82,2.3,0.68,0.8,iron);
  }
  const crate = (x:number,z:number,w:number,h:number,y=0) => {
    const d = 1.12;
    solid(x,y+h/2,z,w,h,d,0x54655b);
    for (const side of [-1,1]) {
      trim(x,y+h-0.1,z+side*d/2,w,0.10,0.035,0x819080);
      trim(x,y+0.11,z+side*d/2,w,0.12,0.035,iron);
      trim(x+side*(w/2-0.15),y+h/2,z,0.13,h+0.012,d+0.05,iron);
      trim(x,y+h*0.64,z+side*(d/2+0.01),0.36,0.14,0.04,gold);
    }
    trim(x,y+0.008,z,w+0.32,0.013,d+0.29,0x484f4c);
  };
  // A clear sight line down the middle, with low and crouch-height cover beside it.
  for (const [x,z,w,h] of [
    [-3.2,-7,2.3,1.26],[4,-10,2.6,0.92],[-3.7,-39,2.6,1.3],[5.1,-47,2,1.1],
    [-16,-51,2.5,1.22],[21,-53,2.3,1.32],[-25,-14,2.7,1.24],[27,-18,2.1,0.9],
    [-12,12,2.5,1.2],[12,16,2,1.3],[-48,6,2.6,1.27],[51,4,2.2,1.14],
    [-62,-35,2.2,1.28],[65,-36,2.5,1.25],[-7,-66,2.3,1.28],[9,-68,2.6,1.08],
  ]) crate(x,z,w,h);
  trim(0,0.003,-12,9,0.005,148,0x626c6c);
  for (const side of [-1,1]) {
    trim(side*4.23,0.009,-12,0.11,0.006,148,0xe5c477);
    for (let i=0;i<19;i++) trim(side*0.11,0.009,58-i*8,0.07,0.006,3.6,0xbcc1af);
  }

  houses.forEach(([x,z,w,h,d],i)=>{
    const inner = -Math.sign(x);
    const stairX = x+inner*(w/2-2.1);
    const wall = [0xc37c56,0x97b0ae,0xc5b599,0x96a7b0,0x99aca4,0xb97957][i];
    const band = [0x963e29,0x286477,0x99733e,0x435c74,0x346961,0x934625][i];
    const door=x-inner*1.5;
    const glass=0x83cde0, concrete=0x717572;
    // The roof is a separate slab. Lintels and upper walls leave headroom below.
    solid(x,h-.11,z,w+.16,.22,d+.16,iron);
    trim(x,.014,z,w+.6,.024,d+.6,0x686c68);
    for(let n=-1;n<=1;n++){
      trim(x,.03,z+n*3,w,.006,.024,0x414b4c);
      trim(x,h-.32,z+n*3,w-.28,.17,.13,iron);
      trim(x,h-.43,z+n*3,2.7,.08,.29,0xe6dec2);
    }
    for(const s of [-1,1]){
      trim(door+s*1.42,.03,z,.088,.006,d+.55,gold);
      // Outside and inside faces share a single opening. Glass passes shots.
      for(const front of [true,false]){
        const face=front?z+s*d/2:x+s*w/2;
        const center=front?x:z, span=front?w:d;
        const panel=(u:number,y:number,len:number,height:number,depth:number,color:number,
          offset=0,physical=false)=>{
          const put=physical?solid:trim;
          const v=face+s*offset;
          if(front)put(u,y,v,len,height,depth,color);
          else put(v,y,u,depth,height,len,color);
        };
        const left=center-span/2,right=center+span/2;
        panel(center,(h+2.6)/2,span,h-2.6,.22,wall,0,true);
        panel(center,2.71,span,.18,.27,band);
        for(let u=left+.16;u<right;u+=.31)panel(u,(h+2.6)/2,.043,h-3,.04,wall,.125);
        const bay=(a:number,b:number)=>{
          const mid=(a+b)/2,len=b-a;
          panel(mid,.51,len,1.02,.23,concrete,0,true);
          panel(mid,.46,len,.55,.25,band);
          panel(mid,1.02,len,.1,.43,0x9ca6a1);
          const count=Math.ceil(len/1.35);
          for(let k=0;k<count;k++){
            const u=a+(k+.5)*len/count,width=len/count-.065;
            for(const [y,height] of [[1.6,1.05],[2.365,.34]]){
              panes.push([sign*(front?u:face),y,sign*(YARD_DISTANCE+(front?face:u)),
                front?width:.018,height,front?.018:width,glass]);
            }
          }
          for(let k=0;k<=count;k++)panel(a+k*len/count,1.81,.069,1.59,.14,iron);
          panel(mid,2.16,len,.065,.14,iron);
          panel(mid,2.57,len,.08,.17,iron);
        };
        const pier=(a:number,b:number)=>{
          panel((a+b)/2,1.3,b-a,2.6,.24,wall,0,true);
          panel((a+b)/2,(h-.22)/2,.18,h-.22,.35,iron);
        };
        // Solid wall returns leave room to hide beside a window.
        const windowBay=(a:number,b:number)=>{
          if(b-a<3.6){pier(a,b);return}
          const margin=Math.max(.94,(b-a-2.55)/2);
          pier(a,a+margin);bay(a+margin,b-margin);pier(b-margin,b);
        };
        if(front){
          windowBay(left,door-1.95);windowBay(door+1.95,right);
          for(const edge of [-1,1]){
            const jamb=door+edge*1.75;
            pier(jamb-.20,jamb+.20);
            for(let k=0;k<5;k++)panel(jamb,.18+k*.44,.21,.2,.41,gold);
          }
          panel(door,2.89,3.85,.44,.57,iron);
          for(let k=0;k<4;k++)panel(door,2.73+k*.096,3.6,.046,.06,0x889697,.30);
          panel(door,2.67,1.35,.065,.38,0xffdf9a,.28);
        }else{
          windowBay(left,center-.25);windowBay(center+.25,right);
          pier(center-.25,center+.25);
        }
      }
      // Workshop storage and steel workbenches, clear of the through aisle.
      const bench=x+s*(w/2-1.15);
      solid(bench,.45,z,1.2,.9,3.2,band);
      trim(bench,.94,z,1.32,.08,3.34,0x353f44);
      for(let k=-1;k<=1;k++){
        trim(bench-s*.61,.48,z+k,.04,.66,.94,0x556268);
        trim(bench-s*.65,.67,z+k,.06,.055,.38,chalk);
      }
    }
    crate(x+inner*(w/2-2.1),z-d/2+1.7,2,1.16);
    // Open steel flight with folded risers, diagonal stringers and twin rails.
    const steps=h*5, rear=z+d/2;
    for(let step=0;step<steps;step++) {
      const top=h-step*.2,tread=rear+.28*(step+.5);
      solid(stairX,top-.035,tread,2.38,.07,.28,0x55656b);
      trim(stairX,top-.11,tread+.115,2.36,.18,.045,iron);
      trim(stairX,top+.006,tread+.106,2.38,.012,.055,step%5===0?gold:0xa4aca7);
      for(const edge of [-1,1]){
        const railX=stairX+edge*1.16;
        if(step%4===0 || step===steps-1)
          trim(railX,top+.45,tread,.073,1.12,.073,gold);
        if(step%6===0)trim(railX,top/2,tread,.12,top,.12,iron);
      }
    }
    for(const edge of [-1,1]){
      for(const rise of [-.17,.5,1]){
        const size=rise<0?.18:.065;
        details.push([sign*(stairX+edge*1.16),h/2+.1+rise,sign*(YARD_DISTANCE+rear+.7*h),
          size,size,h*Math.hypot(1,1.4),rise<0?iron:gold,sign*Math.atan(1/1.4)]);
      }
    }
    // Keep the stair landing and the middle of each roof open.
    crate(x-inner*(w/2-2.2),z-d/2+1.55,2.7,1.25,h);
    crate(x+inner*1.3,z-d/2+1.6,1.75,0.92,h);
    trim(x,h+0.005,z,w-0.03,0.009,d-0.03,0x798586);
    for (const edge of [-1,1]) trim(x+edge*(w/2-0.21),h+0.014,z,0.13,0.009,d-0.3,gold);
  });

  // A distant factory skyline outside the playable boundary on both sides.
  for(let i=0;i<9;i++){
    const x=(i-4)*27, h=5+(i*13)%9;
    trim(x,h/2,83,24,h,8,0x546168);
    trim(x,h-0.32,83,24.3,0.56,8.4,iron);
    for(let p=-3;p<=3;p++) trim(x+p*3,h-2.5,78.97,2.1,1.5,0.1,0x829899);
    if(i%3===1) {
      trim(x+6,h+8,83,2.8,16,2.8,0x944737);
      for(const stripe of [9,13]) trim(x+6,h+stripe,83,2.86,1.9,2.86,chalk);
      trim(x+6,h+16,83,3.3,0.8,3.3,iron);
    }
  }
  function draw(items:number[][],material:THREE.Material) {
    const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(),material,items.length);
    const scale=new THREE.Vector3(), matrix = new THREE.Matrix4(), tint = new THREE.Color();
    items.forEach(([x,y,z,w,h,d,color,angle=0],index)=>{
      batch.setMatrixAt(index,matrix.makeRotationX(angle).scale(scale.set(w,h,d)).setPosition(x,y,z));
      batch.setColorAt(index,tint.setHex(color));
    });
    scene.add(batch);
    return batch;
  }
  draw(details,new THREE.MeshLambertMaterial());
  const windows=draw(panes,new THREE.MeshLambertMaterial({transparent:true,opacity:.32,depthWrite:false}));
  const original=windows.instanceMatrix.array.slice();
  const broken=new Set<number>();
  const hidden=new THREE.Matrix4().makeTranslation(0,-5000,0);
  return {
    windows,
    shatter(index:number){
      if(!Number.isInteger(index)||index<0||index>=panes.length||broken.has(index))return false;
      broken.add(index);
      windows.setMatrixAt(index,hidden);
      windows.instanceMatrix.needsUpdate=true;
      return true;
    },
    reset(){
      broken.clear();
      windows.instanceMatrix.array.set(original);
      windows.instanceMatrix.needsUpdate=true;
    }
  };
}
