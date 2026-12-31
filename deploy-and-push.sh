#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Raft2D 一键盘闭环：自检 -> 构建 -> 部署阿里云 -> 推送 GitHub
# 复用 deploy-aliyun.sh（默认 Workbench 直连 + 本地打包上传）
# 与 push-github.sh（默认走本机 7890 代理推送）
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

log_info()  { printf "${CYAN}[INFO]${NC} %s\n" "$*"; }
log_ok()    { printf "${GREEN}[ OK ]${NC} %s\n" "$*"; }
log_warn()  { printf "${YELLOW}[WARN]${NC} %s\n" "$*"; }
log_error() { printf "${RED}[ERR ]${NC} %s\n" "$*" >&2; }

COMMIT_MSG=""
DRY_RUN=false
SKIP_TESTS=false
SKIP_DEPLOY=false
SKIP_PUSH=false
DEPLOY_ARGS=()
PUSH_EXTRA_ARGS=()

usage() {
  cat << 'EOF'
用法: ./deploy-and-push.sh [选项]

选项:
  -m, --message <msg>   自定义 Git 提交说明（默认带时间戳）
  --dry-run             只预演（构建检查 + 部署计划 + 推送计划），不实际改动
  --skip-tests          跳过 npm run typecheck 与 npm test
  --skip-deploy         只推送 GitHub，不部署
  --skip-push           只部署，不推送 GitHub
  --no-proxy            推送 GitHub 时直连（不透传代理）
  --mode <wb|ssh>       透传给 deploy-aliyun.sh
  --strategy <up|git>   透传给 deploy-aliyun.sh
  -h, --help            显示本帮助

示例:
  ./deploy-and-push.sh -m "feat: 鲨鱼平衡强化"
  ./deploy-and-push.sh --dry-run
  ./deploy-and-push.sh --skip-push -m "chore: 仅部署"
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -m|--message)
      COMMIT_MSG="${2:-}"
      shift 2
      ;;
    --dry-run)     DRY_RUN=true; shift ;;
    --skip-tests)  SKIP_TESTS=true; shift ;;
    --skip-deploy) SKIP_DEPLOY=true; shift ;;
    --skip-push)   SKIP_PUSH=true; shift ;;
    --no-proxy)    PUSH_EXTRA_ARGS+=(--no-proxy); shift ;;
    --mode|--strategy)
      DEPLOY_ARGS+=("$1" "${2:-}")
      shift 2
      ;;
    -h|--help) usage; exit 0 ;;
    *) log_error "未知参数: $1"; usage; exit 2 ;;
  esac
done

if [[ -z "$COMMIT_MSG" ]]; then
  COMMIT_MSG="chore: update $(date '+%Y-%m-%d %H:%M:%S')"
fi

# 1. 类型检查与自动化测试
if [[ "$SKIP_TESTS" == false ]]; then
  log_info "步骤 1/4: 运行类型检查与自动化测试..."
  if [[ "$DRY_RUN" == true ]]; then
    log_info "[DRY-RUN] npm run typecheck && npm test"
  else
    npm run typecheck
    npm test
    log_ok "类型检查与测试全部通过"
  fi
else
  log_warn "已跳过类型检查与测试 (--skip-tests)"
fi

# 2. 本地生产构建（upload 策略下部署包直接来自本地 dist/dist-server）
if [[ "$SKIP_DEPLOY" == false ]]; then
  log_info "步骤 2/4: 本地生产构建..."
  if [[ "$DRY_RUN" == true ]]; then
    log_info "[DRY-RUN] npm run build"
  else
    npm run build
    log_ok "生产构建完成 (dist/ + dist-server/)"
  fi
else
  log_warn "已跳过部署 (--skip-deploy)，无需本地构建"
fi

# 3. 部署阿里云
if [[ "$SKIP_DEPLOY" == false ]]; then
  log_info "步骤 3/4: 部署到阿里云服务器..."
  DEPLOY_CMD=("$SCRIPT_DIR/deploy-aliyun.sh" ${DEPLOY_ARGS[@]+"${DEPLOY_ARGS[@]}"} -y)
  if [[ "$DRY_RUN" == false ]]; then
    DEPLOY_CMD+=(--skip-build)
  else
    DEPLOY_CMD+=(--dry-run)
  fi
  "${DEPLOY_CMD[@]}"
  log_ok "阿里云部署完成"
else
  log_warn "已跳过部署 (--skip-deploy)"
fi

# 4. 推送 GitHub
if [[ "$SKIP_PUSH" == false ]]; then
  log_info "步骤 4/4: 推送代码到 GitHub..."
  PUSH_CMD=("$SCRIPT_DIR/push-github.sh" --skip-tests -m "$COMMIT_MSG" ${PUSH_EXTRA_ARGS[@]+"${PUSH_EXTRA_ARGS[@]}"})
  if [[ "$DRY_RUN" == true ]]; then
    PUSH_CMD+=(--dry-run)
  fi
  "${PUSH_CMD[@]}"
  log_ok "GitHub 推送完成"
else
  log_warn "已跳过 GitHub 推送 (--skip-push)"
fi

log_ok "一键部署并推送流程全部完成"
