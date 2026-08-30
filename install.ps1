# =============================================================================
# agent-extensions 一键安装脚本 (PowerShell)
# 扫描各 extension 目录，按 package.json 声明字段自动路由到对应 agent 客户端：
#   - "pi" 字段            -> pi install <路径>          (pi-agent-extension/)
#   - "dsh.bundle.patch"   -> dsh plugin --profile X add (dsh-extension/)
# 幂等：重复执行安全。
# 用法: .\install.ps1 [-DshProfile web]
# =============================================================================
param([string]$DshProfile = "web")
$ErrorActionPreference = "Continue"
$Root = $PSScriptRoot
$ok = @(); $fail = @(); $skip = @()

# ---------- pi 系扩展 ----------
if (Get-Command pi -ErrorAction SilentlyContinue) {
    Get-ChildItem "$Root/pi-agent-extension" -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $pj = Join-Path $_.FullName "package.json"
        if (-not (Test-Path $pj)) { return }
        $json = Get-Content $pj -Raw | ConvertFrom-Json
        if ($json.pi) {
            Write-Host "[pi] installing $($json.name) ..."
            $out = pi install $_.FullName 2>&1
            Write-Host $out
            if ($LASTEXITCODE -eq 0) { $ok += "pi:$($json.name)" } else { $fail += "pi:$($json.name)" }
        } else {
            $skip += "pi:$($json.name) (无 pi manifest)"
        }
    }
} else { $skip += "pi 命令不存在，跳过 pi-agent-extension" }

# ---------- dsh 系插件 ----------
if (Get-Command dsh -ErrorAction SilentlyContinue) {
    Get-ChildItem "$Root/dsh-extension" -Directory -ErrorAction SilentlyContinue | ForEach-Object {
        $pj = Join-Path $_.FullName "package.json"
        if (-not (Test-Path $pj)) { return }
        $json = Get-Content $pj -Raw | ConvertFrom-Json
        if ($json.'dsh.bundle.patch') {
            Write-Host "[dsh] installing $($json.name) (profile: $DshProfile) ..."
            $out = dsh plugin --profile $DshProfile add $_.FullName 2>&1
            Write-Host $out
            if ($LASTEXITCODE -eq 0) { $ok += "dsh:$($json.name)" } else { $fail += "dsh:$($json.name)" }
        } else {
            $skip += "dsh:$($json.name) (无 dsh.bundle.patch)"
        }
    }
} else { $skip += "dsh 命令不存在，跳过 dsh-extension" }

# ---------- qoder 占位 ----------
if (Test-Path "$Root/qoder-extension") { $skip += "qoder: 安装机制待调研" }

# ---------- 汇总 ----------
Write-Host "`n===== 安装汇总 ====="
$ok   | ForEach-Object { Write-Host "  OK   $_" }
$fail | ForEach-Object { Write-Host "  FAIL $_" }
$skip | ForEach-Object { Write-Host "  SKIP $_" }
exit $(if ($fail.Count -gt 0) { 1 } else { 0 })
