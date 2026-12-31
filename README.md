> **P0 项目红线（详见 [`AGENTS.md`](./AGENTS.md) 与 [`DECISIONS.md`](./DECISIONS.md)）**
> - **项目定位**：2–4 人联机的 2D/2.5D《Raft》1:1 复刻（《饥荒》式 2.5D 像素美术，100% 代码生成资产，零外部图片）。
> - **原作兜底原则（零反问）**：未写明细节一律对照《Raft》原作推演并最小化适配到 2D 联机，假设记录于 `DECISIONS.md`。
> - **零烂摊子 / 手感 / 岛屿闭环 / 美术一致红线**：严禁占位提示、空回调、联机松键抽搐回弹、断链岛屿交互或风格割裂的程序化资产。

# 纸片漂流 · Raft2D (完整版 2.5D 联机生存游戏)

零外部图片与音频素材、纯代码程序化像素画（Don't Starve 手绘纸片风）与 Web Audio API 合成的 **2.5D 联机合作海上漂流生存游戏**，基于 Node.js + `ws` 20Hz 权威模拟与 Three.js GLSL 海面 Shader。

## 核心架构
- **前后端共享 20Hz 权威模拟** (`src/shared/`):
  - `src/shared/data/{items,stations,recipes,biomes,enemies,story}.ts` — 单一数据源 (SSOT)
  - `src/shared/systems/{navigation,world,diving,building,farming,livestock,power,combat,story,save}.ts` — 10 大领域系统模块化拆分
  - `src/shared/simulation.ts` — 统一仿真编排器
- **渲染与美术层** (`src/client/`):
  - `src/client/sprites/{core,items,stations,world,islandTerrain,creatures,characters,index}.ts` — 程序化 `PixelBuffer` 像素角色、设施、多层 2.5D 岛屿地形与地标、动物与怪物
  - `src/client/render/{core,worldExtension,atmosphere,index}.ts` — 2.5D 渲染池、2F 半透明剔除、视觉地平线导航标记、昼夜/水下/天气叠加层
  - `src/client/prediction.ts` & `src/client/interpolation.ts` — 木筏局部坐标预测、松键零抽搐锁（Stop-Lock）、死区阻尼纠偏与实体插值缓冲
  - `src/client/oceanShader.ts` — GLSL 海面波浪、动态风向/航速/天气/水下散射与昼夜着色器
  - `src/client/sound.ts` — 零依赖 Web Audio 程序化音效引擎
  - `src/client/ui/{core,panels,radarScope,chat,debugPanel,index}.ts` — 基于脏哈希的增量 DOM 更新 UI（大厅 5 难度/存档导入/主线角色、倒地复活栏、遥测条、笔记本、雷达、贸易站、烹饪锅、引擎控台、全 58 设施建造图鉴）
- **持久化服务端** (`server/index.ts`):
  - 自动落盘至 `data/saves/<roomCode>.json`（每 30s 及退出优雅刷新）
  - HTTP `/api/save/:roomCode` 一键导出世界存档 JSON

## 10 大核心系统
1. **航海动力**：真实世界坐标 `(raftX, raftZ, raftHeading)`、风向标、船桨、360° 船帆、石锚/固定锚/高级锚、舵轮整船 90° 转向、引擎与 **100 格地基承重机制**。
2. **程序化海洋与 2.5D 潜水**：热带小/大岛、常青松林岛、极地浮冰岛、会下沉的废弃木筏；水下氧气条 (O₂)、脚蹼与氧气瓶、海底资源与巨蛤珍珠、60s 鲨鱼饵。
3. **36×36 建筑进阶与管网**：三角地基、**防鲨加固地基**、2F 二层楼板与半透明剔除、墙/窗/门/立柱/楼梯/滑索柱、床/吊床跳过黑夜、提灯/火盆、油漆磨坊粉刷、燃料管网与淡水管网。
4. **饮水循环、钓鱼、农耕与养蜂**：空杯/水瓶/水壶装海水→蒸馏→饮用/浇灌；木/金属鱼竿+特制饵；种植盆/树盆/降雨/海鸥/稻草人/鸟巢；烹饪锅与榨汁机（**黄金额外饱食度/水分槽**）；蜂箱→蜂蜜罐→生物燃料精炼。
5. **畜牧自动化**：羊驼/山羊/咕咕鸡（含稀有花色），网枪+网弹抓捕，草地盆与洒水器自动灌溉，剪羊毛/挤羊奶/拾蛋/名牌。
6. **电力、回收与贸易站**：简易/高级电池、燃料充电机、2F 风力发电机、回收机压制垃圾方块、贸易站 Tier 1～3 声望兑换钛矿/特制饵/代币/烟花。
7. **雷达导航与 8 章主线**：雷达接收器 + 3 根 2F 间距≥4格天线；完整实现 **无线电塔 → 瓦萨加坦号 → 巴尔博亚岛（逆风）→ 大篷车镇 → 坦加罗亚号 → 瓦鲁纳点（犀牛鲨 Boss）→ 节制岛 → 乌托邦（奥洛夫 & 阿尔法鬣狗 Boss）**，通关解锁钛合金终极装备与无尽模式。
8. **完整装备护甲与全怪物 AI**：头/身/腿/背/脚/饰品 6 大装备槽、塑料→废铁→钛合金全工具武器链、木弓/钛弓+箭矢、金属探测器+铲子挖宝、疗伤药膏与全生态海陆空敌人。
9. **昼夜循环与动态天气**：完整日历（第 X 天）、黎明/白昼/黄昏/深夜点光源照明、晴空/强风/降雨（自动润湿农田）/海雾。
10. **5 档官方难度与存档持久化**：创意 / 和平 / 简单 / 普通 / 困难（困难概率双鲨鱼 & 仅队友床救），支持 `.json` 一键导出与导入。

## 默认快捷键（SSOT：`src/shared/keybindings.ts`）
| 按键 | 功能 |
|---|---|
| `WASD` / 方向键 | 移动 |
| `Shift` | 水下下潜 / 上浮 |
| `V` | 切换 1F / 2F 视角 |
| `E` | 交互 / 开箱 / 采摘 / 开关设施 |
| `F` | 快捷进食 |
| `Tab` | 背包与装备 |
| `C` | 制作 / 研究手册 |
| `T` | 航海笔记本（8 章主线频率与角色） |
| `B` / `X` | 扩建 / 拆除模式 |
| `Space` | 取消甩钩 / 收竿 |
| `O` / `H` | 键位设置 / 按键帮助 |

## 开发与验证命令
```bash
npm run typecheck   # 前后端严格 TypeScript 检查
npm test            # Node 原生测试运行器（13 项核心闭环测试）
npm run build       # 构建 Vite 客户端 + 编译服务端
npm start           # 启动生产服务 http://localhost:3000
```
