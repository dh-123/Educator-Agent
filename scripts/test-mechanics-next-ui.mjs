import assert from "node:assert/strict";

const origin = process.env.MECHANICS_APP_URL ?? "http://localhost:3001";
const cdpBase = process.env.MECHANICS_CDP_URL ?? "http://localhost:9331";
const targets = await (await fetch(`${cdpBase}/json`)).json();
const page = targets.find((target) => target.type === "page" && target.url.includes("/prototype"));
if (!page) throw new Error("Open /prototype in the headless test browser first");

const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});
let nextId = 0;
const pending = new Map();
socket.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (!message.id) return;
  const task = pending.get(message.id);
  if (!task) return;
  pending.delete(message.id);
  if (message.error) task.reject(new Error(`${message.error.message} (${JSON.stringify(message.error.data ?? {})})`));
  else task.resolve(message.result);
});
function send(method, params = {}) {
  const id = ++nextId;
  socket.send(JSON.stringify({ id, method, params }));
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
}
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text);
  return result.result.value;
}
async function waitFor(expression, timeout = 10000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  throw new Error(`Timed out waiting for: ${expression}`);
}
function literal(value) { return JSON.stringify(value); }
function clickPracticeButton(label) {
  return evaluate(`Array.from(document.querySelectorAll('.mmlab-targeted-practice button')).find((button) => button.innerText.trim() === ${literal(label)})?.click()`);
}

try {
  await send("Runtime.enable");
  await send("Page.enable");
  const history = process.env.MECHANICS_TEST_HISTORY === "completed"
    ? ["incline", "pulley", "collision", "spring"].flatMap((topic) =>
      ["concept", "application", "transfer"].flatMap((stage) =>
        [1, 2, 3].map((index) => {
          const id = `previous-${topic}-${stage}-${index}`;
          return {
            id, sessionId: "previous-session", module: "mechanics",
            type: "answer.submitted", outcome: "correct", occurredAt: Date.now(),
            knowledgeId: `${topic}.prediction`, practiceStage: stage, questionId: id, questionSlotId: id,
          };
        })))
    : [];
  await evaluate(`localStorage.setItem("intelligent-tutor:mechanics-learning-events:v1", ${literal(JSON.stringify(history))}); true`);
  await send("Page.navigate", { url: `${origin}/prototype` });
  await waitFor("Boolean(Array.from(document.querySelectorAll('button')).find((button) => button.innerText.includes('PhysLab')))");
  await new Promise((resolve) => setTimeout(resolve, 1000));
  await evaluate(`Array.from(document.querySelectorAll('button')).find((button) => button.innerText.includes('PhysLab'))?.click()`);
  await waitFor("Boolean(document.querySelector('.mmlab-learning-stats article'))");
  assert.equal(await evaluate("document.querySelectorAll('.mmlab-learning-stats article').length"), 4);
  assert.equal(await evaluate("document.querySelectorAll('.mmlab-topic-stages li').length"), 12);
  assert.equal(await evaluate("document.querySelector('.mmlab-profile-recent').open"), false);
  assert.equal(await evaluate("document.querySelector('.mmlab-profile-hero h2').innerText"), "力学学习全览");
  if (!history.length) {
    assert.equal(await evaluate("document.querySelector('.mmlab-profile-overview strong').innerText"), "0/4 板块");
    assert.equal(await evaluate("document.querySelectorAll('.mmlab-topic-heading [data-state=\"尚未开始\"]').length"), 4);
  }
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 1, mobile: false });
  await waitFor("window.innerWidth === 375");
  assert.equal(await evaluate("(() => { const grid = document.querySelector('.mmlab-learning-stats'); return grid.scrollWidth <= grid.clientWidth + 1; })()"), true);
  await send("Emulation.clearDeviceMetricsOverride");

  const sections = [
    ["incline.prediction", "斜面"],
    ["pulley.prediction", "滑轮连接体"],
    ["collision.prediction", "小车碰撞"],
    ["spring.prediction", "弹簧振子"],
  ];
  const stages = [
    ["concept", "基础理解"],
    ["application", "条件应用"],
    ["transfer", "迁移思考"],
  ];

  for (const [knowledgeId, title] of sections) {
    const articleSelector = `.mmlab-learning-stats article`;
    await evaluate(`Array.from(document.querySelectorAll(${literal(articleSelector)})).find((article) => article.innerText.includes(${literal(title)}))?.querySelector('button.mmlab-learning-button')?.click()`);
    await waitFor("Boolean(document.querySelector('.mmlab-targeted-practice select'))");

    for (const [stage, stageLabel] of stages) {
      if (await evaluate("document.querySelector('.mmlab-targeted-practice select').value") !== stage) {
        await evaluate(`(() => { const select=document.querySelector('.mmlab-targeted-practice select'); const setter=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; setter.call(select,${literal(stage)}); select.dispatchEvent(new Event('change',{bubbles:true})); return true; })()`);
      }

      const response = await fetch(`${origin}/api/mechanics/practice?knowledgeId=${encodeURIComponent(knowledgeId)}&stage=${stage}`);
      assert.equal(response.status, 200, `${knowledgeId}/${stage} cache request failed`);
      const data = await response.json();
      assert.ok(data.questions?.length, `${knowledgeId}/${stage} has no cached question for the UI test`);
      const cachedQuestion = data.questions[0];

      await waitFor(`Boolean(document.querySelector('.mmlab-practice-stage')?.innerText === ${literal(stageLabel)} && document.querySelector('.mmlab-targeted-practice .mmlab-practice-options'))`);
      const shownPrompt = await evaluate("document.querySelector('.mmlab-practice-stage').nextElementSibling.innerText");
      assert.equal(shownPrompt, cachedQuestion.prompt, `${knowledgeId}/${stage} did not show its cached question`);

      await evaluate(`document.querySelectorAll('.mmlab-practice-options button')[${cachedQuestion.answerIndex}]?.click()`);
      await evaluate(`Array.from(document.querySelectorAll('.mmlab-targeted-practice button')).find((button) => button.innerText.trim() === '提交答案')?.click()`);
      await waitFor("Array.from(document.querySelectorAll('.mmlab-targeted-practice button')).some((button) => button.innerText.trim() === '下一题')");
      await evaluate(`Array.from(document.querySelectorAll('.mmlab-targeted-practice button')).find((button) => button.innerText.trim() === '下一题')?.click()`);

      const nextPrompt = await waitFor(`(() => { const stage=document.querySelector('.mmlab-practice-stage'); const prompt=stage?.nextElementSibling?.innerText; return prompt && prompt !== ${literal(cachedQuestion.prompt)} ? prompt : null; })()`);
      const nextStageLabel = await evaluate("document.querySelector('.mmlab-practice-stage').innerText");
      assert.equal(nextStageLabel, stageLabel, `${knowledgeId}/${stage} jumped to another difficulty`);
      const prompts = new Set([shownPrompt, nextPrompt]);
      const count = Math.max(3, data.questions.length);
      for (let index = 2; index <= count; index++) {
        await waitFor(`document.querySelector('.mmlab-targeted-practice small')?.innerText === "第 ${index} / ${count} 题"`);
        const prompt = await evaluate("document.querySelector('.mmlab-practice-stage').nextElementSibling.innerText");
        await evaluate("document.querySelector('.mmlab-practice-options button')?.click()");
        await clickPracticeButton("提交答案");
        if (index === count) {
          await clickPracticeButton("完成本轮");
        } else {
          await clickPracticeButton("下一题");
          const upcoming = await waitFor(`(() => { const prompt = document.querySelector('.mmlab-practice-stage')?.nextElementSibling?.innerText; return prompt && prompt !== ${literal(prompt)} ? prompt : null; })()`);
          assert.ok(!prompts.has(upcoming), "a prompt repeated within the round");
          prompts.add(upcoming);
        }
      }
      await waitFor("Boolean(document.querySelector('.mmlab-learning-empty button'))");
      await clickPracticeButton("再练一次");
      await waitFor(`document.querySelector('.mmlab-targeted-practice small')?.innerText === "第 1 / ${count} 题"`);
      console.log(`PASS ${knowledgeId} / ${stage}: ${count} distinct questions, finished and restarted`);
    }

    await evaluate(`Array.from(document.querySelectorAll('.mmlab-targeted-practice button')).find((button) => button.innerText.trim() === '收起')?.click()`);
  }

  assert.equal(await evaluate("document.querySelector('.mmlab-profile-overview strong').innerText"), "4/4 板块");
  await evaluate("document.querySelector('.mmlab-profile-recent summary').click()");
  assert.equal(await evaluate("document.querySelector('.mmlab-profile-recent').open"), true);
  assert.equal(await evaluate("document.querySelectorAll('.mmlab-profile-recent li').length"), 4);
  assert.match(await evaluate("document.querySelector('.mmlab-profile-recent p').innerText"), /独立答对率 \d+%/);

  const click = (label, selector = "button") => evaluate(`(() => {
    const button = [...document.querySelectorAll(${literal(selector)})].find((item) => item.innerText.trim() === ${literal(label)});
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`);
  await evaluate("document.querySelector('.mmlab-predict')?.closest('details')?.setAttribute('open', '')");
  await evaluate(`(() => {
    const original = window.fetch;
    window.fetch = (url, options) => {
      if (url === "/api/mechanics/practice" && options?.method === "POST") {
        const input = JSON.parse(options.body);
        if (input.target) {
          window.testPracticeTarget = input.target;
          if (input.target === "incline.force-motion-direction") return Promise.resolve(Response.json({ error: "测试：模型不可用" }, { status: 502 }));
          return Promise.resolve(Response.json({ questions: [{
            id: "ai-test-targeted-threshold", source: "ai", knowledgeId: input.knowledgeId, stage: input.stage,
            prompt: "箱子从静止放在斜面上，沿面重力分量为 13 N，最大静摩擦力为 17 N，释放后如何运动？",
            hint: "比较沿面重力和最大静摩擦力。", options: ["加速下滑", "保持静止", "沿面向上", "匀速下滑"],
            answerIndex: 1, explanation: "静摩擦可取 13 N，平衡沿面的重力分量，箱子保持静止。", misconceptionIds: [],
          }]}));
        }
      }
      if (url !== "/api/modules/mechanics/derive") return original(url, options);
      window.testDerivationRequest = JSON.parse(options.body);
      return Promise.resolve(Response.json({ result: {
        overview: "比较沿面受力", steps: [], pitfall: "先判断平衡条件",
        coachingQuestion: "若滑块保持静止，沿面各力应满足什么关系？",
      }}));
    };
    return true;
  })()`);
  assert.ok(await click("掌握详情与建议", ".mmlab-learning-stats article:first-child button"));
  await waitFor("document.querySelectorAll('.mmlab-profile-levels li').length === 3");
  for (const [wrongLabel, title, guess, answer, selectedIndex, variable, target, sourceLabel] of [
    ["A. 保持静止", "验证静摩擦的启动条件", "只有 A", "B. 保持静止", 0, "静摩擦", "incline.static-friction-threshold", "AI 变式题 · 答案已复算"],
    ["B. 沿斜面向上运动", "比较沿面合力与加速度", "两组相同", "B. 两者相同", 1, "质量", "incline.force-motion-direction", "精选变式题"],
  ]) {
    assert.ok(await click(wrongLabel), `Missing prediction: ${wrongLabel}`);
    assert.ok(await click("提交预测"));
    await waitFor(`[...document.querySelectorAll('.mmlab-stage-footer [role="status"]')].some((item) => item.innerText.includes(${literal("下一步推荐 · " + title)}))`);
    assert.ok(await click(title, ".mmlab-stage-footer button"));
    await waitFor("[...document.querySelectorAll('button')].some((b) => b.innerText.trim() === '解释我的预测')");
    assert.ok(await click("解释我的预测"));
    await waitFor("document.querySelector('[aria-label=\"AI 解题解析\"]')?.innerText.includes('试着想一想')");
    assert.equal(await evaluate("window.testDerivationRequest.focus"), "prediction");
    assert.equal(await evaluate("window.testDerivationRequest.prediction"), selectedIndex);
    const guided = `section[aria-label="${title}"]`;
    await waitFor(`Boolean(document.querySelector(${literal(guided)}))`);
    assert.ok(await click(guess, `${guided} button`));
    const differences = await evaluate(`document.querySelector(${literal(`${guided} .mmlab-comparison-differences strong`)})?.innerText`);
    assert.ok(differences?.includes(variable) && !differences.includes("、"));
    assert.ok(await click("同步播放", `${guided} button`));
    await waitFor(`[...document.querySelectorAll(${literal(`${guided} button`)})].some((b) => b.innerText.trim() === '完成观察，检查理解')`);
    assert.ok(await click("完成观察，检查理解", `${guided} button`));
    assert.ok(await click("做一道针对题", `${guided} button`));
    await waitFor(`document.querySelector('.mmlab-targeted-practice')?.innerText.includes(${literal(title)})`);
    await waitFor(`document.querySelector('.mmlab-targeted-practice')?.innerText.includes(${literal(sourceLabel)})`);
    assert.equal(await evaluate("window.testPracticeTarget"), target);
    assert.ok(await click(answer, ".mmlab-practice-options button"));
    await clickPracticeButton("提交答案");
    await waitFor(`[...document.querySelectorAll('.mmlab-profile-detail .mmlab-profile-evidence')].some((item) => item.innerText.includes(${literal(variable)}) && item.innerText.includes('本次复核通过') && item.innerText.includes('已完成对照观察'))`);
    await clickPracticeButton("完成本轮");
    await waitFor("document.querySelector('.mmlab-learning-empty')?.innerText.includes('结果已计入学习画像')");
    assert.ok(await click("重新预测"));
    console.log(`PASS guided incline: ${title}, comparison, targeted answer, profile update`);
  }

  assert.ok(await click("开始练习", ".mmlab-learning-stats article:first-child button"));
  await waitFor("Boolean(document.querySelector('.mmlab-targeted-practice select'))");
  await evaluate(`(() => {
    const select = document.querySelector('.mmlab-targeted-practice select');
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(select, 'application');
    select.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  })()`);
  await waitFor("document.querySelector('.mmlab-practice-stage')?.innerText === '条件应用'");
  assert.ok(await click("A. 静止", ".mmlab-practice-options button"));
  await clickPracticeButton("提交答案");
  const title = "验证静摩擦的启动条件";
  await waitFor(`document.querySelector('.mmlab-targeted-practice [role="status"]')?.innerText.includes(${literal("下一步推荐 · " + title)})`);
  assert.ok(await click(title, ".mmlab-targeted-practice button"));
  await waitFor(`Boolean(document.querySelector(${literal(`section[aria-label="${title}"]`)}))`);
  await clickPracticeButton("下一题");
  await waitFor("document.querySelector('.mmlab-targeted-practice small')?.innerText === '第 2 / 3 题'");
  console.log("PASS cached exercise mistake: immediate recommendation, opens the experiment, practice still advances");
} finally {
  socket.close();
}
