$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
Push-Location $projectRoot
try {
  $pythonExe = Join-Path $projectRoot 'modules/electricity/backend/.venv/Scripts/python.exe'
  if (!(Test-Path -LiteralPath $pythonExe)) { $pythonExe = 'python' }
  & $pythonExe modules/electricity/backend/check_module.py
  if ($LASTEXITCODE) { throw 'Electricity self-check failed' }
  & pnpm.cmd exec tsc --noEmit
  if ($LASTEXITCODE) { throw 'TypeScript check failed' }
} finally { Pop-Location }
