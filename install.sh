#!/usr/bin/env bash
# =============================================================================
# agent-extensions 一键安装脚本
# 扫描各 extension 目录，按 package.json 声明字段自动路由到对应 agent 客户端：
#   - "pi" 字段            → pi install <路径>          (pi-agent-extension/)
#   - "dsh.bundle.patch"   → dsh plugin --profile X add (dsh-extension/)
# 幂等：重复执行安全（pi settings 去重 / dsh add 覆盖）。
# 用法: ./install.sh [dsh-profile]    # 默认 profile: web
# =============================================================================
set -uo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DSH_PROFILE="${1:-web}"
OK=(); FAIL=(); SKIP=()

has_field() { # $1=package.json路径 $2=json字段名
  node -e "const p=require('$(cygpath -m "$1")');process.exit(p['$2']?0:1)" 2>/dev/null
}

# ---------- pi 系扩展 ----------
if command -v pi >/dev/null 2>&1; then
  for pj in "$ROOT"/pi-agent-extension/*/package.json; do
    [ -f "$pj" ] || continue
    dir="$(dirname "$pj")"
    name="$(node -p "require('$(cygpath -m "$pj")').name" 2>/dev/null || basename "$dir")"
    if has_field "$pj" "pi"; then
      echo "[pi] installing $name ..."
      if pi install "$dir"; then OK+=("pi:$name"); else FAIL+=("pi:$name"); fi
    else
      SKIP+=("pi:$name (无 pi manifest)")
    fi
  done
else
  SKIP+=("pi 命令不存在，跳过 pi-agent-extension")
fi

# ---------- dsh 系插件 ----------
if command -v dsh >/dev/null 2>&1; then
  for pj in "$ROOT"/dsh-extension/*/package.json; do
    [ -f "$pj" ] || continue
    dir="$(dirname "$pj")"
    name="$(node -p "require('$(cygpath -m "$pj")').name" 2>/dev/null || basename "$dir")"
    if has_field "$pj" "dsh.bundle.patch"; then
      echo "[dsh] installing $name (profile: $DSH_PROFILE) ..."
      if dsh plugin --profile "$DSH_PROFILE" add "$dir"; then OK+=("dsh:$name"); else FAIL+=("dsh:$name"); fi
    else
      SKIP+=("dsh:$name (无 dsh.bundle.patch)")
    fi
  done
else
  SKIP+=("dsh 命令不存在，跳过 dsh-extension")
fi

# ---------- qoder 占位 ----------
[ -d "$ROOT/qoder-extension" ] && SKIP+=("qoder: 安装机制待调研")

# ---------- 汇总 ----------
echo
echo "===== 安装汇总 ====="
((${#OK[@]}))   && printf '  ✅ %s\n' "${OK[@]}"
((${#FAIL[@]})) && printf '  ❌ %s\n' "${FAIL[@]}"
((${#SKIP[@]})) && printf '  ⏭️  %s\n' "${SKIP[@]}"
[ ${#FAIL[@]} -eq 0 ]
