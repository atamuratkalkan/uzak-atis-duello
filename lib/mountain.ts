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
