import assert from "node:assert/strict";
import fs from "node:fs";
const pages = await (await fetch("http://127.0.0.1:9337/json/list")).json();
const socket = new WebSocket(pages.find(p => p.type === "page").webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener("open", resolve));
let id = 0, aiCalls = 0;
const pending = new Map(), errors = [], rootLeaks = [];
socket.addEventListener("message", event => {
  const d = JSON.parse(event.data);
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.text);
  if (d.method === "Network.requestWillBeSent") {
    const url = d.params.request.url;
    if (url.includes("/api/mechanics/derive")) aiCalls++;
    if (/(?:localhost|127\.0\.0\.1):3000\/(api\/(simulate|answer|log|generate_followup)|static\/circuit|cache\/)/.test(url)) rootLeaks.push(url);
  }
  if (d.id) { const p = pending.get(d.id); pending.delete(d.id); if (d.error) p.reject(d.error); else p.resolve(d.result); }
});
const command = (method, params = {}) => new Promise((resolve, reject) => { const next = ++id; pending.set(next, { resolve, reject }); socket.send(JSON.stringify({ id: next, method, params })); });
const evaluate = async expression => { const r = await command("Runtime.evaluate", { expression, returnByValue: true }); assert.ok(!r.exceptionDetails, JSON.stringify(r.exceptionDetails)); return r.result.value; };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(expression) { for (let i = 0; i < 180; i++) { if (await evaluate(expression)) return; await wait(100); } throw Error("Timeout: " + expression); }
async function click(selector, text) { await evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.includes(${JSON.stringify(text)}));if(!b||b.disabled)throw Error('Unavailable '+${JSON.stringify(text)});b.click()})()`); await wait(150); }
const child = `document.querySelector('.electricity-workspace iframe')?.contentDocument`;
try {
  await command("Runtime.enable"); await command("Network.enable");
  await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  await command("Page.navigate", { url: "http://127.0.0.1:3000/prototype" });
  await until(`!!document.querySelector('.electricity-workspace iframe')`);
  await until(`!!${child}?.querySelector('a[href$="/q/q29"]')`);
  await evaluate(`localStorage.setItem('circututor_condition','experimental')`);
  await evaluate(`${child}.querySelector('a[href$="/q/q29"]').click()`);
  await until(`!!${child}?.querySelector('#circuitCanvas')`); await wait(400);
  await evaluate(`(()=>{const doc=${child},s=doc.querySelector('input[type=range]');s.value='8';s.dispatchEvent(new Event('input',{bubbles:true}));doc.querySelector('#switchBtn').click()})()`);
  await wait(350);
  assert.ok(await evaluate(`${child}.querySelector('#switchBtn').textContent.includes('closed')`));
  await click(".electricity-toolbar button", "保存实验条件"); await until(`document.querySelector('.electricity-workspace [role=status]')?.textContent.includes('已保存')`);
  await click(".st-nav-item", "探索记录"); await click(".st-record-list button", "电学 · q29");
  await until(`!!${child}?.querySelector('#circuitCanvas')`); await wait(400);
  assert.equal(await evaluate(`${child}.querySelector('input[type=range]').value`), "8");
  assert.ok(await evaluate(`${child}.querySelector('#switchBtn').textContent.includes('closed')`));
  await evaluate(`(()=>{const f=document.querySelector('.electricity-workspace iframe'),q=f.contentWindow.QUESTION,o=q.options.find(o=>o.correct);f.contentDocument.querySelector('#optionsBox button[data-key="'+o.key+'"]').click()})()`);
  await until(`${child}?.querySelector('#comparisonPanel')?.classList.contains('show')`);
  await until(`${child}?.querySelector('#val_i')?.textContent==='0.53'`);
  await click(".electricity-toolbar button", "观察笔记");
  assert.ok(await evaluate(`document.querySelector('.electricity-notes textarea')!==null`));
  assert.ok(await evaluate(`document.querySelector('.electricity-workspace iframe').parentElement.hidden`));
  await click(".electricity-notes button", "返回当前实验");
  assert.equal(await evaluate(`${child}.querySelector('input[type=range]').value`), "8");
  await click(".electricity-toolbar button", "学习目标"); assert.ok(await evaluate(`document.querySelector('.electricity-notes').textContent.includes('各支路的独立性')`));
  await click(".electricity-notes button", "返回当前实验");
  fs.mkdirSync("node_modules/.cache/electricity-check", { recursive: true });
  const shot = await command("Page.captureScreenshot", { format: "png", captureBeyondViewport: false }); fs.writeFileSync("node_modules/.cache/electricity-check/workspace.png", Buffer.from(shot.data, "base64"));
  await click(".electricity-toolbar button", "学习实验"); await until(`!!${child}?.querySelector('form') || ${child}?.body.textContent.includes('Participant')`);
  await click(".electricity-toolbar button", "专家评价"); await until(`${child}?.body.textContent.includes('Expert')`);
  await click(".st-subject-tab", "力学"); await until(`!!document.querySelector('.mmlab-panel input[type=range]')`);
  await click(".st-subject-tab", "化学"); await until(`!!document.querySelector('.cl-workspace')`);
  await command("Page.navigate", { url: "http://127.0.0.1:3000/science-modules" }); await until(`!!document.querySelector('.electricity-workspace iframe')`);
  await command("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true }); await wait(250);
  assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`));
  assert.equal(aiCalls, 0); assert.deepEqual(rootLeaks, []); assert.deepEqual(errors, []);
  console.log("Electricity browser passed: iframe same-origin resources, sliders/switch, saved conditions/restore, answer comparison, study/expert routes, mechanics/ChemCorrector switch and three-module handoff entry. No AI calls.");
} catch (error) {
  console.log("Browser failure context", await evaluate(`({url:location.href,text:document.body.innerText.slice(0,1200),childText:document.querySelector('.electricity-workspace iframe')?.contentDocument?.body.innerText.slice(-2500)})`), errors);
  throw error;
} finally { await command("Browser.close").catch(() => {}); socket.close(); }
