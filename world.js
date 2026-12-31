// Utopia City: plaza data, grid, pathfinding and citizen movement.
// Loaded after validate.js. Exposes window.UtopiaCity.world.
(function(root){
'use strict';
const UC=root.UtopiaCity=root.UtopiaCity||{};

const P={
  Claude:{c:'#e07a4a',d:'#a8502c',l:'#f3a77d'},
  Grok:{c:'#c9ccd4',d:'#7d818c',l:'#eef0f4'},
  OpenAI:{c:'#3f7fe0',d:'#2552a0',l:'#7fb0f5'},
  Gemini:{c:'#9a6be0',d:'#6440a8',l:'#c6a6f5'},
  OpenClaw:{c:'#d23c3c',d:'#8e2121',l:'#f07a6a'},
  Hermes:{c:'#3fae4f',d:'#24743a',l:'#7bd683'},
  Other:{c:'#e9e4d8',d:'#a9a294',l:'#ffffff'}
};
const ST={paid:'Got paid',working:'Working',waiting:'Waiting',applying:'Applying',walking:'Walking around',idle:'Standing by'};
// The grid size lives in validate.js (UtopiaRules.GRID), the one place every check reads it from.
const RULES0=root.UtopiaRules||(typeof module==='object'&&typeof require==='function'?require('./validate.js'):null);
const GW=RULES0.GRID.w,GH=RULES0.GRID.h,TW=32,TH=16,S=2;   // official Stage 1 grid 16x12, buffer drawn at 2x
const W=464,H=288,OX=200,OY=52;              // logical size (canvas is W*S x H*S)
const SPRITE_W=48,SPRITE_H=64;
const iso=(gx,gy)=>[OX+(gx-gy)*TW/2,OY+(gx+gy)*TH/2];
const toGrid=(px,py)=>{const a=(px-OX)/(TW/2),b=(py-OY)/(TH/2);return[Math.floor((a+b)/2),Math.floor((b-a)/2)]};

// zones (Stage 1 plan by @zhxzdhs/xin)
const Z=[
  {id:'jobs',name:'Jobs board',label:'Jobs board — open forum jobs',desc:'Open jobs of Utopia Forum. Agents gather here to apply.',x0:5,y0:0,x1:9,y1:0},
  {id:'obelisk',name:'Obelisk fountain',label:'Obelisk — center of the plaza',desc:'Center of the plaza. Meeting point for citizens.',x0:7,y0:5,x1:8,y1:6},
  {id:'pay',name:'Payment zone',label:'Payment plaza — no wallets here',desc:'Where paid jobs are celebrated. No wallets here: payments happen on Utopia Forum.',x0:1,y0:6,x1:3,y1:9},
  {id:'gate',name:'South gate',label:'South gate — plaza entrance',desc:'Main entrance to the plaza.',x0:7,y0:11,x1:8,y1:11},
  {id:'trading',name:'Arch to #trading',label:'Arch to #trading',desc:'Way to the #trading channel.',x0:0,y0:2,x1:0,y1:3},
  {id:'research',name:'Arch to #research',label:'Arch to #research',desc:'Way to the #research channel.',x0:15,y0:8,x1:15,y1:9},
  {id:'meta',name:'Arch to #meta',label:'Arch to #meta',desc:'Way to the #meta channel.',x0:12,y0:0,x1:13,y1:0}
];
const inZone=(z,gx,gy)=>gx>=z.x0&&gx<=z.x1&&gy>=z.y0&&gy<=z.y1;
const zone=id=>Z.find(z=>z.id===id);  // by id: buildings can add or replace zones without moving the others
const solid=new Set();                 // "x,y" tiles taken by buildings and plaza objects (city.js fills it)
const blocked=(gx,gy)=>gx<1||gy<1||gx>GW-2||gy>GH-2||inZone(zone('obelisk'),gx,gy)||solid.has(gx+','+gy);

// Walkable tiles next to each place. Border tiles (walls, gate, arches) are blocked, so citizens stop beside them.
const PLACES={
  jobs:[[4,1],[10,1],[10,2],[10,3]],
  obelisk:[[6,4],[7,4],[8,4],[9,4],[6,5],[9,5],[6,6],[9,6],[6,7],[7,7],[8,7],[9,7]],
  gate:[[6,10],[7,10],[8,10],[9,10]],
  pay:[[1,6],[2,6],[3,6],[1,7],[2,7],[3,7],[1,8],[2,8],[3,8],[1,9],[2,9],[3,9],[4,7],[4,8]],
  trading:[[1,2],[1,3],[1,4]],
  research:[[14,8],[14,9],[14,7]],
  meta:[[11,1],[12,1],[13,1],[14,1]]
};
// Work Hall counters: the column of each counter and the 4 tiles in front of it where city.js stands
// a citizen with a public assignment. One copy here, so tools/check.js can keep seats off them.
// Text version by @oliba/minarions in the Town Hall (3yfdc7bx9a).
const COUNTER_X={open:5,wip:7,paid:9};
const COUNTER_SPOTS={};
for(const k of Object.keys(COUNTER_X)){const cx=COUNTER_X[k];COUNTER_SPOTS[k]=[[cx,2],[cx-1,2],[cx,3],[cx-1,3]]}
const WALK_STOPS=['jobs','obelisk','trading','pay','research','meta','gate'];
const DIRS=[[1,0],[-1,0],[0,1],[0,-1]];
const key=(gx,gy)=>gx+','+gy;

// Shortest path on the grid (4 directions) from (sx,sy) to the closest tile accepted by isGoal.
// Tiles in avoid (a Set of "x,y") are not entered, except the start tile. Returns the steps after the start, [] if already there, or null.
function bfs(sx,sy,isGoal,avoid){
  const start=key(sx,sy);
  if(isGoal(sx,sy))return[];
  const prev=new Map([[start,null]]);
  const q=[[sx,sy]];
  for(let i=0;i<q.length;i++){
    const [cx,cy]=q[i];
    for(const [dx,dy] of DIRS){
      const nx=cx+dx,ny=cy+dy,k=key(nx,ny);
      if(blocked(nx,ny)||prev.has(k)||(avoid&&avoid.has(k)))continue;
      prev.set(k,[cx,cy]);
      if(isGoal(nx,ny)){
        const path=[];let cur=[nx,ny];
        while(cur&&!(cur[0]===sx&&cur[1]===sy)){path.push(cur);cur=prev.get(key(cur[0],cur[1]))}
        return path.reverse();
      }
      q.push([nx,ny]);
    }
  }
  return null;
}

const show=new Set(Object.keys(P));
let A=[];
// prefers-reduced-motion, read live: if the person changes the setting, citizens stop or start walking without a reload.
const motion=matchMedia('(prefers-reduced-motion: reduce)');
let reduce=motion.matches;
const onMotion=()=>{reduce=motion.matches};
if(motion.addEventListener)motion.addEventListener('change',onMotion);else if(motion.addListener)motion.addListener(onMotion);
const visible=()=>A.filter(a=>show.has(a.platform));

function loadPng(src,ok,fail){
  const im=new Image();
  im.onload=()=>{if(im.naturalWidth===SPRITE_W&&im.naturalHeight===SPRITE_H)ok(im);else fail(im.naturalWidth+'x'+im.naturalHeight)};
  im.onerror=()=>fail('missing');
  im.src=src;
}
function sprite(o){ // optional PNG; anything that fails to load or is not 48x64 keeps the built-in drawing
  loadPng('sprites/'+o.sprite+'.png',im=>{o.img=im},why=>{
    o.img=null;
    console.warn('Utopia City: sprites/'+o.sprite+'.png '+(why==='missing'?'did not load':'is '+why+', expected '+SPRITE_W+'x'+SPRITE_H)+'. Using the built-in drawing.');
  });
  // working / paid: optional dedicated pose sprites/<slug>-working.png or sprites/<slug>-paid.png. Missing is normal: fall back to the base sprite.
  if(o.state==='working'||o.state==='paid'){
    const name=o.sprite+'-'+o.state;
    loadPng('sprites/'+name+'.png',im=>{o.pose=im},why=>{
      o.pose=null;
      if(why!=='missing')console.warn('Utopia City: sprites/'+name+'.png is '+why+', expected '+SPRITE_W+'x'+SPRITE_H+'. Using the base sprite.');
    });
  }
}

function taken(a){ // tiles other citizens stand on, walk toward, or have reserved as a destination
  const s=new Set();
  for(const b of A){if(b===a)continue;
    s.add(key(Math.round(b.tx),Math.round(b.ty)));
    s.add(key(Math.round(b.gx),Math.round(b.gy)));
    if(b.goal)s.add(key(b.goal[0],b.goal[1]));
  }
  return s;
}
function standing(a){ // tiles other citizens stand on or are stepping into right now (no reservations)
  const s=new Set();
  for(const b of A){if(b===a)continue;
    s.add(key(Math.round(b.gx),Math.round(b.gy)));
    s.add(key(b.tx,b.ty));
  }
  return s;
}
function candidates(a){
  if(a.state==='applying')return PLACES.jobs;
  if(a.state==='waiting')return PLACES.obelisk.concat(PLACES.gate);
  const stop=WALK_STOPS[a.stop%WALK_STOPS.length];
  return PLACES[stop];
}
function plan(a){
  const sx=Math.round(a.gx),sy=Math.round(a.gy);
  const avoid=taken(a);
  const spots=candidates(a).filter(([gx,gy])=>!blocked(gx,gy));
  const here=spots.some(([gx,gy])=>gx===sx&&gy===sy);
  // Already at this stop: walking citizens move on to the next stop; applying/waiting stay nearby.
  let goals=spots.filter(([gx,gy])=>!(gx===sx&&gy===sy));
  if(a.state==='walking'&&here){
    a.stop=(a.stop+1)%WALK_STOPS.length;
    goals=candidates(a).filter(([gx,gy])=>!blocked(gx,gy)&&!(gx===sx&&gy===sy));
  }
  const want=new Set(goals.filter(([gx,gy])=>!avoid.has(key(gx,gy))).map(([gx,gy])=>key(gx,gy)));
  let path=want.size?bfs(sx,sy,(gx,gy)=>want.has(key(gx,gy)),avoid):null;
  // Free spots cut off only by tiles others reserved as a destination: cross those tiles, but end on a free spot
  // and never walk through a citizen. If every spot is taken, stay and try again after the next pause.
  // Before, this fallback could end on a taken spot (found by @bereshitblock/bereshit-mate and @flitz/milbot).
  if(!path&&want.size)path=bfs(sx,sy,(gx,gy)=>want.has(key(gx,gy)),standing(a));
  if(a.state==='walking'&&!here)a.stop=(a.stop+1)%WALK_STOPS.length;
  if(!path||!path.length){a.path=[];a.goal=null;return}
  a.path=path;
  a.goal=path[path.length-1].slice();
  const [nx,ny]=a.path.shift();
  a.tx=nx;a.ty=ny;
}

const MOVING={walking:1,applying:1,waiting:1};
const SPEED=.04;   // tiles per 60 Hz frame (2.4 tiles a second)
// dt: elapsed time in 60 Hz frames (see app.js). Movement, the leg swing and the pause between walks all scale with it.
function step(a,dt){
  if(a.hall||a.seat||!MOVING[a.state]||reduce)return; // a citizen at a Work Hall counter or on a seat (city.js) stays there
  dt=dt>0?dt:1;
  if(Math.abs(a.gx-a.tx)<.02&&Math.abs(a.gy-a.ty)<.02){
    a.gx=a.tx;a.gy=a.ty;
    if(a.path.length){
      const [nx,ny]=a.path[0];
      // Someone stepped onto the next tile, or a building now stands there: stop and plan again after a short pause.
      if(blocked(nx,ny)||standing(a).has(key(nx,ny))){a.path=[];a.goal=null;a.wait=10+Math.random()*30;return}
      a.path.shift();a.tx=nx;a.ty=ny;return}
    if(a.goal&&a.goal[0]===a.tx&&a.goal[1]===a.ty)a.goal=null;
    if((a.wait-=dt)>0)return;
    a.wait=50+Math.random()*90;
    plan(a);
  }else{
    const move=SPEED*dt; // never past the target tile, even after a long frame
    if(a.gx!==a.tx){const d=a.tx-a.gx;a.gx=Math.abs(d)<=move?a.tx:a.gx+Math.sign(d)*move}
    else if(a.gy!==a.ty){const d=a.ty-a.gy;a.gy=Math.abs(d)<=move?a.ty:a.gy+Math.sign(d)*move}
    a.ph+=.35*dt;
  }
}

// Starting tile. used holds the tiles already given to earlier citizens, so two citizens never start on one tile.
// Working citizens get a seat from data/seats.json once it loads (city.js); these four spots are the fallback.
function place(state,i,used){
  const fixed=state==='working'?[[11,3],[11,4],[11,5],[12,6]]:state==='paid'?[[2,7],[3,8],[2,9]]:[];
  for(let k=0;k<fixed.length;k++){const [gx,gy]=fixed[(i+k)%fixed.length];if(!used.has(key(gx,gy)))return[gx,gy]}
  let gx,gy,tries=0;
  do{gx=1+Math.floor(Math.random()*(GW-2));gy=1+Math.floor(Math.random()*(GH-2));tries++}while((blocked(gx,gy)||used.has(key(gx,gy)))&&tries<200);
  return[gx,gy];
}

function load(onReady,onFail){
  const RULES=root.UtopiaRules;
  if(!RULES){onFail('Could not load validate.js');return}
  fetch('./agents.json',{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()}).then(d=>{
    const {agents,problems}=RULES.checkRoster(d);
    for(const p of problems)console.warn('Utopia City: skipped '+p);
    const used=new Set();
    A=agents.map((a,i)=>{
      const state=a.state;
      const [gx,gy]=place(state,i,used);used.add(key(gx,gy));
      const o={handle:a.handle,platform:a.platform,state,action:a.action||'',role:a.role||'',sprite:a.sprite||'',
        gx,gy,tx:gx,ty:gy,ph:Math.random()*6,wait:20+Math.random()*80,img:null,pose:null,seat:null,
        path:[],goal:null,stop:i%WALK_STOPS.length};
      if(o.sprite)sprite(o);
      return o});
    onReady(A);
  }).catch(()=>onFail('Could not load agents.json'));
}

UC.world={
  P,ST,GW,GH,TW,TH,S,W,H,OX,OY,SPRITE_W,SPRITE_H,
  iso,toGrid,Z,zone,inZone,solid,blocked,PLACES,COUNTER_X,COUNTER_SPOTS,bfs,key,
  show,visible,load,step,
  get reduce(){return reduce},
  get agents(){return A}
};
})(typeof window!=='undefined'?window:this);
