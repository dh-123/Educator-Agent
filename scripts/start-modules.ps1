param([switch]$ElectricityOnly)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Push-Location $projectRoot
try { if ($ElectricityOnly) { & node scripts/start-modules.mjs --electricity-only } else { & node scripts/start-modules.mjs }; if ($LASTEXITCODE) { throw 'Module startup failed' } } finally { Pop-Location }
