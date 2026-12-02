param([Parameter(Mandatory)][string]$Installer)
$ErrorActionPreference = 'Stop'
$testDir = Join-Path $env:RUNNER_TEMP "leitor-upgrade"
$installDir = Join-Path $testDir "app"
New-Item -ItemType Directory -Force $testDir | Out-Null
$baseline = Join-Path $testDir "v1.2.0.exe"
Invoke-WebRequest "https://github.com/aaronmlf/leitor-pdf/releases/download/v1.2.0/Leitor_1.2.0_x64-setup.exe" -OutFile $baseline
if ((Get-FileHash $baseline).Hash -ne 'bb1e061f03a214888937a477f0b7a787159cc51af7d1e2f8475862808fa3c9f0') {
  throw "O instalador de referência da v1.2.0 tem hash SHA-256 inesperado."
}
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = '--remote-debugging-port=19221'
foreach ($mode in @('seed', 'verify')) {
  $setup = if ($mode -eq 'seed') { $baseline } else { $Installer }
  $install = Start-Process -FilePath $setup -ArgumentList "/S /D=$installDir" -Wait -PassThru
  if ($install.ExitCode -ne 0) { throw "Instalação falhou ($mode): $($install.ExitCode)" }
  $app = Start-Process (Join-Path $installDir "leitor.exe") -PassThru
  try {
    node tests/windows-upgrade.mjs $mode (Join-Path $testDir "sentence.txt")
    if ($LASTEXITCODE -ne 0) { throw "Falha no teste de atualização ($mode)." }
  } finally {
    if (!$app.HasExited) { Stop-Process -Id $app.Id -Force; $app.WaitForExit() }
  }
}
