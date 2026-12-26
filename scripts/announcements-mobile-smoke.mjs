import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { openBrowser, sleep } from './lib/cdp-client.mjs';
const BASE='http://127.0.0.1:4317';
const OUT=fileURLToPath(new URL('../artifacts/announcement-console/',import.meta.url));
mkdirSync(OUT,{recursive:true});
const checks=[]; const errors=[];
const check=(n,ok,d='')=>{checks.push({name:n,ok:Boolean(ok),detail:String(d)});console.log(`${ok?'PASS':'FAIL'} ${n}${d?' :: '+String(d).slice(0,300):''}`)};
const suffix=Date.now().toString(36).slice(-6);
const reg=await fetch(`${BASE}/api/auth/register`,{method:'POST',headers:{'content-type':'application/json',origin:BASE},body:JSON.stringify({username:`anm_${suffix}`,displayName:'Announcement Mobile',password:'AnMAi123!',email:`anm_${suffix}@example.com`})});
check('mobile test account created',reg.status<300,`${reg.status}`);
const b=await openBrowser({port:9582,width:390,height:844,profileName:'announcements-mobile',localeSeed:'zh-CN'});
b.on('Runtime.exceptionThrown',p=>errors.push(p.exceptionDetails?.exception?.description||p.exceptionDetails?.text||'exception'));
try{
  await b.goto(`${BASE}/?m=${suffix}`,1000);
  const login=await b.js(`fetch('/api/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({username:'anm_${suffix}',password:'AnMAi123!'})}).then(r=>r.status)`);
  check('mobile test account logs in',login===200,login);
  await b.goto(`${BASE}/?m2=${suffix}#/announcements`,1600);
  await sleep(800);
  const list=await b.js(`(() => ({h1:document.querySelector('.exchange-view h1')?.innerText||'', cards:document.querySelectorAll('.ann-list-item').length, overflow:document.documentElement.scrollWidth-innerWidth, colors:{h1:getComputedStyle(document.querySelector('.exchange-view h1')).color,hero:getComputedStyle(document.querySelector('.ann-hero h1')).color}, pageBg:getComputedStyle(document.querySelector('.ann-page')).backgroundColor, ticker:document.documentElement.scrollWidth}))()`);
  check('mobile announcements render dark hero',list.h1.includes('平台公告')&&list.cards>=5,JSON.stringify(list));
  check('mobile announcements have no horizontal overflow',list.overflow<=0,list.overflow);
  check('mobile announcement title is light on dark',list.colors.hero==='rgb(255, 255, 255)'||list.colors.hero==='rgb(234, 236, 239)',JSON.stringify(list.colors));
  await b.screenshot(`${OUT}public-announcements-mobile.png`);
  await b.js(`document.querySelector('.ann-list-item')?.click()`); await sleep(1300);
  const detail=await b.js(`({h1:document.querySelector('.ann-article-head h1')?.innerText||'', overflow:document.documentElement.scrollWidth-innerWidth, bodyP:document.querySelector('.ann-article-body p')?.innerText.slice(0,80)||'', color:getComputedStyle(document.querySelector('.ann-article-head h1')||document.body).color})`);
  check('mobile announcement reader opens',detail.h1.length>2,JSON.stringify(detail));
  check('mobile announcement reader has no horizontal overflow',detail.overflow<=0,detail.overflow);
  await b.screenshot(`${OUT}public-announcement-detail-mobile.png`);
  check('no runtime exceptions',errors.length===0,JSON.stringify(errors));
}catch(e){console.log('SCRIPT_ERROR',e.stack||e); errors.push(String(e.stack||e));}
finally{await b.close(); writeFileSync(`${OUT}mobile-report.json`,JSON.stringify({checks,errors},null,2));console.log(`REPORT ${checks.filter(c=>c.ok).length}/${checks.length}; errors=${errors.length}`); if(checks.some(c=>!c.ok)||errors.length)process.exitCode=1;}
