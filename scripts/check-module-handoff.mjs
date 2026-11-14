// Verify the generated overlay inside a minimal, separate Next host. Never delete host files.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../", import.meta.url));
const fixture = path.join(root, "exports", `handoff-check-${Date.now()}`);
function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: "inherit", windowsHide: true });
  if (result.status !== 0) throw Error(`Handoff check failed: ${command} ${args.join(" ")}`);
}
run("python", ["scripts/package-modules.py"]);
fs.mkdirSync(fixture, { recursive: true });
run("python", ["-c", "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])", path.join(root, "exports/science-modules.zip"), fixture]);
fs.writeFileSync(path.join(fixture, "package.json"), JSON.stringify({ name: "science-module-handoff-check", version: "1.0.0", private: true, dependencies: {}, devDependencies: {} }));
fs.writeFileSync(path.join(fixture, "tsconfig.json"), JSON.stringify({ compilerOptions: { target: "ES2020", lib: ["dom", "dom.iterable", "esnext"], strict: true, noEmit: true, esModuleInterop: true, module: "esnext", moduleResolution: "bundler", jsx: "react-jsx", skipLibCheck: true, baseUrl: ".", paths: { "@/*": ["./*"] }, plugins: [{ name: "next" }] }, include: ["**/*.ts", "**/*.tsx"], exclude: ["node_modules"] }));
fs.writeFileSync(path.join(fixture, "app/layout.tsx"), 'export default function Layout({children}:{children:React.ReactNode}){return <html lang="zh"><body>{children}</body></html>}\n');
fs.symlinkSync(path.join(root, "node_modules"), path.join(fixture, "node_modules"), "junction");
run(process.execPath, ["scripts/install-module-dependencies.mjs"], fixture);
run(process.execPath, [path.join(root, "node_modules/typescript/bin/tsc"), "--noEmit"], fixture);
// Backend is tested from the unpacked package using the installed isolated environment.
const python = path.join(root, "modules/electricity/backend", process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python");
run(python, ["modules/electricity/backend/check_module.py"], fixture);
console.log("Clean handoff passed: ZIP extracted into minimal host, dependency installer, all three module entrypoints, TypeScript compilation and electricity backend self-check. No host UI or secrets required. Fixture retained in exports for review.");
