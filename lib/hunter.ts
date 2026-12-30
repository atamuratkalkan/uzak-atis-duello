import * as THREE from "three";
import { supplySites } from "./field";
import { AMMO, MAGAZINE, type MapId } from "./duel-config";
import type { Movement } from "./posture";

type Point = [x: number, advance: number];
type Cover = { route?:Point[]; elevation?:number; hide: Point; peek: Point[]; prone?: boolean; gate?: Point };
type Phase = "hide" | "approach" | "aim" | "withdraw" | "relocate" | "supply" | "refill" | "return";
type Pose = { x: number; z: number; yaw: number };

// Metres relative to the hunter's spawn. Gates lead around stairs, crates
// and steep sandstone faces. Moving out and back uses the same clear path.
const alley: Point = [0, 12];
const street: Point = [0, 4];
const wash: Point = [0, 4];
export const positions: Record<MapId, Cover[]> = {
  industrial: [
    { hide: [3.2,5.5], peek: [[3.2,5.5],[1.45,5.4]], prone: true, gate: street },
    { hide: [-4,8.5], peek: [[-4,8.5],[-1.7,8.3]], prone: true, gate: street },
    { hide: [8.2,10], peek: [[4.1,10],[2.6,10.5]], gate: alley },
    { hide: [-8.6,12.5], peek: [[-4.8,12.5],[-3.1,12.5]], gate: alley },
  ],
  canyon: [
    { hide: [-8.6,4], peek: [[-5,3],[-4,5]] },
    { hide: [6.4,2], peek: [[3.4,2],[2.7,4.7]] },
    { hide: [0,11], peek: [[0,11],[1.6,10.5]], prone: true, gate: wash },
    { hide: [-11.4,4], peek: [[-14.4,5],[-15.4,2.6]] },
    { hide: [-1.8,14], peek: [[-1.8,14],[-0.5,13.5]], prone: true, gate: wash },
  ],
  mountain: [
    { hide: [-9,1], peek: [[-5.8,2],[-5.2,-1]] },
    { hide: [9,1], peek: [[5,3],[4.4,0]] },
    { hide: [-13,7], peek: [[-12,12],[-9,12]] },
    { hide: [13,5], peek: [[12,10],[9,11]] },
    { hide: [18,7], peek: [[18,12],[16,12.5]] },
    { hide: [-20,8], peek: [[-20,14.5],[-17,14]] },
  ],
};

// In 1v10 each hunter owns a separate route with two ways out of cover.
export const squadPosts: Record<MapId, Cover[]> = {
  industrial: [
    ...positions.industrial,
    { hide: [3.7,37.6], peek: [[2,37.6],[5.5,37.6]], prone: true },
    { hide: [-5.1,45.5], peek: [[-7,45.5],[-3.3,45.5]], prone: true },
    { hide: [16,49.5], peek: [[14,49.5],[18,49.5]], prone: true },
    { hide: [-17.8,35], peek: [[-19,35],[-15.8,35]], prone: true },
    { hide: [7,64.5], peek: [[5,64.5],[9,64.5]], prone: true },
    { hide: [-9,66.5], peek: [[-11,66.5],[-7,66.5]], prone: true },
  ],
  canyon: [
    ...positions.canyon.slice(0,4),
    { hide: [-36,13], peek: [[-37,19],[-34,19]], prone: true },
    { hide: [34,10], peek: [[32,14],[35,15]], prone: true },
    { hide: [-25,38], peek: [[-27,43],[-23,44]], prone: true },
    { hide: [16,29], peek: [[14,35],[18,35]], prone: true },
    { hide: [-8,49], peek: [[-12,45],[-7,45]], prone: true },
    { hide: [28,46], peek: [[26,52],[31,54]], prone: true },
  ],
  mountain: [
    ...positions.mountain,
    { hide: [-29,13], peek: [[-28,19],[-25,19]], prone: true },
    { hide: [10,25], peek: [[10,19],[14,19]], prone: true },
    { hide: [-34,39], peek: [[-37,46],[-32,46]], prone: true },
    { hide: [34,46], peek: [[31,53],[37,53]], prone: true },
  ],
};

// Intermediate waypoints in squadPosts order, then solo-only posts.
// The final approach stops one metre short of the crate.
const routes:Record<MapId,Point[][]>={"industrial":[[[1,5],[0,50]],
[[-1,8],[0,51]],
[[0,12],[0,50]],
[[0,13],[0,51]],
[[1,37],[1,51]],
[[-7,45],[-8,51]],
[[14,50],[14,54]],
[[-9,23],[-7,14],[-6,14],[2,22],[0,51]],
[],[]],
"canyon":[[[0,5],[0,44]],
[[0,4],[0,42]],
[],[[0,4],[0,43]],
[[-28,16],[-6,28],[0,44]],
[[33,9],[32,10],[32,9],[31,10],[25,4]],
[[-22,34]],
[[14,28]],
[],[[31,51],[30,54]]],
"mountain":[[],[],[[0,6],[0,32]],
[],[[18,24]],
[],[[-29,49],[-19,53]],
[],[],[[24,32]]]};

const between = (a:number,b:number) => a + (b-a)*Math.random();
const pick = <T,>(items:T[]) => items[Math.floor(Math.random()*items.length)];
const separation = (a:Point,b:Point) => Math.hypot(a[0]-b[0],a[1]-b[1]);

// Routes share the same waypoint objects up to each fork. Retrace only
// the unshared part when changing floors, and the entire route for supplies.
function workshopPosts(root:Cover):Cover[] {
  if(root===positions.industrial[3]){
    const hide:Point=[-11.8,37.35];
    return [{hide,peek:[[-9.85,37.35],[-8.65,37.35]],elevation:0,
      route:[root.hide,[-14.5,14],[-14.5,37.35],hide]}];
  }
  const inside:Point[]=[root.hide,[12.5,16],[12.5,23.5]];
  const landing:Point[]=[...inside,[6.6,23.5],[6.6,28.5]];
  const lower:Point=[10,31.83], upper:Point=[10.55,31.6], roof:Point=[9.7,29.65];
  return [
    {hide:lower,peek:[[8.48,31.83],[7.22,31.83]],elevation:0,
      route:[...inside,[12.5,31.83],lower]},
    {hide:upper,peek:[[8.3,31.6],[7.18,31.6]],elevation:4,
      route:[...landing,[6.6,31.6],upper]},
    {hide:roof,peek:[[8.1,29.65],[11.22,29.65]],prone:true,elevation:8,
      route:[...landing,[9.05,28.5],[9.05,23.5],[11.25,23.5],[11.25,29.65],roof]},
  ];
}

export class Hunter {
  private patrol:Cover[]=[];
  private visits=0;

  private changePost(){
    const current=this.patrol.indexOf(this.spot);
    // Vary the first window and direction of travel on each building visit.
    if(current===0 && this.patrol.length===4){
      const [ground,upper,roof]=workshopPosts(this.spot);
      this.patrol=[this.spot,...pick([[ground,upper,roof],[upper,roof,ground],[roof,upper,ground]])];
    }
    const next=this.patrol[(current+1)%this.patrol.length];
    const from=this.spot.route??[this.spot.hide],to=next.route??[next.hide];
    let common=0;
    while(common<from.length && from[common]===to[common])common++;
    this.path=from.slice(common-1,-1).reverse().concat(to.slice(common));
    this.spot=next;
    this.visits=0;
    this.changeCover=false;
    this.lastPeek=undefined;
    this.phase="relocate";
    this.pace=4.8;
  }

  private readonly spots: Cover[];
  private spot: Cover;
  private previous?: Cover;
  private phase: Phase = "hide";
  private path: Point[] = [];
  private timer = 0;
  private pace = 0;
  private cooldown = 0;
  private loaded = 0;
  private reserve = 0;
  private supplyCooldown = 0;
  private home: Point[] = [];
  private reloadLeft = 0;
  private checkIn = 0;
  private seenFor = 0;
  private aimTime = 0;
  private retreatDelay = 0;
  private transition?: { x:number; z:number; bend:number; duration:number; progress:number };
  private lastPeek?: Point;
  private lastSeen?: THREE.Vector3;
  private sight?: THREE.Vector3;
  private feint = false;
  private changeCover = false;
  attempts = 0;
  get scoped(){return this.phase==="aim"}
  hiding = 1;
  get peek(){
    // Hunters face +Z, so a leftward exit in world space is local right.
    if(!this.transition || !this.lastPeek)return 0;
    const side=Math.sign(this.spot.hide[0]-this.lastPeek[0]);
    return side * Math.sin(Math.PI*this.transition.progress) * (this.phase==="withdraw" ? .35 : 1);
  }

  constructor(private map:MapId, private distance:number, private shotInterval:number,
    private floor:(x:number,z:number,feet?:number)=>number,
    private clear:(from:THREE.Vector3,to:THREE.Vector3)=>boolean,
    private hard = false, private post?: Cover, private night=false, private magazine=MAGAZINE.balanced, private capacity=AMMO.balanced) {
    this.spots = positions[map];
    this.spot = pick(this.spots);
  }

  reset(bot:Pose, move:Movement) {
    const opening = this.spots.filter(s => s !== this.spot && Math.abs(s.hide[0]) <= 10);
    this.spot = this.post ?? pick(opening);
    this.patrol=[];
    this.visits=0;
    if(this.map==="industrial"){
      const root=this.post??positions.industrial[2];
      if(root===positions.industrial[2] || root===positions.industrial[3]){
        this.spot=root;
        this.patrol=[root,...workshopPosts(root)];
      }
    }
    this.previous = undefined;
    this.lastPeek = this.lastSeen = this.sight = undefined;
    this.phase = "hide";
    this.hiding = 1;
    this.path = [];
    this.transition = undefined;
    this.loaded = this.magazine.size;
    this.reloadLeft = this.supplyCooldown = 0;
    this.reserve = this.capacity-this.loaded;
    this.home = [];
    this.attempts = this.cooldown = this.retreatDelay = 0;
    this.changeCover = this.feint = false;
    this.timer = this.post ? between(2.9,8) : between(2.8,3.7);
    bot.x = this.spot.hide[0];
    bot.z = this.spot.hide[1]-this.distance;
    move.height = move.ground = this.floor(bot.x,bot.z,this.spot.elevation);
    move.stance = move.bend = this.spot.prone ? 2 : 1;
  }

  private eye([x,advance]:Point,height:number) {
    const z = advance-this.distance;
    return new THREE.Vector3(x,this.floor(x,z,this.spot.elevation)+height,z);
  }

  private relocate() {
    // Use the last sighting, never the player's hidden position, to evaluate cover.
    const options = this.spots.filter(s => s !== this.spot && s !== this.previous);
    const score = (s:Cover) => {
      let value = Math.random()*2 - separation(s.hide,this.spot.hide)/22;
      if (this.lastSeen) {
        if (this.clear(this.eye(s.hide,s.prone ? 0.66 : 1.44),this.lastSeen)) value -= 2;
        if (!s.peek.some(p => this.clear(this.eye(p,1.62),this.lastSeen!))) value -= 1;
      }
      return value;
    };
    const next = options.map(s=>({s,value:score(s)})).sort((a,b)=>b.value-a.value)[0].s;
    this.path = [];
    if (this.spot.gate) this.path.push(this.spot.gate);
    if (next.gate && next.gate !== this.spot.gate) this.path.push(next.gate);
    this.path.push(next.hide);
    this.previous = this.spot;
    this.spot = next;
    this.pace = between(5.2,7.7);
    this.phase = "relocate";
  }

  private seekSupply() {
    const root=this.patrol[0]??this.spot;
    const back=this.spot.route?.slice(0,-1).reverse()??[];
    const index=squadPosts[this.map].indexOf(root);
    const via=routes[this.map][index] ?? [];
    const stop=supplySites[this.map].map(([x,z]):Point=>[-x,z-1])
      .sort((a,b)=>separation(a,root.hide)-separation(b,root.hide))[0];
    this.path=[...back,...via,stop];
    this.home=[...back,...via].reverse().concat([this.spot.hide]);
    this.phase="supply";
    this.changeCover=false;
  }

  private withdraw(delay:number) {
    this.phase = "withdraw";
    this.retreatDelay = delay;
    this.transition = undefined;
    this.sight = undefined;
  }

  hit() {
    this.changeCover = true;
    if (this.phase === "aim" || this.phase === "approach") this.withdraw(between(0.07,0.19));
    if (this.phase === "hide" && !this.post) this.timer = Math.min(this.timer,0.35);
  }

  // Share one eased timeline for the lateral step and the change of stance.
  // A vertical peek takes time too, even when the two positions coincide.
  private moveThroughCover(bot:Pose, move:Movement, dt:number) {
    const out = this.phase==="approach";
    const [x,advance] = out ? this.lastPeek! : this.spot.hide;
    const z = advance-this.distance;
    move.stance = out ? 0 : this.spot.prone ? 2 : 1;
    if (!this.transition) {
      const metres = Math.hypot(bot.x-x,bot.z-z);
      const rise = Math.abs(move.bend-move.stance);
      const postureTime = (.5 + .31*rise) * (out ? 1 : .86);
      const duration = Math.max(postureTime,metres/(out ? 2.55 : 3.1))
        * (this.hard ? .86 : 1) * between(.95,1.09);
      this.transition = {x:bot.x,z:bot.z,bend:move.bend,duration,progress:0};
    }
    const start = this.transition;
    const t = start.progress = Math.min(1,start.progress+dt/start.duration);
    const ease = t*t*(3-2*t);
    bot.x = THREE.MathUtils.lerp(start.x,x,ease);
    bot.z = THREE.MathUtils.lerp(start.z,z,ease);
    move.bend = THREE.MathUtils.lerp(start.bend,move.stance,ease);
    move.height = move.ground = this.floor(bot.x,bot.z,this.spot.elevation);
    if(t<1)return false;
    this.transition = undefined;
    return true;
  }

  private walk(bot:Pose,move:Movement,dt:number,speed:number) {
    if (!this.path.length) return true;
    const [x,z] = this.path[0];
    const dx=x-bot.x, dz=z-this.distance-bot.z;
    const length=Math.hypot(dx,dz);
    const pace = speed * (1 - 0.32 * move.bend);
    const stride=Math.min(1,(this.patrol.length?Math.min(.145,dt*pace):dt*pace)/Math.max(length,0.00001));
    bot.x += dx*stride;
    bot.z += dz*stride;
    move.height = move.ground = this.floor(bot.x,bot.z,this.patrol.length?move.height:undefined);
    if (stride===1 || length<0.001) this.path.shift();
    return !this.path.length;
  }

  // Called on active game frames only. Looking, firing and moving all use
  // the same body pose and scene geometry as a human opponent.
  step(dt:number, bot:Pose, move:Movement, unlocked:boolean,
    observe:(eye:THREE.Vector3)=>THREE.Vector3|undefined,
    fire:(eye:THREE.Vector3,target:THREE.Vector3)=>void, canFire=true) {
    this.timer -= dt;
    this.cooldown -= dt;
    this.supplyCooldown=Math.max(0,this.supplyCooldown-dt);
    if(this.phase!=="approach" && this.phase!=="withdraw") move.step(dt);
    const hideStance = this.spot.prone ? 2 : 1;
    switch (this.phase) {
      case "supply":
      case "return": {
        move.stance=0;
        const next=this.path[0];
        bot.yaw=Math.atan2(bot.x-next[0],bot.z+this.distance-next[1]);
        if(this.walk(bot,move,dt,7)){
          if(this.phase==="supply"){
            this.phase="refill";
            this.timer=this.magazine.seconds;
          }else{
            this.phase="hide";
            move.stance=hideStance;
            this.timer=.7;
          }
        }
        this.hiding=0;
        return;
      }
      case "refill":
        move.stance=1;
        if(this.supplyCooldown>0 || this.timer>0)break;
        this.loaded=this.magazine.size;
        this.reserve=this.capacity-this.loaded;
        this.supplyCooldown=20;
        this.phase="return";
        this.path=this.home;
        break;
      case "hide": {
        move.stance = hideStance;
        // Only count reload time in cover. Taking a hit cannot shorten it.
        if (!this.loaded) {
          if(!this.reserve){this.seekSupply();break;}
          this.reloadLeft -= dt;
          if (this.reloadLeft > 0) break;
          this.loaded = Math.min(this.reserve,this.magazine.size);
          this.reserve -= this.loaded;
        }
        if (this.timer>0 || !unlocked) break;
        if(this.patrol.length && this.changeCover){
          if(!this.spot.route || this.visits>=2){this.changePost();break}
          this.changeCover=false;
        }
        if (this.changeCover && !this.post) {
          this.changeCover=false;
          this.relocate();
          break;
        }
        const alternatives=this.spot.peek.filter(p=>!this.lastPeek || separation(p,this.lastPeek)>1);
        const choices=alternatives.length ? alternatives : this.spot.peek;
        const visible=this.lastSeen && choices.filter(p=>this.clear(this.eye(p,1.62),this.lastSeen!));
        this.lastPeek=pick(visible?.length ? visible : choices);
        this.phase="approach";
        this.feint = this.attempts>0 && Math.random()<0.13;
        break;
      }
      case "approach":
        if (this.moveThroughCover(bot,move,dt)) {
          this.phase="aim";
          this.aimTime=this.hard ? between(0.47,0.9) : between(0.82,1.56);
          if(this.night)this.aimTime+=.36;
          this.timer=this.feint ? between(0.46,0.73) : this.aimTime+0.55;
          this.seenFor=this.checkIn=0;
          this.sight=undefined;
        }
        break;
      case "aim": {
        this.checkIn-=dt;
        const eye=new THREE.Vector3(bot.x,move.height+1.62,bot.z);
        if (this.checkIn<=0) {
          this.checkIn=0.105;
          const target=observe(eye);
          if (!target) this.seenFor=0;
          else this.lastSeen=target;
          this.sight=target;
        }
        if (this.sight) this.seenFor+=dt;
        if (!this.feint && unlocked && canFire && this.cooldown<=0 && this.sight && this.seenFor>=this.aimTime) {
          // A final visibility check stops a shot if the player ducked away.
          if (observe(eye)) {
            fire(eye,this.sight);
            this.attempts++;
            if (--this.loaded === 0) this.reloadLeft = this.magazine.seconds;
            this.cooldown=this.shotInterval;
          }
          this.withdraw(this.hard ? between(0.04,0.1) : between(0.08,0.21));
        } else if (this.timer<=0) this.withdraw(0);
        break;
      }
      case "withdraw":
        this.retreatDelay-=dt;
        if (this.retreatDelay>0) break;
        if (this.moveThroughCover(bot,move,dt)) {
          this.phase="hide";
          this.visits++;
          this.timer=this.post ? between(1.4,4.5) : this.hard ? between(0.32,0.75) : between(0.55,1.25);
          this.changeCover=true;
        }
        break;
      case "relocate": {
        move.stance=0;
        const next=this.path[0];
        if(this.patrol.length && next)bot.yaw=Math.atan2(bot.x-next[0],bot.z+this.distance-next[1]);
        if (this.walk(bot,move,dt,this.pace)) {
          move.stance=hideStance;
          this.phase="hide";
          this.timer=Math.random()<0.25 ? between(1.7,2.6) : between(0.62,1.35);
        }
        if(this.patrol.length){this.hiding=0;return}
      }
    }
    // Keep the head tucked in proportion to the current crouch, even on an interrupted peek.
    this.hiding = Math.min(1,move.bend/(this.spot.prone ? 2 : 1));
    const focus=this.lastSeen;
    bot.yaw=Math.atan2(bot.x-(focus?.x??0),bot.z-(focus?.z??this.distance));
  }
}
