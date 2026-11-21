#Requires -Version 5.1
<#
.SYNOPSIS
从当前源码启动 HTML Studio Debug，默认打开开发者工具。
.EXAMPLE
./Start-EditorDebug.ps1
.EXAMPLE
./Start-EditorDebug.ps1 -InstallDependencies
.EXAMPLE
./Start-EditorDebug.ps1 -NoDevTools -Wait
#>
[CmdletBinding()]
param(
    [switch]$InstallDependencies,
    [switch]$NoDevTools,
    [switch]$CheckOnly,
    [switch]$Wait,
    [string]$DataDirectory
)

$ErrorActionPreference = 'Stop'
$projectRoot = $PSScriptRoot
$electronExe = Join-Path $projectRoot 'node_modules/electron/dist/electron.exe'
$debugRoot = Join-Path $projectRoot '.debug'
if (-not $DataDirectory) { $DataDirectory = Join-Path $debugRoot 'userdata' }
if (-not [IO.Path]::IsPathRooted($DataDirectory)) { $DataDirectory = Join-Path $projectRoot $DataDirectory }
$DataDirectory = [IO.Path]::GetFullPath($DataDirectory)
$envNames = @('ELECTRON_RUN_AS_NODE', 'STUDIO_TEST_USER_DATA', 'STUDIO_DEBUG', 'STUDIO_DEBUG_USER_DATA', 'STUDIO_DEBUG_DEVTOOLS')
$savedEnv = @{}
foreach ($name in $envNames) { $savedEnv[$name] = [Environment]::GetEnvironmentVariable($name, 'Process') }

Push-Location -LiteralPath $projectRoot
try {
    $nodeExe = (Get-Command node.exe -ErrorAction Stop).Source
    'const [major,minor]=process.versions.node.split(".").map(Number);if(major<22||(major===22&&minor<12)){console.error("Node.js >=22.12.0 is required");process.exit(1)}' | & $nodeExe -
    if ($LASTEXITCODE -ne 0) { throw '请安装 Node.js 22.12 或更新版本。' }
    if ($InstallDependencies) {
        $npmCmd = (Get-Command npm.cmd -ErrorAction Stop).Source
        & $npmCmd ci
        if ($LASTEXITCODE -ne 0) { throw 'npm ci 失败，请检查上方输出。' }
    }
    if (-not (Test-Path -LiteralPath $electronExe -PathType Leaf)) {
        throw '缺少 Electron，请重新运行：./Start-EditorDebug.ps1 -InstallDependencies'
    }
    'for(const name of ["grapesjs","fflate","linkedom"]){require.resolve(name)}' | & $nodeExe -
    if ($LASTEXITCODE -ne 0) { throw '依赖不完整，请加 -InstallDependencies 重新安装。' }
    & $nodeExe (Join-Path $projectRoot 'scripts/build-views.cjs')
    if ($LASTEXITCODE -ne 0) { throw '界面模板构建失败，未启动编辑器。' }
    Write-Host "源码：$projectRoot"
    Write-Host "Debug 数据：$DataDirectory"
    if ($CheckOnly) { Write-Host 'PASS 启动环境与界面模板检查通过。'; return }

    $logDirectory = Join-Path $debugRoot 'logs'
    New-Item -ItemType Directory -Path $DataDirectory, $logDirectory -Force | Out-Null
    $runId = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [Guid]::NewGuid().ToString('N').Substring(0, 8)
    $stdout = Join-Path $logDirectory ($runId + '.stdout.log')
    $stderr = Join-Path $logDirectory ($runId + '.stderr.log')
    # 子进程继承 Debug 环境；脚本结束后恢复调用者的环境变量。
    [Environment]::SetEnvironmentVariable('ELECTRON_RUN_AS_NODE', $null, 'Process')
    [Environment]::SetEnvironmentVariable('STUDIO_TEST_USER_DATA', $null, 'Process')
    $env:STUDIO_DEBUG = '1'
    $env:STUDIO_DEBUG_USER_DATA = $DataDirectory
    $env:STUDIO_DEBUG_DEVTOOLS = if ($NoDevTools) { '0' } else { '1' }
    # 编辑器是用户直接操作的窗口，使用 Normal 显示；不额外启动命令行窗口。
    $editorProcess = Start-Process -FilePath $electronExe -ArgumentList @('"' + $projectRoot + '"') -WorkingDirectory $projectRoot -WindowStyle Normal -RedirectStandardOutput $stdout -RedirectStandardError $stderr -PassThru
    Write-Host "已发起 Debug 启动（PID $($editorProcess.Id)）。同一数据目录已有实例时会切回已有窗口。"
    Write-Host "标准输出：$stdout"
    Write-Host "错误日志：$stderr"
    Write-Host '修改源码后关闭 Debug 窗口，再运行此脚本；本脚本不提供自动热更新。'
    if ($Wait) {
        $editorProcess.WaitForExit()
        if ($editorProcess.ExitCode -ne 0) { throw "Debug 进程退出码：$($editorProcess.ExitCode)，请查看错误日志。" }
    }
    # 返回对象方便其它 PowerShell 脚本获取进程与日志位置。
    [pscustomobject]@{ ProcessId = $editorProcess.Id; DataDirectory = $DataDirectory; Stdout = $stdout; Stderr = $stderr }
}
finally {
    foreach ($name in $envNames) { [Environment]::SetEnvironmentVariable($name, $savedEnv[$name], 'Process') }
    Pop-Location
}
