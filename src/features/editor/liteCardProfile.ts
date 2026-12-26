/**
 * 261227 动态插入禁用（lite 编辑面的边界）。
 *
 * 和 261227 的「重卡注册裁剪」试验不同：这里**只挡插入入口 + insertCard 命令**，
 * 不摘除 customCard 注册（未注册的卡会让已有正文被内核丢，LAKEX-CONTRACT §5.8；
 * 且注册裁剪实测没有性能收益）。调用方按上下文传入 forbiddenCardNames。
 */

/** 「画板」分组（vendor slash group-drawing-board）同一套 Drawnix 画板能力。 */
export const BOARD_FAMILY_CARD_NAMES = [
  "drawing-board",
  "flowchart-board",
  "uml-board",
  "drawing-mindmap-board",
] as const;

/** 「数据表」三项（数据表 / 画册 / 看板，同一套卡，不同初始视图）。 */
export const DATA_TABLE_CARD_NAMES = [
  "lake-data-table",
  "lake-data-table-gallery",
  "lake-data-table-kanban",
] as const;

/** 261227 晚用户改判「仅页签卡禁用」：页签卡上下文只禁页签卡自身；画板 4 项不再连带禁。
 * （该上下文固定工具栏的「+」也已隐藏：hideCardSelect；这条仍挡 slash 等其它入口。） */
export const TABS_INSERT_FORBIDDEN_CARD_NAMES = ["lake-tabs"] as const;

/** 多维表「富文本」字段里的禁用集：数据表 / 画册 / 看板。 */
export const BITABLE_RICH_TEXT_FORBIDDEN_CARD_NAMES = [...DATA_TABLE_CARD_NAMES] as const;

type SlashItem = string | { name?: unknown; childMenus?: unknown[]; [key: string]: unknown };
type CardSelectPanel = { groups?: Array<{ items?: SlashItem[] }>; [key: string]: unknown };

export interface ForbiddenInsertFilterResult {
  removedSlashItems: string[];
}

function normalizeCardName(name: string): string {
  return name.startsWith("custom-") ? name.slice("custom-".length) : name;
}

function forbiddenSet(forbiddenCardNames: readonly string[]): Set<string> {
  return new Set(forbiddenCardNames.map(normalizeCardName).filter(Boolean));
}

function filterSlashItem(item: SlashItem, blocked: Set<string>): SlashItem | null {
  if (typeof item === "string") return blocked.has(normalizeCardName(item)) ? null : item;
  if (!item || typeof item !== "object") return item;
  const name = typeof item.name === "string" ? item.name : "";
  if (name && blocked.has(normalizeCardName(name))) return null;
  if (Array.isArray(item.childMenus)) {
    const childMenus = (item.childMenus as SlashItem[])
      .map((child) => filterSlashItem(child, blocked))
      .filter((x): x is SlashItem => x !== null);
    return childMenus.length === 0 ? null : { ...item, childMenus };
  }
  return item;
}

/**
 * 从 mergedOptions 的 slash.cardSelect 所有面板（general/table/collapse）里删掉被告知禁用的插入项。
 * **只改插入入口**，customCard.cards 不碰（已有内容仍能显示）。
 * 返回被删的 slash item id（custom-*），供测试/测量。
 */
export function applyForbiddenCardInserts(
  options: Record<string, unknown>,
  forbiddenCardNames: readonly string[],
): ForbiddenInsertFilterResult {
  const blocked = forbiddenSet(forbiddenCardNames);
  const result: ForbiddenInsertFilterResult = { removedSlashItems: [] };
  if (blocked.size === 0) return result;

  const slash = options.slash as { cardSelect?: Record<string, CardSelectPanel>; [key: string]: unknown } | undefined;
  const cardSelect = slash?.cardSelect;
  if (!cardSelect || typeof cardSelect !== "object") return result;

  let slashChanged = false;
  const nextCardSelect: Record<string, CardSelectPanel> = {};
  for (const [panelKey, panel] of Object.entries(cardSelect)) {
    if (!panel || !Array.isArray(panel.groups)) { nextCardSelect[panelKey] = panel; continue; }
    let panelChanged = false;
    const groups: Array<{ items?: SlashItem[] }> = [];
    for (const group of panel.groups) {
      const items = Array.isArray(group?.items) ? group.items : [];
      const kept: SlashItem[] = [];
      for (const item of items) {
        const next = filterSlashItem(item, blocked);
        if (next === null) {
          const raw = typeof item === "string" ? item : String((item as { name?: unknown }).name ?? "");
          result.removedSlashItems.push(raw.startsWith("custom-") ? raw : `custom-${raw}`);
          panelChanged = true;
        } else {
          kept.push(next);
        }
      }
      if (kept.length > 0) groups.push(panelChanged ? { ...group, items: kept } : group);
    }
    if (panelChanged) {
      slashChanged = true;
      nextCardSelect[panelKey] = { ...panel, groups };
    } else {
      nextCardSelect[panelKey] = panel;
    }
  }
  if (slashChanged) options.slash = { ...slash, cardSelect: nextCardSelect };
  return result;
}

export interface ForbiddenCardGuardEditor {
  execCommand?: (name: string, ...args: unknown[]) => unknown;
  __lakeForbiddenCardInsertGuard?: Set<string>;
  __lakeForbiddenCardInsertGuardInstalled?: boolean;
}

/**
 * 给 Lake editor 装「禁止插卡」命令闸：只挡 insertCard('customBlock', {$name:<禁用卡>}) 并返回 false。
 * 与 slash 入口过滤是两道门：UI 看滤镜，直接 execCommand / 粘贴重建路径也被拦。
 */
export function installForbiddenCardInsertGuard(
  editor: ForbiddenCardGuardEditor,
  forbiddenCardNames: readonly string[],
): void {
  const blocked = forbiddenSet(forbiddenCardNames);
  if (blocked.size === 0) return;
  let installed = editor.__lakeForbiddenCardInsertGuard;
  if (!installed) {
    installed = new Set<string>();
    editor.__lakeForbiddenCardInsertGuard = installed;
  }
  for (const name of blocked) installed.add(name);
  if (editor.__lakeForbiddenCardInsertGuardInstalled) return;
  const raw = editor.execCommand;
  if (typeof raw !== "function") return;
  const original = raw.bind(editor);
  editor.__lakeForbiddenCardInsertGuardInstalled = true;
  editor.execCommand = function (name: string, ...args: unknown[]): unknown {
    if (name === "insertCard" && args[0] === "customBlock") {
      const value = args[1] as { $name?: unknown } | null | undefined;
      if (value && typeof value.$name === "string" && installed!.has(normalizeCardName(value.$name))) {
        return false;
      }
    }
    return original(name, ...args);
  };
}
