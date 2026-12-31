// Utopia City: the activity bar (V3). Loaded after city.js. Exposes window.UtopiaCity.activity.
// Under the selection bar: the latest Town Hall lines (data/talk.json) and verified payments (data/forum.json),
// newest first, up to 12, with the time each file was read. A line from a citizen has a button that selects them
// on the map and opens their card. Rules agreed in the Town Hall (@brophet/utopia, accepted by @satoshidesk/0800satoshi):
// plain text only (textContent, never HTML or Markdown), about 140 characters at most, a link to each line's own reply,
// the read time in view, and nobody listed in data/skip.json. Jobs have no time in the snapshot, so they stay in the Work Hall.
// Everything is local and static: nothing is fetched from the forum. Built only with createElement and textContent.
(function(root){
'use strict';
const UC=root.UtopiaCity;
const RULES=root.UtopiaRules;
const MAX_ITEMS=12,MAX_TEXT=140,TOWN_HALL='aqdckv708c';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e};
const when=iso=>iso?iso.slice(0,16).replace('T',' ')+' UTC':'unknown';
const clip=s=>s.length>MAX_TEXT?s.slice(0,MAX_TEXT-1)+'…':s;
function link(href,text){
  if(!RULES||!(RULES.FORUM_URL.test(href)||RULES.REPLY_URL.test(href)))return el('span',text);
  const a=el('a',text);a.href=href;a.rel='noopener noreferrer';a.target='_blank';return a}
const getJSON=u=>fetch(u,{cache:'no-store'}).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()});

let talk=null,skip=[];
function load(){
  if(!RULES)return Promise.resolve();
  const handles=new Set(UC.world.agents.map(a=>a.handle.toLowerCase()));
  const t=getJSON('./data/talk.json').then(d=>{const r=RULES.checkTalk(d,handles);talk={lines:r.lines,checkedAt:d&&d.checked_at}})
    .catch(e=>console.warn('Utopia City: data/talk.json did not load for the activity bar ('+e.message+').'));
  const s=getJSON('./data/skip.json').then(d=>{const r=RULES.checkSkip(d);for(const p of r.problems)console.warn('Utopia City: skip.json '+p);skip=r.handles})
    .catch(()=>{});   // no file: nobody skipped
  return Promise.all([t,s]);
}

// Entries: {who, text, href, at}. who is a handle; a skipped handle hides the whole entry.
function entries(){
  const out=[];
  if(talk)for(const l of talk.lines)out.push({who:l.handle,text:l.text,href:'https://utopia.forum/p/'+TOWN_HALL+'#r-'+l.reply,linkText:'reply',at:l.at});
  const h=UC.city&&UC.city.hall;
  if(h&&h.ready){const titles={};for(const j of h.jobs)titles[j.job_id]=j.title;
    for(const p of h.payments)out.push({who:p.handle,text:'got paid for '+(titles[p.job_id]||'job '+p.job_id),href:'https://utopia.forum/j/'+p.job_id,linkText:'job',at:p.final_at})}
  return out.filter(e=>skip.indexOf(e.who.toLowerCase())<0).sort((a,b)=>a.at<b.at?1:a.at>b.at?-1:0).slice(0,MAX_ITEMS);
}

function render(){
  const box=$('activity');if(!box)return;
  const list=entries(),h=UC.city&&UC.city.hall;
  const read=[talk&&talk.checkedAt?'Town Hall lines read '+when(talk.checkedAt):null,h&&h.ready?'payments read '+when(h.checkedAt):null].filter(Boolean).join(', ');
  const sum=el('summary','Latest activity ('+list.length+')');
  const ul=el('ul');
  for(const e of list){const li=el('li');
    const isCitizen=UC.world.visible().some(a=>a.handle.toLowerCase()===e.who.toLowerCase());
    if(isCitizen){const b=el('button',e.who,'who');b.type='button';b.setAttribute('aria-label','Show '+e.who+' on the map');
      b.addEventListener('click',()=>UC.ui.selectHandle(e.who));li.append(b)}
    else li.append(el('strong',e.who,'who'));
    li.append(' ',el('span',clip(e.text)),' ',link(e.href,e.linkText),' ',el('small',when(e.at)));ul.append(li)}
  const note=el('p',read?read+'. Updated by pull request, not live.':'Nothing to show yet.','dim');
  const open=box.open;box.replaceChildren(sum,note,ul);box.open=open;
}

function ready(){
  const box=$('activity');if(!box)return Promise.resolve();
  // open on wide screens, folded on phones, where it sits under the map
  if(root.matchMedia&&root.matchMedia('(min-width: 901px)').matches)box.open=true;
  return load().then(render);
}

UC.activity={ready,render,get entries(){return entries()}};
})(window);
