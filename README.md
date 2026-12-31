# 纸片漂流 · Raft2D

纯代码程序化的 2.5D 像素风海上漂流联机生存游戏（Three.js + TypeScript + WebSocket）。零外部图片与音频素材，低饱和度手绘纸片美学（《饥荒》式 2.5D 像素风），支持 2–4 人同房间实时合作求生。

![纸片漂流实机演示](docs/screenshots/demo.gif)

## 实机截图

| 联机大厅 | 海上求生（双人） |
| --- | --- |
| ![联机大厅](docs/screenshots/lobby.png) | ![海上求生](docs/screenshots/gameplay.png) |

| 木筏扩建预览 | 制作合成图鉴 |
| --- | --- |
| ![木筏扩建预览](docs/screenshots/build-mode.png) | ![制作合成图鉴](docs/screenshots/handbook.png) |

| 建造设施菜单 | 随身背包（20+10格） |
| --- | --- |
| ![建造设施菜单](docs/screenshots/build-tab.png) | ![随身背包](docs/screenshots/inventory.png) |

> *注：以上演示 GIF 与截图录制于早期版本，当前版本已扩展岛屿登岛与潜水、航海动力、8 章主线剧情及更多设施。*

## 核心特性

- **纯代码程序化美术与音效**：基于 `PixelBuffer` 运行时绘制角色、道具、设施、多层 2.5D 岛屿地形与地标、动物与怪物；自定义 GLSL 海浪着色器（动态风向/航速/天气/水下散射与昼夜）；内置零依赖 Web Audio 合成音效。
- **实时联机合作与权威模拟（2–4 人）**：Node.js + `ws` 服务端以 20Hz 固定步长运行权威模拟（`RaftSimulation`）；客户端采用“木筏局部坐标预测 -> 松键零抽搐锁 -> 死区阻尼纠偏 -> 实体插值”管线，支持 `?room=房间号` 加入开黑、倒地救援与 5 档难度（创意/和平/简单/普通/困难）。
- **航海动力与程序化海洋**：真实世界坐标 `(raftX, raftZ, raftHeading)`、风向标、船桨、360° 船帆、石锚/固定锚/高级锚、舵轮整船 90° 转向、引擎与 100 格地基承重机制；热带小/大岛、常青松林岛、极地浮冰岛、废弃木筏与 2.5D 水下潜水（氧气条、脚蹼、氧气瓶、巨蛤珍珠与鲨鱼饵）。
- **36×36 建筑进阶与管网**：三角地基、防鲨加固地基、2F 二层楼板与半透明剔除、墙/窗/门/立柱/楼梯/滑索柱、床/吊床跳过黑夜、提灯/火盆、油漆磨坊粉刷，以及燃料/淡水管网。
- **生存经济、农耕与畜牧自动化**：30 格随身背包 + 实体储物箱（拖拽、右键对半拆分、Shift/双击快速转移）；工具耐久碎裂；蒸馏饮水、钓鱼、种植盆/树盆/海鸥/稻草人、烹饪锅与榨汁机（黄金饱食/水分槽）、养蜂精炼；网枪抓捕羊驼/山羊/咕咕鸡，配合草地盆与洒水器自动化产出。
- **电力、贸易站、装备与全怪物 AI**：电池/充电机/风力发电机、回收机、贸易站 Tier 1～3 声望兑换；头/身/腿/背/脚/饰品 6 大装备槽、塑料->废铁->钛合金工具武器链、木弓/钛弓、金属探测器+铲子挖宝与全生态海陆空敌人。
- **雷达导航、8 章主线与持久化**：雷达接收器 + 3 根 2F 天线，完整实现 **无线电塔 -> 瓦萨加坦号 -> 巴尔博亚岛 -> 大篷车镇 -> 坦加罗亚号 -> 瓦鲁纳点 -> 节制岛 -> 乌托邦**；世界自动落盘至 `data/saves/<roomCode>.json`，支持 `/api/save/:roomCode` 一键导出与导入。
- **昼夜循环与动态天气**：完整日历、黎明/白昼/黄昏/深夜点光源照明，晴空/强风/降雨（自动润湿农田）/海雾。

> 开发规范与原作兜底规则见 [`AGENTS.md`](./AGENTS.md) 与 [`DECISIONS.md`](./DECISIONS.md)。

## 操作说明（SSOT：`src/shared/keybindings.ts`）

| 按键 | 功能 |
| --- | --- |
| `WASD` / 方向键 | 移动（木筏上行走 / 岛屿探索 / 海水中游泳） |
| `Shift` | 水下下潜 / 上浮 |
| `V` | 切换 1F / 2F 视角 |
| `=` / `-`（或滚轮） | 视角拉近 / 拉远 |
| `1`–`9` / `0` | 切换快捷栏 1–10 号槽位 |
| 鼠标左键 | 蓄力甩钩捞取漂流物 / 挥舞武器 / 放置或拆除建筑 |
| 鼠标右键 | 取消建造模式 / 快速收回钩子 |
| `E` | 与附近设施交互 / 开箱 / 采摘 / 开关设施 |
| `F` | 快捷进食 |
| `Tab` | 打开 / 关闭背包与装备（支持与储物箱双栏存取） |
| `C` | 打开 / 关闭制作、建造与研究图鉴 |
| `T` | 打开 / 关闭航海笔记本（8 章主线频率与角色） |
| `B` / `R` / `X` | 扩建模式 / 旋转蓝图 / 拆除模式 |
| `Space` | 取消甩钩 / 收竿 |
| `Esc` | 关闭弹窗或退出建造模式 |
| `O` / `H` | 键位设置 / 按键帮助 |

## 技术栈与目录结构

- **前端**：TypeScript, Vite 8, Three.js 0.184（2.5D 纸片透视与自定义 GLSL 海面）
- **后端**：Node.js, `ws` 8（同源静态资源托管 + `/ws` 实时同步 + `/health` 健康检查 + `/api/save/:roomCode` 存档接口）
- **共享模拟层**：前后端复用 `src/shared/` 下的 SSOT 数据、10 大领域系统、类型与物理波浪采样函数

```text
raft2d/
├── server/
│   ├── index.ts              # 服务启动入口
│   ├── roomRegistry.ts       # 房间注册表与大厅状态管理
│   └── serverApp.ts          # HTTP 静态托管、存档接口与 20Hz WebSocket 房间服务
├── src/
│   ├── client/
│   │   ├── main.ts           # 客户端入口与输入采集
│   │   ├── network.ts        # WebSocket 通信与重连
│   │   ├── prediction.ts     # 木筏局部坐标预测、Stop-Lock 与死区阻尼纠偏
│   │   ├── interpolation.ts  # 远端实体插值缓冲
│   │   ├── oceanShader.ts    # 自定义 GLSL 海浪着色器
│   │   ├── palette.ts        # 低饱和度纸片调色板
│   │   ├── pixelArt.ts       # 程序化像素画布工具
│   │   ├── sound.ts          # 零依赖 Web Audio 合成音效
│   │   ├── telemetry.ts      # 网络与帧率遥测
│   │   ├── render/           # 2.5D 渲染池、2F 半透明剔除、导航标记与昼夜/天气叠加
│   │   ├── sprites/          # 程序化角色、道具、设施、岛屿地形与生物贴图
│   │   └── ui/               # 大厅、HUD、雷达、聊天、图鉴、双栏背包与调试面板
│   └── shared/
│       ├── constants.ts      # 网格、角色、物理与波浪采样常量
│       ├── gameConfig.ts     # 经济、工具性能、生存与鲨鱼数值配置
│       ├── keybindings.ts    # 键位单一数据源 (SSOT)
│       ├── rooms.ts          # 房间与大厅共享类型
│       ├── types.ts          # 共享协议与状态类型
│       ├── data/             # items / stations / recipes / biomes / enemies / story (SSOT)
│       ├── systems/          # 航海、世界、潜水、建造、农耕、畜牧、电力、战斗、主线、存档等模块
│       └── simulation.ts     # 权威游戏模拟内核 (RaftSimulation)
└── docs/screenshots/         # 实机演示 GIF 与截图
```

## 快速开始

### 环境要求
- Node.js >= 20
- npm

### 开发模式

```bash
npm install
npm run dev
```

默认前端开发服务运行在 `http://localhost:5173`（自动代理 `/ws` 与 `/health` 到 `127.0.0.1:3000`），后端运行在 `http://localhost:3000`。

### 生产构建与启动

```bash
npm run build
npm start
```

构建完成后，服务直接托管 `dist/`，访问 `http://localhost:3000` 即可游玩。

### 类型检查与测试

```bash
npm run typecheck   # 前后端严格 TypeScript 检查
npm test            # Node 原生测试运行器
npm run verify      # 全量校验（typecheck + test + build + 网络与冒烟验证）
```

### 多人联机

点击大厅或右上角的 **复制联机链接**，将带有 `?room=XXXX` 的 URL 发给好友即可加入同一木筏；默认端口可通过环境变量 `PORT` 覆盖（如 `PORT=8080 npm start`）。

## License

MIT


## 账号与邮箱验证

- 进入联机大厅、创建/加入房间、读写云存档与 WebSocket 连接前必须先注册账号并完成 6 位邮箱验证码校验。
- 服务端邮箱验证码通过 163 SMTP（`smtp.163.com:465` 隐式 TLS）发送，全部凭据仅从环境变量读取：`SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`SMTP_FROM`（可选 `SMTP_FROM_NAME`）。请参考 `.deploy.env.example` 配置，严禁把授权码写入源码。
- 本地开发：在项目根目录创建 `.env`（已 git 忽略）并填入上述 `SMTP_*` 变量，然后重启服务（`server/index.ts` 启动时会自动加载 `.env`；`/health` 返回 `mailConfigured` 可用于确认）。也可以临时使用 `SMTP_MOCK_OUTBOX=data/smtp-outbox.jsonl` 将验证邮件写入 JSONL 文件后读取验证码（`NODE_ENV=production` 时禁用）。
- 生产部署：把同样的 `SMTP_*` 变量写入本地 `.deploy.env`，运行 `./deploy-aliyun.sh` 时会自动在服务器 `REMOTE_DIR/.env` 生成 `chmod 600` 的环境文件并重启服务。
- 账号、验证码、会话、玩家档案、房间、房间成员与对局记录持久化在 SQLite（默认 `data/saves/raft2d.sqlite`，可用 `DATABASE_PATH` 覆盖）；表结构与迁移见 `server/db/schema.sql`。
- 客户端全部图标与账号界面视觉由 `src/client/ui/proceduralIcons.ts` 与 `src/client/proceduralAssets.ts` 程序化生成，零外部图片与零表情符号。
