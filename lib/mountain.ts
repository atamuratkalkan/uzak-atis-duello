import * as THREE from "three";

const { abs, sin, cos, exp, max, min, floor, PI } = Math;
const clamp = (t: number) => min(1, max(0, t));
const noise = (seed: number) => {
  const n = sin(seed * 127.1 + 311.7) * 43758.5453;
  return n - floor(n);
};

// Local coordinates on either slope. Travel towards the opponent decreases z.
// The hollows join the flanks, leaving a shallow sightline across the saddle.
const drifts = [
  // centre x, z, half-width, half-depth, rise, lean
  [-18, -16, 10, 13, 6.8, 0.2], [20, -20, 11, 14, 8, -0.18],
  [-9, 6, 6, 8, -2.4, -0.3], [11, 5, 7, 9, -2.8, 0.2],
  [-8, -37, 5.4, 10, 2.6, -0.18], [11, -49, 6, 12, 3.4, 0.15],
  [1, -26, 8, 7, -1.7, 0.18], [-2, -59, 8, 6, -2.3, 0.3],
  [-35, -54, 21, 18, 14, 0.24], [46, -48, 20, 23, 16, -0.24],
  [-45, -16, 15, 17, -6.2, -0.32], [46, -5, 14, 19, -6.5, 0.3],
  [-72, -28, 24, 26, 19, -0.34], [82, -13, 26, 29, 21, 0.32],
  [-92, -62, 13, 15, -4.7, 0], [82, -61, 15, 12, -5.4, 0.14],
  [-34, 28, 21, 19, 13, -0.25], [31, 26, 18, 21, 12, 0.23],
  [0, 20, 13, 11, -4, 0.3], [-4, 60, 32, 24, 17, 0.29],
  [-62, 32, 14, 17, -6.4, 0.3], [58, 42, 19, 15, -6.8, 0.15],
  [92, 58, 25, 30, 18, -0.22], [-93, 58, 26, 28, 21, 0.3],
];

function elevation(x: number, z: number) {
  let h = 0;
  for (const [cx, cz, rx, rz, height, tilt] of drifts) {
    const u = (x - cx + tilt * (z - cz)) / rx, v = (z - cz) / rz;
    h += height * exp(-u*u - v*v);
  }
  const flank = 1 - exp(-x*x / 200);
  const ripple = 0.14 * sin(0.47*z + 0.18*x) + 0.07 * cos(0.91*z - 0.16*x);
  h += ripple + flank * (1.2*sin(x/7 + z/10) + 0.82*cos(x/11 - z/5) + 0.48*sin(x/4 - z/3));
  h += 0.52*exp(-x*x/105-z*z/80) - 1.65*clamp(-z/26);
  // Taper down to the glacial valley outside the walkable boundary.
  h += max(0, z - 77) * 0.76 + max(0, abs(x) - 104) * 0.55;
  const lip = 81 + 2.5*sin(x/8) + 1.4*sin(x/3) + 0.55*cos(x*1.7);
  const drop = max(0, -z - lip);
  return h - drop**2 * (0.13 + 0.025*sin(x/2.2) + 0.018*cos(x*1.8));
}

type Point = [number, number, number];
class SnowMesh {
  positions: number[] = [];
  colors: number[] = [];
  color = new THREE.Color();
  // Bake diffuse light and exposed rock into the faces. Both sides receive
  // identical lighting even when their geometry is rotated a half-turn.
  triangle(a: Point, b: Point, c: Point, distant = false) {
    const ux=b[0]-a[0], uy=b[1]-a[1], uz=b[2]-a[2];
    const vx=c[0]-a[0], vy=c[1]-a[1], vz=c[2]-a[2];
    const nx=uy*vz-uz*vy, ny=uz*vx-ux*vz, nz=ux*vy-uy*vx;
    const normal = Math.hypot(nx, ny, nz) || 1;
    const slope = abs(ny)/normal;
    const light = (0.83*nx + 0.32*nz)*Math.sign(ny)/normal;
    const y = (a[1]+b[1]+c[1])/3;
    const grain = noise(a[0]*41 + b[2] + c[0]*7);
    const rock = slope < (distant ? 0.65 : 0.72) + 0.075*grain;
    const shade = clamp(0.57 + light * 1.18 + (rock ? 0.26 : 0.12)*(grain-0.5) + min(0,y)*0.016);
    this.color.setHex(rock ? 0x374965 : 0x91afd1)
      .lerp(rock ? rockLight : snowLight, shade)
      .multiplyScalar(0.85 + slope*0.15);
    this.face(a,b,c,this.color);
  }
  face(a: Point,b: Point,c: Point,tint: THREE.Color) {
    this.positions.push(...a,...b,...c);
    const { r, g, b: blue } = tint;
    this.colors.push(r,g,blue,r,g,blue,r,g,blue);
  }
  mesh() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    geometry.computeBoundingBox();
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide}));
    mesh.userData.surface = "ground";
    return mesh;
  }
}
const rockLight = new THREE.Color(0x92a6bd);
const snowLight = new THREE.Color(0xfffdf5);

function sky(scene: THREE.Scene) {
  const dome = new THREE.Mesh(new THREE.SphereGeometry(1400,32,24), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: `varying vec3 ray;
      void main() {
        ray=position;
        gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
      }`,
    fragmentShader: `varying vec3 ray;
      void main() {
        vec3 d=normalize(ray);
        vec3 sky=mix(vec3(0.91,0.94,0.98),vec3(0.095,0.30,0.57),smoothstep(0.015,0.64,d.y));
        float band=d.y+0.016*sin(13.*d.x+2.*d.z)+0.012*sin(26.*d.z);
        sky=mix(sky,vec3(1.),0.28*exp(-1600.*pow(abs(band-0.29),2.)));
        sky+=vec3(0.36,0.31,0.22)*pow(max(0.,dot(d,normalize(vec3(1.,0.39,0.)))),9.);
        gl_FragColor=vec4(sky,1.);
        #include <colorspace_fragment>
      }`
  }));
  dome.frustumCulled=false;
  dome.renderOrder=-1;
  scene.add(dome);
}

// Continuous ridge lines outside the playable area, with two layers of peaks.
function skyline(scene: THREE.Scene, distance: number) {
  const ridges = new SnowMesh();
  const count = 256;
  let prev: Point[] = [];
  for (let j=0;j<=38;j++) {
    const row: Point[] = [];
    for (let i=0;i<count;i++) {
      const a=2*PI*i/count, dx=sin(a), dz=cos(a);
      const base=min(126/abs(dx),(distance+92)/abs(dz));
      const t=j/38, r=base+t*(1120-base);
      const seed=i%(count/2), k=seed+j*137;
      const angle=a+0.034*sin(j*0.35)+0.012*noise(k);
      const ridge = 0.43 + 0.29*abs(sin(5*angle+0.25)) + 0.22*cos(14*angle+0.7) + 0.11*sin(32*angle+1.6);
      const peak = 1-abs(t-0.32-0.05*sin(8*a))*3.65;
      const far = 1-abs(t-0.79-0.06*cos(10*a))*3.2;
      const height = max(peak*ridge*274,far*(1.38-ridge*0.68)*352,0);
      const y = j===0 ? -74 : -28 + height + (noise(k)-0.5)*37;
      row.push([dx*r,y,dz*r]);
    }
    if (j) for (let i=0;i<count;i++) {
      const next=(i+1)%count;
      ridges.triangle(prev[i],prev[next],row[i],true);
      ridges.triangle(row[i],prev[next],row[next],true);
    }
    prev=row;
  }
  scene.add(ridges.mesh());
}

export function buildMountain(scene: THREE.Scene, cover: THREE.Object3D[], distance: number) {
  sky(scene);
  skyline(scene,distance);
  const grid: Point[][] = Array.from({length:145},(_,i) => Array.from({length:109},(_,j) => {
    const x=i*2-144, z=j*2-108;
    return [x,elevation(x,z),z];
  }));
  const place = (faces: SnowMesh, solid: boolean) => {
    const mesh = faces.mesh();
    for (const sign of [1,-1]) {
      const side = sign===1 ? mesh : mesh.clone();
      side.position.z = sign*distance;
      side.rotation.y = sign===1 ? 0 : PI;
      scene.add(side);
      side.updateMatrixWorld(true);
      if (solid) cover.push(side);
    }
  };
  // Small independent sections keep bullet queries local.
  for(let i=0;i<144;i+=18) for(let j=0;j<108;j+=18) {
    const patch=new SnowMesh();
    for(let x=i;x<i+18;x++) for(let z=j;z<j+18;z++) {
      const a=grid[x][z], b=grid[x][z+1], c=grid[x+1][z], d=grid[x+1][z+1];
      patch.triangle(a,b,c);
      patch.triangle(c,b,d);
    }
    place(patch,true);
  }

  // Read the exact surface triangles under the boots, including slopes.
  const groundAt = (x: number,z: number) => {
    const u = (Math.sign(z)*x+144)/2, v = (abs(z)-distance+108)/2;
    const i=floor(u), j=floor(v), a=u-i, b=v-j;
    return a+b<=1
      ? grid[i][j][1]*(1-a-b)+grid[i+1][j][1]*a+grid[i][j+1][1]*b
      : grid[i+1][j+1][1]*(a+b-1)+grid[i+1][j][1]*(1-b)+grid[i][j+1][1]*(1-a);
  };
  // Sparse frosted firs border the slopes beyond the walking and firing area.
  const trees = new SnowMesh();
  const tint = new THREE.Color();
  for (let i=0;i<165;i++) {
    const rear = i < 105;
    const x = rear ? 250*noise(5*i)-125 : (i%2 ? -1 : 1)*(111+noise(i+27)*20);
    const z = rear ? 81+21*noise(3*i+1) : 155*noise(i*71)-76;
    const y = groundAt(x,z+distance)-1;
    const size = 4+noise(i*2+6)**2*10;
    for (let layer=0;layer<4;layer++) {
      const r = size*(0.18-0.03*layer);
      const base = y+size*layer*0.20;
      const apex: Point = [x,base+size*0.44,z];
      const ring = (k:number):Point => {
        const a = k*PI/3+i;
        return [x+r*cos(a),base+0.13*r*cos(3*a),z+r*sin(a)];
      };
      for(let k=0;k<6;k++) {
        const a=ring(k), b=ring(k+1), light=0.76+0.19*cos(i+(k+0.5)*PI/3);
        trees.face(a,b,apex,tint.setHex(0x385465).multiplyScalar(light));
        const snow: Point = [x,apex[1]+size*0.053,z];
        const cap = (p:Point):Point => [p[0]+0.02*(p[0]-x),p[1]+r*0.32,p[2]+0.02*(p[2]-z)];
        trees.face(cap(a),cap(b),snow,tint.setHex(0xe7f4fc).multiplyScalar(light));
      }
    }
  }
  place(trees,false);
  return groundAt;
}

// Local coordinates are mirrored with the terrain. The glade at the centre
// and gaps between stands keep the summit and hunter routes accessible.
type Plant = [x:number, z:number, height:number];
const firs: Plant[] = [
  [-7.45,-10.8,14.6],[7.4,-12.6,16.8],[-14.2,-18,8.6],[14.3,-27,12.8],
  [-22,-22,13.6],[-24,-24,5.2],[24,-10,7.3],[21.7,-13,15.6],
  [-8,-29,5.4],[7.1,-34,7.8],[-24.6,-42,15],[13.2,-49,11.7],
  [-21,-54,8.2],[22,-39,16.4],[24.8,-37,6],[-23.3,-59,13.7],
  [20,-65,10],[-23.8,-68,9.6],[6.5,-60,6.8],
  [-10,7,12],[11,8,9],[-19,10,6],[22,5,14.7],
];
const scrub: Plant[] = [
  [-3.7,-5.7,1.48],[3.45,-4.8,1.53],[4.95,-5.6,0.83],[-5.8,-8.1,0.91],
  [-10.2,-6,1.15],[10.5,-8.3,1.28],[6,-14,1.13],[-6.5,-17,1.42],
  [-3.6,-23,1.35],[4.3,-28,1.55],[3.4,-39,1.05],[-5.3,-45,1.24],
  [-13,-14,1.12],[15,-17,1.37],[-20,-19,1.43],[19,-24,1.2],
  [-24,-16,1.08],[22,-31,1.55],[13,-39,1.22],[-13,-56,1.32],
  [8,-56,1.31],[-3.7,-68,1.52],[5,-69,1.19],[-5,3,1.04],[7,5,1.28],
];

// A bough has a dark underside, uneven skirt and a broken cap of snow.
function whorl(mesh:SnowMesh, x:number, y:number, z:number, radius:number,
  height:number, seed:number, low:boolean) {
  const count = low ? 10 : 18;
  const peak:Point=[x,y+height,z], bottom:Point=[x,y-height*0.09,z];
  const tint=new THREE.Color();
  const rim:Point[]=[], caps:Point[]=[];
  for(let j=0;j<count;j++){
    const a=2*PI*j/count+seed, variation=noise(seed*93+j);
    const reach=radius*(j%2 ? 0.54 : 0.86+variation*0.21);
    const dx=cos(a)*reach,dz=sin(a)*reach;
    const base=y+height*(j%2 ? 0.13 : -0.08+variation*0.13);
    rim.push([x+dx,base,z+dz]);
    const snowLine=0.56+noise(seed+j*17)*0.39;
    caps.push([x+dx*snowLine,base+(y+height-base)*(1-snowLine)+height*0.022,z+dz*snowLine]);
  }
  for(let j=0;j<count;j++){
    const k=(j+1)%count;
    const sun=clamp(0.46+cos((j+0.5)*2*PI/count+seed)*0.3+0.19*(j%2));
    mesh.face(bottom,rim[k],rim[j],tint.setHex(0x1b333d));
    tint.setHex(low?0x294746:0x183743).lerp(needleLight,sun*0.78);
    mesh.face(rim[j],rim[k],caps[k],tint);
    mesh.face(rim[j],caps[k],caps[j],tint);
    mesh.face(caps[j],caps[k],peak,tint.setHex(0x7796b2).lerp(snowLight,sun*sun));
  }
}
const needleLight = new THREE.Color(0x547b70);

export function plantForest(scene:THREE.Scene,cover:THREE.Object3D[],distance:number,
  floorAt:(x:number,z:number)=>number) {
  // Only the bark is solid. Hunters also test the visible needles for sight.
  const foliage:THREE.Object3D[]=[];
  const trunks:{x:number;z:number;radius:number}[]=[];
  const patches=new Map<string,{wood:SnowMesh;leaves:SnowMesh}>();
  const patchAt=(x:number,z:number)=>{
    const key=floor(x/32)+","+floor(z/32);
    let patch=patches.get(key);
    if(!patch){patch={wood:new SnowMesh(),leaves:new SnowMesh()};patches.set(key,patch)}
    return patch;
  };
  const ground=(x:number,z:number)=>floorAt(x,distance+z);
  const shade=new SnowMesh(),tint=new THREE.Color();
  // Contact shadows follow the snow rather than floating over sloped ground.
  const shadow=(x:number,z:number,r:number)=>{
    const center:Point=[x,ground(x,z)+0.03,z];
    const edge=(i:number):Point=>{
      const a=i*PI/6, u=x+r*(cos(a)-0.3),v=z+r*sin(a)*0.76;
      return [u,ground(u,v)+0.026,v];
    };
    for(let j=0;j<12;j++)shade.face(center,edge(j),edge(j+1),tint.setHex(0x8ba8c5));
  };
  const trees=firs.slice(),bushes=scrub.slice();
  // Seeded clusters on the wings give both clients the same cover.
  for(let i=0;i<42;i++){
    const x=(i%2?1:-1)*(40+noise(i+63)*55),z=noise(i+98)*130-65;
    const size=5+noise(i+87)*12;
    if(trees.some(([tx,tz])=>Math.hypot(x-tx,z-tz)<5))continue;
    trees.push([x,z,size]);
    if(i%3)trees.push([x+3.6,z-2.4,3.4+noise(i)*4]);
    bushes.push([x-2.7,z+1.8,0.82+noise(i+19)*0.76]);
  }
  trees.forEach(([x,z,h],i)=>{
    const {wood,leaves}=patchAt(x,z),y=ground(x,z);
    const radius=h>=11 ? 0.78+(h-11)*0.04 : h*0.047;
    trunks.push({x,z,radius});
    shadow(x,z,radius*1.8);
    const ring=(j:number,dy:number,r:number):Point=>{
      const a=i+j*PI/6;
      return [x+r*cos(a),y+dy,z+r*sin(a)];
    };
    for(let j=0;j<12;j++){
      const bark=tint.setHex(0x302b30).lerp(barkLight,clamp(0.34+0.34*cos(i+j*PI/6)+noise(i+j)*0.3));
      const base=ring(j,-2,radius*1.18),next=ring(j+1,-2,radius*1.18);
      const top=ring(j,2,radius),end=ring(j+1,2,radius);
      wood.face(base,next,end,bark);
      wood.face(base,end,top,bark);
      wood.face(top,end,[x,y+h*0.92,z],bark);
    }
    const layers=h>10?7:5;
    const start=h>10?3.35:h*0.22;
    const stride=(h-start)/(layers+1.25);
    for(let j=0;j<layers;j++){
      const r=(0.17+noise(i+4)*0.04)*h*(1-j*0.74/(layers-1));
      whorl(leaves,x,y+start+j*stride,z,r,stride*2.25,i*11+j*2.4,false);
    }
  });
  bushes.forEach(([x,z,h],i)=>{
    const {leaves}=patchAt(x,z);
    shadow(x,z,h*0.85);
    // Low spreading dwarf pines, dense in the middle with ragged edges.
    for(let j=0;j<7;j++){
      const a=i+j*PI/3, r=j===6?0:h*(0.38+noise(i*6+j)*0.18);
      const u=x+r*cos(a),v=z+r*sin(a),y=ground(u,v);
      const size=h*(j===6?1:0.45+0.38*noise(i*11+j));
      whorl(leaves,u,y+size*0.12,v,h*0.54,size*0.64,a,true);
      whorl(leaves,u,y+size*0.48,v,h*0.39,size*0.52,a+1.1,true);
    }
  });
  function place(batch:SnowMesh,list?:THREE.Object3D[]){
    if(!batch.positions.length)return;
    const mesh=batch.mesh();
    for(const sign of [1,-1]){
      const side=sign===1?mesh:mesh.clone();
      side.position.z=sign*distance;
      side.rotation.y=sign===1?0:PI;
      scene.add(side);
      side.updateMatrixWorld(true);
      if(list===cover)side.userData.effect="wood";
      list?.push(side);
    }
  }
  for(const {wood,leaves} of patches.values()){
    place(wood,cover);
    place(leaves,foliage);
  }
  place(shade);
  return {
    foliage,
    blocked(x:number,z:number){
      const localX=x*Math.sign(z),localZ=abs(z)-distance;
      return trunks.some(t=>(t.x-localX)**2+(t.z-localZ)**2 < (t.radius+0.34)**2);
    },
  };
}
const barkLight = new THREE.Color(0x896a54);

// The hood and all body parts use the same opaque snow pattern. The hit
// geometry stays unchanged and the pattern follows each moving limb.
export function snowSuit(hidden: boolean) {
  return new THREE.ShaderMaterial({
    visible: !hidden,
    vertexShader: `varying vec3 p;
      varying vec3 n;
      void main(){
        p=position;
        n=normalMatrix*normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `varying vec3 p;
      varying vec3 n;
      void main(){
        vec3 cell=floor(p*vec3(7.,11.,7.));
        float patchValue=fract(sin(dot(cell,vec3(21.4,37.1,19.8)))*495.7);
        float tint=0.47+0.37*patchValue+0.16*n.y;
        gl_FragColor=vec4(mix(vec3(0.43,0.55,0.69),vec3(0.99),tint),1.);
        #include <colorspace_fragment>
      }`,
  });
}

// A thin wind-blown veil close to the player. The sight stays clear under zoom.
export function snowFlurries(scene: THREE.Scene) {
  const geometry = new THREE.BufferGeometry();
  const positions = Float32Array.from({length: 3*2200},(_,i)=>noise(i+33)*44-22);
  geometry.setAttribute("position",new THREE.BufferAttribute(positions,3));
  const material = new THREE.ShaderMaterial({
    uniforms:{drift:{value:new THREE.Vector3()}},
    transparent:true, depthWrite:false,
    vertexShader: `uniform vec3 drift;
      varying float alpha;
      void main(){
        vec3 p=mod(position+drift-cameraPosition+22.,44.)-22.;
        vec4 eye=viewMatrix*vec4(p+cameraPosition,1.);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp(24./max(1.,-eye.z),1.,3.);
        alpha=0.66*smoothstep(1.,4.,-eye.z)*(1.-smoothstep(13.,22.,length(p)));
      }`,
    fragmentShader: `varying float alpha;
      void main(){
        gl_FragColor=vec4(1.,1.,1.,alpha*(1.-smoothstep(0.16,0.5,length(gl_PointCoord-0.5))));
      }`,
  });
  const snow = new THREE.Points(geometry,material);
  snow.frustumCulled = false;
  scene.add(snow);
  return {
    update(wind: number, dt: number, aimed: boolean) {
      const drift=material.uniforms.drift.value;
      drift.x += wind*dt*0.58;
      drift.y -= dt*1.4;
      snow.visible=!aimed;
    },
    dispose() {
      snow.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
}
