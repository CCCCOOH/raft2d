/**
 * Shared build / protocol metadata and server announcements (single source of truth).
 * No external assets, no emoji; content is rendered by the procedural client UI.
 */

export const PROTOCOL_VERSION = 3;

export interface ServerAnnouncement {
  id: string;
  version: string;
  /** ISO-8601 publish timestamp. */
  publishedAt: string;
  title: string;
  summary: string;
  items: string[];
  /** Optional tag used purely for visual grouping in the client. */
  kind?: 'update' | 'fix' | 'notice';
}

export interface ServerMeta {
  serverBuildId: string;
  protocolVersion: number;
  minClientBuildId: string;
  announcements: ServerAnnouncement[];
  startedAt?: string;
}

export const SERVER_ANNOUNCEMENTS: ServerAnnouncement[] = [
  {
    id: '2026-12-31-hud-parity',
    version: 'v1.4.0',
    publishedAt: '2026-12-31T18:30:00.000Z',
    title: '顶部 HUD 重构与联机调试权限收口',
    summary: '全代码生成像素图标、单一状态条与严格的服务端 OP 权限边界。',
    kind: 'update',
    items: [
      '浏览器标签页 Favicon 改为纯代码生成的木筏与锚点像素 SVG。',
      '顶部高频操作统一为固定尺寸 SVG 图标按钮，增加安全区与横向溢出保护。',
      '当前键位速查面板避开顶部 HUD 与安全区，支持滚动、关闭按钮与 Esc 关闭。',
      '底部属性条、快捷栏与聊天提示彻底解耦，窄屏下不再叠字。',
      '聊天输入 /op 打开开发者调试菜单；改库存、刷怪与世界状态必须通过服务端 OP 校验。',
    ],
  },
  {
    id: '2026-12-31-shark-sail-feedback',
    version: 'v1.4.1',
    publishedAt: '2026-12-31T19:00:00.000Z',
    title: '鲨鱼防穿模、停靠防抖与船帆交互反馈',
    summary: '渲染层甲板遮挡、浅水巡游钳制与船帆收起/展开朝向可视化。',
    kind: 'fix',
    items: [
      '鲨鱼进入木筏甲板投影区域时隐藏鱼鳍，仅保留水波与暗影，啃咬只在边缘露出头部。',
      '木筏靠近岛屿时限制鲨鱼进入狭窄缝隙，增加停靠外侧巡游钳制与卡死自动撤离。',
      '船帆新增收起、展开与朝向像素状态，靠近显示交互提示，按交互键触发动画与顺风反馈。',
      '角色头顶名称改为鼠标悬浮命中才显示，打开弹窗或失焦立即隐藏。',
    ],
  },
  {
    id: '2026-12-31-server-update-modal',
    version: 'v1.4.2',
    publishedAt: '2026-12-31T19:20:00.000Z',
    title: '服务更新公告与热重载保护',
    summary: '新增 /api/meta 构建信息、公告未读角标与阻断式服务已更新弹窗。',
    kind: 'notice',
    items: [
      '新增 GET /api/meta 与 X-Server-Build 响应头，客户端定时校验服务端构建号。',
      '检测到服务端重部署或 BUILD_MISMATCH 时冻结输入与自动重连，并弹出服务已更新模态框。',
      '服务端 SIGTERM 优雅停机前会尝试触发活跃房间云存档快照并广播保存状态。',
    ],
  },
];

export function buildMetaPayload(
  serverBuildId: string,
  minClientBuildId: string,
  startedAt?: string
): ServerMeta {
  return {
    serverBuildId,
    protocolVersion: PROTOCOL_VERSION,
    minClientBuildId,
    announcements: SERVER_ANNOUNCEMENTS,
    startedAt,
  };
}
