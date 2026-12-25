/**
 * 移动端多维表的视图页签（261030 P0，对齐钉钉：文档页顶部「表单 | 表格」）。
 *
 * 口径：
 * - 页签 = 该表的全部视图；文案用**用户可见的视图名**（261225：重命名后页签立即跟着变，与桌面
 *   BitableViewBar 一致；v2.1.3 及以前按类型收敛成「表格 / 表单」短标签，改名后页签不刷新）；
 *   **同名第 n 个（n>1）自动编号**（只改展示，不改存储名；新建视图的默认名就是类型短名，
 *   所以默认仍显示「表格 / 表格 2」）；
 * - **默认视图 = 第一个表单视图**（用户 261030：进来默认选中表单）；没有表单视图才用正文的 activeViewId；
 * - 设备本地导航（`bitableNavStore.viewIds`）的优先级高于这条默认规则（用户手动切过就记住）。
 */
import type { BitableTable, BitableView } from "../../core/bitableDoc.js";

/** 视图类型短标签：只作类型提示（视图列表右侧），不随用户改名变化；未知类型原样用视图名。 */
export function mobileViewTypeLabel(view: BitableView): string {
  switch (view.type) {
    case "form": return "表单";
    case "grid": return "表格";
    case "kanban": return "看板";
    case "gallery": return "画册";
    case "calendar": return "日历";
    default: return view.name;
  }
}

/** 页签文案 = 用户可见的视图名（改名即时刷新）；空名回落类型短标签。 */
export function mobileViewTabLabel(view: BitableView): string {
  return view.name.trim() || mobileViewTypeLabel(view);
}

/** 默认视图：第一个表单视图 → 正文 activeViewId → 第一个视图。 */
export function resolveMobileDefaultViewId(table: BitableTable): string {
  const form = table.views.find((view) => view.type === "form");
  if (form) return form.id;
  const active = table.views.find((view) => view.id === table.activeViewId);
  return active?.id ?? table.views[0]?.id ?? "";
}

/**
 * 页签数据：用户可见的视图名 + **同名自动编号**（纯函数、只改展示）。
 * 规则：按视图在表里的顺序给同基名的页签编号——第 1 个「观点」、第 2 个「观点 2」；
 * 默认名为类型短名的仍显示「表格 / 表格 2」。**不改 view.name（存储名保持原样）**，不读 records。
 */
export function mobileViewTabs(table: BitableTable): Array<{ view: BitableView; label: string }> {
  const seen = new Map<string, number>();
  return table.views.map((view) => {
    const base = mobileViewTabLabel(view);
    const ordinal = (seen.get(base) ?? 0) + 1;
    seen.set(base, ordinal);
    return { view, label: ordinal > 1 ? base + " " + ordinal : base };
  });
}
