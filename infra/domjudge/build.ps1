param(
    [string]$Version = "9.0.0-local",
    [string]$Namespace = "local/domjudge",
    [switch]$DomserverOnly,
    [switch]$JudgehostOnly,
    [switch]$NoCache
)

$ErrorActionPreference = "Stop"

$ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$RootDir = Resolve-Path $ScriptDir
$SourceDir = Join-Path $RootDir "source"
$DockerContext = Join-Path $RootDir "packaging\docker"
$BuildDir = Join-Path $RootDir ".build"
$StageDir = Join-Path $BuildDir "domjudge-$Version"
$Tarball = Join-Path $DockerContext "domjudge.tar.gz"

function Assert-InDirectory {
    param(
        [string]$Path,
        [string]$Parent
    )

    $resolvedParent = [System.IO.Path]::GetFullPath($Parent)
    $resolvedPath = [System.IO.Path]::GetFullPath($Path)
    if (-not $resolvedPath.StartsWith($resolvedParent, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Refusing to touch path outside ${resolvedParent}: $resolvedPath"
    }
}

function Invoke-Checked {
    param([string[]]$Command)

    & $Command[0] $Command[1..($Command.Length - 1)]
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed with exit code ${LASTEXITCODE}: $($Command -join ' ')"
    }
}

function Remove-DockerContainerIfExists {
    param([string]$Name)

    $existing = & docker ps -a --filter "name=^/$Name$" --format "{{.Names}}"
    if (($existing | Where-Object { $_ -eq $Name })) {
        Invoke-Checked -Command @("docker", "rm", "-f", $Name)
    }
}

function Convert-PackagingScriptsToLf {
    $utf8NoBom = [System.Text.UTF8Encoding]::new($false)
    $files = Get-ChildItem -LiteralPath $DockerContext -Recurse -File | Where-Object {
        $_.Extension -in @(".sh", ".yml", ".yaml", ".conf") -or
        $_.Name -like "Dockerfile*" -or
        $_.FullName -like "*\scripts\bin\*" -or
        $_.FullName -like "*\scripts\start.d\*" -or
        $_.FullName -like "*\supervisor\*"
    }

    foreach ($file in $files) {
        $content = [System.IO.File]::ReadAllText($file.FullName)
        $normalized = $content -replace "`r`n", "`n" -replace "`r", "`n"
        if ($normalized -ne $content) {
            [System.IO.File]::WriteAllText($file.FullName, $normalized, $utf8NoBom)
        }
    }
}

if (-not (Test-Path (Join-Path $SourceDir "Makefile"))) {
    throw "DOMjudge source is missing or incomplete: $SourceDir"
}
if (-not (Test-Path (Join-Path $DockerContext "domserver\Dockerfile"))) {
    throw "DOMjudge packaging files are missing: $DockerContext"
}

Assert-InDirectory -Path $BuildDir -Parent $RootDir
Assert-InDirectory -Path $StageDir -Parent $BuildDir
Assert-InDirectory -Path $Tarball -Parent $DockerContext

Convert-PackagingScriptsToLf

Write-Host "[1/4] Preparing DOMjudge source tarball from $SourceDir"
if (Test-Path $StageDir) {
    Remove-Item -LiteralPath $StageDir -Recurse -Force
}
New-Item -ItemType Directory -Force -Path $BuildDir | Out-Null

$robocopyArgs = @(
    $SourceDir,
    $StageDir,
    "/MIR",
    "/XD", ".git",
    "/XF", "config.log", "config.status",
    "/NFL", "/NDL", "/NJH", "/NJS", "/NP"
)
& robocopy @robocopyArgs | Out-Host
if ($LASTEXITCODE -gt 7) {
    throw "robocopy failed with exit code $LASTEXITCODE"
}

if (Test-Path $Tarball) {
    Remove-Item -LiteralPath $Tarball -Force
}
Invoke-Checked -Command @("tar", "-czf", $Tarball, "-C", $BuildDir, "domjudge-$Version")

Push-Location $DockerContext
try {
    $cacheArgs = @()
    if ($NoCache) {
        $cacheArgs += "--no-cache"
    }

    if (-not $JudgehostOnly) {
        Write-Host "[2/4] Building domserver image $Namespace/domserver:$Version"
        Invoke-Checked -Command (@("docker", "build") + $cacheArgs + @("-t", "$Namespace/domserver:$Version", "-f", "domserver/Dockerfile", "."))
    }

    if (-not $DomserverOnly) {
        $judgehostTag = "$Namespace/judgehost:$Version"
        $builderName = ($judgehostTag -replace "[^a-zA-Z0-9_-]", "-")

        Write-Host "[3/4] Building judgehost intermediate image $judgehostTag-build"
        Invoke-Checked -Command (@("docker", "build") + $cacheArgs + @("-t", "$judgehostTag-build", "-f", "judgehost/Dockerfile.build", "."))

        Write-Host "[4/4] Creating judgehost chroot artifacts"
        Remove-DockerContainerIfExists -Name $builderName
        Invoke-Checked -Command @("docker", "run", "--name", $builderName, "--privileged", "$judgehostTag-build")
        Invoke-Checked -Command @("docker", "cp", "${builderName}:/chroot.tar.gz", ".")
        Invoke-Checked -Command @("docker", "cp", "${builderName}:/judgehost.tar.gz", ".")
        Remove-DockerContainerIfExists -Name $builderName
        Invoke-Checked -Command @("docker", "rmi", "$judgehostTag-build")

        Write-Host "[4/4] Building judgehost image $judgehostTag"
        Invoke-Checked -Command (@("docker", "build") + $cacheArgs + @("-t", $judgehostTag, "-f", "judgehost/Dockerfile", "."))
    }
}
finally {
    Pop-Location
}

Write-Host "Built DOMjudge images under namespace '$Namespace' with tag '$Version'."
