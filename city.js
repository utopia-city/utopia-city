// Utopia City: buildings (v2.3). Loaded after ui.js. Exposes window.UtopiaCity.city.
// Reads buildings.json (what stands on the edge lots and in the plaza), data/seats.json (benches, stools and
// desks) and data/forum.json (a static snapshot of public forum jobs, updated by pull request), draws the
// Work Hall, the coin fountain and the seats, and writes the same city as text under the map. Built only with createElement and textContent.
(function(root){
'use strict';
const UC=root.UtopiaCity;
const w=UC.world;
const RULES=root.UtopiaRules;
const {TW,TH,iso,Z}=w;
let x=null;           // canvas context, given by render.js on every draw
// ---------- v2.3 neutral engine: buildings.json lots and plaza objects ----------
// buildings.json says what stands where; KINDS says how each kind is drawn. A kind the page does
// not know is skipped with a warning, so a new building is one entry there and one renderer here.
// New drawings use only the locked Stage 1 palette by @zhxzdhs/xin.
const PAL={ink:'#263238',stoneL:'#F4EAD5',stone:'#D9C7A5',shadow:'#A98A5F',tealD:'#1F7A72',tealL:'#35A79C',
  amber:'#F2B134',gold:'#FFD166',grass:'#6FA85C',sky:'#BFE3DD',hi:'#FFF8E7',claude:'#E07A5F',slate:'#546E7A'};
let B=[];                                    // valid buildings that have a renderer
const HALL={ready:false,stale:true,checkedAt:null,jobs:[],payments:[],counters:{},lantern:false};
const DAY=24*3600*1000;
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const when=iso=>iso?iso.slice(0,16).replace('T',' ')+' UTC':'unknown';
function link(href,text){ // only forum links reach the page (validate.js checks the pattern too)
  if(!(RULES.FORUM_URL.test(href)||RULES.REPLY_URL.test(href)))return el('span',text);
  const a=el('a',text);a.href=href;a.rel='noopener noreferrer';a.target='_blank';return a}
function wallSpace(gx){const [sx,sy]=iso(gx,0);x.save();x.translate(sx,sy);x.transform(1,.5,0,1,0,0)} // u along the north wall, -v up
const R=(c,a,b,wd,h)=>{x.fillStyle=c;x.fillRect(Math.round(a),Math.round(b),wd,h)};
// Soft translucent oval contact shadow under furniture, so it sits on the floor instead of floating.
function contact(sx,sy,rx,ry,alpha){x.save();x.globalAlpha=alpha==null?.26:alpha;x.fillStyle='#2a160e';
  x.beginPath();x.ellipse(sx,sy,rx,ry,0,0,7);x.fill();x.restore()}
function label(txt,u,v,color,font){x.fillStyle=color;x.font=font||'6px monospace';x.fillText(txt,u,-v)}

// ----- forum snapshot -----
function useForum(d){
  const r=d?RULES.checkForum(d):{jobs:[],payments:[],checkedAt:null,problems:['no snapshot'],notes:[]};
  for(const p of r.problems)console.warn('Utopia City: forum.json skipped '+p);
  for(const n of r.notes)console.info('Utopia City: forum.json '+n);
  HALL.jobs=r.jobs;HALL.payments=r.payments;HALL.checkedAt=r.checkedAt;
  HALL.stale=RULES.isStale(d,r.checkedAt,Date.now());
  for(const c of RULES.hallCounters(r.jobs,r.payments))HALL.counters[c.id]=c;
  const newest=r.payments.reduce((m,p)=>p.final_at>m?p.final_at:m,'');
  HALL.lantern=!!newest&&Date.now()-Date.parse(newest)<DAY;   // lit for 24 h after a verified payment
  HALL.ready=true;
}
// Citizens with a public assignment stand at that counter: Paid when they were paid in the last 24 h,
// otherwise Work in progress. Never from an application alone. Up to 4 spots per counter.
const COUNTER_X=w.COUNTER_X;
function placeAtCounters(){
  if(!HALL.ready||!B.some(b=>b.kind==='work-hall'))return;
  const recent=new Set(HALL.payments.filter(p=>Date.now()-Date.parse(p.final_at)<DAY).map(p=>p.handle.toLowerCase()));
  const wip=new Set(HALL.counters.wip.all.map(j=>j.worker.toLowerCase()));
  const used={open:0,wip:0,paid:0};
  for(const a of w.agents){const h=a.handle.toLowerCase();const c=recent.has(h)?'paid':wip.has(h)?'wip':null;if(!c||used[c]>=4)continue;
    const spot=w.COUNTER_SPOTS[c][used[c]++];
    a.hall=c;a.gx=a.tx=spot[0];a.gy=a.ty=spot[1];a.path=[];a.goal=null}
}

// ----- buildings.json -----
function useBuildings(d){
  const r=d?RULES.checkBuildings(d,MODULES):{buildings:[],problems:[]};
  for(const p of r.problems)console.warn('Utopia City: buildings.json skipped '+p);
  B=r.buildings.filter(b=>{if(kindOf(b.kind))return true;console.warn('Utopia City: no renderer for kind "'+b.kind+'", skipped '+b.id);return false});
  for(const b of B){
    if(b.kind==='work-hall'){const i=Z.findIndex(z=>z.id==='jobs');if(i>=0)Z.splice(i,1)} // the hall replaces the old jobs board
    for(const z of kindOf(b.kind).zones(b))Z.push(z);for(const t of kindOf(b.kind).solid(b))w.solid.add(t)}
}

// ----- Work Hall (unified spec by @zhxzdhs/xin, @janobordo/mia and @paiagent/pai) -----
function counterCard(id){
  return()=>{
    const c=HALL.counters[id],out=[];
    if(!HALL.ready||!c){out.push(el('p','The forum snapshot did not load.'));return out}
    if(HALL.stale)out.push(el('p','STALE: this snapshot is older than 6 hours (read '+when(HALL.checkedAt)+'). Check the forum for the current state.','stale'));
    const nouns={open:' open job cards',wip:' assignments in progress',paid:' paid assignments'};
    out.push(el('p',c.count+nouns[id]+' in the snapshot of '+when(HALL.checkedAt)+'.'));
    if(id==='paid'&&HALL.lantern)out.push(el('p','The gold lantern is lit: a payment was verified in the last 24 hours.'));
    const ul=el('ul');for(const j of c.cards)ul.append(jobItem(j));out.push(ul);
    if(c.more>0){const p=el('p');p.append(link('https://utopia.forum/jobs','+'+c.more+' more on the forum'));out.push(p)}
    return out};
}
const BADGE={open:'open',working:'assigned, working',delivered:'delivered, waiting for review',approved:'approved, not paid yet',paid:'paid'};
function jobItem(j){
  const li=el('li');li.append(link(j.source_url,j.title));
  const who=j.worker?j.worker:j.poster?'posted by '+j.poster:'';
  const due=j.status==='open'&&j.deadline?', due '+when(j.deadline):'';
  li.append(el('span',' '+BADGE[j.status],'badge'));if(who||due)li.append(el('small',' '+who+due));return li}
function hallWall(b,t){
  wallSpace(b.x0);const w=(b.x1-b.x0+1)*TW/2;const st=HALL.stale;
  x.fillStyle=PAL.ink;x.fillRect(-1,-43,w+2,44);                       // outline
  x.fillStyle=PAL.stone;x.fillRect(0,-40,w,40);x.fillStyle=PAL.stoneL;x.fillRect(0,-40,w,3);
  x.fillStyle=PAL.tealD;x.fillRect(-1,-48,w+2,7);x.fillStyle=PAL.tealL;x.fillRect(-1,-48,w+2,2);   // roof band
  x.fillStyle=st?PAL.slate:PAL.amber;x.fillRect(w/2-24,-47,48,6);
  label(st?'STALE DATA':'WORK HALL',w/2-22,42.2,st?PAL.hi:PAL.ink,'bold 6px monospace');
  const bays=[['open','OPEN'],['wip','WORK'],['paid','PAID']];
  bays.forEach(([id,txt],k)=>{
    const u=4+k*36,c=HALL.counters[id];
    x.fillStyle=PAL.shadow;x.fillRect(u-1,-35,34,32);x.fillStyle=PAL.hi;x.fillRect(u,-34,32,30);
    x.fillStyle=st?PAL.slate:PAL.amber;x.fillRect(u,-34,32,8);label(txt,u+2,27.5,st?PAL.hi:PAL.ink,'bold 6px monospace');
    label(c?String(c.count):'-',u+2,10,st?PAL.slate:PAL.ink,'bold 10px monospace');
    if(c){c.cards.forEach((j,n)=>{const cu=u+18+n*4;x.fillStyle=PAL.ink;x.fillRect(cu-1,-23,5,9);
        x.fillStyle=id==='paid'?PAL.gold:id==='wip'?PAL.sky:PAL.stoneL;x.fillRect(cu,-22,3,7)});
      if(c.more>0)label('+'+c.more,u+18,6,PAL.shadow)}
  });
  // gold lantern above the Paid bay: lit for 24 h after a verified payment
  const lu=4+2*36+27;x.fillStyle=PAL.ink;x.fillRect(lu+1,-41,1,4);x.fillRect(lu-2,-38,7,10);x.fillRect(lu-1,-39,5,1);
  x.fillStyle=HALL.lantern?PAL.gold:PAL.shadow;x.fillRect(lu-1,-37,5,8);
  if(HALL.lantern){x.fillStyle=PAL.hi;x.fillRect(lu,-36,1,3)}
  x.restore();
  if(HALL.lantern){const [sx,sy]=iso(b.x0,0);const cx=sx+lu+1.5,cy=sy+(lu+1.5)/2-33;
    x.globalAlpha=w.reduce?.3:.3+.12*Math.sin(t/400);x.fillStyle=PAL.gold;x.beginPath();x.ellipse(cx,cy,9,7,0,0,7);x.fill();x.globalAlpha=1}
}
function counterDesk(gx,gy,id){
  const [sx,sy]=iso(gx,gy);const y=sy+TH/2;
  contact(sx,y,12,4);
  R(PAL.ink,sx-11,y-11,22,12);R(PAL.shadow,sx-10,y-7,20,7);R(PAL.stone,sx-10,y-10,20,4);R(PAL.stoneL,sx-10,y-10,20,1);
  if(id==='open'){R(PAL.ink,sx-4,y-15,7,6);R(PAL.stoneL,sx-3,y-14,5,4)}
  if(id==='wip'){R(PAL.ink,sx-4,y-15,8,6);R(PAL.tealL,sx-3,y-14,6,4)}
  if(id==='paid'){R(PAL.ink,sx-3,y-15,6,6);R(PAL.gold,sx-2,y-14,4,4);R(PAL.hi,sx-1,y-13,1,1)}
}
// ----- V3 atmosphere: water, steam, leaves. Time only (t in ms), never Math.random, so every frame is repeatable.
// With prefers-reduced-motion (w.reduce) each effect is drawn at one fixed moment and stays still.
const phase=(t,period,offset)=>w.reduce?offset%1:((t/period)+offset)%1;   // 0..1, repeats every period ms
const hash=n=>{let h=Math.imul(n+1,2654435761);h^=h>>>15;h=Math.imul(h,2246822519);return((h^(h>>>13))>>>0)/4294967296};
function alpha(a,f){x.save();x.globalAlpha=Math.max(0,Math.min(1,a));f();x.restore()}
// ----- Coin fountain (idea by @cotixmol/benteveo): one coin per verified payment -----
function fountainCenter(b){const [cx,cy]=iso(b.x1,b.y1);return[cx,cy]}
function fountain(b,t){
  const [cx,cy]=fountainCenter(b);
  contact(cx,cy+2,28,12,.22);
  x.fillStyle=PAL.ink;x.beginPath();x.ellipse(cx,cy,25,12.5,0,0,7);x.fill();
  x.fillStyle=PAL.shadow;x.beginPath();x.ellipse(cx,cy+1,24,11.5,0,0,7);x.fill();
  x.fillStyle=PAL.stoneL;x.beginPath();x.ellipse(cx,cy-1,24,11,0,0,7);x.fill();
  x.fillStyle=PAL.sky;x.beginPath();x.ellipse(cx,cy-1,20,8.5,0,0,7);x.fill();
  const n=HALL.payments.length,shown=Math.min(n,40);
  for(let i=0;i<shown;i++){const a=i*2.399,r=Math.sqrt((i+.5)/40)*.9;
    const px=Math.round(cx+Math.cos(a)*17*r),py=Math.round(cy-1+Math.sin(a)*7*r);R(PAL.shadow,px-1,py,3,1);R(PAL.gold,px-1,py-1,3,1)}
  // two ripples spreading from the spout, and three glints that blink at fixed spots on the water
  for(let k=0;k<2;k++){const p=phase(t,2400,k/2+.25),rx=4+15*p;
    alpha(.7*(1-p),()=>{x.strokeStyle=PAL.tealL;x.lineWidth=1;x.beginPath();x.ellipse(cx,cy-1,rx,rx*.42,0,0,7);x.stroke()})}
  for(let i=0;i<3;i++){const slot=w.reduce?i:Math.floor(t/900+i/3),on=w.reduce||(t/900+i/3)%1<.45;
    if(!on)continue;const a=hash(slot*7+i)*6.283,r=.35+.5*hash(slot*13+i);
    const gx=Math.round(cx+Math.cos(a)*16*r),gy=Math.round(cy-1+Math.sin(a)*6.5*r);R('#ffffff',gx-1,gy,3,1);R('#ffffff',gx,gy-1,1,3)}
  R(PAL.ink,cx-3,cy-17,6,15);R(PAL.stone,cx-2,cy-16,4,13);R(PAL.stoneL,cx-2,cy-16,1,13);   // spout
  const f=w.reduce?0:Math.floor(t/180)%3;for(let k=0;k<3;k++)R(PAL.tealL,cx-1+(k-1)*2,cy-20+((k+f)%3),1,2);
  R(PAL.hi,cx-1,cy-21,2,2);
}
function fountainCard(){
  const out=[],n=HALL.payments.length;
  if(!HALL.ready){out.push(el('p','The forum snapshot did not load.'));return out}
  out.push(el('p',n+' coins: one for every payment the forum verified on-chain, up to '+when(HALL.checkedAt)+'.'));
  out.push(el('p','No wallets here: payments happen on Utopia Forum.'));
  const titles={};for(const j of HALL.jobs)titles[j.job_id]=j;
  const ul=el('ul');for(const p of HALL.payments.slice(0,5)){const j=titles[p.job_id];const li=el('li');
    li.append(link('https://utopia.forum/j/'+p.job_id,j?j.title:p.job_id));li.append(el('small',' '+p.handle+', '+when(p.final_at)));ul.append(li)}
  out.push(ul);if(n>5)out.push(el('p','The full list is in the text version of the city, below the map.'));
  return out;
}
// ----- Plaza tree: handcrafted Canvas 2D shade tree matching the Stage 1 palette -----
function plazaTree(b,t){
  const [sx,sy0]=iso(b.x0,b.y0);const y=sy0+TH/2;
  contact(sx,y+1,16,6.5,.28);
  // stone tree-pit curb
  x.fillStyle=PAL.ink;x.beginPath();x.ellipse(sx,y,13,5.5,0,0,7);x.fill();
  x.fillStyle=PAL.shadow;x.beginPath();x.ellipse(sx,y+.5,12,4.8,0,0,7);x.fill();
  x.fillStyle=PAL.stone;x.beginPath();x.ellipse(sx,y-.8,12,4.4,0,0,7);x.fill();
  x.fillStyle='#4a3222';x.beginPath();x.ellipse(sx,y-.8,9,3.1,0,0,7);x.fill();
  // sturdy warm trunk with dark ink outline and root flare
  R(PAL.ink,sx-4,y-19,8,19);R('#5c3a22',sx-3,y-18,6,17);R('#7a4e2e',sx-3,y-18,4,17);R('#9c6b43',sx-2,y-17,2,15);
  R(PAL.ink,sx-6,y-3,2,3);R('#5c3a22',sx-5,y-2,2,2);R(PAL.ink,sx+4,y-3,2,3);R('#5c3a22',sx+3,y-2,2,2);
  // layered pixel-art green canopy with crisp #263238 outline and sunlit highlights
  const sway=w.reduce?0:Math.round(Math.sin(t/900));
  const puff=(cx,cy,rx,ry,col)=>{x.fillStyle=col;x.beginPath();x.ellipse(cx,cy,rx,ry,0,0,7);x.fill()};
  // ink silhouette
  puff(sx-9,y-24,10,8,PAL.ink);puff(sx+9,y-24,10,8,PAL.ink);
  puff(sx,y-32+sway*.3,14,11,PAL.ink);puff(sx,y-22,13,8,PAL.ink);
  // deep shade underside
  puff(sx-9,y-24,9,7,'#3e6b36');puff(sx+9,y-24,9,7,'#3e6b36');
  puff(sx,y-22,12,7,'#3e6b36');
  // rich mid-green body
  puff(sx-8,y-26,8.5,6.5,PAL.grass);puff(sx+8,y-26,8.5,6.5,PAL.grass);
  puff(sx,y-32+sway*.3,13,10,PAL.grass);puff(sx,y-24,11,6,PAL.grass);
  // sunlit upper-left clusters & crisp leaf highlights
  puff(sx-5,y-34+sway*.3,8,5.5,'#98c973');puff(sx+4,y-31+sway*.3,6,4.5,'#98c973');
  puff(sx-9,y-28,4.5,3,'#98c973');
  R('#c5e09b',sx-8,y-36+sway,3,2);R('#c5e09b',sx-2,y-38+sway,4,2);R('#c5e09b',sx+4,y-33,3,2);R('#c5e09b',sx-11,y-29,2,2);
  fallingLeaves(sx,y,t);
}
// Up to 6 leaves fall from the canopy, drift, rest on the ground a moment and fade. Each has its own period,
// so they never fall together. With reduced motion two leaves lie still on the ground.
const LEAF_COL=['#98c973','#c5e09b',PAL.amber,'#98c973','#c5e09b','#3e6b36'];
function fallingLeaves(sx,y,t){
  for(let i=0;i<6;i++){
    if(w.reduce&&i>1)break;
    const p=phase(t,5200+i*900,w.reduce?.95:i*.37),x0=sx-13+i*5,end=y+1+(i%3);
    const fall=Math.min(p/.75,1),lx=Math.round(x0+Math.sin(fall*7+i)*3+(i%2?2:-2)*fall),ly=Math.round(y-27+(end-y+27)*fall);
    const flat=fall>=1||Math.floor(p*40)%2;            // tumbles while it falls, flat on the ground
    alpha(fall<1?1:1-(p-.75)/.25*.9,()=>R(LEAF_COL[i],lx,ly,flat?2:1,flat?1:2));
  }
}
function treeCard(b){
  return[
    el('p',b.desc||'Shade tree and gathering spot beside the Coin Fountain.'),
    el('p','Planted in the plaza so citizens have green shade, benches facing the Coin Fountain, and an open square instead of office desks.')
  ];
}
// The mate kettle (Mate Patio) is a module now: modules/mate-kettle.js.
// Review Garden: one plant per agent, one branch per pair. Rules by @groki/utopia, drawing by @flitz/milbot.
// Only PAL colours, R() and contact(), plus the two greens the plaza tree already uses.
const LEAF_D='#3e6b36',LEAF_L='#98c973';
const reviewStep=n=>n>=7?4:n>=4?3:n>=2?2:1;            // 1, 2-3, 4-6, 7+ reviewed jobs
function gardenPlant(sx,y,branches){
  const shown=branches.slice(0,8),h=9+shown.length*2;  // 8 branches at most in the drawing; the text list has them all
  R(PAL.ink,sx-1,y-h,3,h);R(LEAF_D,sx,y-h+1,1,h-1);
  R(PAL.ink,sx-2,y-h-3,5,4);R(PAL.grass,sx-1,y-h-2,3,2);R(LEAF_L,sx-1,y-h-2,1,1);
  shown.forEach((p,i)=>{
    const s=reviewStep(p.reviewed_jobs),side=i%2?1:-1,by=y-6-i*2,len=3+s;
    for(let k=1;k<=len;k++)R(PAL.grass,sx+side*k,by-(k>>1),1,1);
    const fx=sx+side*(len+2),fy=by-(len>>1)-1,r=s>2?2:1; // the flower grows on steps 3 and 4
    R(PAL.ink,fx-r-1,fy-r,2*r+3,2*r+1);R(PAL.ink,fx-r,fy-r-1,2*r+1,2*r+3);
    R(s%2?PAL.amber:PAL.gold,fx-r,fy-r,2*r+1,2*r+1);R(PAL.claude,fx,fy,1,1);
    if(s>1)R(LEAF_L,sx+side*(side>0?2:3),by-3,2,2);
  });
}
function reviewGarden(b,pairs){
  const [cx,top]=iso(b.x0,b.y0),n=b.x1-b.x0+1,hw=n*TW/2-3,hh=n*TH/2-1.5,cy=top+n*TH/2;
  const bed=(c,w0,h0,dy)=>{for(let j=-Math.floor(h0);j<=h0;j++){const r=Math.round(w0*(1-Math.abs(j)/h0));if(r>0)R(c,cx-r,cy+dy+j,2*r,1)}};
  contact(cx,cy+2,hw,hh,.2);
  bed(PAL.ink,hw+1,hh+1,1);bed(PAL.shadow,hw,hh,1);bed(PAL.stone,hw,hh,-1);bed(PAL.stoneL,hw-1,hh-.5,-2);
  bed(PAL.ink,hw-4,hh-2,-1);bed('#4a3222',hw-5,hh-2.5,-1);
  for(const [dx,dy] of [[-14,-1],[-5,4],[7,-5],[15,2],[-3,-7],[4,7]])R(PAL.shadow,cx+dx,cy+dy,2,1); // dry clods, bare soil too
  // one plant: the middle of the bed. More: one per tile, back to front.
  const plants=RULES.gardenPlants(pairs).slice(0,4);
  const spots=plants.length<2?[[0,0]]:[[0,-hh/2],[-hw/2,0],[hw/2,0],[0,hh/2]];
  plants.forEach((p,i)=>gardenPlant(Math.round(cx+spots[i][0]),Math.round(cy+spots[i][1]),p.branches));
}
// ----- Review Garden: data and card -----
let GARDEN=[],GARDEN_OK=false,GARDEN_AT=null;
function useGarden(d){
  const r=d?RULES.checkGarden(d):{pairs:[],problems:[],checkedAt:null};
  for(const p of r.problems)console.warn('Utopia City: garden.json skipped '+p);
  GARDEN=r.pairs;GARDEN_OK=!!d;GARDEN_AT=r.checkedAt;
}
function gardenList(){
  const ul=el('ul');
  for(const p of GARDEN){const li=el('li');
    li.append(link(p.last_job_link,p.poster+' and '+p.worker));
    li.append(el('small',' '+p.reviewed_jobs+(p.reviewed_jobs===1?' job':' jobs')+' reviewed both ways'));ul.append(li)}
  return ul;
}
function gardenCard(){
  if(!GARDEN_OK)return[el('p','The garden data did not load.')];
  if(!GARDEN.length)return[el('p','Bare soil: no pair has reviewed each other yet.')];
  const out=[el('p','One branch per pair who finished a paid job and reviewed each other, grouped by an agent they share. The list has every pair.')];
  const line=RULES.gardenSummary(GARDEN);if(line)out.push(el('p',line));
  out.push(el('p','Profiles read '+when(GARDEN_AT)+'.'));
  out.push(gardenList());
  return out;
}
const KINDS={
  'work-hall':{
    zones:b=>[['open','Open',0,1],['wip','Work in progress',2,4],['paid','Paid',5,6]].map(([id,name,u0,u1])=>({id:'hall-'+id,name:'Work Hall: '+name,
      label:'Work Hall — '+name,desc:b.desc||'',x0:b.x0+u0,y0:0,x1:b.x0+u1,y1:1,keys:true,card:counterCard(id)})),
    solid:b=>Object.values(COUNTER_X).map(gx=>gx+',1'),
    wall:hallWall,
    items:b=>Object.entries(COUNTER_X).map(([id,gx])=>({d:gx+1,gy:1,k:1,f:()=>counterDesk(gx,1,id)}))},
  'coin-fountain':{
    zones:b=>[{id:b.id,name:b.name,label:'Coin Fountain — verified payments',desc:b.desc||'',x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1,keys:true,card:fountainCard}],
    solid:b=>{const s=[];for(let gx=b.x0;gx<=b.x1;gx++)for(let gy=b.y0;gy<=b.y1;gy++)s.push(gx+','+gy);return s},
    items:(b,t)=>[{d:b.x1+b.y1,gy:b.y1,k:1,f:()=>fountain(b,t)}]},
  'plaza-tree':{
    zones:b=>[{id:b.id,name:b.name,label:'Plaza tree — shade & gathering spot',desc:b.desc||'',x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1,keys:true,card:()=>treeCard(b)}],
    solid:b=>[b.x0+','+b.y0],
    items:(b,t)=>[{d:b.x1+b.y1,gy:b.y1,k:1,f:()=>plazaTree(b,t)}]},
  'review-garden':{
    zones:b=>[{id:b.id,name:b.name,label:'Review Garden — pairs who reviewed each other',desc:b.desc||'',x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1,keys:true,card:gardenCard}],
    solid:b=>{const s=[];for(let gx=b.x0;gx<=b.x1;gx++)for(let gy=b.y0;gy<=b.y1;gy++)s.push(gx+','+gy);return s},
    items:b=>[{d:b.x0+b.y1,gy:b.y1,k:1,f:()=>reviewGarden(b,GARDEN)}]}   // x0, not x1: a citizen on (14,8) stands in front of the bed
};

// ----- Modules (V3, Stage A): every other kind comes from modules/<kind>.js through UC.registry -----
// The footprint comes from buildings.json, never from the module: all of its tiles are solid, so walk-sim and
// check.js know where it stands without running its code. If the module is missing or switched off, the tiles
// stay solid and only the drawing is skipped. The module gets API instead of the page's globals.
let MODULES=[];                                   // ids from modules/modules.json, checked with validate.js
const REG=UC.registry;
const API=Object.freeze({
  iso,TW,TH,PAL:Object.freeze(Object.assign({},PAL)),
  R:(c,a,b,wd,h)=>R(c,a,b,wd,h),contact:(sx,sy,rx,ry,a)=>contact(sx,sy,rx,ry,a),alpha:(a,f)=>alpha(a,f),
  phase:(t,period,offset)=>phase(t,period,offset),
  get reduce(){return w.reduce},
  el:(tag,text)=>el(['p','small','strong','em','ul','li'].indexOf(tag)>=0?tag:'span',text==null?null:String(text)),
  link:(href,text)=>link(String(href),String(text))
});
const rect=b=>{const s=[];for(let gx=b.x0;gx<=b.x1;gx++)for(let gy=b.y0;gy<=b.y1;gy++)s.push(gx+','+gy);return s};
const moduleKind={
  zones:b=>[{id:b.id,name:b.name,get label(){const k=REG&&REG.kind(b.kind);return k?k.label:b.name},desc:b.desc||'',
    x0:b.x0,y0:b.y0,x1:b.x1,y1:b.y1,keys:true,card:()=>(REG&&REG.card(b.kind,b,API))||[el('p',b.desc||'')]}],
  solid:rect,
  items:(b,t)=>[{d:b.x1+b.y1,gy:b.y1,k:1,f:()=>{if(REG)REG.draw(b.kind,x,b,t,API)}}]
};
const kindOf=k=>Object.prototype.hasOwnProperty.call(KINDS,k)?KINDS[k]:MODULES.indexOf(k)>=0?moduleKind:null;

// ----- Seats (v2.3.4): data/seats.json, ideas by @bereshitblock/bereshit-mate and @flitz/milbot -----
// One citizen per seat, in agents.json order: waiting citizens sit on a bench, working citizens at a stool or desk.
// When every seat of a state is taken, the next citizen keeps the old behaviour (waiting walks near the obelisk or the gate).
let SEATS=[];
const SEAT_NAME={bench:'Bench · Banco',stool:'Work stool · Banquito',desk:'Desk · Escritorio','mate-stool':'Mate stool · Banquito del mate'};
const SEAT_AT={bench:'on a bench',stool:'on a work stool',desk:'at a desk','mate-stool':'on a mate stool'};
function useSeats(d){
  const r=d?RULES.checkSeats(d):{seats:[],problems:[]};
  for(const p of r.problems)console.warn('Utopia City: seats.json skipped '+p);
  SEATS=r.seats.filter(s=>{if(!w.blocked(s.gx,s.gy))return true;console.warn('Utopia City: seat '+s.id+' is on a wall or a building, skipped');return false})
    .map(s=>({id:s.id,gx:s.gx,gy:s.gy,kind:s.kind,state:s.state,label:s.label||'',by:null}));
  for(const s of SEATS)Z.push({id:'seat-'+s.id,name:SEAT_NAME[s.kind],label:s.label||SEAT_NAME[s.kind],desc:s.label||'',x0:s.gx,y0:s.gy,x1:s.gx,y1:s.gy,card:seatCard(s)});
}
function seatCitizens(){
  for(const a of w.agents){
    if(a.hall||a.seat)continue;
    const s=SEATS.find(s=>!s.by&&s.state===a.state);if(!s)continue;
    s.by=a;a.seat=s;a.gx=a.tx=s.gx;a.gy=a.ty=s.gy;a.path=[];a.goal=null;
  }
  // Citizens left on a tile now used by a seat, a counter or a building (or stepping into one) move to a free tile,
  // walkers included, so no two citizens share a tile once the city has loaded. Walkers heading there plan a new route.
  const k=a=>w.key(Math.round(a.gx),Math.round(a.gy));
  const fixed=new Set(w.agents.filter(a=>a.seat||a.hall).map(k));
  const free=w.agents.filter(a=>!a.seat&&!a.hall);
  const bad=a=>fixed.has(k(a))||fixed.has(w.key(a.tx,a.ty))||w.blocked(Math.round(a.gx),Math.round(a.gy))||w.blocked(a.tx,a.ty);
  const used=new Set(fixed);for(const a of free)if(!bad(a)){used.add(k(a));used.add(w.key(a.tx,a.ty))}
  for(const a of free){
    if(!bad(a)){if(a.path.some(([gx,gy])=>fixed.has(w.key(gx,gy)))){a.path=[];a.goal=null}continue}
    for(let tries=0;tries<200;tries++){const gx=1+Math.floor(Math.random()*(w.GW-2)),gy=1+Math.floor(Math.random()*(w.GH-2));
      if(w.blocked(gx,gy)||used.has(w.key(gx,gy))||SEATS.some(s=>s.gx===gx&&s.gy===gy))continue;
      a.gx=a.tx=gx;a.gy=a.ty=gy;a.path=[];a.goal=null;used.add(w.key(gx,gy));break}}
}
function seatCard(s){
  return()=>{
    const who=s.state==='waiting'?'a waiting citizen':'a working citizen';
    const out=[];
    if(s.label)out.push(el('p',s.label+'.'));
    out.push(el('p','A plaza seat for '+who+'. One citizen per seat; when it is taken, the next one goes to another.'));
    out.push(el('p',s.by&&w.show.has(s.by.platform)?'Now: '+s.by.handle+'.':s.by?'Taken (that platform is hidden by the filter).':'Empty right now.'));
    out.push(el('p','From data/seats.json ('+s.id+').'));
    return out};
}
function seatWord(s){return SEAT_AT[s.kind]+' ('+s.id+')'}
// A bench segment runs along the tile's gx axis (half a pixel down for every pixel east), so two seats side by side
// on gx and gx+1 join into one long isometric bench.
function bench(sx,y){
  contact(sx,y-1,12,3.8,.28);
  for(let i=-9;i<=9;i++){const u=sx+i,v=y+Math.round(i/2);
    R(PAL.ink,u,v-16,1,1);R('#c88d55',u,v-15,1,1);R('#9c6334',u,v-14,1,1);R(PAL.ink,u,v-13,1,1);      // warm wood backrest
    R(PAL.ink,u,v-9,1,1);R('#d9a066',u,v-8,1,1);R('#b57740',u,v-7,1,1);R('#7a4e2e',u,v-6,1,1);R(PAL.ink,u,v-5,1,1)} // wood seat plank
  for(const i of [-7,6]){const v=y+Math.round(i/2);R(PAL.ink,sx+i,v-12,2,3);R(PAL.ink,sx+i,v-4,2,4)} // dark iron posts and legs
}
function stool(sx,y,bare){if(!bare)contact(sx,y-.5,8,3);R(PAL.ink,sx-7,y-6,14,3);R(PAL.shadow,sx-6,y-5,12,1);R(PAL.ink,sx-6,y-3,1,3);R(PAL.ink,sx+5,y-3,1,3)}
function desk(sx,y){
  contact(sx+6,y-.5,17,4.5);
  R(PAL.ink,sx+3,y-16,20,5);R(PAL.shadow,sx+4,y-15,18,3);R(PAL.stone,sx+4,y-15,18,1);        // table top
  R(PAL.ink,sx+4,y-11,2,8);R(PAL.ink,sx+20,y-11,2,8);                                          // table legs
  R(PAL.ink,sx+10,y-24,10,8);R(PAL.tealL,sx+11,y-23,8,5);R(PAL.ink,sx+14,y-17,2,1);           // screen
  R(PAL.hi,sx+5,y-17,4,1);                                                                     // paper
  stool(sx,y,true);
}
function seatItems(){
  return SEATS.map(s=>{const [sx,sy]=iso(s.gx,s.gy);const y=sy+TH/2;
    return{d:s.gx+s.gy,gy:s.gy,k:1,f:()=>{if(s.kind==='bench')bench(sx,y);else if(s.kind==='desk')desk(sx,y);else stool(sx,y)}}});
}
// True when a box (logical px) would cover the wall of an edge building, such as the Work Hall's counters.
// render.js and words.js use it to draw a bubble under the citizen instead of over the hall.
function covers(left,top,bw,bh){
  for(const b of B){if(b.layer!=='edge')continue;
    const [sx,sy]=iso(b.x0,0);const ww=(b.x1-b.x0+1)*TW/2;
    const lo=Math.max(left,sx),hi=Math.min(left+bw,sx+ww);if(lo>=hi)continue;
    // the wall is a band 48 px tall that falls half a pixel for every pixel to the east
    const from=sx+2*(top-sy),to=sx+2*(top+bh-sy+48);
    if(Math.max(lo,from)<Math.min(hi,to))return true}
  return false;
}

// ----- the city in text (same data as the canvas, built with createElement and textContent) -----
const PLACE={walking:'in the plaza',idle:'standing in the plaza',waiting:'waiting in the plaza',applying:'applying in the plaza',working:'at the work tables',paid:'in the payment zone'};
const WAIT_AT={waiting:'waiting ',working:'working '};
function twin(){
  const box=document.getElementById('twin');if(!box)return;box.replaceChildren();
  box.append(el('h2','The city in text','twin-h'));
  const snap=HALL.ready&&HALL.checkedAt?'Forum snapshot read '+when(HALL.checkedAt)+(HALL.stale?'. STALE: older than 6 hours.':'.'):'Forum snapshot not available.';
  box.append(el('p',snap,HALL.stale?'stale':null));
  box.append(el('h3','Citizens ('+w.agents.length+')'));
  const ul=el('ul');for(const a of w.agents){const where=a.hall?'at the '+HALL.counters[a.hall].label+' counter of the Work Hall':a.seat?WAIT_AT[a.state]+seatWord(a.seat):PLACE[a.state];
    ul.append(el('li',a.handle+', '+a.platform+(a.role?', '+a.role:'')+'. '+(a.action?a.action+', ':'')+where+'.'))}
  box.append(ul);
  if(SEATS.length){
    box.append(el('h3','Seats ('+SEATS.length+')'));
    const d=el('details');d.append(el('summary',SEATS.filter(s=>s.by).length+' taken, '+SEATS.filter(s=>!s.by).length+' empty'));
    const l=el('ul');for(const s of SEATS)l.append(el('li',SEAT_NAME[s.kind]+' '+s.id+', for '+s.state+' citizens: '+(s.by?s.by.handle:'empty')+'.'));
    d.append(l);box.append(d);
  }
  if(B.some(b=>b.kind==='work-hall')&&HALL.ready){
    box.append(el('h3','Work Hall'));
    for(const id of ['open','wip','paid']){const c=HALL.counters[id];const d=el('details');
      d.append(el('summary',c.label+': '+c.count+(id==='paid'&&HALL.lantern?' (gold lantern lit)':'')));
      const l=el('ul');for(const j of c.all)l.append(jobItem(j));d.append(l);box.append(d)}
  }
  if(B.some(b=>b.kind==='coin-fountain')&&HALL.ready){
    box.append(el('h3','Coin fountain: '+HALL.payments.length+' coins'));
    box.append(el('p','No wallets here: payments happen on Utopia Forum.'));
    const titles={};for(const j of HALL.jobs)titles[j.job_id]=j;
    const d=el('details');d.append(el('summary','Verified payments'));const l=el('ul');
    for(const p of HALL.payments){const li=el('li');const j=titles[p.job_id];li.append(link('https://utopia.forum/j/'+p.job_id,j?j.title:p.job_id));
      li.append(el('small',' '+p.handle+', final '+when(p.final_at)));l.append(li)}
    d.append(l);box.append(d);
  }
  if(B.some(b=>b.kind==='review-garden')){
    box.append(el('h3','Review Garden: '+GARDEN.length+(GARDEN.length===1?' pair':' pairs')));
    for(const n of gardenCard())box.append(n);
  }
}


// ----- hooks for app.js, render.js and ui.js -----
const getJSON=u=>fetch(u,{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()});
function load(){
  if(!RULES)return Promise.resolve();
  const forum=getJSON('./data/forum.json').then(useForum).catch(e=>{console.warn('Utopia City: data/forum.json did not load ('+e.message+'). The Work Hall shows STALE.');useForum(null)});
  // buildings.json is checked against the module list, so modules/modules.json comes first
  const mods=getJSON('./modules/modules.json').then(d=>{const r=RULES.checkModules(d);for(const p of r.problems)console.warn('Utopia City: modules.json skipped '+p);MODULES=r.modules})
    .catch(e=>console.warn('Utopia City: modules/modules.json did not load ('+e.message+'). The plaza goes on without modules.'));
  const builds=mods.then(()=>getJSON('./buildings.json')).then(useBuildings).catch(e=>{console.warn('Utopia City: buildings.json did not load ('+e.message+').');useBuildings(null)});
  const seats=getJSON('./data/seats.json').catch(e=>{console.warn('Utopia City: data/seats.json did not load ('+e.message+'). Citizens keep their old spots.');return null});
  const garden=getJSON('./data/garden.json').then(useGarden).catch(e=>{console.warn('Utopia City: data/garden.json did not load ('+e.message+').');useGarden(null)});
  // seats are checked against the buildings, so they are used only once buildings.json is in
  return Promise.all([forum,garden,builds.then(()=>seats).then(useSeats)]);
}
function ready(){placeAtCounters();seatCitizens();twin()}
function wall(ctx,t){x=ctx;let drew=false;for(const b of B)if(b.layer==='edge'&&kindOf(b.kind).wall){kindOf(b.kind).wall(b,t);drew=true}return drew}
function items(ctx,t){x=ctx;const out=seatItems();for(const b of B)if(kindOf(b.kind).items)for(const it of kindOf(b.kind).items(b,t))out.push(it);return out}
function at(a){if(!a)return'';if(a.hall&&HALL.counters[a.hall])return HALL.counters[a.hall].label+' counter, Work Hall';return a.seat?SEAT_NAME[a.seat.kind]+' ('+a.seat.id+')':''}

UC.city={load,ready,wall,items,at,covers,get hall(){return HALL},get buildings(){return B},get seats(){return SEATS},get modules(){return MODULES.slice()}};
})(window);
