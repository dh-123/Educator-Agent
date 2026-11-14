import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const typescript = fileURLToPath(import.meta.resolve("typescript/bin/tsc"));
const compile = spawnSync(process.execPath, [typescript, "--target", "ES2022", "--module", "commonjs", "--moduleResolution", "node", "--strict", "--esModuleInterop", "--skipLibCheck", "--rootDir", ".", "--outDir", ".next/chemistry-tests", "modules/chemistry/domain/catalog.ts", "modules/chemistry/domain/contracts.ts", "modules/chemistry/domain/learning.ts", "modules/chemistry/domain/questions.ts", "modules/chemistry/domain/request-policy.ts"], { cwd: root, stdio: "inherit" });
if (compile.status !== 0) process.exit(compile.status ?? 1);
const run = spawnSync(process.execPath, ["--test", "tests/chemistry.test.mjs"], { cwd: root, stdio: "inherit" });
process.exit(run.status ?? 1);
