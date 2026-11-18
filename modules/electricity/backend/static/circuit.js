/* ============================================================
 * Dynamic Circuit Tutor - frontend interaction layer
 *
 * Responsibilities:
 *   1. Package slider/switch changes as overrides and POST /api/simulate
 *      -> receive PySpice ground truth -> refresh the dashboard and canvas
 *   2. On answer click, POST /api/answer and render feedback
 *
 * Question config is injected into window.QUESTION by the template
 * ============================================================ */

(function () {
  const Q = window.QUESTION;
  const canvas = document.getElementById("circuitCanvas");
  const ctx = canvas.getContext("2d");

  // ---------- State ----------
  const overrides = {};
  window.addEventListener("message", event => {
    if (event.origin !== location.origin || event.source !== parent) return;
    if (event.data?.type === "science:request-state") {
      parent.postMessage({ type: "science:electricity:state", save: !!event.data.save, snapshot: { module: "electricity", schemaVersion: 1, experimentId: Q.id, state: { overrides: { ...overrides } } } }, location.origin);
    }
    if (event.data?.type === "science:restore" && event.data.snapshot?.experimentId === Q.id) {
      const values = event.data.snapshot.state?.overrides || {};
      for (const slider of document.querySelectorAll('input[type=range][data-id]')) {
        const value = values[slider.dataset.id];
        if (typeof value !== "number" || !Number.isFinite(value)) continue;
        slider.value = String(Math.min(Number(slider.max), Math.max(Number(slider.min), value)));
        overrides[slider.dataset.id] = Number(slider.value);
        const label = document.getElementById(`lbl_${slider.dataset.id}`);
        if (label) label.textContent = slider.value;
      }
      if (Q.switch_id && typeof values[Q.switch_id] === "boolean" && overrides[Q.switch_id] !== values[Q.switch_id]) document.getElementById("switchBtn")?.click();
      refreshPhysics();
    }
  });
  Q.adjustable.forEach((a) => (overrides[a.id] = a.default));
  if (Q.switch_id) overrides[Q.switch_id] = false;

  let physics = { node_voltages: {}, elements: {}, summary: { I_main: 0 } };
  let diagnosis = null;
  let exercise = null;
  let exerciseDone = false;
  let counterfactualContext = null;
  let counterfactualChoiceText = "";
  let counterfactualMedia = null;
  let counterfactualMode = "model";
  let counterfactualReason = "";
  let counterfactualSeed = null;
  let counterfactualControlMode = "canny";
  let physicsRevealed = false;
  let answerAttempts = 0;
  let exerciseAttemptCount = 0;
  let answerPending = false;
  const taskStartedAt = Date.now();
  const pageParams = new URLSearchParams(window.location.search);
  const rawCondition = pageParams.get("condition") || pageParams.get("group") || localStorage.getItem("circututor_condition") || "experimental";
  const condition = rawCondition === "control" ? "control" : "experimental";
  const isControl = condition === "control";
  const isExperimental = !isControl;
  const stage = pageParams.get("stage") || "learning_task";
  const maxMainAttempts = Math.max(1, parseInt(pageParams.get("max_attempts") || "3", 10) || 3);
  const participantId = resolveParticipantId();
  const sessionId = resolveSessionId();
  const studyTasks = Array.isArray(window.STUDY_TASKS) ? window.STUDY_TASKS : ["q2", "q25", "q26", "q29"];
  let currentCaseId = null;
  let finalChoiceKey = null;
  let paasSubmitted = false;
  physicsRevealed = isControl;
  try { localStorage.setItem("circututor_condition", condition); } catch (e) {}

  function resolveParticipantId() {
    const fromUrl = pageParams.get("pid") || pageParams.get("participant_id");
    if (fromUrl) {
      try { localStorage.setItem("circututor_participant_id", fromUrl); } catch (e) {}
      return fromUrl;
    }
    try {
      const stored = localStorage.getItem("circututor_participant_id");
      if (stored) return stored;
      const generated = window.crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : "participant_" + Math.random().toString(36).slice(2, 10);
      localStorage.setItem("circututor_participant_id", generated);
      return generated;
    } catch (e) {
      return "participant_" + Math.random().toString(36).slice(2, 10);
    }
  }

  function resolveSessionId() {
    const fromUrl = pageParams.get("session_id") || pageParams.get("sid");
    if (fromUrl) {
      try { localStorage.setItem("circututor_study_session_id", fromUrl); } catch (e) {}
      return fromUrl;
    }
    try {
      const stored = localStorage.getItem("circututor_study_session_id");
      if (stored) return stored;
      const generated = window.crypto && crypto.randomUUID
        ? crypto.randomUUID()
        : "session_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
      localStorage.setItem("circututor_study_session_id", generated);
      return generated;
    } catch (e) {
      return "session_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
    }
  }

  function currentOverridesSnapshot() {
    return { ...overrides };
  }

  function logEvent(eventType, payload) {
    const event = {
      participant_id: participantId,
      condition,
      session_id: sessionId,
      stage,
      qid: Q.id,
      case_id: currentCaseId,
      event_type: eventType,
      timestamp: new Date().toISOString(),
      elapsed_ms: Date.now() - taskStartedAt,
      overrides: currentOverridesSnapshot(),
      payload: payload || {},
    };
    const body = JSON.stringify(event);
    if (eventType === "page_leave" && navigator.sendBeacon) {
      try {
        const blob = new Blob([body], { type: "application/json" });
        navigator.sendBeacon("/api/log", blob);
        return;
      } catch (e) {}
    }
    fetch("/api/log", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch((e) => console.warn("log failed", e));
  }

  logEvent("page_load", { path: location.pathname, session_id: sessionId, max_main_attempts: maxMainAttempts, mode: condition });

  function studyQueryString(extra) {
    const params = new URLSearchParams();
    params.set("pid", participantId);
    params.set("sid", sessionId);
    params.set("condition", condition);
    Object.entries(extra || {}).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") params.set(key, value);
    });
    return params.toString();
  }

  function renderModeBanner() {
    const banner = document.getElementById("modeBanner");
    if (!banner) return;
    if (isControl) {
      banner.textContent = "Control condition: conventional simulator readings are available; after completion you receive written answer feedback only.";
    } else {
      banner.textContent = "CircuTutor condition: submit a prediction first, then receive comparison feedback, causal reasoning, diagnosis, and follow-up practice.";
    }
  }

  renderModeBanner();

  // Particles: progress normalized by total path length [0,1)
  const particles = Array.from({ length: 30 }, (_, i) => i / 30);

  function exportCircuitReference() {
    if (!canvas) return;
    try {
      const dataUrl = canvas.toDataURL("image/png");
      const link = document.createElement("a");
      link.href = dataUrl;
      link.download = `${Q.id || "circuit"}_reference.png`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } catch (err) {
      console.error("exportCircuitReference failed", err);
    }
  }

  function copyTextToClipboard(text, button) {
    if (!text) return;
    const onSuccess = () => {
      if (!button) return;
      const original = button.textContent;
      button.textContent = "Copied";
      button.disabled = true;
      setTimeout(() => {
        button.textContent = original || "Copy";
        button.disabled = false;
      }, 1800);
    };

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(onSuccess).catch(() => fallbackCopy(text, button, onSuccess));
    } else {
      fallbackCopy(text, button, onSuccess);
    }
  }

  function fallbackCopy(text, button, onSuccess) {
    try {
      const dummy = document.createElement("textarea");
      dummy.value = text;
      dummy.setAttribute("readonly", "true");
      dummy.style.position = "absolute";
      dummy.style.left = "-9999px";
      document.body.appendChild(dummy);
      dummy.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(dummy);
      if (ok) onSuccess();
    } catch (err) {
      console.warn("Clipboard copy failed", err);
      if (button) button.textContent = "Copy failed";
    }
  }

  function escapeHtml(value) {
    if (value === undefined || value === null) return "";
    return String(value).replace(/[&<>"']/g, (ch) => {
      switch (ch) {
        case "&": return "&amp;";
        case "<": return "&lt;";
        case ">": return "&gt;";
        case '"': return "&quot;";
        case "'": return "&#39;";
        default: return ch;
      }
    });
  }

  function componentLabel() {
    return Q.measure_label || "Bulb";
  }

  function collectBulbMetrics(ctx) {
    if (!ctx) return [];
    const bulbs = Array.isArray(ctx.bulbs) ? ctx.bulbs : [];
    const physicsBefore = ctx.physics_before || {};
    const physicsAfter = ctx.physics_after || {};
    return bulbs.map((b) => {
      const beforeEl = physicsBefore.elements?.[b.spice] || {};
      const afterEl = physicsAfter.elements?.[b.spice] || {};
      const beforePower = typeof beforeEl.power === "number" ? beforeEl.power : 0;
      const afterPower = typeof afterEl.power === "number" ? afterEl.power : 0;
      const beforeCurrent = typeof beforeEl.current === "number" ? beforeEl.current : 0;
      const afterCurrent = typeof afterEl.current === "number" ? afterEl.current : 0;
      return {
        id: b.id,
        label: b.label,
        spice: b.spice,
        beforePower,
        afterPower,
        beforeCurrent,
        afterCurrent,
        deltaPower: afterPower - beforePower,
      };
    });
  }

  function summarizeBulbChanges(metrics) {
    if (!metrics.length) return "no significant brightness change";
    const statements = metrics
      .map((m) => {
        if (Math.abs(m.deltaPower) <= 0.05) return null;
        const dir = m.deltaPower > 0 ? "brightens" : "dims";
        const pct = m.beforePower > 0.05
          ? `${Math.abs(m.deltaPower / m.beforePower * 100).toFixed(0)}%`
          : `${Math.abs(m.deltaPower).toFixed(2)}W`;
        return `bulb ${m.label} ${dir} by ${pct}`;
      })
      .filter(Boolean);
    if (!statements.length) return "bulb luminance remains stable";
    return statements.join(", ");
  }

  function deriveBulbDirectives(choiceText) {
    const directives = [];
    const txt = (choiceText || counterfactualChoiceText || "").toLowerCase();
    if (txt.includes("a") && (txt.includes("dim") || txt.includes("dark"))) {
      directives.push("bulb A dim gray");
    }
    if (txt.includes("b") && (txt.includes("bright"))) {
      directives.push("bulb B bright golden yellow");
    }
    if (txt.includes("c") && (txt.includes("bright"))) {
      directives.push("bulb C warm orange");
    }
    return directives;
  }

  function composeDiffusionPrompt(choiceText) {
    // Simplified prompt: focus on bulb brightness changes and preserve wiring
    const base = [
      "circuit diagram with clean black wiring, white background",
      "preserve all wires, components, labels exactly as shown"
    ];

    const directives = deriveBulbDirectives(choiceText);
    
    // Use only brightness directives; avoid complex descriptions
    return base.concat(directives).join(", ");
  }

  function composeNegativePrompt() {
    return "modified wires, changed lines, moved components, distorted circuit, extra bulbs, missing labels, text changes, blur, watercolor, 3d render, skewed perspective, glowing artifacts, artistic style";
  }

  function setPromptPreview(prompt, negativePrompt) {
    const promptNode = document.getElementById("cfPromptText");
    const negNode = document.getElementById("cfNegPromptText");
    if (promptNode) promptNode.textContent = prompt || "—";
    if (negNode) negNode.textContent = negativePrompt || "—";
  }

  // ---------- Simulation request, throttled to once per frame ----------
  let pending = false;
  let refreshQueued = false;
  async function refreshPhysics() {
    if (pending) { refreshQueued = true; return; }
    pending = true;
    try {
      const resp = await fetch("/api/simulate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ qid: Q.id, overrides }),
      });
      physics = await resp.json();
      if (!resp.ok || physics.error) throw new Error(physics.error || "Circuit simulation failed");
      updateDashboard();
      evaluateExerciseProgress();
    } catch (e) {
      logEvent("simulate_error", { message: e.message || String(e) });
      console.error("simulate failed", e);
    } finally {
      pending = false;
      if (refreshQueued) { refreshQueued = false; refreshPhysics(); }
    }
  }

  function updateDashboard() {
    const dashboard = document.getElementById("physicsDashboard");
    const mainNode = document.getElementById("val_i");
    if (!physicsRevealed) {
      if (dashboard) dashboard.classList.add("locked");
      if (mainNode) mainNode.innerText = "--";
      Q.bulbs.forEach((b) => {
        const node = document.getElementById(`val_p_${b.id}`);
        if (node) node.innerText = "--";
      });
      return;
    }

    if (dashboard) dashboard.classList.remove("locked");
    const I = physics.summary?.I_main ?? 0;
    if (mainNode) mainNode.innerText = I.toFixed(2);
    Q.bulbs.forEach((b) => {
      const el = physics.elements?.[b.spice];
      const p = el ? el.power : 0;
      const node = document.getElementById(`val_p_${b.id}`);
      if (node) node.innerText = p.toFixed(2);
    });
  }

  // ---------- Slider bindings ----------
  document.querySelectorAll('input[type=range]').forEach((slider) => {
    const id = slider.dataset.id;
    slider.addEventListener("input", () => {
      const v = parseFloat(slider.value);
      overrides[id] = v;
      document.getElementById(`lbl_${id}`).innerText = v;
      logEvent("parameter_change", { id, value: v });
      refreshPhysics();
    });
  });

  // ---------- Switch ----------
  const switchBtn = document.getElementById("switchBtn");
  if (switchBtn && Q.switch_id) {
    switchBtn.addEventListener("click", () => {
      overrides[Q.switch_id] = !overrides[Q.switch_id];
      const closed = overrides[Q.switch_id];
      switchBtn.innerText = closed
        ? "🔌 Current state: switch closed (click to open)"
        : "🔌 Current state: switch open (click to close)";
      switchBtn.classList.toggle("red", closed);
      logEvent("switch_toggle", { switch_id: Q.switch_id, closed });
      refreshPhysics();
    });
  }

  // ---------- Answer submission + comparison panel ----------
  let answered = false;

  window.addEventListener("beforeunload", () => {
    logEvent("page_leave", {
      answered,
      task_completed: answered,
      answer_attempts: answerAttempts,
      retries: Math.max(0, answerAttempts - 1),
      exercise_done: exerciseDone,
      max_main_attempts: maxMainAttempts,
    });
  });

  function powerToColor(p) {
    // Map power to color: low-power blue-gray -> medium orange -> high-power bright yellow
    if (p < 0.1) return { bg: "#bdc3c7", fill: "#95a5a6", text: "#666" };
    if (p < 2)   return { bg: "#f5cba7", fill: "#e67e22", text: "#a04000" };
    if (p < 5)   return { bg: "#f9e79f", fill: "#f1c40f", text: "#7d6608" };
    return { bg: "#fdebd0", fill: "#e74c3c", text: "#922b21" };
  }

  function changeTag(before, after) {
    const diff = after - before;
    const pct = before > 0.01 ? Math.abs(diff / before * 100).toFixed(0) : "—";
    if (diff > 0.05) return `<span class="bulb-change change-up">↑ Brightens +${pct}%</span>`;
    if (diff < -0.05) return `<span class="bulb-change change-down">↓ Dims -${pct}%</span>`;
    return `<span class="bulb-change change-same">— Unchanged</span>`;
  }

  function renderBulbRow(bulb, elData, maxP) {
    const p = elData ? elData.power : 0;
    const I = elData ? elData.current : 0;
    const c = powerToColor(p);
    const barWidth = maxP > 0 ? Math.max(4, (p / maxP) * 100) : 4;
    return `
      <div class="bulb-row">
        <div class="bulb-icon" style="background:${c.bg}; border-color:${c.fill};">
          ${bulb.label}
        </div>
        <div class="bulb-info">
          <div class="bulb-name">${componentLabel()} ${bulb.label}</div>
          <div class="bulb-power" style="color:${c.text}">P = ${p.toFixed(2)} W</div>
          <div class="bulb-bar"><div class="bulb-bar-fill" style="width:${barWidth}%;background:${c.fill};"></div></div>
          <div style="font-size:12px;color:#888;margin-top:2px">I = ${Math.abs(I).toFixed(3)} A</div>
        </div>
      </div>`;
  }

  function showComparisonPanel(data) {
    const panel = document.getElementById("comparisonPanel");
    const beforeDiv = document.getElementById("beforeBulbs");
    const afterDiv = document.getElementById("afterBulbs");
    const explDiv = document.getElementById("explanationText");

    const bulbs = data.bulbs || [];
    const pb = data.physics_before;
    const pa = data.physics_after;
    const labels = data.comparison_labels || {};
    const beforeTitle = document.getElementById("beforeStateTitle");
    const afterTitle = document.getElementById("afterStateTitle");
    if (beforeTitle && labels.before) beforeTitle.textContent = labels.before;
    if (afterTitle && labels.after) afterTitle.textContent = labels.after;

    // Find maximum power for normalizing power bars
    let maxP = 0.1;
    bulbs.forEach(b => {
      const p1 = pb?.elements?.[b.spice]?.power || 0;
      const p2 = pa?.elements?.[b.spice]?.power || 0;
      maxP = Math.max(maxP, p1, p2);
    });

    // Render both sides
    let beforeHTML = "", afterHTML = "";
    let explanations = [];

    bulbs.forEach(b => {
      const elBefore = pb?.elements?.[b.spice];
      const elAfter = pa?.elements?.[b.spice];
      const pBefore = elBefore?.power || 0;
      const pAfter = elAfter?.power || 0;

      beforeHTML += renderBulbRow(b, elBefore, maxP);
      afterHTML += renderBulbRow(b, elAfter, maxP) + changeTag(pBefore, pAfter);

      // Generate physics explanation
      const diff = pAfter - pBefore;
      if (Math.abs(diff) > 0.05) {
        const dir = diff > 0 ? "increases" : "decreases";
        explanations.push(
          `<b>${componentLabel()} ${b.label}</b>: power ${dir} from ${pBefore.toFixed(2)}W to ${pAfter.toFixed(2)}W -> ${diff > 0 ? "brightens" : "dims"}`
        );
      } else {
        explanations.push(`<b>${componentLabel()} ${b.label}</b>: power remains approximately unchanged (${pAfter.toFixed(2)}W)`);
      }
    });

    // Main circuit current
    const I_before = pb?.summary?.I_main || 0;
    const I_after = pa?.summary?.I_main || 0;
    beforeHTML = `<div style="text-align:center;margin-bottom:8px;font-size:13px;color:#888">
      Main circuit current I = <b>${I_before.toFixed(3)} A</b></div>` + beforeHTML;
    afterHTML = `<div style="text-align:center;margin-bottom:8px;font-size:13px;color:#888">
      Main circuit current I = <b>${I_after.toFixed(3)} A</b></div>` + afterHTML;

    beforeDiv.innerHTML = beforeHTML;
    afterDiv.innerHTML = afterHTML;

    // Explanation text
    let explHTML = `<p><b>📐 Physics-Based Analysis:</b></p><p>` + explanations.join("<br>") + `</p>`;
    if (!data.correct) {
      explHTML += `<p style="margin-top:8px"><b>You selected ${data.your_choice} (${data.your_text})</b>,
        but the simulation-grounded outcome is <b>${data.correct_choice} (${data.correct_text})</b>.</p>`;
      const explanation = data.feedback_explanation || "Use the simulation-grounded before-and-after comparison above to trace how equivalent resistance, current, voltage drop, and power changed.";
      explHTML += `<p style="color:#7f8c8d;font-size:13px">${explanation}</p>`;
    } else if (data.feedback_explanation) {
      explHTML += `<p style="color:#7f8c8d;font-size:13px">${data.feedback_explanation}</p>`;
    }
    explDiv.innerHTML = explHTML;

    panel.classList.add("show");
    logEvent("comparison_shown", { correct: !!data.correct, choice: data.your_choice });
    // Scroll to comparison panel
    setTimeout(() => panel.scrollIntoView({ behavior: "smooth", block: "start" }), 300);
  }

  function disableMainOptions() {
    document.querySelectorAll("#optionsBox button").forEach(b => {
      b.disabled = true;
      b.style.opacity = "0.7";
      b.style.cursor = "default";
    });
  }

  function renderRetryFeedback(data, btn) {
    btn.classList.add("wrong");
    btn.disabled = true;
    btn.style.opacity = "0.65";
    const attemptsLeft = Math.max(0, maxMainAttempts - answerAttempts);
    const fb = document.getElementById("feedback");
    fb.innerHTML = `Incorrect. Try again. Attempts left: <b>${attemptsLeft}</b>.`;
    fb.className = "feedback show no";
    const note = document.getElementById("retryNote");
    if (note) note.textContent = `Retry count so far: ${Math.max(0, answerAttempts - 1)}.`;
    logEvent("retry_prompt", {
      choice: data.your_choice,
      attempt_index: answerAttempts,
      attempts_left: attemptsLeft,
      case_id: currentCaseId,
    });
  }

  function markFinalOptions(data, selectedKey) {
    document.querySelectorAll("#optionsBox button").forEach((b) => {
      const key = b.dataset.key;
      if (key === data.correct_choice) b.classList.add("right");
      if (key === selectedKey && key !== data.correct_choice) b.classList.add("wrong");
    });
  }

  function renderControlWrittenFeedback(data) {
    const fb = document.getElementById("feedback");
    const explanation = data.feedback_explanation || "Review the written explanation and compare it with your final prediction.";
    fb.innerHTML = data.correct
      ? `<b>Correct.</b> You selected ${data.your_choice} (${data.your_text}).<br><span>${escapeHtml(explanation)}</span>`
      : `<b>Incorrect.</b> You selected ${data.your_choice}; the correct answer is <b>${data.correct_choice}</b> (${escapeHtml(data.correct_text)}).<br><span>${escapeHtml(explanation)}</span>`;
    fb.className = "feedback show " + (data.correct ? "ok" : "no");
    logEvent("control_written_feedback_shown", { correct: !!data.correct, choice: data.your_choice });
  }

  function prepareAnswerAnnotations(data) {
    answerAnnotations = {};
    (data.bulbs || []).forEach(b => {
      const pBefore = data.physics_before?.elements?.[b.spice]?.power || 0;
      const pAfter = data.physics_after?.elements?.[b.spice]?.power || 0;
      answerAnnotations[b.id] = { before: pBefore, after: pAfter };
    });
  }

  function revealExperimentalFeedback(data, selectedKey) {
    const fb = document.getElementById("feedback");
    fb.innerHTML = data.correct
      ? `✅ <b>Correct.</b> You selected ${data.your_choice} (${data.your_text}). See the physics-based analysis below.`
      : `❌ <b>Incorrect.</b> You selected ${data.your_choice}; the correct answer is <b>${data.correct_choice}</b>. See the physics-based comparison below.`;
    fb.className = "feedback show " + (data.correct ? "ok" : "no");

    if (Q.switch_id && !overrides[Q.switch_id]) {
      overrides[Q.switch_id] = true;
      if (switchBtn) {
        switchBtn.innerText = "🔌 Current state: switch closed (click to open)";
        switchBtn.classList.add("red");
      }
      refreshPhysics();
    }

    prepareAnswerAnnotations(data);
    showComparisonPanel(data);

    if (data.causal_chain && data.causal_chain.length > 0) {
      setTimeout(() => showCausalChain(data.causal_chain), data.correct ? 500 : 800);
    }

    if (!data.correct && Q.enable_counterfactual !== false) {
      triggerCounterfactual(Q.id, selectedKey, data.your_text);
    }

    if (data.diagnosis) {
      diagnosis = data.diagnosis;
      renderDiagnosisCard(diagnosis, data.followup_strategies || []);
    }
  }

  function showPaasPrompt() {
    if (stage !== "learning_task") return;
    const card = document.getElementById("paasCard");
    const scale = document.getElementById("paasScale");
    if (!card || !scale || paasSubmitted) return;
    scale.innerHTML = "";
    for (let value = 1; value <= 9; value += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = String(value);
      button.addEventListener("click", async () => {
        if (paasSubmitted) return;
        const payload = {
          participant_id: participantId,
          condition,
          session_id: sessionId,
          stage: "paas_after_task",
          qid: Q.id,
          case_id: currentCaseId,
          timestamp: new Date().toISOString(),
          elapsed_ms: Date.now() - taskStartedAt,
          event_type: "paas_submit",
          instrument: "Paas",
          responses: [{
            instrument: "Paas",
            subscale: "mental_effort",
            item_id: `paas_${Q.id}`,
            item_text: "How much mental effort did this task require?",
            response_value: value,
            scale_min: 1,
            scale_max: 9,
            reverse_scored: false,
            notes: `qid=${Q.id}`,
          }],
        };
        const status = document.getElementById("paasStatus");
        try {
          await fetch("/api/study/questionnaire", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          paasSubmitted = true;
          button.classList.add("selected");
          scale.querySelectorAll("button").forEach((b) => { b.disabled = true; });
          if (status) status.textContent = "Mental-effort rating saved.";
          logEvent("paas_submit", { qid: Q.id, value, case_id: currentCaseId });
        } catch (e) {
          if (status) status.textContent = "Could not save rating.";
          logEvent("paas_error", { message: e.message || String(e) });
        }
      });
      scale.appendChild(button);
    }
    card.classList.add("show");
  }

  function showTaskNextCard() {
    const card = document.getElementById("taskNextCard");
    if (!card) return;
    const currentIndex = studyTasks.indexOf(Q.id);
    const links = [];
    if (currentIndex >= 0 && currentIndex < studyTasks.length - 1) {
      const nextQid = studyTasks[currentIndex + 1];
      links.push(`<a href="/q/${encodeURIComponent(nextQid)}?${studyQueryString({ stage: "learning_task" })}">Next Task</a>`);
    } else {
      links.push(`<a href="/study/test/posttest?${studyQueryString()}">Post-test</a>`);
    }
    links.push(`<a href="/study?${studyQueryString()}">Dashboard</a>`);
    card.innerHTML = links.join("") + `<span style="color:#60717d;font-size:13px">Main-task attempts: ${answerAttempts}; retries: ${Math.max(0, answerAttempts - 1)}.</span>`;
    card.classList.add("show");
  }

  function completeTask(data, selectedKey) {
    answered = true;
    finalChoiceKey = selectedKey;
    physicsRevealed = true;
    updateDashboard();
    markFinalOptions(data, selectedKey);
    disableMainOptions();
    const note = document.getElementById("retryNote");
    if (note) note.textContent = `Task completed in ${answerAttempts} attempt(s); retry count = ${Math.max(0, answerAttempts - 1)}.`;

    if (isControl) {
      answerAnnotations = null;
      renderControlWrittenFeedback(data);
    } else {
      revealExperimentalFeedback(data, selectedKey);
    }

    showPaasPrompt();
    showTaskNextCard();
  }

  document.querySelectorAll("#optionsBox button").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (answered || answerPending) return;
      answerPending = true;
      const key = btn.dataset.key;
      answerAttempts += 1;
      const submittedOverrides = currentOverridesSnapshot();
      logEvent("answer_attempt", {
        choice: key,
        attempt_index: answerAttempts,
        first_attempt: answerAttempts === 1,
        max_attempts: maxMainAttempts,
      });

      let data;
      try {
        const resp = await fetch("/api/answer", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            qid: Q.id,
            choice: key,
            overrides: submittedOverrides,
            participant_id: participantId,
            condition,
            session_id: sessionId,
            stage,
            timestamp: new Date().toISOString(),
            elapsed_ms: Date.now() - taskStartedAt,
            attempt_index: answerAttempts,
            first_attempt: answerAttempts === 1,
          }),
        });
        data = await resp.json();
        if (!resp.ok || data.error) {
          logEvent("answer_error", { choice: key, error: data.error || resp.statusText });
          answerAttempts -= 1;
          answerPending = false;
          return;
        }
      } catch (e) {
        logEvent("answer_error", { choice: key, error: e.message || String(e) });
        answerAttempts -= 1;
        answerPending = false;
        return;
      }

      currentCaseId = data.case_id || currentCaseId;
      const taskCompleted = !!data.correct || answerAttempts >= maxMainAttempts;
      parent.postMessage({ type: "science:electricity:learning-event", event: {
        knowledgeId: `circuit.${Q.id}`,
        outcome: data.correct ? "correct" : "incorrect",
        misconceptionId: data.diagnosis?.code || undefined,
      } }, location.origin);
      logEvent("answer_result", {
        choice: key,
        correct: !!data.correct,
        correct_choice: taskCompleted ? data.correct_choice : null,
        attempt_index: answerAttempts,
        first_attempt: answerAttempts === 1,
        task_completed: taskCompleted,
        completion_ms: taskCompleted ? Date.now() - taskStartedAt : null,
        retries: Math.max(0, answerAttempts - 1),
        response_overrides: data.overrides || null,
        case_id: currentCaseId,
        diagnosis_code: taskCompleted ? (data.diagnosis?.code || null) : null,
      });

      counterfactualContext = {
        bulbs: Array.isArray(data.bulbs) ? data.bulbs : [],
        physics_before: data.physics_before || null,
        physics_after: data.physics_after || null,
        correct: !!data.correct,
        your_choice: data.your_choice,
        your_text: data.your_text,
        correct_choice: data.correct_choice,
        correct_text: data.correct_text,
      };
      counterfactualChoiceText = data.your_text || data.your_choice || "";

      if (!taskCompleted) {
        renderRetryFeedback(data, btn);
        answerPending = false;
        return;
      }

      completeTask(data, key);
      answerPending = false;
    });
  });

  // ---------- Canvas annotations shown after answer submission ----------
  let answerAnnotations = null;  // {bulbId: {before, after, change}}

  function drawAnnotations() {
    if (!answerAnnotations) return;
    ctx.save();
    Q.bulbs.forEach(b => {
      const ann = answerAnnotations[b.id];
      if (!ann) return;
      const x = b.x;
      const y = b.y + 38;

      // Background plate
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.fillRect(x - 42, y - 2, 84, 36);
      ctx.strokeStyle = "#ddd";
      ctx.lineWidth = 1;
      ctx.strokeRect(x - 42, y - 2, 84, 36);

      // Power value
      ctx.font = "bold 13px Arial";
      ctx.textAlign = "center";
      const p = ann.after;
      ctx.fillStyle = p > 5 ? "#c0392b" : p > 2 ? "#e67e22" : "#2c3e50";
      ctx.fillText(`${p.toFixed(1)}W`, x, y + 12);

      // Change arrow
      const diff = ann.after - ann.before;
      if (Math.abs(diff) > 0.05) {
        const arrow = diff > 0 ? "▲" : "▼";
        const pct = Math.abs(diff / ann.before * 100).toFixed(0);
        ctx.font = "bold 12px Arial";
        ctx.fillStyle = diff > 0 ? "#e74c3c" : "#3498db";
        ctx.fillText(`${arrow}${pct}%`, x, y + 28);
      } else {
        ctx.font = "11px Arial";
        ctx.fillStyle = "#95a5a6";
        ctx.fillText("No change", x, y + 28);
      }
      ctx.textAlign = "start";
    });
    ctx.restore();
  }

  function renderDiagnosisCard(diag, strategies) {
    const card = document.getElementById("diagCard");
    const body = document.getElementById("diagBody");
    const ev = diag.evidence || {};
    const before = ev.before || {};
    const after = ev.after || {};
    const diff = ev.diff || {};
    const rows = Object.keys(after).map(id => {
      const b = before[id] ?? 0;
      const a = after[id] ?? 0;
      const d = diff[id] ?? (a - b);
      const dir = d > 0.05 ? "↑" : d < -0.05 ? "↓" : "=";
      return `<tr><td>${id}</td><td style="text-align:right">${b.toFixed(2)}</td><td style="text-align:right">${a.toFixed(2)}</td><td style="text-align:right">${dir} ${Math.abs(d).toFixed(2)}</td></tr>`;
    }).join("");
    const options = (strategies.length ? strategies : ["param_explore"]).map(s => {
      const label = s === "param_explore" ? "Parameter Exploration" : s === "template_variant" ? "Template Variant" : s === "contrastive_pair" ? "Contrastive Pair" : s === "llm_variant" ? "LLM-Generated Exercise" : "Generative Variant";
      return `<option value="${s}">${label}</option>`;
    }).join("");
    body.innerHTML = `
      <div style="font-weight:bold;font-size:15px;margin-bottom:6px">${diag.title || "Misconception Analysis"}</div>
      <div style="line-height:1.6;margin-bottom:8px">${diag.explanation || ""}</div>
      <div class="diag-evidence">
        <div style="font-weight:bold;margin-bottom:6px">Power evidence (W)</div>
        <table style="width:100%;font-size:13px;color:#555;border-collapse:collapse">
          <thead><tr><th style="text-align:left">Bulb</th><th style="text-align:right">Before</th><th style="text-align:right">After</th><th style="text-align:right">Change</th></tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      ${diag.llm_model ? `<div style=\"margin-top:6px;color:#888;font-size:12px\">Generated by LLM: ${diag.llm_model}<\/div>` : ''}
      <div class="followup-actions">
        <label style="font-size:13px;color:#555">Practice strategy:</label>
        <select id="followupStrategy">${options}</select>
        <button id="genExerciseBtn">Generate Follow-up Practice</button>
      </div>`;
    card.classList.add("show");
    const genBtn = document.getElementById("genExerciseBtn");
    if (genBtn) {
      genBtn.onclick = async () => {
        const sel = document.getElementById("followupStrategy").value;
        const choice = answeredChoiceKey();
        logEvent("followup_request", { choice, strategy: sel, case_id: currentCaseId });
        const ex = await requestExercise(Q.id, choice, sel);
        if (ex) {
          exercise = ex;
          exerciseDone = false;
          renderExerciseCard(exercise);
          evaluateExerciseProgress();
          setTimeout(() => document.getElementById("exerciseCard").scrollIntoView({behavior:"smooth", block:"start"}), 200);
        }
      };
    }
  }

  function answeredChoiceKey() {
    if (finalChoiceKey) return finalChoiceKey;
    const picked = document.querySelector('#optionsBox button.right, #optionsBox button.wrong');
    return picked ? picked.getAttribute('data-key') : null;
  }

  async function requestExercise(qid, choice, strategy) {
    try {
      const submittedOverrides = currentOverridesSnapshot();
      const resp = await fetch("/api/generate_followup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          qid,
          choice,
          strategy,
          overrides: submittedOverrides,
          participant_id: participantId,
          condition,
          session_id: sessionId,
          stage,
          case_id: currentCaseId,
          timestamp: new Date().toISOString(),
          elapsed_ms: Date.now() - taskStartedAt,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || data.error) {
        logEvent("followup_error", { choice, strategy, error: data.error || resp.statusText });
        return null;
      }
      currentCaseId = data.case_id || currentCaseId;
      logEvent("followup_ready", {
        choice,
        strategy,
        case_id: currentCaseId,
        exercise_type: data.exercise?.type || null,
        exercise_id: data.exercise?.id || null,
      });
      return data.exercise;
    } catch (e) {
      logEvent("followup_error", { choice, strategy, error: e.message || String(e) });
      console.error("generate_followup failed", e);
      return null;
    }
  }

  function renderExerciseCard(ex) {
    exerciseAttemptCount = 0;
    const card = document.getElementById('exerciseCard');
    const body = document.getElementById('exerciseBody');
    if (ex.type === 'mcq') {
      const opts = (ex.options || []).map(o => `<button class="mcq-opt" data-key="${o.key}">${o.key}. ${o.text}</button>`).join('');
      const displayImg = ex.image_url_styled || ex.image_url;
      const imgBlock = displayImg ? `
        <div style="text-align:center;margin:6px 0">
          <img src="${displayImg}" style="max-width:100%;border:1px solid #eee;border-radius:8px" />
          <div style="margin-top:6px;font-size:12px;color:#666">
            ${ex.image_url_styled ? `<button id=\"btnDlStyled\" style=\"margin-right:8px\">Download styled image<\/button>` : ''}
            ${ex.image_url_png ? `<button id=\"btnDlPng\" style=\"margin-right:8px\">Download PNG<\/button>` : ''}
            ${ex.image_url ? `<button id=\"btnDlSvg\">Download SVG<\/button>` : ''}
          </div>
        </div>` : '';
      body.innerHTML = `
        <div class="exercise-goal">${ex.title || 'Multiple-choice question'}</div>
        ${imgBlock}
        <div style="margin:6px 0 10px;color:#555">${ex.question || ''}</div>
        <div id="mcqBox" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">${opts}</div>
        <div id="mcqFeedback" class="exercise-status pending" style="margin-top:12px">Select an option</div>
        <div class="exercise-hint" style="margin-top:8px">${ex.explanation ? 'Explanation appears after submission' : (ex.hint || '')}</div>
        ${ex.llm_model ? `<div style=\"margin-top:6px;color:#888;font-size:12px\">Generated by: ${ex.llm_model}<\/div>` : ''}
      `;
      card.classList.add('show');
      // Download buttons
      setTimeout(() => {
        const a = document.createElement('a');
        const styledBtn = document.getElementById('btnDlStyled');
        if (styledBtn && ex.image_url_styled) {
          styledBtn.onclick = () => { a.href = ex.image_url_styled; a.download = 'diagram_styled.png'; a.click(); };
        }
        const pngBtn = document.getElementById('btnDlPng');
        if (pngBtn && ex.image_url_png) {
          pngBtn.onclick = () => { a.href = ex.image_url_png; a.download = 'diagram.png'; a.click(); };
        }
        const svgBtn = document.getElementById('btnDlSvg');
        if (svgBtn && ex.image_url) {
          svgBtn.onclick = () => { a.href = ex.image_url; a.download = 'diagram.svg'; a.click(); };
        }
      }, 0);
      // Bind options
      body.querySelectorAll('.mcq-opt').forEach(btn => {
        btn.onclick = () => {
          const key = btn.getAttribute('data-key');
          const correct = String(key) === String(ex.answer_key);
          exerciseAttemptCount += 1;
          logEvent("followup_mcq_submit", {
            exercise_id: ex.id || null,
            choice: key,
            correct,
            answer_key: ex.answer_key,
            attempt_index: exerciseAttemptCount,
            case_id: currentCaseId,
          });
          const fb = document.getElementById('mcqFeedback');
          fb.className = 'exercise-status ' + (correct ? 'done' : 'pending');
          fb.textContent = correct ? '✅ Correct' : '❌ Try again. Hint: focus on voltage division and current redistribution.';
          body.querySelectorAll('.mcq-opt').forEach(b => { b.disabled = true; b.style.opacity = '0.8'; });
          if (ex.explanation) {
            const hintNode = body.querySelector('.exercise-hint');
            if (hintNode) hintNode.textContent = ex.explanation;
          }
        };
      });
      return;
    }

    // Default param-type practice
    const condList = (ex.conditions || []).map(c => `<li><code>${c.metric} ${c.op} ${c.value}</code></li>`).join('');
    const imgBlock2 = ex.image_url ? `
      <div style="text-align:center;margin:6px 0">
        <img src="${ex.image_url}" style="max-width:100%;border:1px solid #eee;border-radius:8px" />
        <div style="margin-top:6px;font-size:12px;color:#666">
          <button id="btnDlSvg" style="margin-right:8px">Download SVG</button>
          ${ex.image_url_png ? `<button id=\"btnDlPng\">Download PNG<\/button>` : ''}
        </div>
      </div>` : '';
    body.innerHTML = `
      <div class="exercise-goal">${ex.title || 'Adaptive Follow-up Practice'}</div>
      ${imgBlock2}
      <div style="margin:6px 0 10px;color:#555">Goal: ${ex.goal || 'Explore the parameters using the hint'}</div>
      <div class="exercise-hint">${ex.hint || ''}</div>
      ${condList ? `<div style=\"margin-top:8px;color:#666;font-size:13px\">Success conditions:<ul style=\"margin:6px 0 0 18px\">${condList}</ul></div>` : ''}
      <div id="exerciseStatus" class="exercise-status pending">Use the sliders and switch above to satisfy the target conditions...</div>`;
    card.classList.add('show');
    // Download buttons
    setTimeout(() => {
      const a = document.createElement('a');
      const svgBtn = document.getElementById('btnDlSvg');
      if (svgBtn && ex.image_url) {
        svgBtn.onclick = () => { a.href = ex.image_url; a.download = 'diagram.svg'; a.click(); };
      }
      const pngBtn = document.getElementById('btnDlPng');
      if (pngBtn && ex.image_url_png) {
        pngBtn.onclick = () => { a.href = ex.image_url_png; a.download = 'diagram.png'; a.click(); };
      }
    }, 0);
  }

  function evaluateExerciseProgress() {
    if (!exercise || exerciseDone === true) return;
    if (exercise.type !== 'param') return;
    if (exercise.require_switch_closed && Q.switch_id && !overrides[Q.switch_id]) {
      setExercisePending('Close the switch first, then adjust the parameters.');
      return;
    }
    const conds = exercise.conditions || [];
    if (conds.length === 0) return; // No auto-grading conditions
    const ok = conds.every(checkCondition);
    if (ok) {
      exerciseDone = true;
      logEvent("followup_param_complete", {
        exercise_id: exercise.id || null,
        case_id: currentCaseId,
        conditions: conds,
      });
      setExerciseDone('Target conditions satisfied. You can continue exploring or return to the task list.');
    } else {
      setExercisePending('Keep adjusting the sliders to satisfy the target conditions...');
    }
  }

  function setExerciseDone(msg) {
    const node = document.getElementById('exerciseStatus');
    if (!node) return;
    node.className = 'exercise-status done';
    node.textContent = msg || 'Done';
  }

  function setExercisePending(msg) {
    const node = document.getElementById('exerciseStatus');
    if (!node) return;
    node.className = 'exercise-status pending';
    node.textContent = msg || 'In progress';
  }

  function metricValue(metric) {
    if (!metric) return undefined;
    if (metric.startsWith('summary.')) {
      const k = metric.split('.')[1];
      return physics.summary?.[k];
    }
    const [elem, prop] = metric.split('.');
    const el = physics.elements?.[elem];
    return el ? el[prop] : undefined;
  }

  function checkCondition(cond) {
    const v = metricValue(cond.metric);
    if (typeof v !== 'number') return false;
    const t = Number(cond.value);
    switch (cond.op) {
      case '>=': return v >= t - 1e-9;
      case '<=': return v <= t + 1e-9;
      case '>':  return v > t;
      case '<':  return v < t;
      case '==': return Math.abs(v - t) < 1e-6;
      default: return false;
    }
  }

  // ---------- Causal Reasoning Chain ----------
  let chainSteps = [];
  let chainIndex = -1;
  let chainAutoTimer = null;
  let highlightElements = [];  // Currently highlighted element ids

  function showCausalChain(steps) {
    chainSteps = steps;
    chainIndex = -1;
    const container = document.getElementById("chainSteps");

    let html = "";
    steps.forEach((s, i) => {
      html += `
        <div class="chain-step" id="chainStep${i}">
          <div class="step-connector">
            <div class="step-dot"></div>
            ${i < steps.length - 1 ? '<div class="step-line"></div>' : ''}
          </div>
          <div class="step-content">
            <div class="step-title">${i + 1}. ${s.title}</div>
            <div class="step-desc">${s.desc}</div>
          </div>
        </div>`;
    });
    container.innerHTML = html;

    document.getElementById("causalChain").classList.add("show");
    logEvent("causal_chain_show", { steps: steps.length });
    updateChainProgress();

    // Auto-play after answer submission
    setTimeout(() => chainAdvance(), 600);
  }

  function chainAdvance() {
    if (chainIndex >= chainSteps.length - 1) {
      clearInterval(chainAutoTimer);
      chainAutoTimer = null;
      const autoBtn = document.getElementById("chainAuto");
      if (autoBtn) autoBtn.textContent = "✓ Complete";
      return;
    }
    chainIndex++;
    updateChainUI();
  }

  function chainBack() {
    if (chainIndex <= 0) return;
    chainIndex--;
    updateChainUI();
  }

  function updateChainUI() {
    chainSteps.forEach((_, i) => {
      const el = document.getElementById(`chainStep${i}`);
      if (!el) return;
      el.classList.remove("active", "done");
      if (i < chainIndex) el.classList.add("done");
      else if (i === chainIndex) el.classList.add("active");
    });
    updateChainProgress();

    // Highlight canvas elements
    highlightElements = chainSteps[chainIndex]?.highlight || [];

    // Scroll current step into view
    const activeEl = document.getElementById(`chainStep${chainIndex}`);
    if (activeEl) activeEl.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function updateChainProgress() {
    const pct = chainSteps.length > 0 ? ((chainIndex + 1) / chainSteps.length * 100) : 0;
    const fill = document.getElementById("chainProgressFill");
    const text = document.getElementById("chainProgressText");
    if (fill) fill.style.width = pct + "%";
    if (text) text.textContent = `${Math.max(0, chainIndex + 1)} / ${chainSteps.length}`;
  }

  // Button bindings
  document.getElementById("chainNext")?.addEventListener("click", () => {
    logEvent("causal_chain_next", { from_index: chainIndex });
    chainAdvance();
  });
  document.getElementById("chainPrev")?.addEventListener("click", () => {
    logEvent("causal_chain_prev", { from_index: chainIndex });
    chainBack();
  });
  document.getElementById("chainAuto")?.addEventListener("click", () => {
    logEvent("causal_chain_auto_toggle", { running: !chainAutoTimer });
    if (chainAutoTimer) {
      clearInterval(chainAutoTimer);
      chainAutoTimer = null;
      document.getElementById("chainAuto").textContent = "▶ Auto Play";
    } else {
      document.getElementById("chainAuto").textContent = "⏸ Pause";
      chainAutoTimer = setInterval(chainAdvance, 2000);
    }
  });

  // Canvas highlight: draw flashing outlines around selected elements
  function drawHighlights() {
    if (highlightElements.length === 0) return;
    const t = Date.now() / 500;
    const alpha = 0.4 + 0.6 * Math.abs(Math.sin(t * Math.PI));

    ctx.save();
    ctx.strokeStyle = `rgba(52, 152, 219, ${alpha})`;
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 4]);

    highlightElements.forEach(id => {
      if (id === "switch" && Q.switch) {
        const sw = Q.switch;
        ctx.strokeRect(sw.x1 - 20, sw.y1 - 40, (sw.x2 - sw.x1) + 40, 60);
      } else if (id === "main") {
        // Highlight the whole main circuit path alongside the wire
        ctx.lineWidth = 6;
        ctx.strokeStyle = `rgba(231, 76, 60, ${alpha * 0.6})`;
        const mainWire = Q.wires?.find(w => w.branch === "main");
        if (mainWire) {
          ctx.beginPath();
          mainWire.path.forEach(([x, y], i) => i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y));
          ctx.stroke();
        }
      } else {
        const bulb = Q.bulbs.find(b => b.id === id);
        if (bulb) {
          ctx.strokeRect(bulb.x - 38, bulb.y - 38, 76, 76);
        }
      }
    });
    ctx.setLineDash([]);
    ctx.restore();
  }

  // ---------- AI counterfactual generation + polling ----------
  function triggerCounterfactual(qid, choice, choiceText, seed) {
    const card = document.getElementById("cfCard");
    card.classList.add("show");
    counterfactualMode = "model";
    counterfactualReason = "";
    counterfactualMedia = null;
    renderCounterfactualLoading("Stable Diffusion + ControlNet is generating a counterfactual circuit image...");

    const prompt = composeDiffusionPrompt(choiceText);
    const negativePrompt = composeNegativePrompt();
    setPromptPreview(prompt, negativePrompt);
    setTimeout(() => card.scrollIntoView({ behavior: "smooth", block: "start" }), 200);

    const seedToUse = typeof seed === "number" && !Number.isNaN(seed) ? seed : Math.floor(Math.random() * 1_000_000);
    counterfactualSeed = seedToUse;
    const seedLabel = document.getElementById("cfSeedLabel");
    if (seedLabel) seedLabel.textContent = `seed: ${seedToUse}`;
    const ctrlSelect = document.getElementById("cfControlMode");
    if (ctrlSelect) counterfactualControlMode = ctrlSelect.value || "canny";

    const urlParams = new URLSearchParams(location.search);
    const wantLegacyOverlay = urlParams.get('legacy_overlay') === '1';
    logEvent("counterfactual_request", {
      choice,
      mode: "sd",
      seed: seedToUse,
      control_mode: counterfactualControlMode,
    });

    fetch("/api/counterfactual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ qid, choice, prompt, negative_prompt: negativePrompt, mode: "sd", seed: seedToUse, control_mode: counterfactualControlMode, use_segmentation: true, segmentation_margin_px: 4, baseline_overlay: !wantLegacyOverlay }),
    })
      .then(r => r.json())
      .then(resp => {
        if (resp.status === "done" && resp.gif_url) {
          showCounterfactualGif(resp.gif_url, choiceText);
          return;
        }
        if (resp.status === "done") {
          renderCounterfactualFallback("The diffusion service returned no animation; showing simulation-based analysis.");
          return;
        }
        if (resp.status === "disabled" || resp.status === "offline") {
          renderCounterfactualFallback("Diffusion inference is disabled; showing programmatic visualization.");
          return;
        } else if (resp.task_id) {
          // Start polling
          pollCounterfactual(resp.task_id, choiceText);
        } else {
          renderCounterfactualFallback("Could not start the generation task.");
        }
      })
      .catch(e => renderCounterfactualFallback(e.message || "Generation failed"));
  }

  function pollCounterfactual(taskId, choiceText) {
    const interval = setInterval(async () => {
      try {
        const resp = await fetch(`/api/counterfactual_status/${taskId}`);
        const data = await resp.json();
        if (data.status === "done") {
          clearInterval(interval);
          if (data.gif_url) {
            showCounterfactualGif(data.gif_url, choiceText);
          } else {
            renderCounterfactualFallback("The diffusion task finished without an animation.");
          }
        } else if (data.status === "error") {
          clearInterval(interval);
          renderCounterfactualFallback(data.error || "Generation failed");
        }
        // pending/running -> keep polling
      } catch (e) {
        clearInterval(interval);
        renderCounterfactualFallback(e.message || "Generation failed");
      }
    }, 3000); // Poll every 3 seconds
  }

  function showCounterfactualGif(url, choiceText) {
    counterfactualMedia = {
      url,
      label: url.includes('_sd.') ? 'Stable Diffusion + ControlNet' : 'Programmatic Bloom v4',
      choiceText: choiceText || counterfactualChoiceText,
    };
    counterfactualMode = "model";
    counterfactualReason = "";
    updateCounterfactualView();
  }

  function renderCounterfactualFallback(reasonText) {
    counterfactualMode = "analysis";
    counterfactualReason = reasonText || "";
    updateCounterfactualView();
  }

  function showCfError(msg) {
    renderCounterfactualFallback(msg);
  }

  function renderCounterfactualLoading(text) {
    const body = document.getElementById("cfBody");
    if (!body) return;
    body.innerHTML = `
      <div class="cf-loading">
        <div class="spinner"></div>
        <span>${escapeHtml(text || "Preparing AI inference...")}</span>
      </div>`;
  }

  function renderCounterfactualModelView() {
    const body = document.getElementById("cfBody");
    if (!body) return;
    if (!counterfactualMedia) {
      renderCounterfactualFallback(counterfactualReason || "The diffusion model returned no result");
      return;
    }

    const controls = `
      <div class="cf-toolbar">
        <button class="cf-btn-ghost" id="btnCfToggle">Switch to Programmatic Analysis</button>
        <button class="cf-btn-ghost" id="btnCfExport">Download Circuit Reference</button>
      </div>`;

    body.innerHTML = `
      <div class="cf-model-wrap">
        <div class="cf-model-hero">
          <div class="cf-model-badge">${escapeHtml(counterfactualMedia.label)}</div>
          <img class="cf-model-img" src="${escapeHtml(counterfactualMedia.url)}" alt="Counterfactual circuit image">
        </div>
        ${controls}
        <div class="cf-caption">
          <b>AI inference</b>: If "${escapeHtml(counterfactualMedia.choiceText || counterfactualChoiceText)}" were correct, the bulb brightness changes would look like the animation above.<br>
          <span style="color:#8e44ad">However, the PySpice simulation shows a different physical outcome. See the programmatic analysis for comparison.</span>
        </div>
      </div>`;

    document.getElementById("btnCfToggle")?.addEventListener("click", () => {
      counterfactualMode = "analysis";
      updateCounterfactualView();
    });
    document.getElementById("btnCfExport")?.addEventListener("click", exportCircuitReference);
  }

  function renderCounterfactualAnalysisView() {
    const body = document.getElementById("cfBody");
    if (!body) return;
    if (!counterfactualContext) {
      body.innerHTML = `
        <div class="cf-error">
          ⚠️ AI generation is not ready: ${escapeHtml(counterfactualReason || "No available data")}
        </div>`;
      return;
    }

    const metrics = collectBulbMetrics(counterfactualContext);
    const beforeSummary = counterfactualContext.physics_before?.summary || {};
    const afterSummary = counterfactualContext.physics_after?.summary || {};
    const maxPower = metrics.reduce((acc, m) => Math.max(acc, m.beforePower, m.afterPower, 0.1), 0.1);

    const programmaticGif = buildProgrammaticTimeline(metrics, maxPower);

    function bulbMarkup(metric, isAfter) {
      const power = isAfter ? metric.afterPower : metric.beforePower;
      const current = isAfter ? metric.afterCurrent : metric.beforeCurrent;
      const norm = maxPower > 0 ? Math.max(0.12, power / maxPower) : 0.12;
      let changeChip = "";
      if (isAfter) {
        const diff = metric.deltaPower;
        const status = Math.abs(diff) <= 0.05 ? "same" : diff > 0 ? "up" : "down";
        const pct = metric.beforePower > 0.05
          ? `${Math.abs(diff / metric.beforePower * 100).toFixed(0)}%`
          : `${Math.abs(diff).toFixed(2)}W`;
        let chipText = "≈ Unchanged";
        if (status === "up") chipText = `↑ Brightens +${pct}`;
        else if (status === "down") chipText = `↓ Dims -${pct}`;
        const chipClass = status === "same" ? "cf-change-same" : (status === "up" ? "cf-change-up" : "cf-change-down");
        changeChip = `<span class="cf-bulb-change ${chipClass}">${chipText}</span>`;
      }

      return `
        <div class="cf-fallback-bulb">
          <div class="cf-bulb-visuals">
            <div class="cf-bulb-glow ${isAfter ? "after" : "before"}" style="--glow:${norm.toFixed(2)}">${escapeHtml(metric.label)}</div>
            <div>
              <div class="cf-bulb-meta">
                <span>P = ${power.toFixed(2)} W</span>
                <span>I = ${Math.abs(current).toFixed(3)} A</span>
              </div>
              ${changeChip}
            </div>
          </div>
        </div>`;
    }

    const beforeBulbsHTML = metrics.length
      ? metrics.map((m) => bulbMarkup(m, false)).join("")
      : `<div style="font-size:12px;color:#7f8c8d">No bulb data available</div>`;
    const afterBulbsHTML = metrics.length
      ? metrics.map((m) => bulbMarkup(m, true)).join("")
      : `<div style="font-size:12px;color:#7f8c8d">No bulb data available</div>`;

    const beforeCurrent = typeof beforeSummary.I_main === "number" ? beforeSummary.I_main : 0;
    const afterCurrent = typeof afterSummary.I_main === "number" ? afterSummary.I_main : 0;
    const legendLeft = counterfactualChoiceText
      ? `⚡ Programmatic inference: assuming "${escapeHtml(counterfactualChoiceText)}" is correct`
      : "⚡ Programmatic counterfactual inference";
    const legendRight = `<span>Main circuit current: <b>${beforeCurrent.toFixed(3)} A</b> -> <b>${afterCurrent.toFixed(3)} A</b></span>`;

    const noteLines = [];
    if (counterfactualReason) noteLines.push(`⚠️ ${escapeHtml(counterfactualReason)}`);
    if (counterfactualContext.correct_choice && counterfactualContext.correct_text) {
      noteLines.push(`Correct answer: ${escapeHtml(counterfactualContext.correct_choice)} (${escapeHtml(counterfactualContext.correct_text)})`);
    }
    noteLines.push("Note: this view uses programmatic simulation, so brightness changes can be inspected without a diffusion model.");
    const noteBlock = `<div class="cf-fallback-note">${noteLines.join("<br>")}</div>`;

    const toolbar = `
      <div class="cf-toolbar">
        <button class="cf-btn-ghost" id="btnCfBack">Switch to AI Generation Preview</button>
        <button class="cf-btn-ghost" id="btnCfExport2">Download Circuit Reference</button>
      </div>`;

    body.innerHTML = `
      <div class="cf-label">Programmatic Bloom v4 · Simulated</div>
      <div class="cf-fallback">
        <div class="cf-fallback-legend">
          <span>${legendLeft}</span>
          ${legendRight}
        </div>
        <div class="cf-fallback-grid">
          <div class="cf-fallback-column before">
            <div class="cf-fallback-title">Assumed Prediction State</div>
            ${beforeBulbsHTML}
          </div>
          <div class="cf-fallback-column after">
            <div class="cf-fallback-title">Actual Simulation Outcome</div>
            ${afterBulbsHTML}
          </div>
        </div>
        ${programmaticGif}
        ${noteBlock}
        ${toolbar}
      </div>`;

    document.getElementById("btnCfBack")?.addEventListener("click", () => {
      counterfactualMode = counterfactualMedia ? "model" : "analysis";
      updateCounterfactualView();
    });
    document.getElementById("btnCfExport2")?.addEventListener("click", exportCircuitReference);
  }

  function buildProgrammaticTimeline(metrics, maxPower) {
    if (!metrics.length) {
      return "";
    }

    const bulletItems = metrics.map((metric) => {
      const diff = metric.deltaPower;
      const sentiment = Math.abs(diff) <= 0.05 ? "remains unchanged" : diff > 0 ? "gradually brightens" : "gradually dims";
      return `<li><b>${escapeHtml(metric.label)}</b>: ${sentiment} (power ${metric.beforePower.toFixed(2)}W -> ${metric.afterPower.toFixed(2)}W)</li>`;
    }).join("");

    const keyframes = metrics.map((metric, index) => {
      const progress = metrics.length > 1 ? (index / (metrics.length - 1)) : 0.5;
      const normalized = maxPower > 0 ? Math.max(0.18, metric.afterPower / maxPower) : 0.18;
      return `
        <div class="cf-timeline-step" style="--step:${progress.toFixed(2)}">
          <div class="cf-timeline-bulb" style="--glow:${normalized.toFixed(2)}">${escapeHtml(metric.label)}</div>
          <div class="cf-timeline-meta">
            <span>P: ${metric.beforePower.toFixed(2)}W → ${metric.afterPower.toFixed(2)}W</span>
            <span>I: ${Math.abs(metric.beforeCurrent).toFixed(3)}A → ${Math.abs(metric.afterCurrent).toFixed(3)}A</span>
          </div>
        </div>`;
    }).join("");

    return `
      <div class="cf-timeline">
        <div class="cf-timeline-head">Programmatic Brightness-Transition Simulation</div>
        <div class="cf-timeline-gif">${keyframes}</div>
        <ul class="cf-timeline-notes">${bulletItems}</ul>
      </div>`;
  }

  function updateCounterfactualView() {
    if (counterfactualMode === "model") {
      renderCounterfactualModelView();
    } else if (counterfactualMode === "analysis") {
      renderCounterfactualAnalysisView();
    } else {
      renderCounterfactualLoading("Preparing AI inference...");
    }
  }

  // ---------- Render circuit diagram + particles ----------
  function drawBulb(x, y, label, power) {
    ctx.save();
    ctx.translate(x, y);
    if (power > 0.01) {
      ctx.shadowBlur = Math.min(power * 8, 60);
      ctx.shadowColor = power > 5 ? "#f1c40f" : power > 2 ? "#e67e22" : "#e74c3c";
      ctx.strokeStyle = ctx.shadowColor;
    } else {
      ctx.strokeStyle = "#333";
    }
    ctx.beginPath(); ctx.arc(0, 0, 25, 0, Math.PI * 2); ctx.lineWidth = 3; ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-15, 0); ctx.lineTo(-8, -10); ctx.lineTo(0, 10); ctx.lineTo(8, -10); ctx.lineTo(15, 0);
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "#2c3e50";
    ctx.font = "bold 18px Arial";
    ctx.fillText(label, x - 6, y - 35);
  }

  // Flatten polyline segments for cumulative-length interpolation
  function flatten(path) {
    const segs = [];
    let total = 0;
    for (let i = 0; i < path.length - 1; i++) {
      const [x1, y1] = path[i];
      const [x2, y2] = path[i + 1];
      const len = Math.hypot(x2 - x1, y2 - y1);
      segs.push({ x1, y1, x2, y2, len, t0: total });
      total += len;
    }
    return { segs, total };
  }

  const wirePaths = (Q.wires || []).map((w) => ({ ...flatten(w.path), branch: w.branch }));

  function pointAt(flat, progress) {
    const target = progress * flat.total;
    for (const s of flat.segs) {
      if (target <= s.t0 + s.len) {
        const k = (target - s.t0) / s.len;
        return [s.x1 + (s.x2 - s.x1) * k, s.y1 + (s.y2 - s.y1) * k];
      }
    }
    const last = flat.segs[flat.segs.length - 1];
    return [last.x2, last.y2];
  }

  function render() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    // 1. Wires
    ctx.strokeStyle = "#2c3e50";
    ctx.lineWidth = 4;
    (Q.wires || []).forEach((w) => {
      ctx.beginPath();
      w.path.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      ctx.stroke();
    });

    // 2. Battery
    if (Q.battery) {
      const { x, y, label } = Q.battery;
      ctx.fillStyle = "#fafafa"; ctx.fillRect(x - 20, y - 20, 40, 40);
      ctx.beginPath(); ctx.moveTo(x - 10, y - 10); ctx.lineTo(x - 10, y + 10); ctx.lineWidth = 6; ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x + 10, y - 15); ctx.lineTo(x + 10, y + 15); ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = "#333"; ctx.font = "14px Arial"; ctx.fillText(label, x - 12, y + 35);
    }

    // 3. Switch
    if (Q.switch) {
      const sw = Q.switch;
      const closed = !!overrides[Q.switch_id];
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(Math.min(sw.x1, sw.x2) - 5, Math.min(sw.y1, sw.y2) - 30, Math.abs(sw.x2 - sw.x1) + 10, 50);
      ctx.beginPath();
      ctx.moveTo(sw.x1, sw.y1);
      if (closed) ctx.lineTo(sw.x2, sw.y2);
      else ctx.lineTo(sw.x2 - 10, sw.y2 - 30);
      ctx.lineWidth = 4; ctx.stroke();
      ctx.beginPath(); ctx.arc(sw.x1, sw.y1, 4, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(sw.x2, sw.y2, 4, 0, Math.PI * 2); ctx.fill();
    }

    // 4. Bulbs, with power from backend PySpice
    Q.bulbs.forEach((b) => {
      const p = physicsRevealed ? (physics.elements?.[b.spice]?.power ?? 0) : 0;
      ctx.fillStyle = "#fafafa";
      ctx.fillRect(b.x - 30, b.y - 30, 60, 60);
      drawBulb(b.x, b.y, b.label, p);
    });

    // 5. Particles, speed proportional to I_main
    const I = physicsRevealed ? (physics.summary?.I_main ?? 0) : 0;
    ctx.fillStyle = "#3498db";
    if (physicsRevealed && wirePaths.length > 0) {
      // Particles on the main circuit path
      const main = wirePaths.find((w) => w.branch === "main") || wirePaths[0];
      particles.forEach((p, i) => {
        particles[i] = (p + I * 0.004) % 1;
        const [x, y] = pointAt(main, particles[i]);
        ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill();
      });

      // Branch particles, scaled by branch current
      wirePaths.filter((w) => w.branch !== "main").forEach((branch) => {
        const spiceId = `R_${branch.branch}`;
        const branchI = Math.abs(physics.elements?.[spiceId]?.current ?? 0);
        if (branchI < 0.01) return;
        for (let k = 0; k < 8; k++) {
          const t = ((Date.now() / 1000) * branchI * 0.5 + k / 8) % 1;
          const [x, y] = pointAt(branch, t);
          ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
        }
      });
    }

    // 6. Power annotations shown after answer submission
    drawAnnotations();

    // 7. Causal-chain highlights for the active reasoning step
    drawHighlights();

    requestAnimationFrame(render);
  }

  // ---------- Startup ----------
  refreshPhysics();
  render();

  // Counterfactual retry button and control-mode selection
  document.getElementById("btnCfRetry")?.addEventListener("click", () => {
    const choiceKey = answeredChoiceKey();
    const choiceText = counterfactualChoiceText || (choiceKey ? `${choiceKey}` : "");
    if (!choiceKey) return;
    triggerCounterfactual(Q.id, choiceKey, choiceText, Math.floor(Math.random() * 1_000_000));
  });
})();
