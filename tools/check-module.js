#!/usr/bin/env node
// Utopia City: the module linter (V3, Stage A). No dependencies. Run from the repo root:
//   node tools/check-module.js modules/plaza-cat.js [more files]
//   node tools/check-module.js                       every module listed in modules/modules.json
// A module runs with the same rights as the rest of the page, so this checks its text before a human reads it:
// it may use only the api it is given (modules/README.md), never the page's globals, the network or storage.
// It is a first filter, not a proof: Sherlock still reads every module line by line. Exits with 1 on any problem.
'use strict';
const fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const {FORUM_URL,REPLY_URL}=require('../validate.js');   // the same patterns link() uses on the page
const MAX_LINES=300,MAX_BYTES=12*1024,MAX_LINE=160;

// Words and calls a module never needs. Matched outside comments and strings, and also inside strings
// (a string can be turned into code or an address), except plain https://utopia.forum/ links.
const FORBIDDEN=[
  ['window',/\bwindow\b/],['document',/\bdocument\b/],['globalThis',/\bglobalThis\b/],['self',/\bself\b/],
  ['location',/\blocation\b/],['open(',/\bopen\s*\(/],['fetch',/\bfetch\b/],['XMLHttpRequest',/\bXMLHttpRequest\b/],
  ['WebSocket',/\bWebSocket\b/],['EventSource',/\bEventSource\b/],['sendBeacon',/\bsendBeacon\b/],['navigator',/\bnavigator\b/],
  ['import',/\bimport\b/],['require',/\brequire\b/],['eval',/\beval\b/],['Function',/\bFunction\b/],
  ['setTimeout',/\bsetTimeout\b/],['setInterval',/\bsetInterval\b/],['requestAnimationFrame',/\brequestAnimationFrame\b/],
  ['localStorage',/\blocalStorage\b/],['sessionStorage',/\bsessionStorage\b/],['indexedDB',/\bindexedDB\b/],['cookie',/\bcookie\b/],
  ['prototype',/\bprototype\b/],['__proto__',/__proto__/],['constructor',/\bconstructor\b/],
  ['href',/\bhref\b/],['src',/\bsrc\b/],['innerHTML',/\binnerHTML\b/],['outerHTML',/\bouterHTML\b/],['insertAdjacentHTML',/\binsertAdjacentHTML\b/],
  ['setAttribute',/\bsetAttribute\b/],['crypto',/\bcrypto\b/],['Date.now',/\bDate\s*\.\s*now\b/],['new Date',/\bnew\s+Date\b/],
  ['performance',/\bperformance\b/],['Math.random',/\bMath\s*\.\s*random\b/],['Worker',/\bWorker\b/],['postMessage',/\bpostMessage\b/],
  ['ethereum',/\bethereum\b/i],['wallet',/\bwallet\b/i],['private key',/private\s*key/i],['seed phrase',/seed\s*phrase/i],
  ['canvas',/\bcanvas\b/],['ownerDocument',/\bownerDocument\b/],['defaultView',/\bdefaultView\b/],
  ['parentNode',/\bparentNode\b/],['parentElement',/\bparentElement\b/],['getRootNode',/\bgetRootNode\b/],
  ['a property name in quotes inside [ ]',/[\w$)\]]\s*\[\s*['"`]/],['Object.assign',/\bObject\s*\.\s*(assign|defineProperty|setPrototypeOf|getPrototypeOf)\b/],
    ['join',/\bjoin\s*\(/],['concat',/\bconcat\s*\(/],['fromCharCode',/\bfromCharCode\b/],['fromCodePoint',/\bfromCodePoint\b/],
  ['atob',/\batob\b/],['btoa',/\bbtoa\b/],['an escape like \\u or \\x',/\\[ux]/],
  ['an endless loop',/\bwhile\s*\(\s*(true|1|!0|!false)\s*\)|\bfor\s*\(\s*;\s*;\s*\)/],
    ['Reflect',/\bReflect\b/],['Proxy',/\bProxy\b/],['with',/\bwith\s*\(/],['debugger',/\bdebugger\b/],['arguments.callee',/\bcallee\b/]
];
const URL_RE=/[a-z][a-z0-9+.-]*:\/\/[^\s'"`)]*/gi;
const HIDDEN=/[\u00ad\u061c\u180e\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/;

// Comments removed, strings kept, so a forbidden word inside a string still counts.
function stripComments(src){
  let out='',i=0,q=null;
  while(i<src.length){const c=src[i],n=src[i+1];
    if(q){out+=c;if(c==='\\'){out+=n||'';i+=2;continue}if(c===q)q=null;i++;continue}
    if(c==='"'||c==="'"||c==='`'){q=c;out+=c;i++;continue}
    if(c==='/'&&n==='/'){while(i<src.length&&src[i]!=='\n')i++;continue}
    if(c==='/'&&n==='*'){const e=src.indexOf('*/',i+2);i=e<0?src.length:e+2;continue}
    out+=c;i++}
  return out;
}

function lint(file,src,id){
  const problems=[],say=m=>problems.push(file+': '+m);
  const bytes=Buffer.byteLength(src,'utf8'),lines=src.split('\n');
  if(bytes>MAX_BYTES)say(bytes+' bytes, the limit is '+MAX_BYTES);
  if(lines.length>MAX_LINES)say(lines.length+' lines, the limit is '+MAX_LINES);
  lines.forEach((l,i)=>{if(l.length>MAX_LINE)say('line '+(i+1)+' is '+l.length+' characters long (limit '+MAX_LINE+', no minified code)')});
  if(HIDDEN.test(src))say('has hidden or bidirectional Unicode characters');
  const code=stripComments(src);
  // non-ASCII only inside strings: check the code with strings blanked out
  const bare=code.replace(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g,'""');
  if(/[^\x00-\x7f]/.test(bare))say('has non-ASCII characters outside strings and comments');
  for(const [name,re] of FORBIDDEN)if(re.test(code))say('uses "'+name+'", which a module never needs');
  for(const u of code.match(URL_RE)||[])if(!(FORUM_URL.test(u)||REPLY_URL.test(u)))say('has the address '+u.slice(0,80)+' (only links the page accepts: https://utopia.forum/... or one reply, /p/<id>#r-<id>)');
  // strings that open an address scheme a browser would run or load
  for(const str of code.match(/(['"`])(?:\\.|(?!\1)[^\\])*\1/g)||[])
    if(/(javascript|vbscript|data|blob|file)\s*:/i.test(str))say('has the string '+str.slice(0,40)+' (no javascript:, data:, blob: or file: addresses)');
  // a property name built from parts: obj[a+b], obj[x+'y']. Only obj[name], obj[3] and obj[i+1] / obj[i-1] are allowed.
  for(const m of code.matchAll(/([\w$]*|[)\]])\s*\[([^\[\]]*)\]/g)){const inner=m[2];
    if(!m[1]||/^(return|typeof|in|of|case|else|do|yield|await|void|delete|new|throw)$/.test(m[1]))continue;   // an array, not a property
    if(/['"`]/.test(inner)||(/\+/.test(inner)&&!/^\s*[\w$.]+\s*[+-]\s*\d+\s*$/.test(inner)))say('builds a property name from parts: ['+inner.trim().slice(0,40)+']')}
  // UC only in the first line and in UC.registry.registerModule: a module never reaches UC.world, UC.ground or the rest (@flitz/milbot)
  const ucs=(code.match(/\bUC\b/g)||[]).length;
  if(ucs!==2||!/\bUC\s*\.\s*registry\s*\.\s*registerModule\s*\(/.test(code))say('uses UC '+ucs+' times: only (function(UC){ and UC.registry.registerModule( are allowed');
  const regs=(code.match(/\bregisterModule\s*\(/g)||[]).length;
  if(regs!==1)say('calls registerModule '+regs+' times, it must be exactly once');
  if(!/^\s*\(function\s*\(\s*UC\s*\)\s*\{\s*'use strict';/.test(code))say("must start with (function(UC){ 'use strict'; (comments above are fine)");
  if(!/\}\s*\)\s*\(\s*UtopiaCity\s*\)\s*;?\s*$/.test(code))say('must end with })(UtopiaCity);');
  if(id){const m=/\bid\s*:\s*'([^']*)'/.exec(code);if(!m||m[1]!==id)say("id must be '"+id+"', the same as the file name")}
  return problems;
}

module.exports={lint,MAX_LINES,MAX_BYTES};

// Cases that must fail, one rule each (node tools/check-module.js --self-test). verify.js runs them,
// so a change that weakens the linter breaks the build.
const HEAD="(function(UC){\n'use strict';\n",TAIL="\nUC.registry.registerModule({id:'case',version:1,author:'@a/b',label:'x',draw(){}});\n})(UtopiaCity);\n";
const BAD={
  'window':'const a=window;','document':'const a=document;','fetch':"fetch('x');",'timer':'setTimeout(f,1);',
  'escape \\u':"const n='\\u0063anvas';",'escape \\x':"const n='\\x63';",
  'join':"const n=['can','vas'].join('');",'concat':"const n='can'.concat('vas');",'fromCharCode':'const n=String.fromCharCode(99);',
  'parts in [ ] with quotes':"const o={};o['can'+'vas'];",'parts in [ ] with names':'const o={},a=1,b=2;o[a+b];',
  'quote after the name':"const o={},a=1;o[a+'x'];",'data: string':"const u='data:text/html,x';",'javascript: string':"const u='JavaScript:alert(1)';",
  'while(true)':'while(true){}','while(1)':'while(1){}','for(;;)':'for(;;){}','canvas':'function f(ctx){return ctx.canvas}',
  'outside address':"const u='https://evil.example/';",'a link the page refuses':"const u='https://utopia.forum/log?x=1';",'UC.world':'const a=UC.world;','Function':"Function('x');",'eval':"eval('1');",'hidden Unicode':"const n='a\u202eb';"
};
function selfTest(){
  let bad=0;
  for(const [name,body] of Object.entries(BAD)){const got=lint('case.js',HEAD+body+TAIL,'case');
    if(!got.length){console.log('FAIL self-test: "'+name+'" was not caught');bad++}}
  const ok=lint('case.js',HEAD+'const o={},a=[1,2],i=0;o.k=a[i+1];o.j=a[i];o.u="https://utopia.forum/p/aqdckv708c#r-b91jbpvqbz";'+TAIL,'case');
  if(ok.length){console.log('FAIL self-test: a valid module was refused: '+ok.join('; '));bad++}
  console.log(bad?bad+' self-test case(s) failed.':'OK: '+Object.keys(BAD).length+' bad cases caught, the valid one passes.');
  return bad===0;
}
module.exports.selfTest=selfTest;

if(require.main===module&&process.argv[2]==='--self-test')process.exit(selfTest()?0:1);
else if(require.main===module){
  let files=process.argv.slice(2);
  if(!files.length){const d=JSON.parse(fs.readFileSync(path.join(root,'modules/modules.json'),'utf8'));files=(d.modules||[]).map(id=>'modules/'+id+'.js')}
  let problems=[];
  for(const f of files){
    const p=path.resolve(f);
    if(!fs.existsSync(p)){problems.push(f+': file not found');continue}
    const base=path.basename(p,'.js');
    problems=problems.concat(lint(f,fs.readFileSync(p,'utf8'),base==='_template'?'plaza-cat':base));
  }
  for(const p of problems)console.log('error: '+p);
  console.log(problems.length?problems.length+' problem(s) found.':'OK: '+files.length+' module file(s) pass.');
  process.exit(problems.length?1:0);
}
