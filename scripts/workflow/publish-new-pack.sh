#!/usr/bin/env bash
# scripts/workflow/publish-new-pack.sh — 新增子包的首次发版（直接发布 0.1.0）
#
# 用法:
#   bash scripts/workflow/publish-new-pack.sh <package-dir-name>
#
# 示例:
#   bash scripts/workflow/publish-new-pack.sh my-new-kit
#
# 前提: 已执行 npm login --registry https://registry.npmjs.org/
# 或本地 .npmrc 已配置 Automation token。

set -euo pipefail

RED='\033[0;31m'
GREEN='\033[0;32m'
NC='\033[0m'

if [ $# -ne 1 ]; then
  printf '用法: bash scripts/workflow/publish-new-pack.sh <package-dir-name>\n' >&2
  exit 1
fi

PKG_DIR_NAME="$1"

case "$PKG_DIR_NAME" in
  '' | '.' | */* | *\\* | *..* | @* | -* | *[[:space:]]*)
    printf '%b❌ 非法包目录名: %s（请传 packages/ 下的单级目录名）%b\n' "$RED" "$PKG_DIR_NAME" "$NC" >&2
    exit 1
    ;;
esac

REPO_ROOT=$(git rev-parse --show-toplevel | tr -d '\r')
cd "$REPO_ROOT"

PKG_DIR="packages/$PKG_DIR_NAME"

if [ ! -d "$PKG_DIR" ]; then
  printf '%b❌ 包目录不存在: %s%b\n' "$RED" "$PKG_DIR" "$NC" >&2
  exit 1
fi

PACKAGE_JSON="$PKG_DIR/package.json"

if [ ! -f "$PACKAGE_JSON" ]; then
  printf '%b❌ package.json 不存在: %s%b\n' "$RED" "$PACKAGE_JSON" "$NC" >&2
  exit 1
fi

pkg_get() {
  mise x -- pnpm --dir "$PKG_DIR" pkg get "$1" | tr -d '\r'
}

PKG_FULL_NAME=$(pkg_get name)
PKG_VERSION=$(pkg_get version)
PKG_PRIVATE=$(pkg_get private)
PKG_ACCESS=$(pkg_get publishConfig.access)

if [ -z "$PKG_FULL_NAME" ]; then
  printf '%b❌ 无法读取 %s 的 name%b\n' "$RED" "$PACKAGE_JSON" "$NC" >&2
  exit 1
fi

if [ "$PKG_PRIVATE" = "true" ]; then
  printf '%b❌ 私有包（private: true）禁止首次发布: %s%b\n' "$RED" "$PKG_FULL_NAME" "$NC" >&2
  exit 1
fi

if [ "$PKG_ACCESS" != "public" ]; then
  printf '%b❌ 公开包必须声明 publishConfig.access=public，当前: %s%b\n' "$RED" "${PKG_ACCESS:-<empty>}" "$NC" >&2
  exit 1
fi

if [ -z "$PKG_VERSION" ]; then
  printf '%b❌ 无法读取 %s 的 version%b\n' "$RED" "$PACKAGE_JSON" "$NC" >&2
  exit 1
fi

if [ "$PKG_VERSION" != "0.1.0" ]; then
  printf '%b❌ 版本号必须是 0.1.0，当前: %s%b\n' "$RED" "$PKG_VERSION" "$NC" >&2
  printf '   新包首次发版固定为 0.1.0\n' >&2
  exit 1
fi

printf '%b📦 首次发布 %s@0.1.0%b\n' "$GREEN" "$PKG_FULL_NAME" "$NC"

printf '→ 构建公开包...\n'
CI=true mise x -- pnpm exec turbo build --filter='./packages/*'

printf '→ 校验发布包契约...\n'
CI=true mise x -- pnpm run check-pack

printf '→ 发布...\n'
mise x -- pnpm --dir "$PKG_DIR" publish --registry https://registry.npmjs.org/ --access public --no-git-checks

printf '\n'
printf '%b✅ %s@0.1.0 发布成功！%b\n' "$GREEN" "$PKG_FULL_NAME" "$NC"
printf '\n'
printf '🔐 接下来去 npmjs.com → %s → Settings → Trusted Publisher 配置：\n' "$PKG_FULL_NAME"
printf '   Organization: pan-Z2l0aHVi\n'
printf '   Repository:   mono\n'
printf '   Workflow:     npm-publish.yml\n'
printf '\n'
printf '   配好之后，后续版本通过 Changeset 生成并合并版本 PR 后自动发布。\n'
