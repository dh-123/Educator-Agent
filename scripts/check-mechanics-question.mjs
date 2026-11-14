import assert from "node:assert/strict";
// Use an isolated Edge profile with remote-debugging-port=9337; never calls the AI service.
const pages = await (await fetch("http://127.0.0.1:9337/json/list")).json();
const socket = new WebSocket(pages.find(p => p.type === "page").webSocketDebuggerUrl);
await new Promise(resolve => socket.addEventListener("open", resolve));
let id = 0, requests = 0;
const pending = new Map(), errors = [];
socket.addEventListener("message", event => {
  const d = JSON.parse(event.data);
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.text);
  if (d.method === "Network.requestWillBeSent" && d.params.request.url.includes("/api/mechanics/derive")) requests++;
  if (d.id) { const p = pending.get(d.id); pending.delete(d.id); if (d.error) p.reject(d.error); else p.resolve(d.result); }
});
const command = (method, params = {}) => new Promise((resolve, reject) => { const next = ++id; pending.set(next, { resolve, reject }); socket.send(JSON.stringify({ id: next, method, params })); });
const evaluate = async expression => { const r = await command("Runtime.evaluate", { expression, returnByValue: true }); assert.ok(!r.exceptionDetails, JSON.stringify(r.exceptionDetails)); return r.result.value; };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(expression) { for (let i = 0; i < 120; i++) { if (await evaluate(expression)) return; await wait(100); } throw Error("Timeout: " + expression); }
async function click(selector, text) { await evaluate(`(()=>{const b=[...document.querySelectorAll(${JSON.stringify(selector)})].find(b=>b.textContent.includes(${JSON.stringify(text)}));if(!b||b.disabled)throw Error('Unavailable '+${JSON.stringify(text)});b.click()})()`); await wait(120); }
async function range(index, value) { await evaluate(`(()=>{const s=document.querySelectorAll('.mmlab-panel input[type=range]')[${index}];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(s,'${value}');s.dispatchEvent(new Event('input',{bubbles:true}))})()`); await wait(120); }
const number = key => evaluate(`document.querySelector('[data-question-parameter="${key}"]').textContent`);
try {
  await command("Runtime.enable"); await command("Network.enable");
  await command("Page.navigate", { url: "http://127.0.0.1:3000/prototype" });
  await until(`!!document.querySelector('.st-subject-tab')`); await wait(400);
  await evaluate(`localStorage.clear();window.dispatchEvent(new Event('science-studio-draft-change'))`);
  await click(".st-subject-tab", "力学"); await until(`!!document.querySelector('[data-question-parameter=theta]')`);
  await range(0, 45); assert.equal(await number("theta"), "45°");
  assert.ok(await evaluate(`document.querySelector('[data-question-parameter=theta]').classList.contains('is-updated')`));
  await range(1, 0.5); assert.equal(await number("muStatic"), "0.50");
  await range(2, 0.25); assert.equal(await number("mu"), "0.25");
  await click(".mmlab-stage button", "保存为对照 A");
  await range(0, 35);
  assert.ok(await evaluate(`document.querySelector('.mmlab-comparisons').textContent.includes('45')`));
  assert.ok(await evaluate(`document.querySelector('.mmlab-notice').textContent.includes('A/B')`));
  await click(".mmlab-live-question button", "固定当前题目");
  await range(0, 50); assert.equal(await number("theta"), "35°");
  assert.ok(await evaluate(`document.querySelector('.mmlab-question-status').textContent.includes('偏离原题')`));
  await click(".mmlab-live-question button", "恢复题目条件");
  assert.equal(await evaluate(`document.querySelector('.mmlab-panel input[type=range]').value`), "35");
  await click(".mmlab-live-question button", "改为跟随");
  await click(".mmlab-predict-opts button", "下滑"); await click(".mmlab-predict button", "提交预测");
  await click(".mmlab-transport button", "释放"); await wait(450);
  await range(0, 40); await wait(250);
  assert.ok(await evaluate(`document.querySelector('.mmlab-panel').textContent.includes('仿真时间 0.000 s')`));
  assert.ok(await evaluate(`document.querySelector('.mmlab-transport .primary').disabled`));
  // Mock fetch in the browser so manual generation/stale/cache paths cost no tokens.
  await evaluate(`window.mockCalls=0;window.originalFetch=window.fetch;window.fetch=(url,options)=>{if(String(url).includes('/api/mechanics/derive')){window.mockCalls++;return Promise.resolve(new Response(JSON.stringify({result:{overview:'模拟解析',steps:[{step:1,law:'牛顿第二定律',explanation:'使用当前条件',formula:'F=ma'}],pitfall:'注意静摩擦阈值'}}),{status:200,headers:{'Content-Type':'application/json'}}))}return window.originalFetch(url,options)}`);
  await click(".mmlab-panel [role=switch]", "因果推导");
  await click(".mmlab-derive button", "生成 AI 解析"); await until(`!!document.querySelector('[aria-label="AI 解题解析"]')`);
  await range(0, 42); assert.equal(await evaluate("window.mockCalls"), 1);
  assert.ok(await evaluate(`document.querySelector('.mmlab-stale-analysis').textContent.includes('调整前条件')`));
  assert.ok(await evaluate(`document.querySelector('.mmlab-derive button').textContent.includes('重新生成')`));
  await click(".mmlab-derive button", "重新生成"); assert.equal(await evaluate("window.mockCalls"), 2);
  await range(0, 40); await wait(150); assert.equal(await evaluate("window.mockCalls"), 2);
  assert.ok(await evaluate(`document.querySelector('.mmlab-derive button').disabled`), "Matching parameters reuse cached explanation");
  await click(".mmlab-learning-mode button", "自由探索");
  assert.ok(await evaluate(`!document.querySelector('.mmlab-transport .primary').disabled`));
  assert.ok(await evaluate(`!document.querySelector('.mmlab-prediction-fold').open`));
  await click(".mmlab-parameter-play button", "按当前条件播放"); await wait(250);
  assert.ok(await evaluate(`document.querySelector('.mmlab-transport .primary').textContent.includes('暂停')`));
  await click(".mmlab-parameter-play button", "暂停");
  const pointCount = await evaluate(`document.querySelector('.mmlab-canvas').querySelectorAll('[data-trail-time]').length`);
  assert.ok(pointCount >= 2, "Main animation has physical-time trajectory points");
  await wait(200); assert.equal(await evaluate(`document.querySelector('.mmlab-canvas').querySelectorAll('[data-trail-time]').length`), pointCount);
  assert.ok(await evaluate(`document.querySelector('.mmlab-transport .primary').textContent.includes('继续')`));
  await click(".mmlab-transport button", "继续"); await wait(150); await click(".mmlab-transport button", "暂停");
  await click(".mmlab-stage button", "保存为对照 A"); await click(".mmlab-comparison-manage button", "复制 A 为 B");
  assert.ok(await evaluate(`document.querySelector('.mmlab-comparison-differences').textContent.includes('两组条件相同')`));
  async function precise(value) { await evaluate(`(()=>{const n=document.querySelector('.mmlab-number');n.focus();n.select()})()`); await command("Input.insertText", { text: String(value) }); await wait(80); await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }); await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Tab", code: "Tab", windowsVirtualKeyCode: 9 }); await wait(150); }
  await precise(45); assert.equal(await number("theta"), "45°");
  assert.equal(await evaluate(`document.querySelector('.mmlab-canvas').querySelectorAll('[data-trail-time]').length`), 0, "Changing parameters clears the main trail");
  await click(".mmlab-stage button", "保存为对照 B");
  assert.equal(await evaluate(`document.querySelectorAll('.mmlab-comparison-conditions mark.is-different').length`), 2);
  await click(".mmlab-comparison-controls button", "同步播放"); await wait(200);
  await click(".mmlab-comparison-controls button", "暂停对比");
  await click(".mmlab-comparison-controls button", "继续对比");
  await until(`!!document.querySelector('.mmlab-comparison-summary')`);
  assert.ok(await evaluate(`document.querySelector('.mmlab-comparison-summary').textContent.includes('B 组比另一组早到达')`));
  await precise(999); assert.equal(await number("theta"), "60°");
  await click(".mmlab-comparison-manage button", "移除 B"); assert.ok(await evaluate(`!document.querySelector('.mmlab-comparison-player')`));
  await click(".mmlab-comparison-manage button", "清空对比组"); assert.ok(await evaluate(`!document.querySelector('.mmlab-comparisons')`));
  await click(".mmlab-presets button", "小倾角静止"); await click(".mmlab-parameter-play button", "按当前条件播放");
  assert.ok(await evaluate(`document.querySelector('[data-motion-state=stationary]').textContent.includes('已释放')`));
  assert.ok(await evaluate(`document.querySelector('.mmlab-notice').textContent.includes('静摩擦足以平衡')`));
  await click(".mmlab-parameter-play button", "查看本次观察解释");
  assert.ok(await evaluate(`document.querySelector('.mmlab-observation-explanation').textContent.includes('并非动画未启动')`));
  assert.ok(await evaluate(`document.activeElement===document.querySelector('.mmlab-observation-explanation')`));
  assert.equal(await evaluate("window.mockCalls"), 2, "Opening observation explanation does not request AI");
  await evaluate(`window.previousExplanation=document.querySelector('.mmlab-observation-explanation');true`);
  await click(".mmlab-parameter-play button", "查看本次观察解释");
  assert.ok(await evaluate(`window.previousExplanation!==document.querySelector('.mmlab-observation-explanation')&&document.activeElement===document.querySelector('.mmlab-observation-explanation')`));
  await click(".mmlab-observation-explanation button", "查看完整推导");
  assert.ok(await evaluate(`!document.querySelector('.mmlab-panel [hidden]')`));
  assert.ok(await evaluate(`document.activeElement===document.querySelector('.mmlab-derivation-target')`));
  await click(".mmlab-learning-mode button", "引导学习");
  assert.ok(await evaluate(`document.querySelector('.mmlab-transport .primary').disabled`));
  await click(".mmlab-live-question button", "固定当前题目"); await range(0, 30);
  assert.ok(await evaluate(`!document.querySelector('.mmlab-observation-explanation')`), "New parameters invalidate observation explanation");
  assert.ok(await evaluate(`document.querySelector('.mmlab-question-status li').textContent.includes('题目 5° → 当前 30°')`));
  for (const [label, key, value, expected] of [["滑轮连接体", "mA", 3, "3.0 kg"], ["小车碰撞", "m1", 3, "3.0 kg"], ["弹簧振子", "k", 100, "100 N/m"]]) {
    await click(".mmlab-tabs button", label); await range(0, value); assert.equal(await number(key), expected);
  }
  await click(".mmlab-learning-mode button", "自由探索");
  await click(".mmlab-parameter-play button", "按当前条件播放"); await wait(180); await click(".mmlab-parameter-play button", "暂停");
  await click(".mmlab-parameter-play button", "查看本次观察解释");
  assert.ok(await evaluate(`document.querySelector('.mmlab-observation-explanation').textContent.includes('回复力 F = −kx')`));
  await click(".mmlab-parameter-play button", "继续");
  assert.ok(await evaluate(`!document.querySelector('.mmlab-observation-explanation')`));
  await click(".mmlab-parameter-play button", "暂停"); await click(".mmlab-parameter-play button", "查看本次观察解释");
  await command("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: true }); await wait(150);
  assert.ok(await evaluate(`document.documentElement.scrollWidth<=innerWidth`));
  assert.equal(requests, 0); assert.deepEqual(errors, []);
  console.log("Question/UX browser passed: live/fixed questions, two learning modes, precise input/clamping, presets, synchronized transport, static feedback, A/B copy/differences/conclusion/removal, stale AI/cache, four models and mobile. No real AI requests.");
} finally { await command("Browser.close").catch(() => {}); socket.close(); }
