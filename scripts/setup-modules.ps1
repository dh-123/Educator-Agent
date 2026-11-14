param([switch]$Spice, [switch]$ImageAI)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path $PSScriptRoot -Parent
$backendRoot = Join-Path $projectRoot 'modules/electricity/backend'
$pythonExe = Join-Path $backendRoot '.venv/Scripts/python.exe'
if (!(Test-Path -LiteralPath $pythonExe)) { & python -m venv (Join-Path $backendRoot '.venv'); if ($LASTEXITCODE) { throw 'Python venv creation failed' } }
$requirementsFile = Join-Path $backendRoot 'requirements-lock.txt'
if (!(Test-Path -LiteralPath $requirementsFile)) { $requirementsFile = Join-Path $backendRoot 'requirements.txt' }
& $pythonExe -m pip install -r $requirementsFile
if ($LASTEXITCODE) { throw 'Python dependencies installation failed' }
if ($Spice) { & $pythonExe -m pip install -r (Join-Path $backendRoot 'requirements-spice.txt'); if ($LASTEXITCODE) { throw 'SPICE dependencies installation failed' } }
if ($ImageAI) { & $pythonExe -m pip install -r (Join-Path $backendRoot 'requirements-ai-images.txt'); if ($LASTEXITCODE) { throw 'AI image dependencies installation failed' } }
Push-Location $projectRoot
try { & pnpm.cmd install; if ($LASTEXITCODE) { throw 'Node dependencies installation failed' } } finally { Pop-Location }
Write-Output 'Setup complete. Optional ngspice/AI model files and credentials are configured separately. Run scripts/start-modules.ps1.'
