import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const backend = path.join(root, "modules/electricity/backend");
const virtualPython = path.join(backend, process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python");
const children = [];
let ending = false;
function launch(command, args, cwd) {
  const child = spawn(command, args, { cwd, stdio: "inherit", windowsHide: true }); children.push(child);
  child.on("error", error => { console.error(error.message); stop(1); });
  child.on("exit", code => { if (!ending) stop(code || 1); });
}
function stop(code = 0) { if (ending) return; ending = true; for (const child of children) child.kill(); setTimeout(() => process.exit(code), 250); }
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => stop(0));
async function available(url) { try { return (await fetch(url, { signal: AbortSignal.timeout(1500) })).ok; } catch { return false; } }
const port = process.env.ELECTRICITY_PORT || "5102";
const url = `http://127.0.0.1:${port}/api/electricity/backend/health`;
if (!await available(url)) {
  launch(fs.existsSync(virtualPython) ? virtualPython : "python", ["run.py"], backend);
  for (let i = 0; i < 40 && !ending; i++) { if (await available(url)) break; await new Promise(resolve => setTimeout(resolve, 500)); }
  if (!await available(url)) { console.error("Electricity health check failed. Run setup-modules.ps1."); stop(1); }
} else console.log("Using existing electricity service; it will not be stopped by this launcher.");
if (!ending && !process.argv.includes("--electricity-only")) {
  if (await available("http://127.0.0.1:3000/prototype")) console.log("Using existing web server: http://127.0.0.1:3000/science-modules");
  else launch(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "dev", "--hostname", "0.0.0.0"], root);
}
if (!children.length) process.exit(0);
