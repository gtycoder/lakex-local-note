/**
 * 小记时间线日期分段 + 回顾入口的纯函数（261231 Q8/Q10）。
 * 纯本地过滤：不建表、不写库、不进 S3，也不做连续天数 / 热力图。
 */
import { quickNoteSortTime, type QuickNoteSort } from "../../core/quickNoteSort";

export type QuickNoteDateGroupKey = "today" | "yesterday" | "thisWeek" | "earlier";
/** 置顶分组 key（Q4b 可折叠置顶组头与 Q8 分组共用同一 key）。 */
export const QUICK_NOTE_PINNED_GROUP_KEY = "pinned";
export type QuickNoteTimelineGroupKey = QuickNoteDateGroupKey | typeof QUICK_NOTE_PINNED_GROUP_KEY;

export interface QuickNoteTimelineGroup {
  key: QuickNoteTimelineGroupKey;
  label: string;
}

const DATE_GROUP_LABELS: Record<QuickNoteDateGroupKey, string> = {
  today: "今天",
  yesterday: "昨天",
  thisWeek: "本周",
  earlier: "更早",
};

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** 按**本地日历**分组：今天 / 昨天 / 本周（周一起算）/ 更早。非法时间归「更早」。 */
export function quickNoteDateGroup(iso: string, now = new Date()): { key: QuickNoteDateGroupKey; label: string } {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return { key: "earlier", label: DATE_GROUP_LABELS.earlier };
  const today = startOfLocalDay(now);
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1);
  const weekStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() - ((today.getDay() + 6) % 7));
  const day = startOfLocalDay(date).getTime();
  if (day >= today.getTime()) return { key: "today", label: DATE_GROUP_LABELS.today };
  if (day >= yesterday.getTime()) return { key: "yesterday", label: DATE_GROUP_LABELS.yesterday };
  if (day >= weekStart.getTime()) return { key: "thisWeek", label: DATE_GROUP_LABELS.thisWeek };
  return { key: "earlier", label: DATE_GROUP_LABELS.earlier };
}

/**
 * 时间线分组：置顶条目单独成「置顶」组（不参与日期分段），其余按当前排序口径的时间字段分组
 * （最近/最早更新 → updatedAt；最新/最早创建 → createdAt）。
 */
export function quickNoteTimelineGroup(
  item: { id: string; createdAt: string; updatedAt: string },
  sortBy: QuickNoteSort,
  pinned: ReadonlySet<string>,
  now = new Date(),
): QuickNoteTimelineGroup {
  if (pinned.has(item.id)) return { key: QUICK_NOTE_PINNED_GROUP_KEY, label: "置顶" };
  return quickNoteDateGroup(quickNoteSortTime(item, sortBy), now);
}

/** 「那年今日」：创建时间与今天同月同日、且早于今年的历史小记（纯本地过滤）。 */
export function isQuickNoteOnThisDay(createdAt: string, now = new Date()): boolean {
  const created = new Date(createdAt);
  if (Number.isNaN(created.getTime())) return false;
  return created.getFullYear() < now.getFullYear()
    && created.getMonth() === now.getMonth()
    && created.getDate() === now.getDate();
}

/** 「随机回顾」：从当前可见集随机选一条；空集返回 null。`random` 可注入便于测试。 */
export function pickRandomQuickNote<T>(items: readonly T[], random: () => number = Math.random): T | null {
  if (items.length === 0) return null;
  const index = Math.min(items.length - 1, Math.max(0, Math.floor(random() * items.length)));
  return items[index] ?? null;
}
