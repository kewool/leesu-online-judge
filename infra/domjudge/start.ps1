param(
    [switch]$WithJudgehost
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$ComposeFile = Join-Path $ScriptDir "docker-compose.yml"
$EnvFile = Join-Path $ScriptDir ".env"
if (-not (Test-Path $EnvFile)) {
    $EnvFile = Join-Path $ScriptDir ".env.example"
}

function Invoke-Compose {
    param([string[]]$ComposeArgs)

    & docker compose -f $ComposeFile --env-file $EnvFile @ComposeArgs
    if ($LASTEXITCODE -ne 0) {
        throw "docker compose failed with exit code $LASTEXITCODE"
    }
}

Invoke-Compose -ComposeArgs @("up", "-d", "mariadb", "domserver")

$adminPassword = $null
$restApiSecretOutput = $null
$restApiCredentialLine = $null
for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 2
    $adminPassword = docker compose -f $ComposeFile --env-file $EnvFile exec -T domserver sh -lc "cat /opt/domjudge/domserver/etc/initial_admin_password.secret 2>/dev/null || true" 2>$null
    $restApiSecretOutput = @(docker compose -f $ComposeFile --env-file $EnvFile exec -T domserver sh -lc "cat /opt/domjudge/domserver/etc/restapi.secret 2>/dev/null || true" 2>$null)
    $restApiCredentialLine = $restApiSecretOutput | Where-Object { $_ -and $_ -notmatch "^\s*#" } | Select-Object -Last 1
    if ($adminPassword -and $restApiCredentialLine) {
        break
    }
}

Write-Host "DOMjudge: http://localhost:$(if ($env:DOMJUDGE_PORT) { $env:DOMJUDGE_PORT } else { '12345' })"
if (-not $adminPassword -or -not $restApiCredentialLine) {
    docker compose -f $ComposeFile --env-file $EnvFile ps
    docker compose -f $ComposeFile --env-file $EnvFile logs --tail=120 domserver
    throw "DOMjudge domserver did not expose initial credentials."
}

$restApiParts = ($restApiCredentialLine -split "\s+") | Where-Object { $_ }
if ($restApiParts.Length -lt 4) {
    throw "Cannot parse restapi.secret: $restApiCredentialLine"
}
$judgehostPassword = $restApiParts[$restApiParts.Length - 1]

Write-Host "admin password: $adminPassword"
Write-Host "judgehost password: $judgehostPassword"

if ($WithJudgehost) {
    $domserverContainer = docker compose -f $ComposeFile --env-file $EnvFile ps -q domserver
    for ($i = 0; $i -lt 60; $i++) {
        $health = docker inspect -f "{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}" $domserverContainer 2>$null
        if ($health -eq "healthy") {
            break
        }
        Start-Sleep -Seconds 2
    }
    if ($health -ne "healthy") {
        docker compose -f $ComposeFile --env-file $EnvFile ps
        docker compose -f $ComposeFile --env-file $EnvFile logs --tail=120 domserver
        throw "DOMjudge domserver did not become healthy before starting judgehost."
    }

    $env:JUDGEDAEMON_PASSWORD = $judgehostPassword
    Invoke-Compose -ComposeArgs @("--profile", "judgehost", "up", "-d", "judgehost-0")
}
