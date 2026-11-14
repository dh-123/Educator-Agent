// Run in the receiving project after extracting the overlay. Never overwrite host files.
import fs from "node:fs";
import path from "node:path";
const root = process.cwd();
const requirements = JSON.parse(fs.readFileSync(path.join(root, "integration/dependencies.json"), "utf8"));
const filename = path.join(root, "package.json");
const pkg = JSON.parse(fs.readFileSync(filename, "utf8"));
let changed = false;
for (const section of ["dependencies", "devDependencies"]) for (const [name, version] of Object.entries(requirements[section] ?? {})) {
  if (pkg.dependencies?.[name] || pkg.devDependencies?.[name]) continue;
  (pkg[section] ??= {})[name] = version; changed = true;
}
if (changed) {
  const backup = filename + ".before-science-modules";
  if (!fs.existsSync(backup)) fs.copyFileSync(filename, backup);
  fs.writeFileSync(filename, JSON.stringify(pkg, null, 2) + "\n");
}
for (const relative of ["lib/auth/access.ts", "lib/auth/config.ts", "lib/rate-limit.ts"]) {
  const target = path.join(root, relative);
  if (fs.existsSync(target)) { console.log("Keep host implementation:", relative); continue; }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(path.join(root, "integration/host-dependencies", relative), target);
}
console.log("Dependencies merged without replacing installed version declarations. Next run pnpm install and setup-modules.ps1. Host Next 16/React 19 + @/* alias required; verify auth helper exports with check-modules.ps1.");
