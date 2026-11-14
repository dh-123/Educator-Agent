import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const candidate = path.join(root, "modules/electricity/backend", process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python");
const result = spawnSync(fs.existsSync(candidate) ? candidate : "python", ["modules/electricity/backend/check_module.py"], { cwd: root, stdio: "inherit", windowsHide: true });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
