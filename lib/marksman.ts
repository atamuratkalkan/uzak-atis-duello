import * as THREE from "three";
import type { MapId, WeaponId, Zone } from "./duel-config";
import { eyeHeight } from "./posture";

const V = THREE.Vector3;
const up = new V(0,1,0);
const { lerp, damp, clamp } = THREE.MathUtils;

// Bake the small costume pieces into one vertex-coloured mesh per moving bone.
// Distances are in metres. Local -Z points downrange.
class Shape {
  private xyz: number[] = [];
  private rgb: number[] = [];

  private add(geo: THREE.BufferGeometry, color: number, x:number,y:number,z:number) {
    const c = new THREE.Color(color);
    const pos = geo.getAttribute("position");
    const index = geo.index;
    for (let i=0; i<(index?.count ?? pos.count); i++) {
      const j = index ? index.getX(i) : i;
      this.xyz.push(pos.getX(j)+x, pos.getY(j)+y, pos.getZ(j)+z);
      this.rgb.push(c.r,c.g,c.b);
    }
    geo.dispose();
    return this;
  }
  box(color:number, x:number,y:number,z:number,w:number,h:number,d:number,roll=0,tilt=0) {
    return this.add(new THREE.BoxGeometry(w,h,d).rotateZ(roll).rotateX(tilt),color,x,y,z);
  }
  oval(color:number, x:number,y:number,z:number,w:number,h:number,d:number) {
    return this.add(new THREE.SphereGeometry(1,10,7).scale(w/2,h/2,d/2),color,x,y,z);
  }
  taper(color:number,x:number,y:number,z:number,w:number,h:number,d:number,base=1) {
    const geo = new THREE.CylinderGeometry(.5,.5*base,h,10).scale(w,1,d);
    return this.add(geo,color,x,y,z);
  }
  tube(color:number,y:number,z:number,r:number,length:number) {
    return this.add(new THREE.CylinderGeometry(r,r,length,10).rotateX(Math.PI/2),color,0,y,z);
  }
  bake() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(this.xyz,3));
    geo.setAttribute("color",new THREE.Float32BufferAttribute(this.rgb,3));
    geo.computeVertexNormals();
    return geo;
  }
}

function fabric(winter:boolean) {
  const mat = new THREE.MeshLambertMaterial({vertexColors:true});
  if (winter) {
    // Object-space flecks stay fixed on the sleeves, hood and wrapped rifle.
    mat.onBeforeCompile = shader => {
      shader.vertexShader = "varying vec3 cloth;\n"+shader.vertexShader.replace(
        "#include <begin_vertex>", "#include <begin_vertex>\n cloth = position;"
      );
      shader.fragmentShader = "varying vec3 cloth;\n"+shader.fragmentShader.replace(
        "#include <color_fragment>", `#include <color_fragment>
        if(diffuseColor.b > 0.33) {
          vec3 p = floor(cloth * vec3(25.,22.,28.));
          float ice = fract(sin(dot(floor(p * .5),vec3(127.,41.,71.)))*463.17)
            + .35 * fract(sin(dot(p,vec3(17.,113.,59.)))*454.99);
          diffuseColor.rgb = mix(diffuseColor.rgb, ice < .38 ? vec3(.46,.56,.67)
            : ice < .7 ? vec3(.75,.84,.89) : vec3(.98), .77);
        }`
      );
    };
  }
  return mat;
}

function rifle(id:WeaponId, white:boolean) {
  const heavy=id==="heavy", rapid=id==="rapid";
  const length=heavy?1.37:rapid?.92:1.14;
  const stock=white?0xe5eff4:heavy?0x47515b:rapid?0xbf9557:0x96502d;
  const steel=white?0xa9bdc9:0x252d36, black=0x141a20;
  const radius=heavy?.059:rapid?.034:.047;
  const gun=new Shape()
    .box(steel,0,0,-.025,.077,.15,.05)
    .box(stock,0,.014,-.14,.074,.089,.22)
    .box(stock,0,.063,-.115,.079,.035,.16)
    .box(steel,0,.023,-.34,.08,.093,.24)
    .box(black,0,-.066,-.25,.055,.135,.056,0,-.23)
    .box(steel,0,-.042,-.31,.028,.018,.085)
    .box(stock,0,.021,-.56,.077,.082,rapid?.32:.44)
    .box(steel,0,-.052,-.394,.071,rapid?.235:heavy?.14:.092,.104,0,rapid?.15:0)
    .tube(steel,.045,-(length+.56)/2,heavy?.029:.021,length-.56)
    .tube(black,.045,-length+.052,heavy?.048:.029,.106)
    .tube(black,.147,-.503,radius*.66,rapid?.23:.33)
    .tube(steel,.147,-.381,radius*.89,.074)
    .tube(steel,.147,-.633,radius,.109)
    .tube(white?0x899daa:0x427688,.147,-.689,radius*.77,.005)
    .taper(steel,0,.195,-.49,.05,.04,.05);
  for (const z of [-.39,-.566]) gun.box(steel,0,.1,z,.042,.077,.04);
  for (let i=0;i<5;i++) gun.box(steel,0,.048,-.48-.046*i,.081,.019,.023);
  if (heavy) {
    for(const s of [-1,1]) gun.box(steel,s*.074,-.077,-.746,.021,.232,.024,s*.35);
    for(let j=0;j<3;j++) gun.box(stock,0,.045,-length+.025+.029*j,.099,.084,.012);
  }
  if (rapid) gun.box(steel,0,.025,-.645,.094,.102,.07);
  return {gun,length,bolt:new Shape().box(steel,.057,.041,-.275,.069,.02,.018)
    .oval(black,.091,.04,-.275,.039,.039,.039)};
}

// Bones run from -Y to +Y, between joint centres.
const delta=new V();
function link(mesh:THREE.Mesh, a:THREE.Vector3,b:THREE.Vector3) {
  mesh.position.lerpVectors(a,b,.5);
  mesh.scale.y=delta.subVectors(b,a).length();
  mesh.quaternion.setFromUnitVectors(up,delta.normalize());
}

export function makeMarksman(map:MapId, weapon:WeaponId, hidden=false) {
  const white=map==="mountain", suit=map==="industrial";
  const cloth=white?0xeaf2f7:suit?0x222636:0x707045;
  const trim=white?0xb5c9d5:suit?0x42495a:0x414932;
  const vest=white?0xd4e1e8:suit?0x141622:0x595b38;
  const boot=white?0xb3c6d2:suit?0x171722:0x4e392b;
  const glove=white?0xe0ebef:suit?0x211d24:0x382f24;
  const skin=white?cloth:0xc68b65;
  const group=new THREE.Group(), rig=new THREE.Group();
  group.add(rig);
  rig.visible=!hidden;
  const mat=fabric(white);
  const parts: THREE.Mesh[]=[];
  function mesh(shape:Shape, zone?:Zone, parent:THREE.Object3D=rig) {
    const bone=new THREE.Mesh(shape.bake(),mat);
    parent.add(bone);
    if (zone) {
      bone.userData.zone=zone;
      parts.push(bone);
    }
    return bone;
  }
  const face=new Shape()
    .oval(skin,0,.007,0,.267,.324,.283)
    .taper(skin,0,-.062,-.025,.234,.172,.218,.8);
  if (suit) {
    face.oval(0x241c21,0,.091,.014,.283,.181,.293)
      .box(0x241c21,0,.084,-.105,.22,.048,.072,-.1)
      .box(0xac6a50,0,-.035,-.138,.039,.069,.047)
      .box(0x4a2928,0,-.085,-.118,.081,.013,.018)
      .box(0x231c21,0,.004,-.146,.206,.014,.015);
    for(const s of [-1,1]) face.box(0x111924,s*.058,.002,-.135,.098,.054,.032,s*.09)
      .box(0x221c21,s*.115,.009,-.059,.021,.02,.15)
      .oval(skin,s*.127,-.018,.001,.04,.076,.043);
  } else {
    face.oval(cloth,0,.077,.012,.335,.242,.356)
      .taper(trim,0,.049,-.004,.304,.039,.334,1.08)
      .box(vest,0,.044,-.145,.24,.034,.102)
      .box(trim,0,-.009,-.131,.226,.077,.062)
      .box(white?0x597488:0x322c20,0,-.01,-.162,.195,.044,.025);
    for(const s of [-1,1]) face.oval(vest,s*.131,-.015,0,.055,.118,.095);
    if(white) face.oval(cloth,0,-.079,-.063,.248,.16,.2);
    else face.box(0x65462b,0,-.09,-.119,.085,.021,.023);
  }
  const head=mesh(face,"head");
  const jacket=new Shape().taper(cloth,0,0,0,.49,.99,.29,.77)
    .taper(vest,0,-.393,0,.41,.122,.302);
  if(suit) {
    jacket.box(0xf4eee2,0,.27,-.123,.14,.455,.042)
      .box(0x982539,0,.182,-.15,.046,.48,.017)
      .box(0xbd3543,0,.416,-.155,.049,.074,.021,.34)
      .box(0xf4eee2,-.139,.233,-.121,.072,.033,.021,.12);
    for(const s of [-1,1]) jacket.box(trim,s*.083,.199,-.132,.065,.61,.033,-s*.21)
      .box(cloth,s*.094,-.205,-.118,.169,.578,.044,-s*.038);
    for(let j=0;j<2;j++) jacket.box(0xb08a5b,0,-.13-j*.17,-.146,.02,.036,.015);
  } else {
    jacket.taper(vest,0,.085,0,.495,.695,.337,.91)
      .box(trim,0,.06,.146,.32,.72,.108)
      .box(trim,0,.22,-.161,.234,.224,.043);
    for (const s of [-1,1]) jacket.box(trim,s*.145,.365,-.123,.066,.326,.083);
    for(let i=-1;i<=1;i++) jacket.box(cloth,i*.117,-.087,-.165,.105,.273,.076)
      .box(trim,i*.117,.006,-.18,.111,.075,.061);
  }
  const torso=mesh(jacket,"body");
  const neck=mesh(new Shape().taper(suit?skin:trim,0,0,0,.171,1.12,.174),"body");
  const pelvis=mesh(new Shape().oval(cloth,0,0,0,.41,.249,.289),"body");
  const limbs=[-1,1].map(side=>{
    const sleeve=new Shape().taper(cloth,0,0,0,.185,1.04,.193,.83)
      .oval(cloth,0,.46,0,.187,.533,.191);
    if(!suit) sleeve.taper(trim,0,.2,0,.181,.186,.189);
    const forearm=new Shape().taper(cloth,0,0,0,.155,1.07,.159,.735)
      .oval(suit?cloth:trim,0,.469,0,.156,.48,.154)
      .taper(suit?0xece4d5:vest,0,-.44,0,.123,.156,.128);
    const thigh=new Shape().taper(cloth,0,0,0,.209,1.055,.236,.82);
    if(!suit) thigh.box(vest,side*.083,-.08,0,.054,.387,.164);
    return {side, upper:mesh(sleeve,"arm"),lower:mesh(forearm,"arm"),
      hand:mesh(new Shape().oval(glove,0,0,0,.107,.124,.126),"arm"),
      thigh:mesh(thigh,"leg"),shin:mesh(new Shape()
        .taper(cloth,0,0,0,.164,1.05,.193,.8)
        .oval(suit?cloth:trim,0,.47,0,.181,.422,.194)
        .taper(boot,0,-.376,0,.159,suit?.2:.357,.161),"leg"),
      foot:mesh(new Shape().oval(boot,0,-.019,-.053,.16,.14,.307)
        .box(boot,0,-.072,-.054,.154,.043,.278),"leg")};
  });
  const model=rifle(weapon,white);
  const gun=mesh(model.gun);
  const bolt=mesh(model.bolt,undefined,gun);
  const muzzle=new THREE.Object3D(),lens=new THREE.Object3D();
  gun.add(muzzle,lens);
  muzzle.position.set(0,.045,-model.length);
  lens.position.set(0,.147,-.692);

  const previous=new V(),travel=new V(),axis=new V(),along=new V();
  const shoulder=new V(),hip=new V(),joint=new V(),pole=new V();
  let clock=0, stride=0, focus=0, lean=0, tuck=0, shot=10, flat=0;
  let dead=false, fallTime=0;
  const origin=new V();
  function drop(t:number) {
    fallTime=t;
    const f=clamp(t/.67,0,1), ease=f*f*(3-2*f);
    rig.quaternion.setFromAxisAngle(axis,ease*lerp(1.51,.38,flat));
    // Rest the lowest joint on the surface, including after a kneeling fall.
    let low=Infinity;
    for(const part of parts) {
      const pt=joint.copy(part.position).applyQuaternion(rig.quaternion);
      low=Math.min(low,pt.y-(part===torso?.16:part===head?.139:.077));
    }
    rig.position.copy(along).multiplyScalar(.21*ease);
    rig.position.y= -low*clamp(f*4,0,1);
    group.updateMatrixWorld(true);
  }
  function fall(worldDirection:THREE.Vector3) {
    if(dead)return;
    dead=true;
    along.copy(worldDirection).applyAxisAngle(up,-group.rotation.y);
    along.y=0;
    if(along.lengthSq()<.0001) along.z=1;
    along.normalize();
    axis.crossVectors(up,along);
    if(flat>.6)axis.set(0,0,along.x<0?-1:1);
    drop(0);
  }
  function animate(dt:number,bend:number,aim=false,pitch=0,hold=false,peek=0,hide=false) {
    if(dead) { if(fallTime<.67)drop(fallTime+dt); return; }
    const down=Math.min(1,bend);
    flat=Math.max(0,bend-1);
    clock+=dt;
    shot+=dt;
    if(dt>0) {
      // Filter network position samples as well as per-frame motion.
      const rate=1-Math.exp(-dt*12);
      const velocity=joint.subVectors(group.position,previous);
      velocity.y=0;
      if(velocity.lengthSq()>3)travel.set(0,0,0);
      else travel.lerp(velocity.multiplyScalar(1/dt).clampLength(0,26),rate);
    }
    previous.copy(group.position);
    const speed=travel.length(), walk=clamp(speed/2,0,1);
    focus=damp(focus,aim?1:0,16,dt);
    lean=damp(lean,peek,18,dt);
    tuck=damp(tuck,hide?1:0,17,dt);
    stride+=dt*Math.min(15,speed*3.3);
    const swing=Math.sin(stride)*walk;
    const run=clamp((speed-3)/4,0,1)*(1-focus)*(1-down);
    const gait=Math.abs(Math.cos(stride))*walk;
    const breath=Math.sin(clock*2.7)*(hold?.001:.009)*(1-.65*flat);
    const recoil=weapon==="heavy"?1:weapon==="balanced"?.59:.12;
    const kick=recoil*Math.sin(Math.min(1,shot/.235)*Math.PI)*Math.exp(-shot*5);
    const cycle=clamp((shot-.16)/(weapon==="heavy"?1.06:.56),0,1);
    const reach=weapon==="rapid"?0:Math.min(1,cycle*5,(1-cycle)*5);
    const pull=weapon==="rapid"?.032*Math.sin(Math.PI*clamp(shot/.098,0,1)):
      .139*Math.sin(Math.PI*clamp((cycle-.21)/.57,0,1));
    bolt.position.set(0,.024*reach,pull);
    const sink=tuck*(.171-.14*flat)+gait*.044*(1-flat);
    const eye=eyeHeight(bend)-sink+breath;
    const x=lean*.178+swing*.024;
    const z=.088+.08*down+.079*flat+.109*kick-.055*run;
    shoulder.set(x,eye-.158+.015*focus+.036*flat,z);
    pelvis.position.set(swing*.024,.925-.447*down-.316*flat-sink*.42,.187+.106*down+.536*flat);
    link(torso,pelvis.position,shoulder);
    head.position.set(x*.55+.049*focus,eye-.012*focus+.029*flat+.027*kick,
      z-.087-.035*focus-.065*flat+.043*reach);
    head.rotation.set(pitch*.63-.101-.18*tuck+.044*kick,-.056*focus,-.19*focus-.11*lean);
    link(neck,shoulder,origin.copy(head.position).addScaledVector(up,-.059));
    gun.position.set(x+.122+.062*lean,shoulder.y-.046+.038*focus-.032*run+.019*flat,.003+z-.063*flat);
    gun.rotation.set(Math.max(pitch,lerp(-.58,-.022,flat))-(.128-.11*flat)*(1-focus)-.34*run-.107*reach+.18*kick+.047*swing*(1-focus),
      .027+.29*run-.085*lean,-.068*reach+.04*swing,"YXZ");
    const heading=group.rotation.y;
    const sideways=(Math.cos(heading)*travel.x-Math.sin(heading)*travel.z)/Math.max(1,speed);
    const forward=(-Math.sin(heading)*travel.x-Math.cos(heading)*travel.z)/Math.max(1,speed);
    for(const {side:s,upper,lower,hand,thigh,shin,foot} of limbs) {
      const right=s>0;
      // Transform the grip or bolt into rig space before solving both elbows.
      if(right) hand.position.set(.019+.073*reach,-.054+.118*reach,-.268+pull*reach);
      else hand.position.set(-.022,-.022,weapon==="rapid"?-.501:-.555);
      hand.position.applyQuaternion(gun.quaternion).add(gun.position);
      origin.copy(shoulder);
      origin.x+=s*.206;
      origin.z+=s*.044;
      const line=delta.subVectors(hand.position,origin);
      const length=line.length();
      line.normalize();
      pole.set(s*(.55+.39*flat),-1,.13);
      pole.addScaledVector(line,-pole.dot(line)).normalize();
      joint.lerpVectors(origin,hand.position,.5)
        .addScaledVector(pole,Math.sqrt(Math.max(.004,.35**2-length**2/4)));
      joint.y=Math.max(.079,lerp(joint.y,.082,flat));
      link(upper,joint,origin);
      link(lower,hand.position,joint);
      hip.copy(pelvis.position);
      hip.x+=s*.115;
      const step=swing*s, lift=Math.max(0,Math.cos(stride)*s)*walk;
      const strideSize=(.223+.109*run)*(1-.57*down);
      const ankle=foot.position;
      ankle.set(s*(.185+.046*down+.088*flat)+sideways*step*strideSize,
        .094+lift*(.155-.11*down)+(right?.128:0)*(down-flat)+.117*flat,
        lerp(.149+s*.132,right?.684:-.129,down)+step*strideSize*(-forward));
      ankle.z=lerp(ankle.z,1.693+.076*step,flat);
      foot.rotation.set(-.28*lift-(right?1.09:0)*(down-flat)-1.25*flat,-s*.167,0);
      joint.lerpVectors(hip,ankle,.5);
      joint.z-=Math.sqrt(Math.max(.003,.436**2-hip.distanceToSquared(ankle)/4));
      joint.x+=s*.035;
      joint.y=lerp(joint.y,(right?.098:.509)+.097*lift,down);
      joint.z=lerp(joint.z,(right?.19:-.157)-.073*step,down);
      joint.y=lerp(joint.y,.101+.059*lift,flat);
      joint.z=lerp(joint.z,1.257+.065*step,flat);
      joint.x+=flat*s*.065;
      link(thigh,joint,hip);
      link(shin,ankle,joint);
    }
    group.updateMatrixWorld(true);
  }
  function reset(bend=0) {
    dead=false;
    clock=stride=focus=lean=tuck=0;
    shot=10;
    travel.set(0,0,0);
    rig.position.set(0,0,0);
    rig.quaternion.identity();
    animate(0,bend);
  }
  reset();
  return {group,rig,parts,muzzle,lens,animate,reset,fall,
    get dead(){return dead},
    fire(){if(!dead)shot=0},
    replayFall(time:number){if(dead)drop(time)}};
}
