# 架构与原作复刻默认决策日志 (`DECISIONS.md`)

> 依据 [`AGENTS.md`](./AGENTS.md) 的**原作兜底原则**：所有未由用户逐一指定的交互、手感、岛屿闭环、美术与 2D 降级规则，均对照《Raft》原作推演并最小化适配到 2–4 人 2.5D 联机版本，记录于此。

---

## 1. 移动与联机手感决策（P0）

1. **木筏局部坐标系统一**：
   - 在木筏上、水中及近海，玩家坐标 `(x, z)` 始终以**木筏局部坐标**进行物理步进与状态同步，彻底消除“海流/船速漂移叠加在角色坐标上导致拉扯回弹”的根因。
   - 当玩家踏上岛屿干陆地（`onIsland !== null`）且未下锚时，服务端与客户端预测器**双端同步**在每步将角色世界坐标锚定在岛屿上（按 `-raftDelta` 反向解耦），防止未抛锚木筏把岸上玩家拖回海里或造成每 100ms 跳动。
2. **三段管线与松键零抽搐锁（Stop-Lock）**：
   - **输入去重与防乱序**：服务端维护严格递增的 `lastReceivedSeq`，丢弃所有 `seq <= lastReceivedSeq` 的过期/乱序输入包；`lastProcessedInput` 仅在 `step(DT_FIXED)` 真实积分完成后回传（修正原先收包即提前确认导致预测重放错配的根因）。
   - **边沿触发零时长通知**：客户端仅在 20Hz 固定步进中将 `dt = DT_FIXED` 压入 `pending` 队列；`keydown` / `keyup` 立即发送 `dt = 0` 的状态切换包，避免重复叠加移动时间，且松键后额外补发 1 帧冗余停步包防丢包。
   - **松键即锁 + 死区阻尼**：松开所有移动键时，本地立即清零 `(vx, vz)` 并进入 `stopLocked`（最长 420ms 宽限期等待停步 `ackSeq`），期间不被滞后在途快照拉回；确认停步后采用 `STOP_RECONCILE_DEADZONE = 0.22m`（移动中 `0.14m`）死区过滤微小抖动，超出死区仅做无超调指数阻尼平滑收口。
3. **四态水域/地形状态机与防抖互斥**：
   - 明确划分 `deck`（甲板）、`island`（岛屿干陆）、`shallow`（水面游泳）、`deep`（水下潜泳）四态，互斥规则为甲板/干陆禁止下潜、水下排斥岛屿实心岩核防止岸边来回闪切。
   - 移除原先 `resolvePlayerMovementShared` 中 `diveHeld` 强行覆写 `diving = true` 的冲突逻辑，使 `Shift` 成为严格带 **180ms 防抖互斥锁** 的下潜/上浮切换键。
   - 删除误导性的阻塞报错“请先跳入海中再下潜”（2D 版无跳跃键），改为非阻塞无震屏指引文案“走到木筏或岸边入水后再按 Shift 下潜”，并在靠近岛礁入水后提供上下文操作提示。

---

## 2. 岛屿闭环与程序化美术决策

1. **首座可见资源岛与视觉地平线指引**：
   - 新世界在航向正前方约 `52m` 处确定性生成一座热带小岛，还原原作开局不久即可目视遇岛的节奏。
   - 在 2.5D 俯视角受限于屏幕视窗（约 28m 宽）的前提下，为 `12m–85m` 视觉地平线内但暂处屏幕外的岛屿提供屏幕边缘方向指示标；当玩家游泳/登岛离船超过 `20m` 时显示“返回木筏”方向标。
   - **严格遵守原作雷达门控**：未建好通电接收器 + 2F 3 根间距 ≥4 格天线前，服务端 `radarBlips` 始终为空，绝不泄露 320m 雷达信息。
2. **登岛采集、贸易站与左键工具交互**：
   - 贸易站摊位按 `getTradingPostOffset(island)` 确定性偏置至岛屿一侧并绘制专属像素摊位地标，与岛上采集点/主线控制台按距离公平竞争，彻底修复原先中心 5.5m 内贸易站劫持主线控制台与资源点交互的严重缺陷。
   - 对齐《Raft》原作手感：手持斧头、铲子、砍刀、捕虫网左键可直接交互岛上对应节点；手持空杯/水瓶/水壶在海边左键可直接装海水；采集资源前校验背包空位，满包拒绝采集而非静默吞物。
3. **岛屿刷新、生态敌人与内存卸载**：
   - 程序化大型岛/常青岛/极地岛在玩家靠近时自动刷新群系原生敌人（疣猪、尖啸鸟、棕熊、北极熊）。
   - 完全沉没的废弃木筏（`sinkProgress >= 1.0`）以及远去超过 `ISLAND_CULL_RADIUS`（360m）且无玩家停留的已访问程序化岛屿会被自动卸载并释放区块键（主线 8 岛永久保留），实现无限航行中的岛屿刷新与内存收口。
4. **100% 纯代码 2.5D 程序化岛屿美术**：
   - 新增 `src/client/sprites/islandTerrain.ts`，基于 `PixelBuffer` + `PALETTE` 实现多层 2.5D 岛屿：海底礁盘层 -> 2 帧动态水线浪花圈（对齐鲨鱼尾流与海面泡沫色板）-> 岸边投影与 `#151210` 暗色像素描边 -> 湿沙/干滩/草地/岩石过渡与斜线交叉排线 -> 大岛 2.5D 抬升丘陵台地 -> 可辨识 2.5D 像素地标（8 大主线建筑、贸易站摊位、石冢、图腾、冰塔、废弃木筏断桅）。

---

## 3. 其余原作复刻收口与显式 2D 降级说明

### 已补齐收口项
- **客户端 `E` 键交互接通**：修复 `main.ts` 按下 `E` 仅发 `interactHeld` 而未派发 `network.sendAction('interact')` 的致命漏接，彻底打通开箱、烤肉、净水、舵轮、抛锚、登岛采集与贸易站。
- **联机储物箱增量同步**：`buildDelta()` 瓷砖脏哈希由“总数量求和”升级为按槽位全量哈希（`slotIndex:itemId:qty:durability:charge`），修复联机同箱换位/拆分/等量互换不广播的竞态问题。
- **拆除安全一致性**：服务端 `tryDemolish()` 与客户端 `computeHover()` 均严格拦截非空储物箱（小/中/大柜）与非空收集网（普通/高级），并统一校验 1F 主甲板最小保留数，防止误拆吞物品。
- **倒地“放弃救援复活”真实入口**：补齐倒地操作栏，按 5 档官方难度诚实展示并执行 `giveUpRevive`（困难模式诚实提示等待队友搬床救援，绝不留假按钮）。
- **模态互斥与快捷键一致**：所有面板（背包/手册/笔记本/建造图鉴/聊天/贸易/烹饪/引擎/雷达）严格互斥，并在按键帮助与手册中提供完整 58 种设施图鉴入口与主线解锁角色选择。

### 明确 2D/MVP 安全降级边界（无死锁、无误导）
1. **无垂直跳跃与 Z 轴爬崖**：2.5D 俯视海面视角下，角色通过 `WASD` 直接步入浅水/登岸，楼层切换通过靠近楼梯按 `E` 或 `V` 完成；不再保留“跳入海中”等误导文案。
2. **舵轮 90° 离散整船转向**：因木筏地基采用正交网格碰撞与建筑对齐，舵轮转向采用整船 90° 同步旋转（含漂流物、鲨鱼、敌人与投射物同步坐标变换），无穿模无错位。
3. **单层水下深度**：潜水采用清晰的 `shallow <-> deep` 二态切换（配合蓝色水下散射滤镜、氧气条、礁石显露与岛屿岩核排斥），不引入易在 2.5D 俯视角迷失的连续垂直潜水深度轴。
4. **建造/制作材料口径**：严格读取随身【背包 + 快捷栏】并直接在面板顶部明确声明，不自动跨箱扣料，避免多人共享箱并发扣料歧义。

---

## 4. 联机预测重放、岛屿坐标系、鸟类避障与自检闭环决策

1. **输入队列与逐包 `dt` 权威确认重放**：
   - 客户端采样移动输入携带递增 `seq` 与精确 `dt`（方向切换或松键瞬间先 flush 残余段 `dt`），并先执行 `stepAndReconcile` 再排空 20Hz 上行包，使可变帧率下 `pending + unsentMoveDt` 零相位漂移。
   - 服务端维护按序输入队列（单包 `dt <= 0.08s`、单 Tick 预算 `<= 0.16s` 防加速作弊，抖动批处理或单包丢包/乱序超越时在同向前提下最多补偿 1 帧），并在快照中回传 `lastAckSeq`（与 `lastProcessedInput` 同源）。
   - 收敛策略按默认视野 `PX_PER_METER = 48` 像素标定：`< 2px` 忽略，`2px ~ 48px` 平滑阻尼追平，`> 48px` 才硬拉回（服务端整船转向或调试传送自动识别，不记为异常硬回拉）。
2. **登岛世界坐标系与统一障碍碰撞 SSOT**：
   - `getIslandSolidObstacles()` 统一维护岛屿地标/无线电塔底座、贸易站摊位、树木、藤蔓屏障与石柱碰撞半径；服务端与客户端预测共用 `resolvePlayerMovementShared` / `resolvePlayerMovementWorldShared`。
   - 玩家踏上岛屿干陆后切换至 `coordSpace = 'island'`，严格在静止世界坐标 `(worldX, worldZ)` 中步进与重放，完全不叠加未抛锚木筏漂移速度，仅在渲染时使用与岛屿网格一致的 `smoothRaftX/Z` 投影。
3. **海鸥与投石巨鸟避障巡航与 1.5s 卡死脱困**：
   - `src/shared/systems/birds.ts` 统一驱动鸟类巡航、安全降落与脱困：飞行/巡航态不受地面矮障碍阻挡；岛上栖息选点强制通过 `hasIslandObstacleClearance(..., minClearance = 1.15m)` 避开所有障碍（袭击木筏作物 `phase === 'attack'` 与岛上栖息严格区分，不误触发惊飞）。
   - 移动/飞行状态下若连续 `1.5s` 世界坐标位移 `< 4px`，立即丢弃目标点，切入 `flyAway` 并沿岛屿外侧开阔海面方向脱困；同时修复玩家游上离岸岛屿时不触发岛屿生物/海鸥生成的距离判定缺陷。
4. **瞬态提示 1.5s 墙钟生命周期**：
   - 头顶瞬态浮动提示与 HUD Toast 统一采用 `1500ms` 墙钟自动清除（防止低帧率下 clamped `dt` 导致滞留超期），新提示立即覆盖旧瞬态提示，切换地形或离开水域瞬间立即清空。
5. **可重复一键自检闭环 (`npm run verify`)**：
   - 集成可开关 `NetTelemetryRecorder`、`StateInvariantChecker`、Headless 80~150ms 延迟回归脚本（`npm run verify:net`）及 Playwright 真实浏览器冒烟脚本（`npm run verify:smoke`），每次改动均可自动量化回拉次数/幅度、AI 卡死告警与提示残留。

---

## 5. 鲨鱼禁游区、规划蓝图与手册分类决策

1. **统一水域 / 木筏 / 岛屿禁游区 SSOT (`src/shared/systems/shark.ts`)**：
   - 将所有 1F 底盘格（外轮廓安全边距 `SHARK_RAFT_MARGIN = 0.72m`）与活动岛屿（`SHARK_ISLAND_MARGIN = 1.25m`）合并为硬性 No-Swim Zone；服务端巡航、追击、诱饵、撤离与大厅绕行全部通过 `steerSharkToward` 多角度扇形避障 + 切线滑移解算，并通过 `projectSharkOutOfNoSwimZones`（含窄水道螺旋逃逸兜底）保证极端夹角下绝不穿模。
   - 咬击木筏严格停在目标边缘格**外侧 Attack Anchor**（`TILE_SIZE/2 + 0.80m`），咬击/打断后沿背离木筏方向 `(retreatDirX, retreatDirZ)` 撤离。
   - 客户端 `GameRenderer` 与 `WorldRenderExtension` 对插值后的主鲨/额外鲨执行同样的禁游区约束，并过滤甲板/岛内尾迹波纹，防止 ~100ms 延迟下视觉弦切穿模。
   - `StateInvariantChecker.checkSharks()` 持续断言穿木筏/穿岛屿告警次数必须为 `0`。
2. **蓝图 / 规划建造系统 (`src/shared/systems/blueprints.ts`)**：
   - 数据结构采用权威 `GhostBlueprint`（`blueprintId`、`itemId`、`gridX`、`gridY`、`floor`、`rotation`、`required`、`contributed`、`status`、`createdBy`、`createdAt`），支持随存档导出/导入及舵轮 90° 整船旋转。
   - 玩家在建造模式点击**合法且已解锁**格位时：材料充足直接建成；材料不足自动放置半透明青色像素风蓝图占位（支持 `R` 旋转），不提前扣料；靠近按 `E` 一次性投入背包拥有的全部匹配需求材料（亦支持 `'one'` 逐份投入），齐备后原子转正实体建筑并播放完工粒子/音效。
   - 拆除模式（`X`）或 `cancelBlueprint` 取消未完工蓝图时，先原子移除状态防并发双退，再 **100% 全额返还已投入材料**（背包溢出自动转为可拾取漂浮物掉落，防吞物与防刷）。
   - 被鲨鱼咬碎或拆除的地基会自动退回其上未完工的设施/加固蓝图材料。
3. **手册二级分类、筛选与紧凑双列布局**：
   - 在 `src/shared/data/recipes.ts` 与 `src/shared/data/stations.ts` 中维护 SSOT 二级分类与搜索关键词：
     - **制作合成**：`全部` / `基础零件` / `工具武器` / `生存消耗` / `航海装备`
     - **建造设施**：`全部` / `收集自动化` / `生存加工` / `储物结构` / `功能导航`（囊括基础地基/加固/二层与全部 58 种设施）
     - **研究蓝图**：`全部` / `可研究` / `已解锁`
   - 工具栏支持各 Tab 独立会话记忆（二级分类、搜索词、仅看可做）、可做置顶排序、搜索防失焦与一键清空；`建造设施` 缺料按钮联动「放蓝图」，`制作合成` 缺料保持严格禁用；材料统计口径弱化为标题栏小字与悬停 Tooltip。


---

## 6. 联机大厅 / 房间浏览器与创建房间决策

1. **服务端权威房间注册表 (`server/roomRegistry.ts` + `src/shared/rooms.ts`)**：
   - 公开房间元数据严格按白名单字段投影：`roomId`、`title`、`description`、`hasPassword`、`maxPlayers`（2~4，默认 4）、`currentPlayers`、`day`、`difficulty`、`status`（`waiting` / `sailing` / `gameover` / `victory`）、`hostName`、`updatedAt`。
   - 密码安全策略：建房设置密码时服务端立即通过 Node `crypto.scryptSync` + 16 字节随机盐计算哈希并仅在内存私有字段保存 `passwordHash`，校验使用 `crypto.timingSafeEqual`；列表接口、单房查询、WS 欢迎包与存档导出均**严禁出现明文密码或哈希**。
   - 防幽灵房清理：玩家断线或主动 `leaveRoom` 时立即扣减 `currentPlayers` 并在必要时迁移 `hostId`/`hostName`；房间人数归零（含仅建房未进人的情形）记录 `emptySince`，超过 `ROOM_IDLE_TIMEOUT_MS`（默认 60s）在 Tick 轮询及大厅查询前自动归档存档并回收删除。
2. **入口路由与 `?room=XXXX` 兼容**：
   - 首次进入且 URL 未携带 `?room=` 时，直接展示暖米色描边纸片风「联机大厅 / 房间浏览器」，且**不预创建空房间**。
   - 保留 `?room=XXXX` 直链进房：进入前先查询 `GET /api/rooms/:roomId`；若房间加密则弹出密码验证框校验后再进入，若房间已满则停留在可控的大厅提示态而不陷入重连死循环；若目标房间号尚未存在则兼容原有直链开房准备界面（保留 `#lobby-start-btn` 与开局流程）。
   - 游戏内右上角状态栏保留原有房间号、人数（动态展示 `当前/上限`）、复制链接、导出/导入存档按钮，补充展示当前房间标题（含加密锁图标与悬停完整描述/加密状态 Tooltip）及「大厅」切换入口；支持在游戏内查看大厅、无损返回当前木筏、切换至其他房间或主动离开房间。
3. **防死循环重连保障**：
   - 客户端 `GameNetwork` 收到服务端结构化拒绝错误码（`ROOM_NOT_FOUND` / `ROOM_FULL` / `PASSWORD_REQUIRED` / `INVALID_PASSWORD`）时立即清空 `lastJoinPayload`，停止无意义的自动重连重试；密码错误时允许在弹窗内直接重试，切房失败时保留原房间连接不受破坏。

---

## 7. 服务端自动云存档、世界槽位与前端全局导航状态机决策

1. **服务端权威云存档分离目录与原子滚动备份 (`server/cloudSaveStore.ts`)**：
   - 存档目录统一收敛于 `data/saves/`：
     - `worlds/<worldId>/meta.json`（+ `.bak1`）：世界槽位元信息（名称、所有者令牌、天数、难度、木筏格数、创建/上次游玩时间）。
     - `worlds/<worldId>/world.json`（+ `.bak1` / `.bak2`）：完整世界状态（木筏结构、箱子物品、未完工蓝图、岛屿进度与已采集节点、天数/天气/时间、研究与主线进度、牲畜与航行数据）。
     - `worlds/<worldId>/players/<playerToken>.json`（+ `.bak1`）：按玩家稳定身份令牌隔离的随身背包、装备、快捷栏、血量/饥饿/口渴/氧气与安全坐标。
     - `identities/<playerToken>.json`：免注册轻身份档案。
   - **写入与容灾**：采用「唯一临时文件写入 -> 复制旋转 `.bak1`/`.bak2`（主文件零空窗期）-> POSIX 原子 `rename`」与按 `worldId` 串行写队列；读取损坏时自动降级回滚至 `.bak1` / `.bak2`。
   - **防双开分裂**：同一 `worldId` 在同一时刻仅允许绑定一个活跃房间，避免两房间并发覆盖同一世界存档。
2. **玩家身份 (`playerToken`) 与安全坐标恢复**：
   - 首次访问由 `POST /api/identity` 签发随机 `pt_...` 令牌并持久化至 `localStorage`，后续 REST 请求通过 `X-Player-Token`、WS `join` 通过 `playerToken` 携带。
   - 同令牌重复连接同一房间（如快速刷新页面）时，服务端立即落盘旧连接状态并平滑顶替，杜绝双身幽灵角色；恢复坐标时优先校验原木筏格/楼层或 80m 内岛屿有效性，失效时自动回退至最近安全 1F 甲板格。
3. **自动保存策略与极简 HUD 状态**：
   - 彻底移除局内 `导出存档` / `导入存档` 按钮与大厅本地 JSON 文件导入，替换为右上角非侵入式云同步指示（` 已保存 HH:MM` / ` 同步中…`）。
   - 触发机制：每 60 秒周期保存 + 2.5 秒防抖关键节点保存（建造/拆除/蓝图完工/研究解锁/箱子存取/切天/主线推进）+ 立即落盘（手动点击「立即保存」、「保存并退出」、玩家断线、最后一人离房、服务优雅退出）。
4. **全局顶层视图状态机 (`title` / `lobby` / `playing` / `reconnecting` / `error`) 与统一设置面板**：
   - 无 `?room=` 首次访问默认进入 `title`（复用 2.5D 实时程序化海面与漂浮木筏动态背景），提供「继续最近世界 / 快速开房」、「联机大厅」、「云存档管理」、「游戏设置」入口；带 `?room=XXXX` 直链保持原直连与密码鉴权兼容。
   - `playing` 态 `Esc` 按严格层级逐层收起：录键 -> 设置 -> 暂停菜单 -> 聊天 -> 扩展面板（图鉴/笔记/雷达/交易/烹饪/引擎）-> 核心弹窗（背包/箱子/手册）-> 帮助 -> 建造模式 -> 唤出「房间菜单」。
   - 退出房间 / 返回主菜单强制经由二次确认触发 `saveAndLeave` 等待服务端原子落盘完成，清理本地状态与浏览器 `?room=XXXX` 参数后再切换视图；重连上限为 5 次并随时提供取消/返回大厅/返回主菜单出口，杜绝死循环重连。
   - 统一设置面板收拢「操作与键位」「音画与界面（主音量/静音/低配像素清晰度/UI 缩放）」「网络与诊断（FPS/Ping 显示/遥测/调试面板）」，全视图通用且实时持久化到 `localStorage`。


## 2026-12-31 强制账号注册、邮箱验证与账号绑定同步

- **强制账号门槛**：联机大厅、房间列表与创建、云存档读写、账号档案以及 WebSocket `/ws` 握手全部要求携带已完成邮箱验证的会话令牌（`Authorization: Bearer st_...` 或 WS `?token=st_...`）；未登录返回 `AUTH_REQUIRED`，未验证返回 `EMAIL_NOT_VERIFIED`，会话失效返回 `SESSION_INVALID`。客户端在启动时先展示账号门槛（登录 / 注册 / 验证码），验证通过前不渲染大厅入口。
- **关系型持久化**：新增 SQLite（`node:sqlite` 内置模块，零外部依赖）数据库，迁移 SQL 见 `server/db/schema.sql` 与 `server/db/migrations.ts`，包含 `users`、`email_verifications`、`sessions`、`player_profiles`、`rooms`、`room_members`、`match_records`、`match_participants`、`rate_limits`。默认数据库位于 `data/saves/raft2d.sqlite`（可用 `DATABASE_PATH` 覆盖）。
- **邮箱验证码**：6 位数字验证码仅以 HMAC-SHA256（密钥取 `AUTH_CODE_PEPPER` 或自动生成并存入 `server_meta`）哈希后保存，默认 10 分钟 TTL、单码最多 5 次尝试、同邮箱 60 秒重发冷却与发送频率限制；验证成功即标记 `email_verified=1` 并签发高熵会话令牌（数据库仅存 SHA-256 哈希）。SMTP 凭据全部来自 `SMTP_HOST`、`SMTP_PORT`、`SMTP_USER`、`SMTP_PASS`、`SMTP_FROM` 环境变量，163 邮箱使用 `smtp.163.com:465` 隐式 TLS，源码不包含任何授权码字面量。
- **账号绑定房间与座位恢复**：房间房主持有 `host_user_id`，房主离线后房间所有权不转移，仅释放在线座位，同一账号重连自动恢复房主身份；`room_members` 按 `(room_code, user_id)` 持久化座位号、昵称、角色与在线状态，玩家存档与云世界归属统一使用由 `user_id` 派生的稳定存档键（`acct_<12位数字>`），重连时恢复座位与玩家状态。
- **事务与乐观锁**：档案更新使用 `player_profiles.version` 乐观锁（`UPDATE ... WHERE user_id=? AND version=?`），版本冲突返回 `PROFILE_VERSION_CONFLICT`；对局结算（`match_records` + `match_participants` + 多个玩家档案的 XP/等级/胜场/最佳天数/总游玩时长）在单个 `BEGIN IMMEDIATE` 事务内完成，乐观锁冲突自动重试整事务，成功后向该账号所有在线会话推送 `profileSync` 事件。
- **客户端缓存与账号切换**：会话与档案缓存由 `AccountClient` 管理，缓存键带 `raft2d_cache_` 前缀并按 `user_id` 隔离；切换账号时清空全部缓存与旧版令牌键、断开并离开当前房间，再从服务端 `GET /api/profile` 快照重新水合档案与对局历史。
- **程序化资产与零表情符号**：新增 `src/client/ui/proceduralIcons.ts`（`createProceduralIcon` 以内联 SVG DOM 节点绘制全部界面图标）与 `src/client/proceduralAssets.ts`（离屏 Canvas 2D 木板纹理、海面背景、账号徽章与像素头像），不再使用任何表情符号或外部图片/图标字体。全局规则测试 `tests/client-procedural-global.test.ts` 静态扫描源码、文档与测试，强制零表情符号、零外部图片/图标/字体引用、零硬编码 SMTP 凭据。


## 2026-12-31 顶部 / 底部 HUD 重构、程序化 Favicon 与 /op 调试权限边界

- **程序化 Favicon**：`index.html` 保留内联 `data:image/svg+xml` 像素木筏锚点兜底；`src/client/favicon.ts` 在客户端入口启动时动态生成同一份 SVG data URI 并更新 `link[rel="icon"]`，不引入任何外部图片资源。
- **顶部 HUD 重构**：高频操作统一收敛为纯代码 SVG 图标按钮（齿轮=设置、链条=复制链接、列表=菜单、问号=帮助、书本=图鉴、便签=笔记），固定 30x30 且 `flex-shrink: 0`；顶部条与右侧采用 `env(safe-area-inset-right)` 安全区边距；天气/天数/风速/层数与云同步状态合并为单行次级条 `#raft-telemetry-strip`，避免双层黑框与窄屏溢出。
- **底部 HUD 解耦**：聊天提示独立挂载于 `#raft-room-chat-hint`（`.room-chat-hint-dock`），聊天记录与输入框位于其上方独立容器，均不与左下角饥饿/口渴/血量面板重叠；快捷栏与右侧动作按钮间距扩大到 20px（窄屏 10px）；远端岛屿/无线电塔方位提示改为顶部居中紧凑指示条 `compact-beacon`，不再沿屏幕边缘浮动抢焦点。
- **/op 调试菜单与权限边界**：聊天输入框拦截并清理大小写/前后空格的 `/op`（以及 `/op on`、`/op off`）指令，切换左上角开发者调试菜单；菜单提供锁饥饿/口渴/血量、刷常用资源与工具、生成/清理鲨鱼、切换时间/天气/风向、强制云存档快照、以及纯本地网格/碰撞盒/RTT 叠加层开关。
- **服务端 OP 校验**：`ClientConn` 侧按账号解析全局 OP（`OP_EMAILS` / `OP_USER_IDS` 或注入配置）与当前房间房主 `isOp`，通过 `welcome.isOp` 下发；所有修改库存/刷怪/世界状态/云存档的 `debug` 指令与 `/warp` 聊天指令必须通过 `resolveRoomIsOp` 服务端校验，未授权账号返回 `DEBUG_FORBIDDEN` 明确拒绝提示。纯本地 UI 叠加层不访问服务端，可在未授权状态独立使用。


## 2026-12-31 服务更新公告 / HUD 重构 / 鲨鱼与船帆反馈 / 悬浮角色标签

- **构建号与协议**：服务端 `GET /api/meta` 返回 `serverBuildId`（`SERVER_BUILD_ID` 环境变量优先，否则按协议版本 + 启动时间 + PID 生成短哈希）、`protocolVersion`、`minClientBuildId`（`MIN_CLIENT_BUILD_ID`，默认 `0` 保持兼容）和 `announcements[]`；所有 HTTP 响应统一附带 `X-Server-Build` 响应头。WebSocket `join` 可携带 `clientBuildId`，低于最小构建号返回 `BUILD_MISMATCH` 并关闭 4426。
- **公告已读**：公告由 `src/shared/buildInfo.ts` 单一数据源下发，客户端按 `announcementId` 写入 `localStorage`（`raft2d.announcements.read.v1`），顶栏铃铛与标题页公告入口均显示未读角标，打开公告面板后标记为已读。
- **重部署弹窗**：客户端每 15 秒、窗口聚焦与可见性恢复时校验 `/api/meta`，同时监听任意 API 响应头构建号差异、HTTP 426 与 WS `BUILD_MISMATCH`。触发后冻结输入与自动重连，弹出阻断式「服务已更新」模态框，主按钮为刷新页面；若重部署导致 401，额外展示「重新登录」按钮（清除本地会话后重载进入登录页）。弹窗实时展示当前对局云存档状态。
- **SIGTERM 优雅停机**：`server/index.ts` 在收到 `SIGTERM`/`SIGINT` 时先调用 `flushActiveRooms()`（最长等待 2.5 秒）向活跃房间广播保存提示并尝试异步写入云存档快照，再执行同步落盘与关闭。
- **顶部 HUD 与键位速查**：`#ui-root` 层级提升到 20 以高于次级状态条（14），键位速查使用 `--top-hud-height` 偏移与 `max-height: calc(100dvh - var(--top-hud-height) - 24px)`、内部滚动和底部留白；顶栏图标按钮固定尺寸并支持横向滚动保护，窄屏隐藏次要统计，安全区统一使用 `env(safe-area-inset-*)`。
- **聊天提示避让**：引入 `--hud-vitals-height`，聊天提示与输入框独立固定定位并始终位于左侧属性条上方，不再与其叠字。
- **鲨鱼渲染遮挡与停靠防抖**：逻辑层保持既有禁泳区防穿透约束；渲染层按与木筏甲板投影边界的距离淡出/隐藏背鳍，仅在 `telegraph`/`bite` 露出头部，保留暗影与水波。停靠近岛时巡逻目标会被强制钳制到外侧开阔水域，转向响应降低，卡死 1.35 秒自动切换/反向 `RETREAT`。
- **船帆交互**：`E` 首次展开船帆、再次按下按 45 度旋转并反馈顺风/侧风/逆风与航向；`Shift+E` 收起船帆。像素精灵按 4 个朝向绘制不同受风帆面与箭头标记，3D 层展开/收起具有明显缩放与摆动差异。
- **角色头顶标签**：默认仅在指针悬浮命中角色包围盒（含容差）时显示；移出窗口、失焦或全屏弹窗打开立即隐藏；仅 `/op` 调试面板本地叠加层可开启「角色标签常驻」。


## 2026-12-31 渲染与体验专项修复（图鉴可读性 / 2F 楼板 / 墙体体积 / 地面高度 / 丢弃物品 / 光影 / 船帆乐观同步）

- **R1 图鉴与教程可读性**：图鉴与教程卡片统一米色卡面 `#e6dcc2`、2px 墨线描边与 11.5px/1.5 行高完整换行，不再使用 `nowrap + ellipsis` 裁切；获取/合成关联/教程 meta 改用语义 class（`codex-acq`/`codex-rel`/`guide-meta`），对比度均大于 4.5:1。仅调整样式与呈现，tabs、搜索、筛选与交互逻辑不变。
- **R2 高级收集网层次**：`netAdv` 按 `木排底座 -> 内腔暗部 -> 半透水体 -> 渔获/漂浮物 -> 金属网与绳网 -> 外框/铆钉/内阴影 -> 装载度` 自后向前绘制，颜色全部收敛至 `PALETTE`，与 `net` 共用 `woodPlanks`/`box` 与 1px 墨线描边口径。
- **R3 2F 楼板美术与资源回收**：在 `src/client/sprites/world.ts` 新增与 1F `raftTiles` 同 64x64 像素密度、5 条板缝节距、同色阶与磨损变体族的 `getElevatedFloorTexture(seed, variant)`，加暗金描边与 4 套磨损变体；2F 使用带贴图 BoxGeometry（顶面木板、侧面深色板厚、底面压暗），材质按变体/上色/剖切透明度缓存复用，移除逐格 `new MeshBasicMaterial` 与释放泄漏；被 2F 覆盖的 1F 格整体压暗 0.55，无覆盖恢复原亮度；切到 1F 沿用 `nearUnder` 半透剖切。
- **R4 墙体四向体积**：按 `STATION_META[*].isWall` 从 billboard 分支拆出墙体渲染，复用 `stationRotation` 对齐四格边（0/π/2/π/3π/2）：竖直贴图片 + 0.12 厚度侧棱 + 墙端立柱，正面亮度 1.0、背面/侧面 0.72；木墙/带窗木墙/木门提供 0/1/2/3 四向像素贴图族（正/右侧/背/左侧），木门绕铰链 90° 开合，窗墙保留透光玻璃高光。老存档缺省 `stationRotation=0` 按默认朝向渲染；不改 `isWall` 语义与碰撞。
- **R5-A 地面高度 SSOT**：新增 `src/client/render/groundHeight.ts` 的 `sampleGroundInfo/sampleGroundY`，统一回答 2F 楼板（+2.36）、1F 甲板（+0.16）、岛屿顶面（0.45-sink）、大岛台地（0.80-sink）、海面波高与水下（-0.55）高度，并返回岸际 0..1 过渡系数；玩家渲染、牲畜、交互气泡与掉落物全部接入，牲畜高度用指数阻尼平滑并新增贴地椭圆阴影（renderOrder 2 低于岛屿 topCap 3，岸际按系数缩放）。不改动物 AI/产出/捕捉/搬运。
- **R5-B 丢弃物品**：
  - 键位 SSOT 新增 `dropItem`（默认 G，可改键）；`ClientActionMessage.qty` 与 `DebrisItem` 新增可选字段（`itemId/qty/durability/maxDurability/charge/expireAt/grounded/floor/worldLocked/worldX/worldZ`），完全向后兼容旧存档/旧客户端。
  - 服务端权威校验槽位、数量、0.18s 冷却，并拒绝在开箱或容器面板打开时丢弃；落水生成可钩/近身拾取的漂浮物，甲板/2F/岛屿生成贴地掉落物（岛屿落地用世界坐标锁定），两者统一 180 秒自然消失；掉落物不被收集网吞入也不参与远海回收，确保只通过“拾取/到期”结束，数量严格守恒。
  - 客户端预测管线新增本地乐观扣减（`queueLocalDrop/reconcilePendingDrops`），背包右键菜单提供“拆分一半 / 丢弃整堆 / 丢弃 1 个”，快捷栏按 `dropItem` 键丢出当前选中整堆；权威快照到达后按差值核销本地预扣，超时回退。
- **R6 低分辨率 Lightmap 光影**：新增 `src/client/render/lighting.ts`，使用约 1/4 分辨率（lowSpec 约 1/6）内部 canvas，`imageSmoothingEnabled=false` 与 `image-rendering: pixelated` 保持像素阶梯；乘算层按四段昼夜关键色（夜/晨/昼/昏）压暗，屏幕层以世界坐标投影绘制暖色径向光池。光源来自 `STATION_META[*].isLight/lightRadius`、玩家火把/头灯与烟花弹瞬态光源，容量上限常规 16 / 高配 32 / lowSpec 8，超限按与玩家距离裁剪，强度上限 1.35；火焰与灯芯用 seed+time 确定性噪声。雨天闪电为确定性脉冲。`atmosphere.ts` 移除旧整屏夜间灰罩与屏幕中心径向渐变，仅保留雨/雾与水下深度散射+像素硬边焦散条纹；白天无光源走隐藏零重绘快路径。
- **R7 船帆乐观同步与连续旋转**：客户端 `LocalPlayerPredictor` 新增船帆乐观状态（`optimisticSailInteract/optimisticFoldSail`）：按 E 时立刻按本地状态展开或 +45°，`Shift+E` 立刻收起；权威快照到达后按最短角差核销未确认步数（315° 到 0° 走 +45° 最短路径），部分确认期间保持本地目标不回弹，2.4s 超时回退。帆贴图只保留“展开/收起 × 鼓胀帧”变体，渲染层取消 `rotBin` 字符串换贴图，改用连续角度绕 billboard 平面 Z 轴旋转并对视觉角度做约 100ms 最短路径缓动；HUD/交互提示经 displaySnapshot 直接读取本地乐观值，权威始终为准。


## 2026-01-01 鲨鱼水下攻击平衡强化与性能优化决策

### 对照《Raft》原作的推演与降级边界
1. **三口水下咬击致死（6-9 秒窗口）**：原作鲨鱼在水中的撕咬是明确且高压的致死威胁，玩家不反抗不逃脱时应在数秒内被击倒。保留 `PLAYER_BITE_DAMAGE = 35`（无护甲 100HP 恰好 3 口），将水下攻击恢复冷却从 4.0-5.0s 下调至 1.8-2.4s，配合 `SWIMMER_TELEGRAPH_DURATION = 0.85s`（保持 0.55-0.95s 可反制前摇区间）、`BITE_ANIM_DURATION = 0.42s`、`RETREAT_DURATION = 0.9s`，实测贴脸不反抗玩家在 8.05s 被 3 口咬死（3 次 `playerHurt` 事件时间戳约 1.15s / 4.60s / 8.05s）。护甲仍按既有 `getPlayerArmorReduction` 公式（上限 75%）减伤，满护甲玩家仍会在持续水下滞留中被逐步咬死，不存在无风险常驻。
2. **可反制窗口完整保留**：水下前摇 0.85s 内仍可被长矛打断（`INTERRUPT_HITS_BASE = 2`，咬击阶段 1 次即可打断），打断立刻进入 `RETREAT_DURATION` 撤退并承担完整冷却；咬中保留 `PLAYER_BITE_KNOCKBACK = 2.2m` 击退、`PLAYER_BITE_INVULN_DURATION = 0.85s` 受击硬直与 `playerHurt` 提示；复活保护 `invulnTimer` 仍会阻止鲨鱼锁定刚重生玩家。木筏啃咬节奏（22-36s 冷却、1.65s 前摇、34 伤害、锚泊/靠岛 0.6 冷却速率）保持不变。
3. **命中宽容与空咬惩罚**：原先仅在 `bite` 起始帧判一次木筏局部坐标距离 <=3.8，擦身即整轮空咬并吃满 4-5s 冷却。现改为 `PLAYER_BITE_RANGE = 4.2m` + 朝向前方半角 68 度锥形判定，1.9m 内贴身忽略朝向，并在 `BITE_ANIM_DURATION` 过半时允许对目标位置重采样一次（仍严格每轮至多结算 1 次伤害）。两次采样均未命中则进入 1.0-1.4s 的短重试冷却（`PLAYER_BITE_MISS_COOLDOWN_MIN/MAX`），不再进入木筏 22-36s 或旧水下长冷却。2.5D 垂直维度上浅水（`inWater && !diving`）与深潜（`inWater && diving`）统一使用同一命中判定。
4. **贴脸高优先抢占**：当合法游泳者与鲨鱼距离 <= `PLAYER_HIGH_PRIORITY_DIST = 14m` 时，鲨鱼会立即中断当前木筏 `approach / telegraph / bite` 并转火玩家，不受 `biteCooldown` 阻塞，且紧贴时免除独立 `playerAggroCooldown` 的恢复阻塞；`retreat` 必须按剩余时间自然结束，玩家目标自身的前摇/咬击命中宽容窗口内不互相抢占。长矛打断后的撤退同样不可抢占。
5. **浅水/岸际可及性与显式安全区**：移除了旧逻辑把岛屿干陆核心外 1.0m 内游泳者直接排除出目标列表的隐性过滤（该过滤会吞掉所有贴岸浅水玩家）。现在以「玩家周围存在可站立清楚水域点」作为可达性判定：浅水贴身玩家可被 4.2m 锥形宽容咬到（实测大岛岸际浅水命中 35 伤害）；若玩家处于两块岛屿/木筏夹缝等几何上完全无法接近的封闭浅水口袋，则裁剪为显式安全区，向玩家发出 `浅滩安全区 · 鲨鱼无法下口` 可见浮字提示，鲨鱼不再进入无限前摇空转。接近目标超过 `PLAYER_APPROACH_TIMEOUT = 6s` 或目标移出可达区时以短重试冷却撤退。
6. **多人与难度缩放**：保留 `getMaxHp(playerCount)` 与 `diff.enemyDamageMult` 的既有缩放语义；长矛打断所需命中次数与队伍人数关系不变。旧的 `PLAYER_BITE_COOLDOWN_MIN >= 4.0` 断言随本轮有意的下调同步更新为 1.5-2.5s 恢复节奏断言。

### 性能优化前后对比（2 鲨鱼、4 名水中玩家、49 地块、4 岛屿，2000 tick）
- 优化前：约 0.95-1.21 ms/tick，逐 tick 采样堆分配约 851-901 KB/tick，GC 掉落采样约 673-683 次。
- 优化后：约 0.068-0.076 ms/tick，逐 tick 采样堆分配约 5.3 KB/tick，GC 掉落采样约 5-7 次。
- 手段：
  - `SharkNavCache` 每 tick 只准备一次：地块盒与 1F 数值查表按 `tilesVersion + tiles.size` 脏缓存；岛屿圆形碰撞体写入复用对象池；`evaluate / isClear / project / steer` 全部就地写入复用结果对象，并移除热路径 `Math.hypot` 分配。
  - No-Swim 点查询加入 0.5m 固定容量 typed-array 空间哈希（保守整格判定 + 边界格精确回退），远海/常规点 O(1) 命中缓存。
  - `getExposedEdgeTiles()` 与 `computeRaftOrbitParams` 按 `tilesVersion + tiles.size` 脏缓存；`updateShark` 仅在进入木筏攻击锚点选择时计算锚点，`approach` 阶段复用已选锚点。
  - `prepareSharkTick` 每 tick 只构建一次活动玩家与合法游泳者候选列表供所有鲨鱼共享；玩家/岛屿检查使用无分配内联运算。
  - 客户端主鲨与困难模式额外鲨复用现有红圈几何/材质池（按服务端 `telegraph/bite` 快照与 `windupProgress` 驱动缩放和透明度），咬击特效复用既有粒子/涟漪/音效系统，无每帧新建几何体或材质。
