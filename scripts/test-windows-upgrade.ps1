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
# O runner Windows é elevado. Nesse caso o WebView2 lê as opções da política
# por aplicativo no HKLM e ignora a variável de ambiente do usuário.
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
  throw 'Use este teste em um runner temporário hospedado pelo GitHub.'
}
$policy = 'HKLM:\SOFTWARE\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments'
$flags = '--remote-debugging-address=127.0.0.1 --remote-debugging-port=19221'
New-Item -Path $policy -Force | Out-Null
$env:WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS = $flags
foreach ($name in @('leitor.exe', 'br.leitor.app')) {
  New-ItemProperty -Path $policy -Name $name -Value $flags -PropertyType String -Force | Out-Null
}
try {
  foreach ($mode in @('seed', 'verify')) {
    $setup = if ($mode -eq 'seed') { $baseline } else { $Installer }
    Write-Host "Instalando $mode com o perfil do usuário do runner."
    $install = Start-Process -FilePath $setup -ArgumentList "/S /D=$installDir" -Wait -PassThru
    if ($install.ExitCode -ne 0) { throw "Instalação falhou ($mode): $($install.ExitCode)" }
    $app = Start-Process (Join-Path $installDir "leitor.exe") -PassThru
    try {
      node tests/windows-upgrade.mjs $mode (Join-Path $testDir "sentence.txt")
      if ($LASTEXITCODE -ne 0) {
        Write-Host "Leitor em execução: $(!$app.HasExited)"
        Get-Process msedgewebview2 -ErrorAction SilentlyContinue | Select-Object ProcessName, Path | Format-Table
        throw "Falha no teste de atualização ($mode)."
      }
    } finally {
      if (!$app.HasExited) {
        $null = $app.CloseMainWindow()
        if (!$app.WaitForExit(5000)) { Stop-Process -Id $app.Id -Force; $app.WaitForExit() }
      }
    }
  }
} finally {
  foreach ($name in @('leitor.exe', 'br.leitor.app')) {
    Remove-ItemProperty -Path $policy -Name $name
  }
}
