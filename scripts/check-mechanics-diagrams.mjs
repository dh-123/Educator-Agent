import assert from "node:assert/strict";
import fs from "node:fs";
const pages=await(await fetch("http://127.0.0.1:9337/json/list")).json();
const socket=new WebSocket(pages.find(page=>page.type==="page").webSocketDebuggerUrl);
await new Promise(resolve=>socket.addEventListener("open",resolve));
let id=0,aiCalls=0;const pending=new Map(),errors=[];
socket.addEventListener("message",event=>{const message=JSON.parse(event.data);if(message.method==="Runtime.exceptionThrown")errors.push(message.params.exceptionDetails.text);if(message.method==="Network.requestWillBeSent"&&message.params.request.url.includes("/api/mechanics/derive"))aiCalls++;if(message.id){const task=pending.get(message.id);pending.delete(message.id);if(message.error)task.reject(message.error);else task.resolve(message.result);}});
const command=(method,params={})=>new Promise((resolve,reject)=>{const next=++id;pending.set(next,{resolve,reject});socket.send(JSON.stringify({id:next,method,params}));});
const evaluate=async expression=>{const result=await command("Runtime.evaluate",{expression,returnByValue:true});assert.ok(!result.exceptionDetails,JSON.stringify(result.exceptionDetails));return result.result.value;};
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const click=async(selector,text)=>{await evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.includes(${JSON.stringify(text)}));if(!b||b.disabled)throw Error('Unavailable button');b.click()})()`);await wait(100);};
async function range(index,value){await evaluate(`(()=>{const s=document.querySelectorAll('input[type=range]')[${index}];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,${JSON.stringify(String(value))});s.dispatchEvent(new Event('input',{bubbles:true}))})()`);await wait(100);}
async function screenshot(name){const clip=await evaluate(`(()=>{const r=document.querySelector('.mmlab-canvas').getBoundingClientRect();return{x:r.x+scrollX,y:r.y+scrollY,width:r.width,height:r.height,scale:1}})()`);const result=await command("Page.captureScreenshot",{format:"png",clip,captureBeyondViewport:true});fs.mkdirSync("node_modules/.cache/diagram-check",{recursive:true});fs.writeFileSync(`node_modules/.cache/diagram-check/${name}.png`,Buffer.from(result.data,"base64"));}
try {
  await command("Runtime.enable");await command("Network.enable");await command("Emulation.setDeviceMetricsOverride",{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await command("Page.navigate",{url:"http://127.0.0.1:3000/prototype"});
  for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('.st-subject-tab')`))break;await wait(150);}
  await wait(400);await evaluate(`localStorage.clear();window.dispatchEvent(new Event('science-studio-draft-change'))`);await wait(100);await click(".st-subject-tab","力学");
  for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('.mmlab-canvas svg')`))break;await wait(150);}
  assert.ok(await evaluate(`document.querySelector('.mmlab-transport .primary').getBoundingClientRect().bottom < innerHeight`),"Playback visible before scrolling");
  for(const theta of [5,15,30,45,60]){
    await range(0,theta);
    const geometry=await evaluate(`(()=>{
      const svg=document.querySelector('.mmlab-canvas svg'),points=svg.querySelector('polygon').getAttribute('points').split(' ').map(p=>p.split(',').map(Number));
      const toe=points[1],arc=svg.querySelector('[data-angle-arc]').getAttribute('d').match(/-?[0-9]+(?:\\.[0-9]+)?/g).map(Number);
      const a=[arc[0]-toe[0],arc[1]-toe[1]],b=[arc[7]-toe[0],arc[8]-toe[1]];
      const vectors=Object.fromEntries([...svg.querySelectorAll('[data-vector]')].map(l=>[l.dataset.vector,[Number(l.getAttribute('x2'))-Number(l.getAttribute('x1')),Number(l.getAttribute('y2'))-Number(l.getAttribute('y1'))]]));
      return {angle:Number(svg.dataset.angleDeg),arcAngle:Math.acos((a[0]*b[0]+a[1]*b[1])/(Math.hypot(...a)*Math.hypot(...b)))*180/Math.PI,vectors,ground:Number(svg.querySelector('[data-ground]').getAttribute('y1')),toe:toe[1]};
    })()`);
    assert.equal(geometry.angle,theta);assert.ok(Math.abs(geometry.arcAngle-theta)<1e-7);
    assert.equal(geometry.ground,geometry.toe,"Ramp rests on its horizontal base");
    const angle=theta*Math.PI/180,normal=geometry.vectors.N;
    assert.ok(Math.abs(normal[0]*Math.cos(angle)+normal[1]*Math.sin(angle))<1e-8,"Normal perpendicular to incline");
    assert.ok(geometry.vectors.G[1]>0&&geometry.vectors.G[0]===0);
    if(geometry.vectors.f)assert.ok(geometry.vectors.f[0]<0&&geometry.vectors.f[1]<0);
  }
  await range(0,30);await range(1,0);assert.equal(await evaluate(`!!document.querySelector('[data-vector="f"]')`),false,"No zero-friction arrow");
  await range(1,0.01);
  const short=await evaluate(`(()=>{const l=document.querySelector('[data-vector="f"]');return{length:Math.hypot(Number(l.getAttribute('x2'))-Number(l.getAttribute('x1')),Number(l.getAttribute('y2'))-Number(l.getAttribute('y1'))),head:!!document.querySelector('[data-short-arrowhead="f"]'),text:document.querySelector('[data-arrow="f"]').textContent}})()`);
  assert.ok(short.length<16&&short.head);assert.ok(short.text.includes('f = 0.17 N')&&short.text.includes('摩擦力较小'));
  await screenshot("incline-30");await range(0,60);await range(3,5);await screenshot("incline-60");
  await click(".mmlab-tabs button","滑轮连接体");assert.equal(await evaluate(`document.querySelectorAll('[data-vector]').length`),6,"Both bodies have complete labeled forces");await screenshot("pulley");
  await click(".mmlab-tabs button","小车碰撞");await evaluate(`document.querySelectorAll('.mmlab-popt')[0].click()`);await wait(100);await click(".mmlab-predict button","提交预测");
  const toast=await evaluate(`document.querySelector('.st-toast').getBoundingClientRect().toJSON()`);assert.ok(toast.top<40&&toast.bottom<120,"Toast outside animation");
  await click(".mmlab-transport button","释放");await wait(1700);const first=await evaluate(`(()=>{const l=document.querySelector('[data-vector="v₂"]');return Number(l.getAttribute('x2'))-Number(l.getAttribute('x1'))})()`);await wait(700);
  const last=await evaluate(`(()=>{const l=document.querySelector('[data-vector="v₂"]');return Number(l.getAttribute('x2'))-Number(l.getAttribute('x1'))})()`);assert.ok(Math.abs(first-48)<0.05&&Math.abs(last-first)<0.05,"Velocity arrow does not shrink near edge");
  await screenshot("collision");await click(".mmlab-tabs button","弹簧振子");await screenshot("spring");
  const contact=await evaluate(`(()=>{const svg=document.querySelector('.mmlab-canvas svg'),r=svg.querySelector('g[transform^="translate"] rect'),track=svg.querySelector('[data-track="spring"]');return Number(r.getAttribute('y'))+Number(r.getAttribute('height'))+280-Number(track.getAttribute('y1'))})()`);assert.equal(contact,0,"Spring block touches track");
  await command("Emulation.setDeviceMetricsOverride",{width:375,height:812,deviceScaleFactor:2,mobile:true});await wait(200);
  assert.ok(await evaluate(`[...document.querySelectorAll('.mmlab-scene-metric')].every(m=>parseFloat(getComputedStyle(m).fontSize)>=12)`),"Mobile labels remain readable CSS pixels");
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.mmlab-vector-label')).display`),"none","Mobile diagram avoids overlapping tiny labels");
  assert.ok(await evaluate(`!!document.querySelector('.mmlab-scene-energy')`));await screenshot("mobile-spring");
  assert.deepEqual(errors,[]);assert.equal(aiCalls,0);
  console.log("Diagram checks passed: toe angles 5-60 degrees, normal/friction directions, zero forces, bounded arrowheads, ground contact, fixed velocity scale, visible playback, toast placement and mobile readouts. No AI calls.");
} finally {await command("Browser.close").catch(()=>{});socket.close();}
