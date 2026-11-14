(function () {
  const startedAt = Date.now();
  const body = document.body;
  const participantId = body.dataset.pid || getParam("pid") || getParam("participant_id") || "";
  const sessionId = body.dataset.sid || getParam("sid") || getParam("session_id") || "";
  const condition = body.dataset.condition || getParam("condition") || "experimental";

  try {
    if (participantId) localStorage.setItem("circututor_participant_id", participantId);
    if (sessionId) localStorage.setItem("circututor_study_session_id", sessionId);
    if (condition) localStorage.setItem("circututor_condition", condition);
  } catch (e) {}

  function getParam(name) {
    return new URLSearchParams(window.location.search).get(name);
  }

  function payloadBase(stage) {
    return {
      participant_id: participantId,
      condition,
      session_id: sessionId,
      stage,
      timestamp: new Date().toISOString(),
      elapsed_ms: Date.now() - startedAt,
    };
  }

  async function postJson(url, payload) {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data.error) {
      throw new Error(data.error || resp.statusText || "Request failed");
    }
    return data;
  }

  function initParticipantForm() {
    const form = document.getElementById("participantForm");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const fd = new FormData(form);
      const payload = {
        ...payloadBase("participant_profile"),
        age: fd.get("age") || "",
        gender: fd.get("gender") || "",
        education_level: fd.get("education_level") || "",
        prior_physics_course: fd.get("prior_physics_course") || "",
        prior_circuit_experience: fd.get("prior_circuit_experience") || "",
        notes: fd.get("notes") || "",
        consent: fd.get("consent") === "1",
      };
      const status = document.getElementById("participantStatus");
      try {
        await postJson("/api/study/participant", payload);
        if (status) status.textContent = "Profile saved.";
      } catch (e) {
        if (status) status.textContent = e.message;
      }
    });
  }

  function initTestForm() {
    const form = document.getElementById("studyTestForm");
    if (!form) return;
    const phase = body.dataset.phase || "test";
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const responses = {};
      document.querySelectorAll(".study-item").forEach((item) => {
        const itemId = item.dataset.itemId;
        const checked = form.querySelector(`input[name="${CSS.escape(itemId)}"]:checked`);
        responses[itemId] = checked ? checked.value : "";
      });
      const payload = {
        ...payloadBase(phase),
        phase,
        response_time_s: ((Date.now() - startedAt) / 1000).toFixed(2),
        responses,
      };
      const status = document.getElementById("testStatus");
      try {
        const result = await postJson("/api/study/test", payload);
        if (status) status.textContent = `Saved. Score: ${result.score}/${result.max_score} (${result.percent.toFixed(1)}%).`;
        form.querySelectorAll("input, button").forEach((el) => { el.disabled = true; });
      } catch (e) {
        if (status) status.textContent = e.message;
      }
    });
  }

  function initQuestionnaireForm() {
    const form = document.getElementById("questionnaireForm");
    if (!form) return;
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const responses = [];
      document.querySelectorAll(".item").forEach((item) => {
        const itemId = item.dataset.itemId;
        const input = form.querySelector(`input[name="${CSS.escape(itemId)}"]:checked`) || form.querySelector(`textarea[name="${CSS.escape(itemId)}"]`);
        responses.push({
          instrument: item.dataset.instrument || "",
          subscale: item.dataset.subscale || "",
          item_id: itemId,
          item_text: item.dataset.itemText || "",
          response_value: input ? input.value : "",
          scale_min: item.dataset.scaleMin || "",
          scale_max: item.dataset.scaleMax || "",
          reverse_scored: item.dataset.reverseScored === "true",
        });
      });
      const payload = {
        ...payloadBase("questionnaire"),
        instrument: "session_questionnaire",
        responses,
      };
      const status = document.getElementById("questionnaireStatus");
      try {
        const result = await postJson("/api/study/questionnaire", payload);
        if (status) status.textContent = `Saved ${result.items} questionnaire responses.`;
        form.querySelectorAll("input, textarea, button").forEach((el) => { el.disabled = true; });
      } catch (e) {
        if (status) status.textContent = e.message;
      }
    });
  }

  initParticipantForm();
  initTestForm();
  initQuestionnaireForm();
})();
