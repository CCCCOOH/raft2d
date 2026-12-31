#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# Raft2D -> 阿里云服务器部署脚本（强制直连，不走本机代理）
# 支持双通道：
#   1) workbench（默认：阿里云 Workbench CLI，免 SSH / 免公网 IP，支持 ECS 与 SWAS）
#   2) ssh      （标准 SSH / SCP 直连）
# 支持双策略：
#   1) upload   （默认推荐：本地构建上传 dist + dist-server，小内存 VPS 防 OOM 且免服务器拉 GitHub）
#   2) gitpull  （服务器直接 git pull 并构建）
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

ALIYUN_DIRECT="${ALIYUN_DIRECT:-true}"

GIT_REMOTE="${GIT_REMOTE:-origin}"
GIT_BRANCH="${GIT_BRANCH:-main}"
REPO_URL="${REPO_URL:-https://github.com/CCCCOOH/raft2d.git}"

DEPLOY_MODE="${DEPLOY_MODE:-workbench}"       # workbench | ssh
DEPLOY_STRATEGY="${DEPLOY_STRATEGY:-upload}"  # upload | gitpull

REMOTE_DIR="${REMOTE_DIR:-/opt/raft2d}"
APP_NAME="${APP_NAME:-raft2d}"
SYSTEMD_SERVICE="${SYSTEMD_SERVICE:-raft2d.service}"
APP_PORT="${APP_PORT:-3000}"
NODE_ENV="${NODE_ENV:-production}"
ENABLE_DEBUG_TOOLS="${ENABLE_DEBUG_TOOLS:-false}"
LOW_SPEC_MODE="${LOW_SPEC_MODE:-false}"
BROADCAST_EVERY="${BROADCAST_EVERY:-2}"
WS_DEFLATE="${WS_DEFLATE:-true}"

# 账号邮箱验证（仅从 .deploy.env / 环境变量读取，严禁硬编码到仓库）
SMTP_HOST="${SMTP_HOST:-}"
SMTP_PORT="${SMTP_PORT:-465}"
SMTP_USER="${SMTP_USER:-}"
SMTP_PASS="${SMTP_PASS:-}"
SMTP_FROM="${SMTP_FROM:-}"
SMTP_FROM_NAME="${SMTP_FROM_NAME:-}"
AUTH_CODE_PEPPER="${AUTH_CODE_PEPPER:-}"
DATABASE_PATH="${DATABASE_PATH:-}"
OP_EMAILS="${OP_EMAILS:-}"
OP_USER_IDS="${OP_USER_IDS:-}"

# 构建远程 .env 内容（仅在本地提供了相关变量时覆盖远程 .env，且权限 600）
REMOTE_ENV_PAYLOAD=""
HAS_SMTP_CFG=false
for _smtp_val in "$SMTP_HOST" "$SMTP_USER" "$SMTP_PASS" "$SMTP_FROM"; do
  if [[ -n "$_smtp_val" ]]; then HAS_SMTP_CFG=true; fi
done
if [[ "$HAS_SMTP_CFG" == true ]]; then
  [[ -z "$SMTP_HOST" ]] && SMTP_HOST="smtp.163.com"
  [[ -z "$SMTP_PORT" ]] && SMTP_PORT="465"
  [[ -z "$SMTP_FROM" && -n "$SMTP_USER" ]] && SMTP_FROM="$SMTP_USER"
  REMOTE_ENV_PAYLOAD+="SMTP_HOST=$SMTP_HOST"$'\n'
  REMOTE_ENV_PAYLOAD+="SMTP_PORT=$SMTP_PORT"$'\n'
  if [[ -n "$SMTP_USER" ]]; then REMOTE_ENV_PAYLOAD+="SMTP_USER=$SMTP_USER"$'\n'; fi
  if [[ -n "$SMTP_PASS" ]]; then REMOTE_ENV_PAYLOAD+="SMTP_PASS=$SMTP_PASS"$'\n'; fi
  if [[ -n "$SMTP_FROM" ]]; then REMOTE_ENV_PAYLOAD+="SMTP_FROM=$SMTP_FROM"$'\n'; fi
  if [[ -n "$SMTP_FROM_NAME" ]]; then REMOTE_ENV_PAYLOAD+="SMTP_FROM_NAME=$SMTP_FROM_NAME"$'\n'; fi
fi
if [[ -n "$AUTH_CODE_PEPPER" ]]; then REMOTE_ENV_PAYLOAD+="AUTH_CODE_PEPPER=$AUTH_CODE_PEPPER"$'\n'; fi
if [[ -n "$DATABASE_PATH" ]]; then REMOTE_ENV_PAYLOAD+="DATABASE_PATH=$DATABASE_PATH"$'\n'; fi
if [[ -n "$OP_EMAILS" ]]; then REMOTE_ENV_PAYLOAD+="OP_EMAILS=$OP_EMAILS"$'\n'; fi
if [[ -n "$OP_USER_IDS" ]]; then REMOTE_ENV_PAYLOAD+="OP_USER_IDS=$OP_USER_IDS"$'\n'; fi

REMOTE_ENV_BLOCK=""
if [[ -n "$REMOTE_ENV_PAYLOAD" ]]; then
  REMOTE_ENV_BLOCK="cat > .env <<'RAFT2D_ENV_EOF'
${REMOTE_ENV_PAYLOAD}RAFT2D_ENV_EOF
chmod 600 .env"
fi

ALICLOUD_INSTANCE_ID="${ALICLOUD_INSTANCE_ID:-}"
ALICLOUD_REGION="${ALICLOUD_REGION:-cn-hangzhou}"
WORKBENCH_BIN="${WORKBENCH_BIN:-}"
WORKBENCH_PROFILE="${WORKBENCH_PROFILE:-}"

SSH_HOST="${SSH_HOST:-}"
SSH_USER="${SSH_USER:-root}"
SSH_PORT="${SSH_PORT:-22}"
SSH_KEY="${SSH_KEY:-}"

SKIP_BUILD=false
DRY_RUN=false
AUTO_YES=false
INIT_CFG=false

usage() {
  cat << 'EOF'
用法: ./deploy-aliyun.sh [选项]

选项:
  --mode <wb|ssh>        部署通道（workbench / ssh，默认 workbench）
  --strategy <up|git>    部署策略（upload / gitpull，默认 upload）
  --skip-build           跳过本地 npm run build（仅在你刚构建过时使用）
  --dry-run              仅检查配置并打印部署计划，不执行上传或重启
  -y, --yes              跳过部署前的交互确认
  --init                 从 .deploy.env.example 生成 .deploy.env
  -h, --help             显示本帮助

示例:
  ./deploy-aliyun.sh --init
  ./deploy-aliyun.sh                         # Workbench 直连 + 本地打包上传
  ./deploy-aliyun.sh --mode ssh              # SSH 直连 + 本地打包上传
  ./deploy-aliyun.sh --strategy gitpull -y   # 远程 git pull 构建并跳过确认
  ./deploy-aliyun.sh --dry-run
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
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
    --skip-build) SKIP_BUILD=true; shift ;;
    --dry-run)    DRY_RUN=true; shift ;;
    -y|--yes)     AUTO_YES=true; shift ;;
    --init)       INIT_CFG=true; shift ;;
    -h|--help)    usage; exit 0 ;;
    *) log_error "未知参数: $1"; usage; exit 2 ;;
  esac
done

if [[ "$INIT_CFG" == true ]]; then
  if [[ -f "$CONFIG_FILE" ]]; then
    log_warn ".deploy.env 已存在，未覆盖：$CONFIG_FILE"
  else
    cp "$SCRIPT_DIR/.deploy.env.example" "$CONFIG_FILE"
    log_ok "已生成 $CONFIG_FILE，请填入你的阿里云实例 ID 或 SSH 地址后再运行 ./deploy-aliyun.sh"
  fi
  exit 0
fi

# 强制阿里云走直连（避免被 Clash/7890 系统代理劫持导致 *.aliyuncs.com EOF/超时）
if [[ "$ALIYUN_DIRECT" == "true" ]]; then
  unset HTTP_PROXY HTTPS_PROXY http_proxy https_proxy ALL_PROXY all_proxy || true
  export NO_PROXY="*"
  export no_proxy="*"
  log_info "已强制直连模式（已清除 HTTP/HTTPS/ALL_PROXY，NO_PROXY=*）"
fi

# 防止配置值残留前后空白导致传参失败
ALICLOUD_INSTANCE_ID="$(printf '%s' "$ALICLOUD_INSTANCE_ID" | tr -d '[:space:]')"
ALICLOUD_REGION="$(printf '%s' "$ALICLOUD_REGION" | tr -d '[:space:]')"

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

build_remote_restart_cmd() {
  cat << EOF
set -e
cd '$REMOTE_DIR'
mkdir -p data/saves logs

$REMOTE_ENV_BLOCK

if [ -x /opt/node22/bin/node ]; then
  export PATH="/opt/node22/bin:\$PATH"
fi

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

if [ ! -f dist-server/server/index.js ] || [ ! -f dist/index.html ]; then
  echo '[ERR] 缺少构建产物 dist/ 或 dist-server/' >&2
  exit 1
fi

if command -v systemctl >/dev/null 2>&1 && systemctl list-unit-files '$SYSTEMD_SERVICE' >/dev/null 2>&1 && systemctl list-unit-files '$SYSTEMD_SERVICE' | grep -q '$SYSTEMD_SERVICE'; then
  echo "[REMOTE] 使用 systemd 重启服务: $SYSTEMD_SERVICE"
  systemctl daemon-reload
  systemctl restart '$SYSTEMD_SERVICE'
  systemctl is-active --quiet '$SYSTEMD_SERVICE'
  systemctl show '$SYSTEMD_SERVICE' -p MainPID,ActiveEnterTimestamp --no-pager
elif command -v pm2 >/dev/null 2>&1; then
  echo "[REMOTE] 使用 PM2 重启进程: $APP_NAME"
  if pm2 describe '$APP_NAME' >/dev/null 2>&1; then
    pm2 restart '$APP_NAME' --update-env
  else
    pm2 start dist-server/server/index.js --name '$APP_NAME' --cwd '$REMOTE_DIR' --time
  fi
  pm2 save >/dev/null 2>&1 || true
else
  echo "[REMOTE] 未检测到 systemd/PM2，使用 nohup 方式重启"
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
  echo "[ERR] 健康检查失败！请查看日志: journalctl -u $SYSTEMD_SERVICE -n 50 或 $REMOTE_DIR/logs/$APP_NAME.log" >&2
  exit 1
fi
EOF
}

# 1. 目标校验
if [[ "$DEPLOY_MODE" == "workbench" ]]; then
  WB_BIN="$(resolve_workbench_bin || true)"
  if [[ -z "$WB_BIN" ]]; then
    log_error "未找到 workbench CLI！请安装或改用 --mode ssh"
    exit 1
  fi
  if [[ -z "$ALICLOUD_INSTANCE_ID" ]]; then
    log_error "未配置 ALICLOUD_INSTANCE_ID！请先运行 ./deploy-aliyun.sh --init 并填写 .deploy.env"
    log_error "或直接传入: ALICLOUD_INSTANCE_ID=i-bp1xxx ALICLOUD_REGION=cn-hangzhou ./deploy-aliyun.sh"
    exit 1
  fi
  WB_FLAGS=(--instance-id "$ALICLOUD_INSTANCE_ID")
  [[ -n "$ALICLOUD_REGION" ]] && WB_FLAGS+=(--region "$ALICLOUD_REGION")
  [[ -n "$WORKBENCH_PROFILE" ]] && WB_FLAGS+=(--profile "$WORKBENCH_PROFILE")
  TARGET_DESC="阿里云实例 $ALICLOUD_INSTANCE_ID (${ALICLOUD_REGION:-auto}) -> $REMOTE_DIR"
else
  if [[ -z "$SSH_HOST" ]]; then
    log_error "未配置 SSH_HOST！请先运行 ./deploy-aliyun.sh --init 并填写 .deploy.env"
    log_error "或直接传入: SSH_HOST=1.2.3.4 SSH_USER=root ./deploy-aliyun.sh --mode ssh"
    exit 1
  fi
  SSH_ARGS=(-p "$SSH_PORT" -o StrictHostKeyChecking=accept-new)
  [[ -n "$SSH_KEY" ]] && SSH_ARGS+=(-i "$SSH_KEY")
  TARGET_DESC="${SSH_USER}@${SSH_HOST}:${SSH_PORT} -> $REMOTE_DIR"
fi

# 2. 本地生产构建（upload 策略必需）
if [[ "$DEPLOY_STRATEGY" == "upload" ]]; then
  if [[ "$SKIP_BUILD" == false ]]; then
    log_info "步骤 1/3: 本地生产构建..."
    if [[ "$DRY_RUN" == true ]]; then
      log_info "[DRY-RUN] npm run build"
    else
      npm run build
      log_ok "生产构建完成 (dist/ + dist-server/)"
    fi
  else
    log_warn "已跳过本地构建 (--skip-build)"
  fi
  if [[ "$DRY_RUN" == false && ( ! -f dist/index.html || ! -f dist-server/server/index.js ) ]]; then
    log_error "本地缺少 dist/ 或 dist-server/ 构建产物，请去掉 --skip-build 后重试"
    exit 1
  fi
fi

if [[ "$DRY_RUN" == true ]]; then
  log_info "[DRY-RUN] 通道: $DEPLOY_MODE | 策略: $DEPLOY_STRATEGY | 直连: $ALIYUN_DIRECT"
  log_info "[DRY-RUN] 目标: $TARGET_DESC | 端口: $APP_PORT | 进程名: $APP_NAME"
  log_ok "Dry-run 校验完成，未执行远程修改"
  exit 0
fi

if [[ "$AUTO_YES" == false ]]; then
  printf "确认直连部署到 ${YELLOW}%s${NC}（策略: %s，会重启服务）? [y/N] " "$TARGET_DESC" "$DEPLOY_STRATEGY"
  read -r CONFIRM
  if [[ ! "$CONFIRM" =~ ^[Yy]$ ]]; then
    log_warn "已取消部署"
    exit 0
  fi
fi

RESTART_CMD="$(build_remote_restart_cmd)"

# 3. 上传/拉取并远程重启
log_info "步骤 2/3: 同步至阿里云服务器 ($TARGET_DESC)..."

if [[ "$DEPLOY_MODE" == "workbench" ]]; then
  wb_exec() {
    "$WB_BIN" exec "${WB_FLAGS[@]}" --timeout 180 --command "$1"
  }

  if [[ "$DEPLOY_STRATEGY" == "upload" ]]; then
    TMP_BASE="$(mktemp "${TMPDIR:-/tmp}/raft2d-bundle.XXXXXX")"
    TMP_TAR="${TMP_BASE}.tar.gz"
    mv "$TMP_BASE" "$TMP_TAR"
    trap 'rm -f "$TMP_TAR"' EXIT
    COPYFILE_DISABLE=1 tar -czf "$TMP_TAR" dist dist-server package.json package-lock.json
    BUNDLE_SIZE="$(du -h "$TMP_TAR" | awk '{print $1}')"
    REMOTE_TAR="/tmp/raft2d-deploy-$(date +%s).tar.gz"
    log_info "通过 Workbench 直连上传部署包 ($BUNDLE_SIZE) -> $REMOTE_TAR ..."
    "$WB_BIN" upload "$TMP_TAR" "$REMOTE_TAR" "${WB_FLAGS[@]}"

    log_info "步骤 3/3: 远程解压、同步依赖并重启服务..."
    REMOTE_SCRIPT=$(cat << EOF
set -e
mkdir -p '$REMOTE_DIR' '$REMOTE_DIR/data/saves' '$REMOTE_DIR/logs'
cd '$REMOTE_DIR'

if [ -x /opt/node22/bin/node ]; then
  export PATH="/opt/node22/bin:\$PATH"
fi

OLD_PKG_HASH=""
[ -f package.json ] && OLD_PKG_HASH=\$(sha256sum package.json 2>/dev/null | awk '{print \$1}' || true)
OLD_LOCK_HASH=""
[ -f package-lock.json ] && OLD_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)

rm -rf dist dist-server
tar --warning=no-unknown-keyword -xzf '$REMOTE_TAR' -C '$REMOTE_DIR'
rm -f '$REMOTE_TAR'

NEW_PKG_HASH=\$(sha256sum package.json 2>/dev/null | awk '{print \$1}' || true)
NEW_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)
NEED_INSTALL=0
# upload 模式下前端依赖（如 three）已由 Vite 打进 dist/，服务端运行时只需 ws
if [ ! -d node_modules/ws ]; then
  NEED_INSTALL=1
elif [ -n "\$OLD_LOCK_HASH" ] && [ "\$OLD_LOCK_HASH" != "\$NEW_LOCK_HASH" ]; then
  NEED_INSTALL=1
elif [ -z "\$OLD_LOCK_HASH" ] && [ "\$OLD_PKG_HASH" != "\$NEW_PKG_HASH" ]; then
  NEED_INSTALL=1
fi
if [ "\$NEED_INSTALL" -eq 1 ]; then
  echo '[REMOTE] 安装生产依赖 (npm ci --omit=dev)...'
  npm ci --omit=dev
else
  echo '[REMOTE] 依赖未变化，跳过 npm ci'
fi

$RESTART_CMD
EOF
)
    wb_exec "$REMOTE_SCRIPT"
  else
    log_info "步骤 3/3: 远程 git pull、构建并重启服务..."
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
  if [[ "$DEPLOY_STRATEGY" == "upload" ]]; then
    TMP_BASE="$(mktemp "${TMPDIR:-/tmp}/raft2d-bundle.XXXXXX")"
    TMP_TAR="${TMP_BASE}.tar.gz"
    mv "$TMP_BASE" "$TMP_TAR"
    trap 'rm -f "$TMP_TAR"' EXIT
    COPYFILE_DISABLE=1 tar -czf "$TMP_TAR" dist dist-server package.json package-lock.json
    BUNDLE_SIZE="$(du -h "$TMP_TAR" | awk '{print $1}')"
    REMOTE_TAR="/tmp/raft2d-deploy-$(date +%s).tar.gz"
    log_info "通过 SCP 直连上传部署包 ($BUNDLE_SIZE)..."
    scp -P "$SSH_PORT" ${SSH_KEY:+-i "$SSH_KEY"} -o StrictHostKeyChecking=accept-new \
      "$TMP_TAR" "${SSH_USER}@${SSH_HOST}:${REMOTE_TAR}"

    log_info "步骤 3/3: 远程解压、同步依赖并重启服务..."
    ssh "${SSH_ARGS[@]}" "${SSH_USER}@${SSH_HOST}" bash -s << EOF
set -e
mkdir -p '$REMOTE_DIR' '$REMOTE_DIR/data/saves' '$REMOTE_DIR/logs'
cd '$REMOTE_DIR'

if [ -x /opt/node22/bin/node ]; then
  export PATH="/opt/node22/bin:\$PATH"
fi

OLD_PKG_HASH=""
[ -f package.json ] && OLD_PKG_HASH=\$(sha256sum package.json 2>/dev/null | awk '{print \$1}' || true)
OLD_LOCK_HASH=""
[ -f package-lock.json ] && OLD_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)

rm -rf dist dist-server
tar --warning=no-unknown-keyword -xzf '$REMOTE_TAR' -C '$REMOTE_DIR'
rm -f '$REMOTE_TAR'

NEW_PKG_HASH=\$(sha256sum package.json 2>/dev/null | awk '{print \$1}' || true)
NEW_LOCK_HASH=\$(sha256sum package-lock.json 2>/dev/null | awk '{print \$1}' || true)
NEED_INSTALL=0
# upload 模式下前端依赖（如 three）已由 Vite 打进 dist/，服务端运行时只需 ws
if [ ! -d node_modules/ws ]; then
  NEED_INSTALL=1
elif [ -n "\$OLD_LOCK_HASH" ] && [ "\$OLD_LOCK_HASH" != "\$NEW_LOCK_HASH" ]; then
  NEED_INSTALL=1
elif [ -z "\$OLD_LOCK_HASH" ] && [ "\$OLD_PKG_HASH" != "\$NEW_PKG_HASH" ]; then
  NEED_INSTALL=1
fi
if [ "\$NEED_INSTALL" -eq 1 ]; then
  echo '[REMOTE] 安装生产依赖 (npm ci --omit=dev)...'
  npm ci --omit=dev
else
  echo '[REMOTE] 依赖未变化，跳过 npm ci'
fi

$RESTART_CMD
EOF
  else
    log_info "步骤 3/3: 远程 git pull、构建并重启服务..."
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

log_ok "阿里云部署完成！"
if [[ "$DEPLOY_MODE" == "ssh" ]]; then
  log_info "访问地址: http://${SSH_HOST}:${APP_PORT}"
else
  log_info "服务端口: ${APP_PORT}（实例 ${ALICLOUD_INSTANCE_ID}）"
fi
