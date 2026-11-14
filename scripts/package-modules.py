"""Build a source overlay for a similar Next app; never include credentials or user data."""
from pathlib import Path
import hashlib
import json
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DEST = ROOT / "exports" / "science-modules.zip"
FILES = ["modules/mechanics", "modules/electricity", "modules/chemistry", "modules/shared", "modules/integration", "modules/workspace-contracts.ts", "modules/contracts.ts", "app/api/mechanics/derive/route.ts", "app/api/electricity/backend/[[...path]]/route.ts", "app/api/chemistry/route.ts", "public/chemcorrector", "app/science-modules/page.tsx", "integration", "scripts/setup-modules.ps1", "scripts/start-modules.ps1", "scripts/start-modules.mjs", "scripts/check-modules.ps1", "scripts/install-module-dependencies.mjs", "scripts/package-modules.py", "docs/MODULE_HANDOFF.md", "docs/PROJECT_STRUCTURE.md"]
EXCLUDED = {".venv", "__pycache__", ".ipynb_checkpoints", "models", "node_modules"}
FILES.extend(["scripts/check-electricity.mjs", "scripts/check-module-handoff.mjs", "scripts/check-electricity-browser.mjs", "scripts/test-chemistry.mjs", "scripts/test-chemistry-http.mjs", "tests/chemistry.test.mjs", "tests/mechanics-simulation.test.mjs", "tests/mechanics-derivation.test.mjs", "docs/MECHANICS_SIMULATION.md"])


def allowed(relative):
    name = relative.name
    return not (any(part in EXCLUDED for part in relative.parts) or (name.startswith(".env") and name != ".env.example") or name.endswith((".pyc", ".log")) or str(relative).replace("\\", "/").startswith(("modules/electricity/backend/data/logs/", "modules/electricity/backend/data/experiment_tables/")))


def main():
    DEST.parent.mkdir(exist_ok=True)
    entries = {}
    for item in FILES:
        source = ROOT / item
        for file in (source.rglob("*") if source.is_dir() else [source]):
            if file.is_file() and allowed(file.relative_to(ROOT)): entries[file.relative_to(ROOT).as_posix()] = file
    # Include only original prebuilt caches, never newly generated experiments.
    original = set(json.loads((ROOT / "modules/electricity/backend/IMPORT_MANIFEST.json").read_text(encoding="utf-8"))["included"])
    entries = {key: file for key, file in entries.items() if not key.startswith("modules/electricity/backend/data/cache/") or key.removeprefix("modules/electricity/backend/") in original}
    entries["app/mechanics/page.tsx"] = ROOT / "integration/MechanicsPage.tsx"
    entries["app/science-modules/page.tsx"] = ROOT / "integration/StandaloneModulesPage.tsx"
    with zipfile.ZipFile(DEST, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, file in sorted(entries.items()): archive.write(file, name)
        # Host auth helpers are examples/dependencies, not an overwrite of the receiver's auth policy.
        for relative in ("lib/auth/access.ts", "lib/auth/config.ts", "lib/rate-limit.ts"):
            archive.write(ROOT / relative, "integration/host-dependencies/" + relative)
        archive.writestr("integration/FILES.json", json.dumps({name: hashlib.sha256(file.read_bytes()).hexdigest() for name, file in entries.items()}, indent=2))
    with zipfile.ZipFile(DEST) as archive:
        assert archive.testzip() is None
        assert not any("/.venv/" in n or n.endswith("/.env") or n.endswith(".env.local") or "/data/logs/" in n for n in archive.namelist())
    print(f"Created {DEST.name}: {len(entries)} source/resource files; {DEST.stat().st_size / 1048576:.1f} MiB. No keys, virtualenvs or participant response logs.")


if __name__ == "__main__": main()
