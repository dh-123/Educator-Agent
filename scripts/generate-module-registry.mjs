import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modulesRoot = path.join(root, "modules");
const rootPackage = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const modules = readdirSync(modulesRoot, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(path.join(modulesRoot, entry.name, "module.json")))
  .map((entry) => {
    const directory = path.join(modulesRoot, entry.name);
    const manifest = JSON.parse(readFileSync(path.join(directory, "module.json"), "utf8"));
    if (!/^[a-z][a-z0-9-]*$/.test(manifest.id ?? "")) throw new Error(`${entry.name}: id must be a lowercase URL-safe identifier`);
    if (manifest.id !== entry.name) throw new Error(`${entry.name}: module.json id must match its directory`);
    if (manifest.schemaVersion !== 1) throw new Error(`${entry.name}: unsupported schemaVersion`);
    if (!manifest.workspace || !existsSync(path.resolve(directory, manifest.workspace))) throw new Error(`${entry.name}: workspace entry is missing`);
    if (!manifest.api?.namespace || !Array.isArray(manifest.api.routes)) throw new Error(`${entry.name}: api namespace/routes are required`);
    if (!manifest.assets?.manifest || !existsSync(path.resolve(directory, manifest.assets.manifest))) throw new Error(`${entry.name}: asset manifest is missing`);
    const dependencies = manifest.dependencies ?? {};
    for (const name of dependencies.npm ?? []) {
      if (!(name in (rootPackage.dependencies ?? {})) && !(name in (rootPackage.devDependencies ?? {}))) throw new Error(`${entry.name}: ${name} is not declared by root package.json`);
    }
    const requirements = dependencies.pythonRequirements;
    if (requirements && !existsSync(path.resolve(directory, requirements))) throw new Error(`${entry.name}: Python requirements file is missing`);
    const assets = JSON.parse(readFileSync(path.resolve(directory, manifest.assets.manifest), "utf8"));
    if (!Array.isArray(assets.files)) throw new Error(`${entry.name}: assets.files must be an array`);
    for (const asset of assets.files) {
      const source = path.resolve(directory, asset);
      if (!source.startsWith(directory + path.sep)) throw new Error(`${entry.name}: asset escapes module directory: ${asset}`);
      if (!existsSync(source)) throw new Error(`${entry.name}: asset is missing: ${asset}`);
    }
    return { id: manifest.id, directory, manifest, assets };
  })
  .sort((a, b) => a.id.localeCompare(b.id));

if (!modules.length) throw new Error("No modules with module.json were found");
const known = new Set();
for (const entry of modules) {
  if (known.has(entry.id)) throw new Error(`Duplicate module id: ${entry.id}`);
  known.add(entry.id);
}

const importLines = modules.map(({ id }, index) => `import module${index} from "./${id}";`).join("\n");
const recordLines = modules.map(({ id }, index) => `  ${JSON.stringify(id)}: module${index},`).join("\n");
const registry = `${importLines}\nimport type { Subject, SubjectModule } from "./contracts";\n\nexport const subjectModules = {\n${recordLines}\n} satisfies Record<Subject, SubjectModule>;\nexport const subjects = Object.fromEntries(Object.entries(subjectModules).map(([id, module]) => [id, module.config])) as unknown as Record<Subject, SubjectModule["config"]>;\nexport const lessons = Object.values(subjectModules).map((module) => module.lesson);\n`;
writeFileSync(path.join(modulesRoot, "registry.generated.ts"), registry, "utf8");
writeFileSync(path.join(modulesRoot, "subjects.generated.ts"), `export const subjectIds = ${JSON.stringify(modules.map(({ id }) => id))} as const;\nexport type Subject = typeof subjectIds[number];\n`, "utf8");

const outputAssets = path.join(root, "public", "module-assets");
for (const { id, directory, manifest, assets } of modules) {
  const target = path.join(outputAssets, id);
  mkdirSync(target, { recursive: true });
  if (manifest.assets.publicBase !== `/module-assets/${id}`) throw new Error(`${id}: publicBase must use its module asset namespace`);
  const basenames = new Set();
  for (const asset of assets.files) {
    const basename = path.basename(asset);
    if (basenames.has(basename)) throw new Error(`${id}: duplicate asset basename: ${basename}`);
    basenames.add(basename);
    cpSync(path.resolve(directory, asset), path.join(target, basename));
  }
}

const generated = {
  schemaVersion: 1,
  modules: modules.map(({ id, manifest }) => ({
    id,
    api: manifest.api,
    assets: manifest.assets,
    dependencies: manifest.dependencies ?? {},
    environment: manifest.environment ?? [],
  })),
};
const generatedDir = path.join(modulesRoot, "generated");
mkdirSync(generatedDir, { recursive: true });
writeFileSync(path.join(generatedDir, "manifest.json"), `${JSON.stringify(generated, null, 2)}\n`, "utf8");
console.log(`Prepared ${modules.length} module manifests, registry, and assets.`);
