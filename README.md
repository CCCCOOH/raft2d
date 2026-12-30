# 纸片漂流 · Raft2D

纯代码程序化的 2.5D 像素风海上漂流联机生存游戏（Three.js + TypeScript + WebSocket）。零外部图片与音频素材，低饱和度手绘纸片美学，支持最多 4 人同房间实时合作求生。

![纸片漂流实机演示](docs/screenshots/demo.gif)

## 核心特性

- **纯代码程序化美术与音效**：基于 `PixelBuffer` 运行时绘制角色、漂流物、木筏、鲨鱼与 UI 像素图标；自定义 GLSL 海浪着色器与纸张颗粒叠加层；内置零依赖 Web Audio 合成音效。
- **实时联机合作（最多 4 人）**：Node.js + `ws` 服务端以 20Hz 固定步长运行权威模拟（`RaftSimulation`），通过 `?room=房间号` 链接即可随时加入开黑，支持队友倒地救援。
- **硬核实体背包与经济循环**：30 格随身物品栏（10 格快捷栏 + 20 格背包）+ 12 格共享实体储物箱，支持拖拽/点击移动、右键对半拆分、Shift/双击快速转移；制作/建造仅统计随身携带材料，不足项标红提示。
- **工具耐久与碎裂机制**：塑料钩子 / 废铁钩子 / 木矛 / 金属长矛均为独立不可堆叠实体，耐久归零直接碎裂并触发音效反馈。
- **科技研究与设施建造**：扩建/修复木筏地基、搭建烤架、净水器、储物箱、研究台、收集网、熔炉及高级设施；支持拆除并按原价 50% 向下取整返还材料（空箱/空网且非最后 1 格方可拆除）。
- **鲨鱼巡游与战斗**：鲨鱼会周期性环绕木筏、蓄力扑咬地板或落水玩家，可用长矛击退并打断，击杀后等待周期重新刷新。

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

## 操作说明

| 按键 | 功能 |
| --- | --- |
| `WASD` / 方向键 | 移动（木筏上行走 / 海水中游泳） |
| `1`–`9` / `0` | 切换快捷栏 1–10 号槽位 |
| 鼠标左键 | 蓄力甩钩捞取漂流物 / 挥舞长矛 / 放置或拆除建筑 |
| 鼠标右键 | 取消建造模式 / 快速收回钩子 |
| `E` | 与附近设施交互（烤架、净水器、储物箱、熔炉、收集网、研究台） |
| `F` | 快捷食用随身食物 |
| `Tab` | 打开 / 关闭随身背包（支持与储物箱双栏存取） |
| `C` / `B` | 打开 / 关闭制作、建造与研究图鉴 |
| `Space` | 取消当前抛出的钩子 |
| `Esc` | 关闭弹窗或退出建造模式 |

## 技术栈与目录结构

- **前端**：TypeScript, Vite 8, Three.js 0.184（2.5D 纸片透视与自定义 GLSL 海面）
- **后端**：Node.js, `ws` 8（同源静态资源托管 + `/ws` 实时同步 + `/health` 健康检查）
- **共享模拟层**：前后端复用 `src/shared/` 下的类型、配方、经济配置与物理波浪采样函数

```text
raft2d/
├── server/
│   └── index.ts              # HTTP 静态托管与 20Hz WebSocket 房间服务
├── src/
│   ├── client/
│   │   ├── main.ts           # 客户端入口与输入采集
│   │   ├── network.ts        # WebSocket 通信与重连
│   │   ├── oceanShader.ts    # 自定义 GLSL 海浪着色器
│   │   ├── palette.ts        # 低饱和度纸片调色板
│   │   ├── pixelArt.ts       # 程序化像素画布工具
│   │   ├── renderer.ts       # Three.js 2.5D 渲染器
│   │   ├── sound.ts          # 零依赖 Web Audio 合成音效
│   │   ├── sprites.ts        # 角色/道具/设施/鲨鱼程序化贴图
│   │   ├── styles.css        # 纸片风格 UI 样式
│   │   └── ui.ts             # 大厅、HUD、图鉴、双栏背包与建造交互
│   └── shared/
│       ├── constants.ts      # 网格、角色、物理与波浪采样常量
│       ├── gameConfig.ts     # 经济、工具性能、生存与鲨鱼数值配置
│       ├── recipes.ts        # 物品注册表、建造/研究/熔炼配方与校验逻辑
│       ├── simulation.ts     # 权威游戏模拟内核 (RaftSimulation)
│       └── types.ts          # 共享协议与状态类型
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

### 类型检查

```bash
npm run typecheck
```

### 多人联机

点击大厅或右上角的 **复制联机链接**，将带有 `?room=XXXX` 的 URL 发给好友即可加入同一木筏；默认端口可通过环境变量 `PORT` 覆盖（如 `PORT=8080 npm start`）。

## License

MIT
