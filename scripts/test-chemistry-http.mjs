// Integration checks use curated questions and unsupported inputs: no paid model calls.
import assert from "node:assert/strict";
import fs from "node:fs";
import { createHmac, randomUUID } from "node:crypto";

const base = process.env.CHEMISTRY_TEST_URL || "http://127.0.0.1:3013";
const localEnv = fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "";
const env = { ...Object.fromEntries(localEnv.split(/\r?\n/).filter(x => /^[A-Z_]+=/.test(x)).map(x => { const i = x.indexOf("="); return [x.slice(0, i), x.slice(i + 1)]; })), ...process.env };
const expires = Math.floor(Date.now() / 1000) + 3600;
const signature = createHmac("sha256", env.ACCESS_CODE || "").update(`intelligent-tutor/access-token/v1:${expires}`).digest("base64url");
const access = `IT_ACCESS=${expires}.${signature}`;
let owner = "";
let count = 0;
function check(value, expected, name) { assert.deepEqual(value, expected, name); count++; console.log(`PASS ${name}`); }
async function post(body, options = {}) {
  const response = await fetch(base + "/api/chemistry", { method: "POST", headers: { Cookie: access + (owner ? "; " + owner : ""), "Content-Type": "application/json", "x-forwarded-for": "127.0.0.254", ...options.headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  const cookie = response.headers.get("set-cookie");
  if (cookie && cookie.includes("chemistry_session=")) owner = cookie.match(/chemistry_session=[^;]+/)[0];
  return { status: response.status, data: await response.json() };
}

if (env.ACCESS_CODE) check((await fetch(base + "/api/chemistry")).status, 401, "unauthenticated API is rejected");
check((await post("{")).status, 400, "malformed JSON is rejected");
check((await post({ action: "plan", input: "硫酸铜与氢氧化钠" }, { headers: { Origin: "https://unrelated.example" } })).status, 403, "cross-origin calls are rejected");
check((await post({ action: "plan", input: "镁燃烧" }, { headers: { Origin: base } })).data.status, "unsupported", "same-origin calls pass while unsupported reactions stay blocked");
check((await post("x".repeat(97000))).status, 413, "actual oversized bodies are rejected");
const group = await post({ action: "questions", templateId: "cuso4_naoh", goal: "观察", history: [], mode: "curated" });
check(group.status, 200, "curated question group is available");
check(group.data.questions.length, 3, "all three question types are returned");
check(group.data.questions.some(q => "answer" in q || "explanation" in q || "checkpoints" in q), false, "answers are absent before submission");
const id = group.data.questions[0].id;
check((await post({ action: "answer", questionId: id, answer: "B", usedHint: false })).data.outcome, "correct", "choice answer is checked server-side");
const firstOwner = owner; owner = "chemistry_session=" + randomUUID();
check((await post({ action: "answer", questionId: id, answer: "B", usedHint: false })).status, 410, "other sessions cannot grade this question");
owner = firstOwner;
check((await post({ action: "answer", questionId: group.data.questions[1].id, answer: "二", usedHint: false })).data.outcome, "correct", "equivalent fill answers are accepted");
console.log(`${count} integration checks passed; no model calls made.`);
