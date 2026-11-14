import assert from "node:assert/strict";
import fs from "node:fs";
const pages=await(await fetch("http://127.0.0.1:9337/json/list")).json();
const socket=new WebSocket(pages.find(page=>page.type==="page").webSocketDebuggerUrl);
await new Promise(resolve=>socket.addEventListener("open",resolve));
let id=0,aiRequests=0;const pending=new Map(),errors=[];
socket.addEventListener("message",event=>{const data=JSON.parse(event.data);if(data.method==="Runtime.exceptionThrown")errors.push(data.params.exceptionDetails.text);if(data.method==="Network.requestWillBeSent"&&data.params.request.url.includes("/api/mechanics/derive"))aiRequests++;if(data.id){const task=pending.get(data.id);pending.delete(data.id);if(data.error)task.reject(data.error);else task.resolve(data.result);}});
const command=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params}));});
const evaluate=async expression=>{const result=await command("Runtime.evaluate",{expression,returnByValue:true});assert.ok(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));return result.result.value;};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const click=async(selector,text)=>{await evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.includes(${JSON.stringify(text)}));if(!b||b.disabled)throw Error('Unavailable button '+${JSON.stringify(text)});b.click()})()`);await wait(100);};
async function until(expression){for(let i=0;i<100;i++){if(await evaluate(expression))return;await wait(75);}throw Error("Timeout: "+expression);}
async function range(index,value){await evaluate(`(()=>{const s=document.querySelectorAll('.mmlab-panel input[type=range]')[${index}];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,${JSON.stringify(String(value))});s.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(100);}
const status=slot=>evaluate(`document.querySelector('[data-trial="${slot}"]').dataset.trialStatus`);
const along=slot=>evaluate(`Number(document.querySelector('[data-trial="${slot}"]').dataset.trialAlong)`);
const clock=()=>evaluate(`Number(document.querySelector('[data-comparison-time]').dataset.comparisonTime)`);
async function screenshot(name){const clip=await evaluate(`(()=>{const r=document.querySelector('.mmlab-comparison-player').getBoundingClientRect();return{x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()`);const result=await command("Page.captureScreenshot",{format:"png",clip,captureBeyondViewport:true});fs.mkdirSync("node_modules/.cache/comparison-check",{recursive:true});fs.writeFileSync(`node_modules/.cache/comparison-check/${name}.png`,Buffer.from(result.data,"base64"));}
try{
  await command("Runtime.enable");await command("Network.enable");await command("Emulation.setDeviceMetricsOverride",{width:1440,height:1050,deviceScaleFactor:1,mobile:false});
  await command("Page.navigate",{url:"http://127.0.0.1:3000/prototype"});await until(`!!document.querySelector('.st-subject-tab')`);await wait(400);
  await evaluate(`localStorage.clear();window.dispatchEvent(new Event('science-studio-draft-change'))`);await wait(100);await click(".st-subject-tab","力学");await until(`!!document.querySelector('.mmlab-panel input[type=range]')`);
  await click(".mmlab-stage button","保存为对照 A");await range(0,45);await click(".mmlab-stage button","保存为对照 B");
  await until(`document.querySelectorAll('[data-trial]').length===2`);await click(".mmlab-stage button","查看双动画对比");
  assert.ok(await evaluate(`(()=>{const a=document.querySelector('[data-trial=A]').getBoundingClientRect(),b=document.querySelector('[data-trial=B]').getBoundingClientRect();return a.right<=b.left&&Math.abs(a.top-b.top)<1})()`),"Desktop animations are side by side");
  await click(".mmlab-comparison-controls button","同步播放");await wait(600);
  assert.ok(await along("B")>await along("A"),"Greater acceleration advances further at equal time");
  await click(".mmlab-comparison-controls button","暂停对比");const paused=await clock();await wait(250);assert.equal(await clock(),paused);
  assert.ok(await evaluate(`(()=>{const groups=[...document.querySelectorAll('[data-trial]')];return groups.every(g=>{const points=[...g.querySelectorAll('[data-trail-time]')];return points.length>=3&&points.every((p,i)=>Math.abs(Number(p.dataset.trailTime)-i*.2)<1e-8)&&points.slice(2).every((p,i)=>{const distance=(a,b)=>Math.hypot(a.cx.baseVal.value-b.cx.baseVal.value,a.cy.baseVal.value-b.cy.baseVal.value);return distance(p,points[i+1])>distance(points[i+1],points[i])})})})()`),"Both animations retain increasingly spaced equal-time dots");
  await click(".mmlab-comparison-controls button","继续对比");await until(`document.querySelector('[data-trial=B]').dataset.trialStatus==='arrived'`);
  assert.equal(await status("A"),"running");const stoppedB=await along("B"),movingA=await along("A");await wait(200);
  assert.equal(await along("B"),stoppedB);assert.ok(await along("A")>movingA);
  await until(`document.querySelector('[data-trial=A]').dataset.trialStatus==='arrived'`);
  const times=await evaluate(`[...document.querySelectorAll('[data-trial]')].map(t=>Number(t.dataset.arrivalTime))`);assert.ok(times[1]<times[0]);
  await screenshot("different-acceleration");
  await range(0,5);await click(".mmlab-stage button","保存为对照 A");
  assert.equal(await status("A"),"stationary");await click(".mmlab-comparison-controls button","同步播放");await wait(400);
  assert.equal(await along("A"),80);await screenshot("stationary-vs-moving");
  assert.equal(await evaluate(`document.querySelector('[data-trial=A]').querySelectorAll('[data-trail-time]').length`),0,"Static group has no moving trail");
  await click(".st-mechanics-toolbar button","观察笔记");const noteTime=await clock();await wait(250);assert.equal(await clock(),noteTime);
  await click(".st-mechanics-toolbar button","交互实验");await wait(200);assert.equal(await clock(),noteTime,"Returning does not auto-resume comparison");
  await range(0,30);await range(1,0.05);await click(".mmlab-stage button","保存为对照 A");await range(1,0.2);await click(".mmlab-stage button","保存为对照 B");
  assert.ok(await evaluate(`(()=>{const a=document.querySelector('[data-trial=A]');return !!a.querySelector('[data-short-arrowhead=f]')&&a.querySelector('[data-arrow=f]').textContent.includes('f = 0.85 N')&&a.querySelector('[data-arrow=f]').textContent.includes('摩擦力较小')})()`));
  assert.ok(await evaluate(`(()=>{const lanes=[...document.querySelectorAll('[data-trial]')];const length=g=>{const l=g.querySelector('[data-vector=f]');return Math.hypot(Number(l.getAttribute('x2'))-Number(l.getAttribute('x1')),Number(l.getAttribute('y2'))-Number(l.getAttribute('y1')))};return Math.abs(length(lanes[1])/length(lanes[0])-4)<1e-8})()`),"Short-arrow visibility preserves the true 4:1 force-length ratio");
  await screenshot("short-friction");
  await range(3,0.5);await click(".mmlab-stage button","保存为对照 A");await range(3,5);await click(".mmlab-stage button","保存为对照 B");
  const vectorRatio=await evaluate(`(()=>{const lanes=[...document.querySelectorAll('[data-trial]')];const lengths=lanes.map(l=>{const v=l.querySelector('[data-vector=N]');return Math.hypot(Number(v.getAttribute('x2'))-Number(v.getAttribute('x1')),Number(v.getAttribute('y2'))-Number(v.getAttribute('y1')))});return lengths[1]/lengths[0]})()`);assert.ok(Math.abs(vectorRatio-10)<1e-7,"Force arrows use the same scale across both groups");
  assert.ok(await evaluate(`(()=>{const matrices=[...document.querySelectorAll('.mmlab-comparison-canvas svg')].map(s=>s.getScreenCTM());return Math.abs(matrices[0].a-matrices[1].a)<1e-8})()`),"Camera scale is identical");
  await click(".mmlab-comparison-controls button","同步播放");await until(`[...document.querySelectorAll('[data-trial]')].every(t=>t.dataset.trialStatus==='arrived')`);
  const equalTimes=await evaluate(`[...document.querySelectorAll('[data-trial]')].map(t=>Number(t.dataset.arrivalTime))`);assert.ok(Math.abs(equalTimes[0]-equalTimes[1])<=1/120+1e-8,"Changing mass alone does not invent a time difference");
  await range(0,5);await click(".mmlab-stage button","保存为对照 A");await click(".mmlab-stage button","保存为对照 B");
  assert.equal(await status("A"),"stationary");assert.equal(await status("B"),"stationary");assert.equal(await clock(),0);
  assert.equal(await evaluate(`document.querySelectorAll('[data-trial] [data-trail-time]').length`),0,"Replacing conditions clears previous trails");
  assert.ok(await evaluate(`document.querySelector('.mmlab-comparison-controls .primary').disabled`));
  await command("Emulation.setDeviceMetricsOverride",{width:375,height:812,deviceScaleFactor:2,mobile:true});await wait(200);assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`));
  assert.deepEqual(errors,[]);assert.equal(aiRequests,0);
  console.log("Comparison browser passed: synchronized motion, acceleration-dependent arrival, independent finish, pause/resume, static lane, note suspension, common force/camera scale, mass-only equality, all-static case and mobile layout. No AI calls.");
}finally{await command("Browser.close").catch(()=>{});socket.close();}
