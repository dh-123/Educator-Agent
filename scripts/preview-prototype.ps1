param(
  [int]$Port = 3010,
  [switch]$Development
)

$ErrorActionPreference = 'Stop'
$prototypeRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $prototypeRoot

# The cache is only selected when already prepared; no system permissions are changed here.
$prototypeCache = 'C:\ProgramData\CodexScienceStudioSwc'
if (Test-Path -LiteralPath $prototypeCache) {
  $env:SWC_NATIVE_BINDING_CACHE = $prototypeCache
}

$prototypeBundledNode = Join-Path $env:USERPROFILE '.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe'
$prototypeNodeCommand = Get-Command node -ErrorAction SilentlyContinue
if (Test-Path -LiteralPath $prototypeBundledNode) {
  $prototypeNode = $prototypeBundledNode
} elseif ($null -ne $prototypeNodeCommand) {
  $prototypeNode = $prototypeNodeCommand.Source
} else {
  throw 'Node.js 24 is required. Install Node.js and the project dependencies first.'
}
$env:Path = (Split-Path -Parent $prototypeNode) + ';' + $env:Path
$prototypeNext = Join-Path $prototypeRoot 'node_modules\next\dist\bin\next'
if (-not (Test-Path -LiteralPath $prototypeNext)) {
  throw 'Dependencies are missing. Run pnpm install --frozen-lockfile first.'
}
if (-not $Development -and -not (Test-Path -LiteralPath (Join-Path $prototypeRoot '.next\BUILD_ID'))) {
  & $prototypeNode $prototypeNext build
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}
Write-Host "Prototype: http://127.0.0.1:$Port/prototype"
$prototypeMode = if ($Development) { 'dev' } else { 'start' }
& $prototypeNode $prototypeNext $prototypeMode --hostname 127.0.0.1 --port $Port
