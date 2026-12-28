import * as THREE from "three";
import { houses } from "./industrial";
import type { MapId } from "./duel-config";

export function moonlight(scene:THREE.Scene,map:MapId,distance:number){
  const mountain=map==="mountain";
  // Snow has baked vertex colours. Tint only terrain, before adding actors.
  if(mountain)scene.traverse(obj=>{
    if(obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshBasicMaterial)
      obj.material.color.setHex(0x91adc9);
  });
  const fog=scene.fog as THREE.Fog;
  fog.color.setHex(mountain?0x6987aa:0x405a81);
  fog.near=distance*1.12;
  fog.far=distance*3.8;
  const time={value:0};
  const sky=new THREE.Mesh(new THREE.SphereGeometry(1350,48,24),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms:{time,aurora:{value:mountain?1:0},haze:{value:fog.color.clone()}},
    vertexShader:`varying vec3 ray;
      void main(){ray=position;gl_Position=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);}`,
    fragmentShader:`varying vec3 ray;uniform float time,aurora;uniform vec3 haze;
    float hash(vec2 p){return fract(sin(dot(p,vec2(113.3,47.1)))*42235.1);}
    void main(){
      vec3 d=normalize(ray);
      vec3 c=mix(haze,vec3(.005,.012,.058),smoothstep(-.09,.51,d.y));
      vec2 grid=d.xz/(1.+abs(d.y))*185.;
      float star=hash(floor(grid));
      float radius=length(fract(grid)-.5);
      c+=step(.967,star)*(1.-smoothstep(.015,.172,radius))*smoothstep(.01,.24,d.y)*(.35+star*.38);
      float m=distance(d,normalize(vec3(-.38,.254,-1.)));
      c+=vec3(.35,.54,.78)*(.37*exp(-m*8.)+.44*exp(-m*25.));
      c=mix(c,vec3(.89,.95,1.),1.-smoothstep(.052,.055,m));
      if(aurora>.5){
        float x=d.x*6.+d.z*3.+time*.065;
        float h=d.y-.33-.075*sin(x)-.033*sin(3.*x+time*.1);
        float glow=exp(-abs(h)*(h<0.?60.:11.))*(.77+.13*sin(47.*x)+.1*sin(73.*x));
        c+=glow*mix(vec3(.038,.34,.26),vec3(.2,.091,.34),smoothstep(.01,.18,h));
      }
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`
  }));
  sky.frustumCulled=false;sky.renderOrder=-1;scene.add(sky);
  const neon=new THREE.MeshBasicMaterial({color:0xb9ebff});
  if(map==="industrial"){
    const amber=new THREE.MeshBasicMaterial({color:0xffb964});
    const pole=new THREE.MeshLambertMaterial({color:0x394754});
    function block(x:number,y:number,z:number,w:number,h:number,d:number,mat:THREE.Material){
      const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat);
      mesh.position.set(x,y,z);scene.add(mesh);
    }
    for(const s of [-1,1]){
      for(const [x,z,w,,d] of houses){
        const inner=-Math.sign(x);
        block(s*(x-inner*1.5),2.82,s*(distance+z-d/2-.18),1.25,.095,.06,neon);
        for(const k of [-1,1])block(s*(x+inner*(w/2+.074)),1.81,s*(distance+z+k*d/3.6),.012,1.15,2.29,amber);
      }
      for(const [x,z] of [[-6,4],[7,-43]]){
        const px=x*s,pz=(distance+z)*s;
        block(px,2.9,pz,.13,5.8,.13,pole);
        block(px+s*.48,5.8,pz,1.13,.12,.15,pole);
        block(px+s,5.68,pz,.56,.14,.42,amber);
        const lamp=new THREE.PointLight(0xff9b42,65,15,2);
        lamp.position.set(px+s,5.52,pz);scene.add(lamp);
      }
    }
  }
  return (clock:number,scoped:boolean)=>{
    time.value=clock;
    // Preserve silhouettes in weather without drawing through cover.
    fog.color.setHex(mountain?0x6987aa:0x405a81);
    fog.far=Math.max(fog.far,distance*(scoped?4.6:3.15));
    fog.near=Math.max(fog.near,distance*(scoped?1.55:.75));
    neon.color.setHex(clock%13<.49 && Math.sin(clock*23)<-.4 ? 0x476177 : 0xb9ebff);
  };
}
