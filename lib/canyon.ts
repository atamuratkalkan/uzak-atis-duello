import * as THREE from "three";

// Both banks use the same local coordinates. Negative z points towards the gap.
export const outcrops = [
  // x, z, width radius, depth radius, height above the surrounding sand
  [-7,-16,3.9,3.3,2.8], [9,-21,4.7,3.6,3.8],
  [-17,-35,6.2,5.4,5.2], [22,-44,7.8,5.1,6.8],
  [-9,-60,4.8,3.8,2.1], [8,-68,3.9,3.5,2.9],
  [-41,-57,10,7,7.8], [52,-61,8.6,6.5,6.1],
  [-36,-14,6,5,3.4], [44,-35,7,5,5],
  [-76,-42,8,6,6.7], [81,-32,9,6,7.5],
  [-63,7,5.4,4,3.6], [65,16,6,5,4],
  [-24,20,6.6,5,5.6], [19,28,9,7,6.2],
  [-48,43,10,7.5,8.4], [54,48,8,6,6.9],
  [-6,54,7,4,4.6], [87,41,6,6,5], [-88,34,6.4,5,4.2],
  [-4.4,-8,1.45,1.13,0.68], [4.2,-11,1.6,1.38,1.2],
  [5,-35,1.94,1.63,1.38], [-5.3,-43,2,1.4,1.1],
  [-27,-51,2,1.6,1.3], [34,-56,2.7,2.1,1.85],
  [-13,8,2.2,1.8,1.25], [12,11,2.5,2,1.52],
];

const { sin, cos, exp, abs, max, min, PI } = Math;
const noise = (n:number) => {
  const v = sin(n*78.233+12.9898)*43758.5453;
  return v-Math.floor(v);
};
const hill = (x:number,z:number) => exp(-x*x-z*z);

function sand(x:number,z:number) {
  const flanks = 1-exp(-x*x/320);
  const ripple = 0.23*sin(x*0.43+z*0.25)*sin(z*0.45)+0.09*sin(x*0.92-z*0.86);
  return 0.38*sin(z/8+x/9)+0.25*sin(x/4+z/6)+ripple
    + flanks*(1.6*sin(x/12+z/19)+1.3*sin(z/9-x/21)+1.2*cos(x/6+z/17))
    + 5*hill((x+39)/18,(z+40)/24)+4.3*hill((x-48)/26,(z+24)/23)
    - 3*hill((x-28)/14,(z-7)/18)-2.6*hill((x+58)/23,(z-19)/21)
    + min(0,z)*0.018 - max(0,-z-76)**2*0.095;
}

type Point = [number,number,number];
class Faces {
  positions:number[] = [];
  colors:number[] = [];
  tint = new THREE.Color();
  tri(a:Point,b:Point,c:Point,color:number,brightness=1) {
    this.positions.push(...a,...b,...c);
    const {r,g,b:blue}=this.tint.setHex(color).multiplyScalar(brightness);
    this.colors.push(r,g,blue,r,g,blue,r,g,blue);
  }
  sandFace(a:Point,b:Point,c:Point,ca:THREE.Color,cb:THREE.Color,cc:THREE.Color) {
    this.positions.push(...a,...b,...c);
    this.colors.push(ca.r,ca.g,ca.b,cb.r,cb.g,cb.b,cc.r,cc.g,cc.b);
  }
  mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position",new THREE.Float32BufferAttribute(this.positions,3));
    geometry.setAttribute("color",new THREE.Float32BufferAttribute(this.colors,3));
    geometry.computeVertexNormals();
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(geometry,new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}));
    mesh.userData.surface = "ground";
    return mesh;
  }
}

// Uneven strata taper towards a weathered crown. On the home side the
// lower layers extend into a sloping approach, continuous with the sand.
function sandstone(f:Faces,x:number,z:number,rx:number,rz:number,h:number,seed:number,base?:number) {
  const climb = base === undefined, y = base ?? sand(x,z);
  const n = h < 2 ? 9 : 14;
  const strata = climb ? [0,0.2,0.42,0.48,0.71,0.89,1] : [0,0.22,0.38,0.44,0.62,0.82,0.87,0.96,1];
  const shades = climb
    ? [0x8e4b36,0xab583a,0xd18a52,0xa95133,0xbf6941,0xe59b60]
    : [0x793c35,0x994633,0xbc6948,0x9b4936,0xb8583c,0xdc8854,0xa95237,0xf6b476];
  const feet:number[]=[];
  const ring = (t:number):Point[] => Array.from({length:n},(_,i)=>{
    const a = i*PI*2/n + 0.16*(noise(seed+i)-0.5);
    const r = (0.89+noise(seed*7+i)*0.22)*(1-(climb?0.48:0.32)*t)
      * (1+(noise(seed+i+13*t)-0.5)*0.065);
    const u=x+rx*r*cos(a)+t*rx*0.07*sin(seed);
    const v=z+rz*r*sin(a)+(climb ? 1.9*h*max(0,sin(a))**2*(1-t) : 0);
    if(t===0) feet[i]=climb ? min(sand(u,v)-0.36,y-0.05) : y;
    const foot=feet[i];
    const top=y+h*(0.93+0.08*noise(seed*3+i)+0.035*cos(a));
    return [u,foot*(1-t)+top*t,v];
  });
  let prev=ring(0);
  for(let k=1;k<strata.length;k++){
    const next=ring(strata[k]);
    for(let i=0;i<n;i++){
      const j=(i+1)%n, shade=(0.82+0.25*noise(i+seed))*(0.82+noise(seed*3)*0.30);
      f.tri(prev[i],next[i],next[j],shades[k-1],shade);
      f.tri(prev[i],next[j],prev[j],shades[k-1],shade*0.97);
    }
    prev=next;
  }
  for(let i=0;i<n;i++) f.tri([x,y+h,z],prev[(i+1)%n],prev[i],0xe4a064,0.88+noise(i+seed)*0.16);
}

function canyonSky(scene:THREE.Scene) {
  // Camera-centred sky, warm haze by the rim and a cooler blue overhead.
  const sky=new THREE.Mesh(new THREE.SphereGeometry(1300,32,16),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 viewDir;
      void main(){
        viewDir=position;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.0);
      }`,
    fragmentShader:`
      varying vec3 viewDir;
      void main(){
        vec3 d=normalize(viewDir);
        vec3 sky=mix(vec3(1.0,0.76,0.52),vec3(0.18,0.54,0.74),smoothstep(0.0,0.56,d.y));
        float light=dot(d,normalize(vec3(-0.42,0.32,-1.0)));
        sky+=vec3(0.46,0.23,0.04)*pow(max(0.0,light),24.0);
        sky=mix(sky,vec3(1.0,0.96,0.76),smoothstep(0.9986,0.9988,light));
        gl_FragColor=vec4(sky,1.0);
        #include <colorspace_fragment>
      }`
  }));
  sky.frustumCulled=false;
  sky.renderOrder=-1;
  scene.add(sky);
}

export function buildCanyon(scene:THREE.Scene,cover:THREE.Object3D[],distance:number,night=false) {
  if(!night)canyonSky(scene);
  const walkable:THREE.Mesh[]=[];
  const place=(faces:Faces,sign:number,walk=false,solid=true)=>{
    const mesh=faces.mesh();
    mesh.position.z=sign*distance;
    mesh.rotation.y=sign===1?0:PI;
    scene.add(mesh);
    mesh.updateMatrixWorld(true);
    if(solid) cover.push(mesh);
    if(walk) walkable.push(mesh);
  };
  const ground:Point[][]=[];
  for(let i=0;i<=128;i++){
    const x=2*i-128;
    ground.push(Array.from({length:97},(_,j)=>{
      const z=2*j-96;
      return [x,sand(x,z),z] as Point;
    }));
  }
  // Blend the sandy wash and contact shadows at shared vertices, without
  // drawing a square grid across the surface.
  const tones=ground.map((row,i)=>row.map(([x,,z],j)=>{
    const path=abs(x-2.7*sin(z*0.14)-1.3*sin(z*0.43));
    const wash=exp(-path*path/(11+4*sin(z*0.23)));
    let light=0.94+0.045*sin(x*0.27+z*0.13)+0.06*noise(i+j*137);
    for(const [cx,cz,rx,rz,h] of outcrops){
      const offset=night?Math.min(3*h,Math.max(0,cx-x)):0;
      const dx=(x-cx+offset-h*.24)/(rx+1),dz=(z-cz-h*.35)/(rz+1);
      light*=1-0.55*max(0,1-(dx*dx+dz*dz)*0.45);
    }
    return new THREE.Color(0xcd905c).lerp(new THREE.Color(0xe8b67e),wash).multiplyScalar(light);
  }));
  for(const sign of [1,-1]){
    // Small tiles keep bullet and foot ray tests local to the relevant triangles.
    for(let i=0;i<128;i+=16) for(let j=0;j<96;j+=16){
      const tile=new Faces();
      for(let a=i;a<i+16;a++) for(let b=j;b<j+16;b++){
        const p=ground[a][b], q=ground[a][b+1], r=ground[a+1][b], s=ground[a+1][b+1];
        const cp=tones[a][b],cq=tones[a][b+1],cr=tones[a+1][b],cs=tones[a+1][b+1];
        tile.sandFace(p,q,r,cp,cq,cr);
        tile.sandFace(r,q,s,cr,cq,cs);
      }
      place(tile,sign,true);
    }
    // Sample the same two triangles as the sand tile for small surface details.
    const sandAt=(x:number,z:number)=>{
      const a=(x+128)/2,b=(z+96)/2,i=Math.floor(a),j=Math.floor(b);
      const u=a-i,v=b-j,p=ground[i][j][1],q=ground[i+1][j+1][1];
      return u+v<=1 ? p*(1-u-v)+ground[i+1][j][1]*u+ground[i][j+1][1]*v :
        q*(u+v-1)+ground[i+1][j][1]*(1-v)+ground[i][j+1][1]*(1-u);
    };
    const scatter=new Faces();
    for(let i=0;i<1250;i++) {
      const x=216*noise(i*5+7)-108,z=154*noise(i*5+8)-77,y=sandAt(x,z);
      const size=0.05+noise(i*5+9)*0.17;
      if(i%5===0) {
        for(let j=0;j<8;j++) {
          const a=j*2.4, h=(0.13+noise(i+j)*0.36);
          scatter.tri([x-0.06,y-0.04,z],[x+0.06,y-0.04,z+0.06],
            [x+cos(a)*0.33,y+h,z+sin(a)*0.33],j%2?0x827638:0x9e883e);
        }
      } else {
        const p:Point=[x-size,y-0.035,z],q:Point=[x+size,y-0.035,z-size],r:Point=[x+size,y-0.035,z+size];
        const peak:Point=[x,y+size*0.52,z];
        scatter.tri(p,peak,q,0x99613d);
        scatter.tri(q,peak,r,0xb57243);
        scatter.tri(r,peak,p,0xc28453);
      }
    }
    place(scatter,sign,false,false);
    outcrops.forEach(([x,z,rx,rz,h],index)=>{
      const f=new Faces();
      sandstone(f,x,z,rx,rz,h,7+index*19);
      place(f,sign,true);
      cover[cover.length-1].userData.effect="rock";
    });
    const rim=new Faces();
    for(let i=0;i<128;i++){
      const a=ground[i][0],b=ground[i+1][0];
      const p:Point=[a[0],-36,-100],q:Point=[b[0],-36,-100];
      rim.tri(a,b,p,0x984e35,0.8+noise(i)*0.18);
      rim.tri(b,q,p,0x994d35,0.8+noise(i)*0.18);
    }
    place(rim,sign);
    // The skyline sits outside the movement bounds, behind and beside each bank.
    const cliffs=new Faces();
    for(let i=-7;i<=7;i++){
      const height=42+noise(i*45)*69;
      sandstone(cliffs,i*57,174+noise(i)*45,52+noise(i+12)*23,53,height,i+18,-36);
    }
    for(const side of [-1,1]) for(let i=0;i<6;i++){
      sandstone(cliffs,side*(169+noise(i)*31),78-i*55,47,49,64+noise(side*i+8)*77,i+side*49,-36);
    }
    for(const [x,z,w,h] of [[-100,122,23,112],[63,126,26,99],[85,132,15,79],[-73,119,12,82]]){
      sandstone(cliffs,x,z,w,w,h,x,-36);
    }
    place(cliffs,sign,false,false);
  }
  const down=new THREE.Raycaster(new THREE.Vector3(),new THREE.Vector3(0,-1,0),0,80);
  const hits:THREE.Intersection[]=[];
  return (x:number,z:number)=>{
    down.ray.origin.set(x,32,z);
    hits.length=0;
    down.intersectObjects(walkable,false,hits);
    return hits[0]?.point.y ?? 0;
  };
}
