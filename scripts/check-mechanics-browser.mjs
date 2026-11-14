// Optional local smoke check: start Edge with --remote-debugging-port=9337 first.
import assert from "node:assert/strict";
import fs from "node:fs";

const pages = await (await fetch("http://127.0.0.1:9337/json/list")).json();
const page = pages.find(item => item.type === "page");
assert.ok(page, "An isolated browser page must be available");
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.addEventListener("open", resolve); socket.addEventListener("error", reject); });
let nextId = 0;
const pending = new Map();
const errors = [];
socket.addEventListener("message", event => {
  const data = JSON.parse(event.data);
  if (data.method === "Runtime.exceptionThrown") errors.push(data.params.exceptionDetails.text);
  if (data.id) { const waiter = pending.get(data.id); pending.delete(data.id); if (data.error) waiter.reject(data.error); else waiter.resolve(data.result); }
});
const command = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++nextId; pending.set(id, { resolve, reject }); socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => {
  const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
  return result.result.value;
};
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const click = text => evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(text)})); if (!b || b.disabled) throw new Error('Button unavailable'); b.click(); })()`);
const clock = () => evaluate(`Number(document.querySelector('.mmlab').textContent.match(/仿真时间 ([\\d.]+)/)[1])`);

try {
  await command("Runtime.enable");
  await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false });
  await command("Page.navigate", { url: "http://127.0.0.1:3000/mechanics" });
  let ready = false;
  for (let attempt = 0; attempt < 100; attempt++) {
    ready = await evaluate(`!!document.querySelector('.mmlab-popt')`);
    if (ready) break;
    await wait(200);
  }
  assert.ok(ready, "Mechanics page loads");
  await wait(800);
  await evaluate(`document.querySelectorAll('.mmlab-popt')[2].click()`);
  await wait(100); await click("提交预测"); await wait(100);
  await click("单步"); await wait(100);
  assert.equal(await clock(), 0.008);
  await click("释放"); await wait(350);
  assert.ok(await clock() > 0.15);
  await click("暂停"); await wait(100);
  const paused = await clock(); await wait(300);
  assert.equal(await clock(), paused, "Pause freezes physics time");
  await click("重置"); await wait(100);
  assert.equal(await clock(), 0);
  await evaluate(`(() => { const s = document.querySelector('select[aria-label="播放速度"]'); s.value='0.25'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await wait(100); await click("释放"); await wait(450); await click("暂停"); await wait(100);
  const slowTime = await clock();
  assert.ok(slowTime > 0.04 && slowTime < 0.25, `Slow motion clock: ${slowTime}`);
  await click("小车碰撞"); await wait(100);
  assert.equal(await clock(), 0);
  await evaluate(`document.querySelectorAll('.mmlab-popt')[1].click()`);
  await wait(100); await click("提交预测"); await wait(100);
  await evaluate(`(() => { const s = document.querySelector('select[aria-label="播放速度"]'); s.value='1'; s.dispatchEvent(new Event('change',{bubbles:true})); })()`);
  await wait(100); await click("释放"); await wait(1900); await click("暂停"); await wait(100);
  const collisionText = await evaluate(`document.querySelector('.mmlab').textContent`);
  assert.ok(/仿真 v₁ 1\.000 \/ v₂ 4\.000/.test(collisionText), "Collision values come from engine");
  await click("重置"); await wait(100); assert.equal(await clock(), 0);
  const wheelGap = await evaluate(`(() => {
    const svg = document.querySelector('.mmlab-canvas svg'), wheel = svg.querySelector('circle');
    const matrix = wheel.getScreenCTM(), center = new DOMPoint(0,0).matrixTransform(matrix);
    const track = svg.querySelector('[data-track]');
    const rail = new DOMPoint(0,Number(track.getAttribute('y1'))).matrixTransform(track.getScreenCTM());
    return rail.y - center.y - 10 * Math.hypot(matrix.a,matrix.b);
  })()`);
  assert.ok(Math.abs(wheelGap) < 0.1, `Wheels contact track: ${wheelGap}`);
  await click("斜面"); await wait(100);
  const stageHeight = await evaluate(`document.querySelector('.mmlab-stage').getBoundingClientRect().height`);
  assert.ok(stageHeight < 1000, `Independent stage height: ${stageHeight}`);
  await evaluate(`document.querySelectorAll('.mmlab-switch')[1].click()`); await wait(100);
  assert.equal(await evaluate(`document.querySelector('.mmlab-stage').getBoundingClientRect().height`), stageHeight, "Derivation does not stretch canvas");
  for (const index of [0, 3]) {
    await evaluate(`document.querySelectorAll('input[type=range]')[${index}].focus()`);
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End" });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "End", code: "End" });
  }
  await evaluate(`document.querySelectorAll('.mmlab-popt')[2].click()`); await wait(100);
  await click("提交预测"); await wait(100); await click("释放"); await wait(1800);
  assert.ok(await evaluate(`!!document.querySelector('.mmlab-end')`), "Measurement end displayed on canvas");
  assert.equal(await evaluate(`(() => { const svg=document.querySelector('.mmlab-canvas svg'), b=svg.viewBox.baseVal; return [...svg.querySelectorAll('line[marker-end]')].every(l => ['1','2'].every(n => Number(l.getAttribute('x'+n))>=b.x && Number(l.getAttribute('x'+n))<=b.x+b.width && Number(l.getAttribute('y'+n))>=b.y && Number(l.getAttribute('y'+n))<=b.y+b.height)); })()`), true, "Extreme incline arrows remain inside viewBox");
  fs.mkdirSync("node_modules/.cache/animation-audit", { recursive: true });
  const shot = await command("Page.captureScreenshot", { format: "png" });
  fs.writeFileSync("node_modules/.cache/animation-audit/fixed-incline.png", Buffer.from(shot.data,"base64"));
  await click("重播"); await wait(100); await click("重新预测"); await wait(150);
  assert.equal(await clock(), 0, "Prediction resets running experiment");
  assert.equal(await evaluate(`document.querySelector('.mmlab-stage .primary').disabled`), true);
  await click("弹簧振子"); await wait(100);
  assert.ok(await evaluate(`document.querySelectorAll('.mmlab-canvas line[marker-end]').length > 0`));
  await evaluate(`document.querySelectorAll('.mmlab-switch')[0].click()`); await wait(100);
  assert.equal(await evaluate(`document.querySelectorAll('.mmlab-canvas line[marker-end]').length`), 0, "Spring vectors obey toggle");
  await click("滑轮连接体"); await wait(100);
  assert.equal(await evaluate(`!!document.querySelector('.mmlab-canvas path[d*=" A22 22"]')`), true, "Rope wraps around pulley");
  await command("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  await click("自由搭建"); await wait(350);
  const count = () => evaluate(`Number(document.querySelector('.mmlab-sb [role=status]').textContent.match(/：([0-9]+)/)[1])`);
  assert.equal(await count(), 5);
  await click("+ 斜面"); await wait(150); assert.equal(await count(), 6);
  await click("重置"); await wait(150); assert.equal(await count(), 5, "Reset removes custom static ramps");
  await click("清空"); await wait(150); assert.equal(await count(), 0);
  await click("失重"); await click("+ 方块"); await wait(200);
  const target = await evaluate(`(() => {
    const canvas=document.querySelector('canvas'), ctx=canvas.getContext('2d'), ratio=canvas.width/860;
    for(let x=330;x<530;x++) {
      const pixel=ctx.getImageData(Math.round(x*ratio),Math.round(40*ratio),1,1).data;
      if(pixel[0]<220 && pixel[1]<210 && pixel[2]>225 && pixel[2]-pixel[0]>20) {
        const rect=canvas.getBoundingClientRect();
        return {x:rect.x+(x+5)/860*rect.width,y:rect.y+40/520*rect.height};
      }
    }
    return null;
  })()`);
  assert.ok(target, "Find sandbox block in rendered canvas");
  await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: target.x, y: target.y });
  await command("Input.dispatchMouseEvent", { type: "mousePressed", x: target.x, y: target.y, button: "left", clickCount: 1 });
  await wait(100);
  await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: target.x+25, y: target.y+20, button: "left", buttons: 1 });
  await wait(100);
  assert.ok(await evaluate(`!!document.querySelector('.mmlab-sb-info')`), "DPR 2 mouse coordinates select and drag a visible body");
  await command("Input.dispatchMouseEvent", { type: "mouseReleased", x: target.x+25, y: target.y+20, button: "left", clickCount: 1 });
  assert.ok(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), "Mobile has no horizontal overflow");
  const mobileWidth = await evaluate(`document.querySelector('canvas').getBoundingClientRect().width`);
  await command("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1050, deviceScaleFactor: 1, mobile: false }); await wait(200);
  assert.ok(await evaluate(`document.querySelector('canvas').getBoundingClientRect().width`) > mobileWidth, "Sandbox resizes with viewport");
  assert.deepEqual(errors, [], "No browser runtime exceptions");
  console.log("Browser checks passed: playback, slow motion, track contact, independent canvas layout, extreme vectors, replay, prediction reset, spring arrows, pulley rope, sandbox reset/clear, DPR 2 dragging and responsive layout.");
} finally {
  await command("Browser.close").catch(() => {});
  socket.close();
}
