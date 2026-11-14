// Requires the local development server and an isolated Edge on debugging port 9337.
import assert from "node:assert/strict";
import fs from "node:fs";
const pages = await (await fetch("http://127.0.0.1:9337/json/list")).json();
const socket = new WebSocket(pages.find(page => page.type === "page").webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener("open", resolve));
let id = 0, aiRequests = 0;
const pending = new Map(), errors = [];
socket.addEventListener("message", event => {
  const message = JSON.parse(event.data);
  if (message.method === "Runtime.exceptionThrown") errors.push(message.params.exceptionDetails.text);
  if (message.method === "Network.requestWillBeSent" && message.params.request.url.includes("/api/mechanics/derive")) aiRequests++;
  if (message.id) { const callback = pending.get(message.id); pending.delete(message.id); if (message.error) callback.reject(message.error); else callback.resolve(message.result); }
});
const command = (method, params = {}) => new Promise((resolve,reject) => { const next = ++id; pending.set(next,{resolve,reject}); socket.send(JSON.stringify({id:next,method,params})); });
const evaluate = async expression => { const result=await command("Runtime.evaluate",{expression,returnByValue:true,awaitPromise:true}); assert.ok(!result.exceptionDetails,JSON.stringify(result.exceptionDetails)); return result.result.value; };
const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
const click = (selector,text) => evaluate(`(() => { const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.includes(${JSON.stringify(text)})); if(!b||b.disabled)throw Error('Unavailable button'); b.click(); })()`);
const clock = () => evaluate(`Number(document.querySelector('.mmlab').textContent.match(/仿真时间 ([\\d.]+)/)[1])`);
try {
  await command("Runtime.enable"); await command("Network.enable");
  await command("Emulation.setDeviceMetricsOverride",{width:1440,height:1050,deviceScaleFactor:1,mobile:false});
  await command("Page.navigate",{url:"http://127.0.0.1:3000/prototype"});
  for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('.st-subject-tab')`))break;await wait(150);}
  await wait(500);
  await evaluate(`localStorage.clear();window.dispatchEvent(new Event('science-studio-draft-change'))`); await wait(100);
  await click(".st-subject-tab","力学");
  for(let i=0;i<100;i++){if(await evaluate(`!!document.querySelector('.mmlab-studio')`))break;await wait(150);}
  await wait(300);
  assert.equal(await evaluate(`location.pathname`),"/prototype");
  assert.equal(await evaluate(`document.querySelectorAll('.mmlab-tabs button').length`),5);
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.mmlab-studio')).backgroundColor`),"rgba(0, 0, 0, 0)");
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.mmlab-stage .primary')).backgroundColor`),"rgb(0, 113, 227)");
  assert.equal(await evaluate(`!!document.querySelector('.st-mech-cta')`),false);
  await evaluate(`document.querySelectorAll('.mmlab-popt')[2].click()`);await wait(80);
  await click(".mmlab-predict button","提交预测"); await wait(80);
  await click(".mmlab-stage button","单步"); await wait(100); assert.equal(await clock(),0.008);
  await click(".mmlab-stage button","释放"); await wait(350);
  assert.ok(await clock()>0.15);
  await click(".st-mechanics-toolbar button","观察笔记");await wait(180);
  const paused=await clock();await wait(250);assert.equal(await clock(),paused,"Notes suspend physics");
  await evaluate(`(() => { const t=document.querySelector('textarea[aria-label="力学观察笔记"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(t,'改变倾角后，加速度增大。');t.dispatchEvent(new Event('input',{bubbles:true})); })()`);
  await wait(80); await click(".st-mechanics-toolbar button","保存观察"); await wait(80);
  await click(".st-mechanics-toolbar button","交互实验"); await wait(250);
  assert.equal(await clock(),paused,"Returning keeps the same simulation paused");
  await click(".mmlab-stage button","释放"); await wait(250);
  await click(".mmlab-stage button","暂停"); await wait(80);
  await click(".mmlab-stage button","保存实验快照"); await wait(80);
  await evaluate(`document.querySelectorAll('.mmlab-switch')[1].click()`);await wait(80);
  assert.ok(await evaluate(`[...document.querySelectorAll('button')].some(b=>b.textContent.includes('生成 AI 解析'))`));
  fs.mkdirSync("node_modules/.cache/animation-audit",{recursive:true});
  const screenshot=await command("Page.captureScreenshot",{format:"png"});fs.writeFileSync("node_modules/.cache/animation-audit/integrated-mechanics.png",Buffer.from(screenshot.data,"base64"));
  await click(".mmlab-tabs button","小车碰撞");await wait(100);
  await evaluate(`document.querySelectorAll('.mmlab-popt')[1].click()`);await wait(80);await click(".mmlab-predict button","提交预测");await wait(80);
  await click(".mmlab-stage button","释放");await wait(1850);await click(".mmlab-stage button","暂停");await wait(80);
  assert.ok(await evaluate(`/仿真 v₁ 1\\.000 \\/ v₂ 4\\.000/.test(document.querySelector('.mmlab').textContent)`),"Integrated collision velocities match standalone");
  await click(".mmlab-tabs button","自由搭建");await wait(200);assert.ok(await evaluate(`!!document.querySelector('canvas')`));
  await command("Emulation.setDeviceMetricsOverride",{width:375,height:812,deviceScaleFactor:2,mobile:true});await wait(200);
  assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`),"Mobile studio fits viewport");
  await click(".st-subject-tab","电学");await wait(200);assert.equal(await evaluate(`!!document.querySelector('.st-workspace-grid')`),true);
  await click(".st-subject-tab","化学");await wait(150);assert.equal(await evaluate(`!!document.querySelector('.cl-workspace')`),true);
  await click(".st-nav-item","探索记录");await wait(150);
  assert.ok(await evaluate(`document.querySelector('.st-records-card').textContent.includes('改变倾角后，加速度增大。')`),"Notes saved to studio records");
  assert.ok(await evaluate(`document.querySelectorAll('.st-record-list button').length>=4`),"Predictions and snapshots saved to records");
  assert.deepEqual(errors,[]);assert.equal(aiRequests,0);
  console.log("Studio integration passed: native theme, five models, stepping/playback, note suspension, snapshots/records, AI entry, collision accuracy, sandbox, mobile and all three subjects. No AI requests.");
} finally { await command("Browser.close").catch(()=>{}); socket.close(); }
