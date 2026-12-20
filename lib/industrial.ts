import * as THREE from "three";

export const YARD_DISTANCE = 180;
export const MAX_ROOF = 6;
export type Block = { x:number; z:number; w:number; d:number; top:number };
type Box = (x:number, y:number, z:number, w:number, h:number, d:number, color:number, solid?:boolean) => THREE.Mesh;

// Coordinates are relative to each spawn. The two yards rotate 180° around the gap.
export const houses = [
  [-11, -26, 12, 4, 12], [13, -31, 14, 5, 14],
  [-39, -54, 16, 6, 14], [43, -49, 16, 4, 12],
  [-33, 26, 14, 5, 12], [37, 30, 16, 6, 14],
];

export function floorAt(blocks: Block[], x: number, z: number) {
  let top = 0;
  for (const b of blocks) {
    if (Math.abs(x-b.x) < b.w/2+0.30 && Math.abs(z-b.z) < b.d/2+0.30) top = Math.max(top,b.top);
  }
  return top;
}

export function buildYard(scene: THREE.Scene, sign: number, box: Box) {
  const solid = (x:number, y:number, z:number, w:number, h:number, d:number, color:number) =>
    box(sign*x,y,sign*(YARD_DISTANCE+z),w,h,d,color,true);
  // Batch trim, paint and recessed windows. Only structural pieces need ray tests.
  const details: number[][] = [];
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
    solid(x,h/2,z,w,h,d,wall);
    trim(x,h-0.16,z,w+0.18,0.30,d+0.18,iron);
    trim(x,h-0.46,z,w+0.1,0.24,d+0.1,band);
    trim(x,0.38,z,w+0.08,0.76,d+0.08,band);
    trim(x,0.014,z,w+1.2,0.018,d+1.2,0x535b58);
    // Painted door, window frames, mullions and a wide rolling shutter.
    for (const side of [-1,1]) {
      const face = z+side*d/2;
      const door = x-inner*1.5;
      trim(door,1.4,face,3.5,2.8,0.13,iron);
      for (let r=0;r<8;r++) trim(door,0.19+r*0.32,face+side*0.07,3.12,0.29,0.04,0x728286);
      trim(door,2.94,face,3.8,0.13,0.42,band);
      trim(door,2.82,face+side*0.12,1,0.07,0.08,0xffdc88);
      for (let row=0;row<(h>=5 ? 2 : 1);row++) {
        const y = 1.81+row*1.65;
        for (let k=-1;k<=1;k++) {
          const pane = z+k*(d/3.6);
          trim(x+side*w/2,y,pane,0.09,1.46,2.6,iron);
          trim(x+side*(w/2+0.05),y,pane,0.035,1.2,2.38,0x426272);
          trim(x+side*(w/2+0.08),y,pane,0.04,1.24,0.09,chalk);
          trim(x+side*(w/2+0.09),y-0.75,pane,0.25,0.09,2.8,chalk);
        }
      }
      if(side<0) {
        trim(stairX,1.73,face,2.5,1.55,0.11,iron);
        trim(stairX,1.73,face-0.07,2.22,1.28,0.05,0x476877);
        trim(stairX,1.73,face-0.11,0.1,1.34,0.04,chalk);
      }
    }
    const steps=h*5;
    for(let step=0;step<steps;step++) {
      const top=h-step*0.2;
      const tread=z+d/2+0.4*(step+0.5);
      solid(stairX,top/2,tread,3.2,top,0.4,0x48565b);
      trim(stairX,top+0.006,tread+0.14,3.2,0.012,0.095,step%4===0?gold:0x9fa9a7);
      for(const edge of [-1,1]) trim(stairX+edge*1.49,top-0.09,tread+0.01,0.16,0.205,0.41,gold);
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
  const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(),new THREE.MeshLambertMaterial(),details.length);
  const matrix = new THREE.Matrix4(), tint = new THREE.Color();
  details.forEach(([x,y,z,w,h,d,color],index)=>{
    batch.setMatrixAt(index,matrix.makeScale(w,h,d).setPosition(x,y,z));
    batch.setColorAt(index,tint.setHex(color));
  });
  scene.add(batch);
}
