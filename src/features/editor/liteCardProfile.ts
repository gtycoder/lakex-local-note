/**
 * 261227 试验：重卡注册裁剪（full / lite profile 的雏形）。
 * 只做「不注册 + 不在斜杠/插入面板出现」；不处理已有内容的显示（未注册的卡会丢，见 LAKEX-CONTRACT §5.8）。
 * 名单来自用户 261227 点单：画板/思维导图(两种)/流程图/UML/文本绘图/数据表3种/加密文本/文档引用/AI助手/页签卡。
 */

export const HEAVY_CARD_NAMES = [
  "drawing-board", "flowchart-board", "uml-board", "drawing-mindmap-board", "mindmap-card",
  "text-to-diagram",
  "lake-data-table", "lake-data-table-gallery", "lake-data-table-kanban",
  "lake-locked-text", "lake-note-ref", "lake-ai-assistant", "lake-tabs",
] as const;

const HEAVY_SET = new Set<string>(HEAVY_CARD_NAMES);
const HEAVY_SLASH_ITEMS = new Set<string>(HEAVY_CARD_NAMES.map((name) => `custom-${name}`));

// vendor 默认卡是扁平形状 { name, ... }；本项目 registerXxx 追加的是 { config: { name, ... }, icon? } 包装。
type CardEntry = { name?: unknown; config?: { name?: unknown }; [key: string]: unknown };
type SlashItem = string | { name?: unknown; childMenus?: unknown[]; [key: string]: unknown };

function filterSlashItem(item: SlashItem): SlashItem | null {
  if (typeof item === "string") return HEAVY_SLASH_ITEMS.has(item) ? null : item;
  if (!item || typeof item !== "object") return item;
  const name = typeof item.name === "string" ? item.name : "";
  if (name && HEAVY_SLASH_ITEMS.has(name)) return null;
  if (Array.isArray(item.childMenus)) {
    const childMenus = (item.childMenus as SlashItem[]).map(filterSlashItem).filter((x): x is SlashItem => x !== null);
    return childMenus.length === 0 ? null : { ...item, childMenus };
  }
  return item;
}

export interface LiteCardFilterResult {
  removedCards: string[];
  removedSlashItems: string[];
}

/** 从 mergedOptions 里摘掉重卡注册 + 所有 slash 面板的插入项（原地改）；返回被摘的名字（供测试/测量）。 */
export function applyLiteCardProfile(options: Record<string, unknown>): LiteCardFilterResult {
  const result: LiteCardFilterResult = { removedCards: [], removedSlashItems: [] };
  const cc = options.customCard as { cards?: CardEntry[] } | undefined;
  if (cc && Array.isArray(cc.cards)) {
    cc.cards = cc.cards.filter((entry) => {
      const name = typeof entry?.config?.name === "string"
        ? entry.config.name
        : typeof entry?.name === "string" ? entry.name : "";
      if (HEAVY_SET.has(name)) { result.removedCards.push(name); return false; }
      return true;
    });
  }
  const slash = options.slash as { cardSelect?: Record<string, { groups?: Array<{ items?: SlashItem[] }> }> } | undefined;
  const cardSelect = slash?.cardSelect;
  if (cardSelect && typeof cardSelect === "object") {
    for (const panel of Object.values(cardSelect)) {
      if (!panel || !Array.isArray(panel.groups)) continue;
      const groups: NonNullable<typeof panel.groups> = [];
      for (const group of panel.groups) {
        const items = Array.isArray(group?.items) ? group.items : [];
        const kept: SlashItem[] = [];
        for (const item of items) {
          const next = filterSlashItem(item);
          if (next === null) { result.removedSlashItems.push(typeof item === "string" ? item : String((item as { name?: unknown }).name ?? "")); }
          else kept.push(next);
        }
        if (kept.length > 0) groups.push({ ...group, items: kept });
      }
      panel.groups = groups;
    }
  }
  return result;
}
