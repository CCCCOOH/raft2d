#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Raft2D 一键推送 GitHub + 部署阿里云服务器脚本
# 支持双通道：
#   1) workbench（阿里云 Workbench CLI，免 SSH / 免公网 IP，自动支持 ECS 与 SWAS）
#   2) ssh      （标准 SSH / rsync / scp 直连）
# 支持双策略：
#   1) upload   （默认推荐：本地构建后上传 dist + dist-server，避免小内存 VPS OOM 且不依赖服务器连 GitHub）
#   2) gitpull  （服务器直接从 GitHub 拉取并构建）
# ==============================================================================

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

# 颜色输出
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
CYAN='\033[0;36m'
NC='\033[0m'

log_info()  { printf "${CYAN}[INFO]${NC} %s\n" "$*"; }
log_ok()    { printf "${GREEN}[ OK ]${NC} %s\n" "$*"; }
log_warn()  { printf "${YELLOW}[WARN]${NC} %s\n" "$*"; }
log_error() { printf "${RED}[ERR ]${NC} %s\n" "$*" >&2; }

# 默认值（可被 .deploy.env 或环境变量覆盖）
CONFIG_FILE="$SCRIPT_DIR/.deploy.env"
GIT_REMOTE="${GIT_REMOTE:-origin}"
GIT_BRANCH="${GIT_BRANCH:-main}"
REPO_URL="${REPO_URL:-https://github.com/CCCCOOH/raft2d.git}"

DEPLOY_MODE="${DEPLOY_MODE:-workbench}"       # workbench | ssh
DEPLOY_STRATEGY="${DEPLOY_STRATEGY:-upload}"  # upload | gitpull

REMOTE_DIR="${REMOTE_DIR:-/opt/raft2d}"
APP_NAME="${APP_NAME:-raft2d}"
APP_PORT="${APP_PORT:-3000}"
NODE_ENV="${NODE_ENV:-production}"
ENABLE_DEBUG_TOOLS="${ENABLE_DEBUG_TOOLS:-false}"
LOW_SPEC_MODE="${LOW_SPEC_MODE:-false}"
BROADCAST_EVERY="${BROADCAST_EVERY:-2}"
WS_DEFLATE="${WS_DEFLATE:-true}"

ALICLOUD_INSTANCE_ID="${ALICLOUD_INSTANCE_ID:-}"
ALICLOUD_REGION="${ALICLOUD_REGION:-cn-hangzhou}"
WORKBENCH_BIN="${WORKBENCH_BIN:-}"
WORKBENCH_PROFILE="${WORKBENCH_PROFILE:-}"

SSH_HOST="${SSH_HOST:-}"
SSH_USER="${SSH_USER:-root}"
SSH_PORT="${SSH_PORT:-22}"
SSH_KEY="${SSH_KEY:-}"

# 加载 .deploy.env（如果存在）
if [[ -f "$CONFIG_FILE" ]]; then
  set -a
  # shellcheck disable=SC1090
  source "$CONFIG_FILE"
  set +a
fi

# CLI 参数
COMMIT_MSG=""
PUSH_ONLY=false
DEPLOY_ONLY=false
SKIP_TESTS=false
SKIP_BUILD=false
DRY_RUN=false
AUTO_YES=false
INIT_CFG=false

usage() {
  cat << 'EOF'
用法: ./deploy.sh [选项]

选项:
  -m, --message <msg>    自定义 Git 提交说明（默认带时间戳）
  --mode <wb|ssh>        覆盖 DEPLOY_MODE（workbench / ssh）
  --strategy <up|git>    覆盖 DEPLOY_STRATEGY（upload / gitpull）
  --push-only            仅校验并推送到 GitHub，不部署服务器
  --deploy-only          仅部署到阿里云服务器，不执行 git push
  --skip-tests           跳过 npm run typecheck 与 npm test
  --skip-build           跳过本地 npm run build（仅在你刚构建过时使用）
  --dry-run              仅打印执行计划与检查，不执行推送与远程修改
  -y, --yes              跳过部署前的交互确认
  --init                 从 .deploy.env.example 生成 .deploy.env 并提示填写
  -h, --help             显示本帮助

示例:
  ./deploy.sh --init
  ./deploy.sh -m "feat: 镜头跟人、防穿模、雷达与联机优化"
  ./deploy.sh --push-only -m "chore: 备份当前进度"
  ./deploy.sh --deploy-only --mode ssh
  ./deploy.sh --dry-run
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -m|--message)
      COMMIT_MSG="${2:-}"
      shift 2
      ;;
    --mode)
      case "${2:-}" in
        wb|workbench) DEPLOY_MODE="workbench" ;;
        ssh) DEPLOY_MODE="ssh" ;;
        *) log_error "无效的 --mode: ${2:-}（可选 workbench / ssh）"; exit 2 ;;
      esac
      shift 2
      ;;
    --strategy)
      case "${2:-}" in
        up|upload) DEPLOY_STRATEGY="upload" ;;
        git|gitpull) DEPLOY_STRATEGY="gitpull" ;;
        *) log_error "无效的 --strategy: ${2:-}（可选 upload / gitpull）"; exit 2 ;;
      esac
      shift 2
      ;;
    --push-only)   PUSH_ONLY=true; shift ;;
    --deploy-only) DEPLOY_ONLY=true; shift ;;
    --skip-tests)  SKIP_TESTS=true; shift ;;
    --skip-build)  SKIP_BUILD=true; shift ;;
    --dry-run)     DRY_RUN=true; shift ;;
    -y|--yes)      AUTO_YES=true; shift ;;
    --init)        INIT_CFG=true; shift ;;
    -h|--help)     usage; exit 0 ;;
    *) log_error "未知参数: $1"; usage; exit 2 ;;
  esac
done

if [[ "$INIT_CFG" == true ]]; then
  if [[ -f "$CONFIG_FILE" ]]; then
    log_warn ".deploy.env 已存在，未覆盖：$CONFIG_FILE"
  else
    cp "$SCRIPT_DIR/.deploy.env.example" "$CONFIG_FILE"
    log_ok "已生成 $CONFIG_FILE，请填入你的阿里云实例 ID 或 SSH 地址后再运行 ./deploy.sh"
  fi
  exit 0
fi

if [[ "$PUSH_ONLY" == true && "$DEPLOY_ONLY" == true ]]; then
  log_error "--push-only 与 --deploy-only 不能同时使用"
  exit 2
fi

# 自动查找 workbench 可执行文件
resolve_workbench_bin() {
  if [[ -n "$WORKBENCH_BIN" && -x "$WORKBENCH_BIN" ]]; then
    printf '%s' "$WORKBENCH_BIN"
    return 0
  fi
  if command -v workbench >/dev/null 2>&1; then
    command -v workbench
    return 0
  fi
  local p
  for p in "/usr/local/bin/workbench" "$HOME/.local/bin/workbench"; do
    if [[ -x "$p" ]]; then
      printf '%s' "$p"
      return 0
    fi
  done
  return 1
}

# 生成远程重启命令（优先 PM2，否则平滑切换 nohup 进程，并执行 /health 健康检查）
build_remote_restart_cmd() {
  cat << EOF
set -e
cd '$REMOTE_DIR'
mkdir -p data/saves logs

export PORT='$APP_PORT'
export NODE_ENV='$NODE_ENV'
export ENABLE_DEBUG_TOOLS='$ENABLE_DEBUG_TOOLS'
export LOW_SPEC_MODE='$LOW_SPEC_MODE'
export BROADCAST_EVERY='$BROADCAST_EVERY'
export WS_DEFLATE='$WS_DEFLATE'

if ! command -v node >/dev/null 2>&1; then
  echo '[ERR] 远程服务器未安装 Node.js (>=18)' >&2
  exit 1
fi

echo "[REMOTE] Node: \$(node -v)"

# 仅在部署产物完整后重启
if [ ! -f dist-server/server/index.js ] || [ ! -f dist/index.html ]; then
  echo '[ERR] 缺少构建产物 dist/ 或 dist-server/' >&2
  exit 1
fi

if command -v pm2 >/dev/null 2>&1; then
  echo "[REMOTE] 使用 PM2 重启进程: $APP_NAME"
  if pm2 describe '$APP_NAME' >/dev/null 2>&1; then
    pm2 restart '$APP_NAME' --update-env
  else
    pm2 start dist-server/server/index.js --name '$APP_NAME' --cwd '$REMOTE_DIR' --time
  fi
  pm2 save >/dev/null 2>&1 || true
else
  echo "[REMOTE] 未检测到 PM2，使用 nohup 方式重启"
  if [ -f logs/$APP_NAME.pid ]; then
    OLD_PID=\$(cat logs/$APP_NAME.pid 2>/dev/null || true)
    if [ -n "\$OLD_PID" ] && kill -0 "\$OLD_PID" 2>/dev/null; then
      kill -TERM "\$OLD_PID" 2>/dev/null || true
      for _ in 1 2 3 4 5; do
        kill -0 "\$OLD_PID" 2>/dev/null || break
        sleep 1
      done
      kill -KILL "\$OLD_PID" 2>/dev/null || true
    fi
  fi
  pkill -f 'dist-server/server/index.js' 2>/dev/null || true
  sleep 1
  nohup node dist-server/server/index.js >> logs/$APP_NAME.log 2>&1 &
  echo \$! > logs/$APP_NAME.pid
fi

# 健康检查（最多等待 15s）
OK=0
for i in \$(seq 1 15); do
  if curl -fsS "http://127.0.0.1:$APP_PORT/health" >/tmp/raft2d_health.json 2>/dev/null; then
    echo "[REMOTE] 健康检查通过: \$(cat /tmp/raft2d_health.json)"
    rm -f /tmp/raft2d_health.json
    OK=1
    break
  fi
  sleep 1
done
if [ "\$OK" -ne 1 ]; then
  echo "[ERR] 健康检查失败！请查看日志: $REMOTE_DIR/logs/$APP_NAME.log 或 pm2 logs $APP_NAME" >&2
  exit 1
fi
EOF
}

# ==============================================================================
# 1. 本地检查与构建
# ==============================================================================
log_info "目标分支: ${GIT_REMOTE}/${GIT_BRANCH} | 部署模式: ${DEPLOY_MODE} | 策略: ${DEPLOY_STRATEGY}"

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

if [[ "$SKIP_BUILD" == false && ( "$DEPLOY_ONLY" == true || "$PUSH_ONLY" == false ) ]]; then
  log_info "步骤 2/4: 本地生产构建..."
  if [[ "$DRY_RUN" == true ]]; then
    log_info "[DRY-RUN] npm run build"
  else
    npm run build
    log_ok "生产构建完成 (dist/ + dist-server/)"
  fi
elif [[ "$SKIP_BUILD" == true ]]; then
  log_warn "已跳过本地构建 (--skip-build)"
fi

# ==============================================================================
# 2. 安全检查 & 推送到 GitHub
# ==============================================================================
if [[ "$DEPLOY_ONLY" == false ]]; then
  log_info "步骤 3/4: 准备提交并推送到 GitHub (${GIT_REMOTE}/${GIT_BRANCH})..."

  # 只暂存项目源码，避免误提交本地敏感/临时文件（.env / .deploy.env / .mcp.json / data/saves / dist-tests）
  CHANGED="$(git status --porcelain)"
  if [[ -n "$CHANGED" ]]; then
    if [[ -z "$COMMIT_MSG" ]]; then
      COMMIT_MSG="chore: deploy update $(date '+%Y-%m-%d %H:%M:%S')"
    fi

    # 先列出将被排除的敏感/本地文件提示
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
      # 添加受跟踪的常见新目录（仅忽略 .mcp.json / .deploy.env / data/saves / dist-tests）
      for dir in "src" "server" "tests" "docs" "index.html" "package.json" "package-lock.json" \
                 "tsconfig.json" "tsconfig.server.json" "tsconfig.test.json" "vite.config.ts" \
                 "README.md" ".gitignore" ".deploy.env.example" "deploy.sh"; do
        if [[ -e "$dir" ]]; then
          git add -- "$dir"
        fi
      done

      # 二次安全扫描已暂存文件列表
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

  if [[ "$DRY_RUN" == true ]]; then
    log_info "[DRY-RUN] git push $GIT_REMOTE $GIT_BRANCH"
  else
    git push "$GIT_REMOTE" "$GIT_BRANCH"
    log_ok "已推送至 GitHub: ${GIT_REMOTE}/${GIT_BRANCH}"
  fi
else
  log_warn "已跳过 GitHub 推送 (--deploy-only)"
fi

if [[ "$PUSH_ONLY" == true ]]; then
  log_ok "完成！（仅推送 GitHub）"
  exit 0
fi

# ==============================================================================
# 3. 部署到阿里云服务器
# ==============================================================================
log_info "步骤 4/4: 部署到阿里云服务器 (${DEPLOY_MODE} / ${DEPLOY_STRATEGY})..."

if [[ "$DEPLOY_MODE" == "workbench" ]]; then
  WB_BIN="$(resolve_workbench_bin || true)"
  if [[ -z "$WB_BIN" ]]; then
    log_error "未找到 workbench CLI！请安装或改用 --mode ssh"
    exit 1
  fi
  if [[ -z "$ALICLOUD_INSTANCE_ID" ]]; then
    log_error "未配置 ALICLOUD_INSTANCE_ID！请运行 ./deploy.sh --init 后编辑 .deploy.env，或通过环境变量传入："
    log_error "  ALICLOUD_INSTANCE_ID=i-bp1xxx ALICLOUD_REGION=cn-hangzhou ./deploy.sh"
    exit 1
  fi

  WB_FLAGS=(--instance-id "$ALICLOUD_INSTANCE_ID")
  [[ -n "$ALICLOUD_REGION" ]] && WB_FLAGS+=(--region "$ALICLOUD_REGION")
  [[ -n "$WORKBENCH_PROFILE" ]] && WB_FLAGS+=(--profile "$WORKBENCH_PROFILE")

  TARGET_DESC="阿里云实例 $ALICLOUD_INSTANCE_ID (${ALICLOUD_REGION:-auto}) -> $REMOTE_DIR"
else
  if [[ -z "$SSH_HOST" ]]; then
    log_error "未配置 SSH_HOST！请运行 ./deploy.sh --init 后编辑 .deploy.env，或通过环境变量传入："
    log_error "  SSH_HOST=1.2.3.4 SSH_USER=root ./deploy.sh --mode ssh"
    exit 1
  fi
  SSH_ARGS=(-p "$SSH_PORT" -o StrictHostKeyChecking=accept-new)
  [[ -n "$SSH_KEY" ]] && SSH_ARGS+=(-i "$SSH_KEY")
  TARGET_DESC="${SSH_USER}@${SSH_HOST}:${SSH_PORT} -> $REMOTE_DIR"
fi

if [[ "$DRY_RUN" == true ]]; then
  log_info "[DRY-RUN] 目标: $TARGET_DESC"
  log_info "[DRY-RUN] 策略: $DEPLOY_STRATEGY | 端口: $APP_PORT | 进程名: $APP_NAME"
  log_ok "Dry-run 校验完成，未执行远程修改"
  exit 0
fi

if [[ "$AUTO_YES" == false ]]; then
  printf "确认部署到 ${YELLOW}%s${NC}（策略: %s，会重启服务）? [y/N] " "$TARGET_DESC" "$DEPLOY_STRATEGY"
  read -r CONFIRM
  if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
    log_warn "已取消远程部署"
    exit 0
  fi
fi

# 检查本地产物存在（upload 策略必需）
if [[ "$DEPLOY_STRATEGY" == "upload" ]]; then
  if [[ ! -f dist/index.html || ! -f dist-server/server/index.js ]]; then
    log_error "本地缺少 dist/ 或 dist-server/ 构建产物，请去掉 --skip-build 后重试"
    exit 1
  fi
fi

RESTART_CMD="$(build_remote_restart_cmd)"

if [[ "$DEPLOY_MODE" == "workbench" ]]; then
  wb_exec() {
    "$WB_BIN" exec "${WB_FLAGS[@]}" --timeout 180 --command "$1"
  }

  if [[ "$DEPLOY_STRATEGY" == "upload" ]]; then
    TMP_TAR="$(mktemp -t raft2d-bundle.XXXXXX.tar.gz)"
    trap 'rm -f "$TMP_TAR"' EXIT
    log_info "打包构建产物（dist + dist-server + package*.json）..."
    COPYFILE_DISABLE=1 tar -czf "$TMP_TAR" dist dist-server package.json package-lock.json
    BUNDLE_SIZE="$(du -h "$TMP_TAR" | awk '{print $1}')"
    REMOTE_TAR="/tmp/raft2d-deploy-$(date +%s).tar.gz"
    log_info "上传部署包 ($BUNDLE_SIZE) 到 $REMOTE_TAR ..."
    "$WB_BIN" upload "$TMP_TAR" "$REMOTE_TAR" "${WB_FLAGS[@]}"

    log_info "远程解压、同步生产依赖并重启服务..."
    REMOTE_SCRIPT=$(cat << EOF
set -e
mkdir -p '$REMOTE_DIR' '$REMOTE_DIR/data/saves' '$REMOTE_DIR/logs'
cd '$REMOTE_DIR'

OLD_LOCK_HASH=""
[ -f package-lock.json ] && OLD_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)

tar -xzf '$REMOTE_TAR' -C '$REMOTE_DIR'
rm -f '$REMOTE_TAR'

NEW_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)
if [ ! -d node_modules ] || [ "\$OLD_LOCK_HASH" != "\$NEW_LOCK_HASH" ]; then
  echo '[REMOTE] 安装生产依赖 (npm ci --omit=dev)...'
  npm ci --omit=dev
else
  echo '[REMOTE] package-lock.json 未变化，跳过 npm ci'
fi

$RESTART_CMD
EOF
)
    wb_exec "$REMOTE_SCRIPT"
  else
    log_info "远程从 GitHub 拉取最新代码、构建并重启服务..."
    REMOTE_SCRIPT=$(cat << EOF
set -e
mkdir -p '$REMOTE_DIR' '$REMOTE_DIR/data/saves' '$REMOTE_DIR/logs'
if [ ! -d '$REMOTE_DIR/.git' ]; then
  git clone -b '$GIT_BRANCH' '$REPO_URL' '$REMOTE_DIR'
fi
cd '$REMOTE_DIR'
git fetch '$GIT_REMOTE' '$GIT_BRANCH'
git reset --hard '$GIT_REMOTE/$GIT_BRANCH'
npm ci
npm run build
$RESTART_CMD
EOF
)
    wb_exec "$REMOTE_SCRIPT"
  fi
else
  # SSH 模式
  if [[ "$DEPLOY_STRATEGY" == "upload" ]]; then
    TMP_TAR="$(mktemp -t raft2d-bundle.XXXXXX.tar.gz)"
    trap 'rm -f "$TMP_TAR"' EXIT
    log_info "打包构建产物（dist + dist-server + package*.json）..."
    COPYFILE_DISABLE=1 tar -czf "$TMP_TAR" dist dist-server package.json package-lock.json
    BUNDLE_SIZE="$(du -h "$TMP_TAR" | awk '{print $1}')"
    REMOTE_TAR="/tmp/raft2d-deploy-$(date +%s).tar.gz"
    log_info "通过 SCP 上传部署包 ($BUNDLE_SIZE)..."
    scp -P "$SSH_PORT" ${SSH_KEY:+-i "$SSH_KEY"} -o StrictHostKeyChecking=accept-new \
      "$TMP_TAR" "${SSH_USER}@${SSH_HOST}:${REMOTE_TAR}"

    log_info "远程解压、同步生产依赖并重启服务..."
    ssh "${SSH_ARGS[@]}" "${SSH_USER}@${SSH_HOST}" bash -s << EOF
set -e
mkdir -p '$REMOTE_DIR' '$REMOTE_DIR/data/saves' '$REMOTE_DIR/logs'
cd '$REMOTE_DIR'

OLD_LOCK_HASH=""
[ -f package-lock.json ] && OLD_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)

tar -xzf '$REMOTE_TAR' -C '$REMOTE_DIR'
rm -f '$REMOTE_TAR'

NEW_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)
if [ ! -d node_modules ] || [ "\$OLD_LOCK_HASH" != "\$NEW_LOCK_HASH" ]; then
  echo '[REMOTE] 安装生产依赖 (npm ci --omit=dev)...'
  npm ci --omit=dev
else
  echo '[REMOTE] package-lock.json 未变化，跳过 npm ci'
fi

$RESTART_CMD
EOF
  else
    log_info "远程从 GitHub 拉取最新代码、构建并重启服务..."
    ssh "${SSH_ARGS[@]}" "${SSH_USER}@${SSH_HOST}" bash -s << EOF
set -e
mkdir -p '$REMOTE_DIR' '$REMOTE_DIR/data/saves' '$REMOTE_DIR/logs'
if [ ! -d '$REMOTE_DIR/.git' ]; then
  git clone -b '$GIT_BRANCH' '$REPO_URL' '$REMOTE_DIR'
fi
cd '$REMOTE_DIR'
git fetch '$GIT_REMOTE' '$GIT_BRANCH'
git reset --hard '$GIT_REMOTE/$GIT_BRANCH'
npm ci
npm run build
$RESTART_CMD
EOF
  fi
fi

log_ok "一键推送与阿里云部署全部完成！"
if [[ "$DEPLOY_MODE" == "ssh" ]]; then
  log_info "访问地址: http://${SSH_HOST}:${APP_PORT}"
else
  log_info "服务端口: ${APP_PORT}（实例 ${ALICLOUD_INSTANCE_ID}）"
fi
