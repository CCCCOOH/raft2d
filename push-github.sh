#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Raft2D -> GitHub 推送脚本（默认走本机 7890 代理）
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

# 加载 .deploy.env（如果存在）
CONFIG_FILE="$SCRIPT_DIR/.deploy.env"
if [[ -f "$CONFIG_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$CONFIG_FILE"
  set +a
fi

GIT_REMOTE="${GIT_REMOTE:-origin}"
GIT_BRANCH="${GIT_BRANCH:-main}"
GITHUB_PROXY="${GITHUB_PROXY:-http://127.0.0.1:7890}"

COMMIT_MSG=""
SKIP_TESTS=false
NO_PROXY=false
DRY_RUN=false

usage() {
  cat << 'EOF'
用法: ./push-github.sh [选项]

选项:
  -m, --message <msg>   自定义 Git 提交说明（默认带时间戳）
  --proxy <url>         指定代理地址（默认 http://127.0.0.1:7890）
  --no-proxy            本次推送不走代理
  --skip-tests          跳过 npm run typecheck 与 npm test
  --dry-run             仅检查并打印将提交/推送的内容
  -h, --help            显示本帮助

示例:
  ./push-github.sh -m "feat: 镜头跟人、防穿模、雷达与联机优化"
  ./push-github.sh --dry-run
  ./push-github.sh --no-proxy -m "chore: 直连推送测试"
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -m|--message)
      COMMIT_MSG="${2:-}"
      shift 2
      ;;
    --proxy)
      GITHUB_PROXY="${2:-}"
      NO_PROXY=false
      shift 2
      ;;
    --no-proxy)   NO_PROXY=true; shift ;;
    --skip-tests) SKIP_TESTS=true; shift ;;
    --dry-run)    DRY_RUN=true; shift ;;
    -h|--help)    usage; exit 0 ;;
    *) log_error "未知参数: $1"; usage; exit 2 ;;
  esac
done

# 1. 类型检查与测试
if [[ "$SKIP_TESTS" == false ]]; then
  log_info "步骤 1/3: 运行类型检查与自动化测试..."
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

# 2. 安全暂存与提交
log_info "步骤 2/3: 检查变更并提交（自动跳过本地敏感/临时文件）..."
CHANGED="$(git status --porcelain)"
if [[ -n "$CHANGED" ]]; then
  if [[ -z "$COMMIT_MSG" ]]; then
    COMMIT_MSG="chore: update $(date '+%Y-%m-%d %H:%M:%S')"
  fi

  for skip_item in ".mcp.json" ".deploy.env" ".env" "data/saves" "dist-tests"; do
    if git status --porcelain -- "$skip_item" 2>/dev/null | grep -q .; then
      log_warn "安全跳过本地文件/目录: $skip_item"
    fi
  done

  if [[ "$DRY_RUN" == true ]]; then
    log_info "[DRY-RUN] 将提交以下改动 (message: \"$COMMIT_MSG\")："
    git status --short
  else
    git add -u
    for path_item in "src" "server" "tests" "docs" "scripts" "index.html" "package.json" "package-lock.json" \
                     "tsconfig.json" "tsconfig.server.json" "tsconfig.test.json" "vite.config.ts" \
                     "AGENTS.md" "DECISIONS.md" "README.md" ".gitignore" ".deploy.env.example" \
                     "push-github.sh" "deploy-aliyun.sh" "deploy-and-push.sh"; do
      if [[ -e "$path_item" ]]; then
        git add -- "$path_item"
      fi
    done

    # 二次安全扫描，确保绝不把敏感或本地运行文件推上 GitHub
    STAGED_FILES="$(git diff --cached --name-only)"
    if printf '%s\n' "$STAGED_FILES" | grep -qE '(^\.env$|^\.env\.|^\.deploy\.env$|^\.mcp\.json$|^data/saves/|^dist-tests/)'; then
      log_error "检测到敏感或本地运行文件被暂存！已中止提交，请检查 git status"
      exit 1
    fi

    if [[ -n "$STAGED_FILES" ]]; then
      git commit -m "$COMMIT_MSG"
      log_ok "已提交: $COMMIT_MSG"
    else
      log_info "没有需要提交的代码变更"
    fi
  fi
else
  log_info "工作区干净，直接推送现有提交"
fi

# 3. 走代理推送到 GitHub
log_info "步骤 3/3: 推送至 GitHub (${GIT_REMOTE}/${GIT_BRANCH})..."

GIT_PUSH_ARGS=()
if [[ "$NO_PROXY" == false && -n "$GITHUB_PROXY" ]]; then
  export HTTP_PROXY="$GITHUB_PROXY"
  export HTTPS_PROXY="$GITHUB_PROXY"
  export http_proxy="$GITHUB_PROXY"
  export https_proxy="$GITHUB_PROXY"
  export ALL_PROXY="$GITHUB_PROXY"
  export all_proxy="$GITHUB_PROXY"
  GIT_PUSH_ARGS=(-c "http.proxy=$GITHUB_PROXY" -c "https.proxy=$GITHUB_PROXY")
  log_info "已启用代理: $GITHUB_PROXY"
else
  unset HTTP_PROXY HTTPS_PROXY http_proxy https_proxy ALL_PROXY all_proxy || true
  log_info "未启用代理（直连推送）"
fi

if [[ "$DRY_RUN" == true ]]; then
  log_info "[DRY-RUN] git ${GIT_PUSH_ARGS[*]:-} push $GIT_REMOTE $GIT_BRANCH"
  log_ok "Dry-run 完成，未执行提交或推送"
else
  git ${GIT_PUSH_ARGS[@]+"${GIT_PUSH_ARGS[@]}"} push "$GIT_REMOTE" "$GIT_BRANCH"
  log_ok "已成功推送到 GitHub: ${GIT_REMOTE}/${GIT_BRANCH}"
fi
