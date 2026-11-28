param(
    [string]$TavernPath,
    [string]$User = 'default-user'
)
$ErrorActionPreference = 'Stop'
$repoZip = 'https://codeload.github.com/yxi166631-svg/sillytavern-chat-slimmer/zip/refs/heads/main'
if (-not $TavernPath) { $TavernPath = Read-Host '输入 SillyTavern 安装目录（包含 server.js 的目录）' }
$TavernPath = (Resolve-Path -LiteralPath $TavernPath).Path
if (-not (Test-Path -LiteralPath (Join-Path $TavernPath 'server.js'))) { throw "未找到 server.js：$TavernPath" }
$userDir = Join-Path (Join-Path $TavernPath 'data') $User
if (-not (Test-Path -LiteralPath $userDir)) { throw "用户目录不存在：$userDir" }

$work = Join-Path ([IO.Path]::GetTempPath()) ('chat-slimmer-' + [guid]::NewGuid().ToString('N'))
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupRoot = Join-Path $TavernPath ('.chat-slimmer-backup-' + $stamp)
$serverTarget = Join-Path (Join-Path $TavernPath 'plugins') 'chat-slimmer'
$extensionTarget = Join-Path (Join-Path $userDir 'extensions') 'chat-slimmer'
$serverBackup = $null
$extensionBackup = $null
$configBackup = $null
$serverInstalled = $false
$extensionInstalled = $false
$configChanged = $false
$config = Join-Path $TavernPath 'config.yaml'
$configOriginal = $null

try {
    New-Item -ItemType Directory -Path $work -Force | Out-Null
    $zip = Join-Path $work 'release.zip'
    Invoke-WebRequest -Uri $repoZip -OutFile $zip
    Expand-Archive -LiteralPath $zip -DestinationPath (Join-Path $work 'unpacked') -Force
    $packageRoot = Get-ChildItem -LiteralPath (Join-Path $work 'unpacked') -Directory | Select-Object -First 1 -ExpandProperty FullName
    if (-not $packageRoot -or -not (Test-Path (Join-Path $packageRoot 'server\index.js'))) { throw 'GitHub 发布包结构异常。' }
    foreach ($file in @('server\index.js','server\package.json','extension\index.js','extension\manifest.json','extension\style.css')) {
        if (-not (Test-Path (Join-Path $packageRoot $file))) { throw "发布包缺少文件：$file" }
    }

    New-Item -ItemType Directory -Path (Split-Path $serverTarget) -Force | Out-Null
    New-Item -ItemType Directory -Path (Split-Path $extensionTarget) -Force | Out-Null
    if ((Test-Path $serverTarget) -or (Test-Path $extensionTarget) -or (Test-Path $config)) { New-Item -ItemType Directory -Path $backupRoot -Force | Out-Null }
    if (Test-Path $serverTarget) { $serverBackup = Join-Path $backupRoot 'server-chat-slimmer'; Move-Item -LiteralPath $serverTarget -Destination $serverBackup }
    if (Test-Path $extensionTarget) { $extensionBackup = Join-Path $backupRoot 'extension-chat-slimmer'; Move-Item -LiteralPath $extensionTarget -Destination $extensionBackup }

    Copy-Item -LiteralPath (Join-Path $packageRoot 'server') -Destination $serverTarget -Recurse
    $serverInstalled = $true
    Copy-Item -LiteralPath (Join-Path $packageRoot 'extension') -Destination $extensionTarget -Recurse
    $extensionInstalled = $true
    Remove-Item -LiteralPath (Join-Path $serverTarget 'README.md') -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath (Join-Path $extensionTarget 'README.md') -Force -ErrorAction SilentlyContinue

    if (-not (Test-Path $config)) { throw "找不到配置文件：$config" }
    $configOriginal = [IO.File]::ReadAllText($config, [Text.Encoding]::UTF8)
    if ($configOriginal -notmatch '(?m)^\s*enableServerPlugins:\s*true\s*(#.*)?$') {
        $configBackup = Join-Path $backupRoot 'config.yaml'
        [IO.File]::Copy($config,$configBackup,$true)
        $line = 'enableServerPlugins: true'
        if ($configOriginal -match '(?m)^\s*enableServerPlugins:\s*[^\r\n]*') {
            $updated = [regex]::Replace($configOriginal,'(?m)^\s*enableServerPlugins:\s*[^\r\n]*',$line,1)
        } else {
            $updated = $configOriginal.TrimEnd() + [Environment]::NewLine + $line + [Environment]::NewLine
        }
        [IO.File]::WriteAllText($config,$updated,(New-Object Text.UTF8Encoding($false)))
        $configChanged = $true
    }

    Write-Host ''
    Write-Host 'Chat Slimmer 安装完成。' -ForegroundColor Green
    Write-Host "服务端：$serverTarget"
    Write-Host "扩展端：$extensionTarget"
    Write-Host '已启用 enableServerPlugins。重启 SillyTavern 后刷新页面即可使用。'
    if ($backupRoot -and (Test-Path $backupRoot)) { Write-Host "安装前备份：$backupRoot" }
}
catch {
    if ($configChanged -and $configBackup -and (Test-Path $configBackup)) { [IO.File]::Copy($configBackup,$config,$true) }
    if ($extensionInstalled -and (Test-Path $extensionTarget)) { Remove-Item -LiteralPath $extensionTarget -Recurse -Force }
    if ($serverInstalled -and (Test-Path $serverTarget)) { Remove-Item -LiteralPath $serverTarget -Recurse -Force }
    if ($serverBackup -and (Test-Path $serverBackup)) { Move-Item -LiteralPath $serverBackup -Destination $serverTarget }
    if ($extensionBackup -and (Test-Path $extensionBackup)) { Move-Item -LiteralPath $extensionBackup -Destination $extensionTarget }
    throw
}
finally {
    if (Test-Path -LiteralPath $work) { Remove-Item -LiteralPath $work -Recurse -Force }
}
