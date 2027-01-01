import { ENEMIES, ITEMS, STATION_META } from '../../shared/data/index';
import {
  DIFFICULTY_CONFIGS,
  SHARK_CONFIG,
  SURVIVAL_CONFIG,
} from '../../shared/gameConfig';
import { COSTS, CRAFT_RECIPES } from '../../shared/recipes';
import { keybindings } from '../../shared/keybindings';
import type { GameSnapshot, ItemId, StationKind } from '../../shared/types';
import { getItemIconCanvas } from '../sprites';

function cloneCanvas(src: HTMLCanvasElement | undefined, className = 'pixel-icon hb-icon'): HTMLCanvasElement {
  const c = document.createElement('canvas');
  if (!src) {
    c.width = 24;
    c.height = 24;
    c.className = className;
    return c;
  }
  c.width = src.width;
  c.height = src.height;
  c.className = className;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(src, 0, 0);
  }
  return c;
}

export type CodexCategory = 'all' | 'material' | 'tool' | 'food' | 'build' | 'gear';

export const CODEX_SUB_CATEGORIES: ReadonlyArray<{ id: CodexCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'material', label: '基础材料' },
  { id: 'tool', label: '工具武器' },
  { id: 'food', label: '食物饮水' },
  { id: 'build', label: '建筑设施' },
  { id: 'gear', label: '装备探索' },
];

export const GUIDE_SUB_CATEGORIES: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'all', label: '全部步骤' },
];

interface ItemRelationIndex {
  craftedBy: Map<ItemId, string[]>;
  usedIn: Map<ItemId, string[]>;
  builtWith: Map<ItemId, string[]>;
}

let cachedRelationIndex: ItemRelationIndex | null = null;

function getItemRelationIndex(): ItemRelationIndex {
  if (cachedRelationIndex) return cachedRelationIndex;
  const craftedBy = new Map<ItemId, string[]>();
  const usedIn = new Map<ItemId, string[]>();
  const builtWith = new Map<ItemId, string[]>();

  const pushUnique = (map: Map<ItemId, string[]>, key: ItemId, val: string) => {
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    if (!list.includes(val)) list.push(val);
  };

  for (const rec of CRAFT_RECIPES) {
    pushUnique(craftedBy, rec.outputItem, rec.name);
    for (const matId of Object.keys(rec.cost) as ItemId[]) {
      pushUnique(usedIn, matId, rec.name);
    }
  }

  for (const [mode, cost] of Object.entries(COSTS)) {
    const meta = STATION_META[mode as StationKind];
    const label =
      meta?.name ||
      (mode === 'tile'
        ? '木筏地基'
        : mode === 'triangleTile'
          ? '三角地基'
          : mode === 'elevatedTile'
            ? '2F 楼板'
            : mode === 'armor'
              ? '加固地基'
              : mode === 'repair'
                ? '修复地基'
                : mode);
    for (const matId of Object.keys(cost) as ItemId[]) {
      pushUnique(builtWith, matId, label);
    }
  }

  cachedRelationIndex = { craftedBy, usedIn, builtWith };
  return cachedRelationIndex;
}

function classifyCodexCategory(itemId: ItemId): Exclude<CodexCategory, 'all'> {
  const def = ITEMS[itemId];
  if (def.category === 'food' || def.category === 'drink' || def.category === 'dish') return 'food';
  if (def.category === 'tool' || def.category === 'weapon' || def.category === 'ammo') return 'tool';
  if (def.category === 'armor' || def.category === 'story') return 'gear';
  if (def.category === 'paint' || def.category === 'power' || def.category === 'container') return 'build';
  return 'material';
}

function describeAcquisition(itemId: ItemId, rel: ItemRelationIndex): string {
  const def = ITEMS[itemId];
  const sources: string[] = [];

  if (itemId === 'wood' || itemId === 'plastic' || itemId === 'leaf' || itemId === 'scrap') {
    sources.push('海面漂浮物 / 收集网 / 漂流木桶');
  } else if (itemId === 'sand' || itemId === 'clay' || itemId === 'stone' || itemId === 'metalOre' || itemId === 'copperOre' || itemId === 'seaweed') {
    sources.push('靠近岛屿下潜采集水下矿脉/礁石');
  } else if (itemId === 'titaniumOre') {
    sources.push('金属探测器挖掘宝藏 / 后期主线岛与 Boss');
  } else if (itemId === 'rawMeat') {
    sources.push('击杀鲨鱼或岛屿动物掉落');
  } else if (itemId === 'sharkHead') {
    sources.push('击杀鲨鱼概率掉落（战利品）');
  } else if (itemId === 'cupSalt') {
    sources.push('持空杯靠近海面左键取水');
  } else if (itemId === 'cupFresh') {
    sources.push('简易/高级净水器蒸馏获得');
  } else if (itemId === 'cookedMeat') {
    sources.push('烤架烤制生肉获得');
  } else if (itemId === 'rawFish' || itemId.startsWith('rawPomfret') || itemId.startsWith('rawTilapia') || itemId.startsWith('rawMackerel') || itemId.startsWith('rawSalmon') || itemId.startsWith('rawCatfish')) {
    sources.push('手持钓鱼竿抛竿垂钓');
  } else if (itemId === 'tradeCoin') {
    sources.push('岛屿贸易站出售回收立方体/资源');
  }

  const crafted = rel.craftedBy.get(itemId);
  if (crafted && crafted.length > 0) {
    sources.push(`制作合成（${crafted.slice(0, 2).join('、')}）`);
  }

  if (def.category === 'story') {
    sources.push('主线岛屿探索与解谜获得');
  } else if (def.category === 'seed') {
    sources.push('砍伐岛屿树木或采摘作物获得');
  }

  if (sources.length === 0) {
    sources.push('探索岛屿 / 漂流补给箱 / 制作合成');
  }
  return sources.join(' · ');
}

function describeProgressionRole(itemId: ItemId): string {
  const def = ITEMS[itemId];
  if (itemId === 'wood' || itemId === 'plastic' || itemId === 'leaf') {
    return '前期最核心生存物资，用于扩建木筏、制作钩索/绳索与基础净水烤架。';
  }
  if (itemId === 'scrap' || itemId === 'nail' || itemId === 'rope') {
    return '中前期核心配件，解锁收集网、储物箱、矛与航行设施的关键前置。';
  }
  if (itemId === 'metalOre' || itemId === 'metalIngot' || itemId === 'copperOre' || itemId === 'copperIngot' || itemId === 'circuit') {
    return '工业进阶材料，支撑金属工具、加固地基（防鲨咬）、雷达接收器与电力系统。';
  }
  if (itemId === 'titaniumOre' || itemId === 'titaniumIngot') {
    return '终局顶级材料，用于打造钛金武器、高级钩索与终局设施。';
  }
  if (def.category === 'food' || def.category === 'dish') {
    return `维持饱食度与生命回复${def.hunger ? `（饱食 +${def.hunger}）` : ''}${def.hp ? `（生命 +${def.hp}）` : ''}。`;
  }
  if (def.category === 'drink') {
    return `维持口渴度${def.thirst ? `（口渴 +${def.thirst}）` : ''}${def.hp ? `（生命 +${def.hp}）` : ''}。`;
  }
  if (def.category === 'tool') {
    return '提升采集、捕捞、探索或维修效率的核心生存工具。';
  }
  if (def.category === 'weapon' || def.category === 'ammo') {
    return '驱赶鲨鱼啃咬木筏、水中反击以及探索岛屿敌人的重要武装。';
  }
  if (def.category === 'armor') {
    return '提供护甲减伤、背包扩容、水下氧气或游泳加速等永久属性增益。';
  }
  if (def.category === 'story') {
    return '推进主线章节、解锁蓝图与雷达坐标的关键剧情道具。';
  }
  return '参与合成、建造、交易或基地布置的辅助物资。';
}

export function renderCodexEntries(
  container: HTMLDivElement,
  category: CodexCategory,
  query: string,
  onResetFilters: () => void
): void {
  const rel = getItemRelationIndex();
  const q = query.trim().toLowerCase();

  const entries = (Object.keys(ITEMS) as ItemId[])
    .map((id) => {
      const def = ITEMS[id];
      const cat = classifyCodexCategory(id);
      const acq = describeAcquisition(id, rel);
      const role = describeProgressionRole(id);
      const used = rel.usedIn.get(id) ?? [];
      const built = rel.builtWith.get(id) ?? [];
      return { id, def, cat, acq, role, used, built };
    })
    .filter((e) => {
      if (category !== 'all' && e.cat !== category) return false;
      if (!q) return true;
      return (
        e.def.name.toLowerCase().includes(q) ||
        e.id.toLowerCase().includes(q) ||
        e.acq.toLowerCase().includes(q) ||
        e.role.toLowerCase().includes(q) ||
        e.used.some((u) => u.toLowerCase().includes(q)) ||
        e.built.some((b) => b.toLowerCase().includes(q))
      );
    });

  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'hb-empty';
    const txt = document.createElement('span');
    txt.textContent = '没有匹配的图鉴条目，试试清空搜索或切换分类';
    const reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'ink-btn copy-mini';
    reset.textContent = '重置筛选';
    reset.addEventListener('click', onResetFilters);
    empty.append(txt, reset);
    container.appendChild(empty);
    return;
  }

  const catLabels: Record<Exclude<CodexCategory, 'all'>, string> = {
    material: '基础材料',
    tool: '工具武器',
    food: '食物饮水',
    build: '建筑设施',
    gear: '装备探索',
  };

  for (const e of entries) {
    const card = document.createElement('div');
    card.className = 'hb-item codex-card';
    card.style.alignItems = 'flex-start';

    card.appendChild(cloneCanvas(getItemIconCanvas(e.id), 'pixel-icon hb-icon'));

    const info = document.createElement('div');
    info.className = 'hb-info';

    const titleRow = document.createElement('div');
    titleRow.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;';
    const nm = document.createElement('div');
    nm.className = 'hb-name';
    nm.textContent = e.def.name;
    const tag = document.createElement('span');
    tag.className = 'cost-chip ok';
    tag.style.cssText = 'font-size:10px;padding:1px 5px;';
    tag.textContent = catLabels[e.cat];
    titleRow.append(nm, tag);

    const acqEl = document.createElement('div');
    acqEl.className = 'hb-desc codex-acq';
    acqEl.textContent = `获取：${e.acq}`;

    const roleEl = document.createElement('div');
    roleEl.className = 'hb-desc';
    roleEl.textContent = `作用：${e.role}`;

    info.append(titleRow, acqEl, roleEl);

    const relParts: string[] = [];
    if (e.used.length > 0) {
      relParts.push(`合成：${e.used.slice(0, 4).join('、')}${e.used.length > 4 ? ` 等${e.used.length}项` : ''}`);
    }
    if (e.built.length > 0) {
      relParts.push(`建造：${e.built.slice(0, 4).join('、')}${e.built.length > 4 ? ` 等${e.built.length}项` : ''}`);
    }
    if (relParts.length > 0) {
      const relEl = document.createElement('div');
      relEl.className = 'hb-desc codex-rel';
      relEl.textContent = relParts.join(' · ');
      info.appendChild(relEl);
    }

    card.appendChild(info);
    container.appendChild(card);
  }
}

export function renderGuideEntries(container: HTMLDivElement, snapshot: GameSnapshot): void {
  const diffCfg = DIFFICULTY_CONFIGS[snapshot.difficulty];
  const sharkHp = SHARK_CONFIG.getMaxHp(Math.max(1, snapshot.players.length));
  const sharkLoot = ENEMIES.shark.loot
    .map((l) => `${ITEMS[l.itemId]?.name ?? l.itemId}x${l.qty}`)
    .join(' / ');

  const kCraft = keybindings.getLabel('handbook');
  const kInv = keybindings.getLabel('inventory');
  const kBuild = keybindings.getLabel('buildTile');
  const kInteract = keybindings.getLabel('interact');
  const kDemolish = keybindings.getLabel('demolish');
  const kRot = keybindings.getLabel('rotateBuild');
  const kEat = keybindings.getLabel('eatFood');
  const kCamL = keybindings.getLabel('rotateCamLeft');
  const kCamR = keybindings.getLabel('rotateCamRight');

  const steps: Array<{ icon: ItemId; title: string; body: string[]; meta?: string }> = [
    {
      icon: 'hookPlastic',
      title: '1. 捞取漂浮物（开局第一优先）',
      body: [
        '按住鼠标左键蓄力掷出塑料钩，松开后钩索飞向目标水面并自动拖回漂浮物（木材、塑料、棕榈叶、漂流木桶）。',
        `靠近漂浮物或掉落物后按 [${kInteract}] 主动拾取（不再自动吸附），下水后靠近水面漂浮物同样按 [${kInteract}] 捞取。`,
        '早期攒够材料后尽快建造「收集网」，可自动拦截飘过的漂浮物，大幅解放双手。',
      ],
    },
    {
      icon: 'cupFresh',
      title: '2. 合成基础工具、净水与烤架',
      body: [
        `按 [${kCraft}] 打开制作/建造/研究面板：优先制作「木矛」防身，并建造「简易净水器」与「简易烤架」。`,
        '空杯靠近海面取海水，放入净水器蒸馏得到淡水；生肉或鱼类放入烤架烤熟后食用，饱食度与口渴度高时会自动回血。',
        '建造「研究台」后投入新材料可解锁高阶蓝图（金属工具、熔炉、雷达接收器、加固地基等）。',
      ],
    },
    {
      icon: 'wood',
      title: '3. 扩建木筏、储物与航行布局',
      body: [
        `按 [${kBuild}] 进入扩建木筏模式，点击现有地基四周边缘即可扩建；按 [${kRot}] 旋转设施朝向，[${kDemolish}] 进入拆除模式。`,
        '建议把「储物箱」「研究台」放在木筏内侧，减少被鲨鱼咬坏的风险；外圈优先用「金属加固地基」保护。',
        '建造「船帆」与「风向标」可借风航行，「抛锚器」可在靠近岛屿时稳定停靠。',
      ],
    },
    {
      icon: 'spearMetal',
      title: '4. 应对鲨鱼与探索岛屿',
      body: [
        `鲨鱼每隔约 ${Math.round((SHARK_CONFIG.BITE_COOLDOWN_MIN + SHARK_CONFIG.BITE_COOLDOWN_MAX) / 2)} 秒锁定未加固边缘地块啃咬（困难约 2 分钟），每次啃咬扣 ${SHARK_CONFIG.BITE_DAMAGE} 耐久并持续咀嚼直至咬碎或被驱离。`,
        `在鲨鱼扑向或啃咬木筏期间，用矛累计造成 ${SHARK_CONFIG.INTERRUPT_DAMAGE} 伤害即可驱离：木矛 3 下 / 金属长矛 2 下 / 钛矛或砍刀 1 下！下水时精准挥矛也可直接打断扑咬。`,
        '靠近岛屿时可登岛砍树采集作物，或下潜采集沙子、黏土、废金属、金属矿与海草等海底资源。',
      ],
      meta: `当前鲨鱼参考：血量 ${sharkHp} · 咬船 ${SHARK_CONFIG.BITE_DAMAGE}/口 · 咬人 ${SHARK_CONFIG.PLAYER_BITE_DAMAGE}/口 (困难 1.5×) · 击杀重生 ${SHARK_CONFIG.RESPAWN_MIN}s · 掉落：${sharkLoot}`,
    },
    {
      icon: 'circuit',
      title: '5. 死亡复活与常用快捷键',
      body: [
        `单人倒地后会在 ${SURVIVAL_CONFIG.RESPAWN_COUNTDOWN_SECONDS} 秒后于木筏安全地块自动复活（期间队友可按 [${kInteract}] 救援）；全队团灭后 ${SURVIVAL_CONFIG.WIPE_RESPAWN_COUNTDOWN_SECONDS} 秒集体复活，绝不删档或重置木筏。`,
        `常用按键：WASD 移动 · 鼠标左键使用工具或钩索 · [${kCamL}]/[${kCamR}] 旋转视角 · [${kInteract}] 使用/交互/拾取/救援 · [${kEat}] 快捷进食 · [${kInv}] 背包 · [${kCraft}] 制作与图鉴 · [${kBuild}] 扩建地基 · [${kDemolish}] 拆除 · [${kRot}] 旋转 · 数字键 1-0 切换快捷栏。`,
        '可在右上角调试菜单（需 OP/房主权限）使用「建造不消耗材料」等辅助开关测试建筑与配方。',
      ],
      meta: `当前难度：${diffCfg.label} · 复活保护无敌窗口 ${SURVIVAL_CONFIG.RESPAWN_INVULN_SECONDS} 秒 · 复活后恢复至 ${SURVIVAL_CONFIG.RESPAWN_HP} HP`,
    },
  ];

  for (const s of steps) {
    const card = document.createElement('div');
    card.className = 'hb-item guide-step-card';
    card.style.alignItems = 'flex-start';

    card.appendChild(cloneCanvas(getItemIconCanvas(s.icon), 'pixel-icon hb-icon'));

    const info = document.createElement('div');
    info.className = 'hb-info';
    const nm = document.createElement('div');
    nm.className = 'hb-name';
    nm.textContent = s.title;
    info.appendChild(nm);

    for (const line of s.body) {
      const p = document.createElement('div');
      p.className = 'hb-desc guide-desc';
      p.textContent = line;
      info.appendChild(p);
    }
    if (s.meta) {
      const meta = document.createElement('div');
      meta.className = 'hb-desc guide-meta';
      meta.textContent = s.meta;
      info.appendChild(meta);
    }

    card.appendChild(info);
    container.appendChild(card);
  }
}
