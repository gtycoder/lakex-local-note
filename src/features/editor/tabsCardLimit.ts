/**
 * 页签卡上限（261226 用户定：每篇文档最多 10 个「页签卡」）。
 *
 * 计数用外层 Lake 的 text/lake 序列化结果（虚拟渲染下 DOM 不可信、不能数 DOM）。
 * 拦截点：createLakeDocument 包一层 execCommand，拦 insertCard(customBlock,$name=lake-tabs)；
 * 移动端 dock 在调 insertCard 前先用同一 count 判据提示；桌面由 useDesktopShell 订阅通知。
 */
import { TABS_CARD_NAME } from "../../core/tabsCard";

export const TABS_CARD_LIMIT = 10;
export const TABS_CARD_LIMIT_MESSAGE = `每篇文档最多创建 ${TABS_CARD_LIMIT} 个页签卡`;

/** 从 Lake 正文串里数页签卡（序列化里的 customBlock card）：不依赖 DOM/React。 */
export function countTabsCardsInLakeBody(body: string): number {
  if (typeof body !== "string" || !body) return 0;
  const re = /<card\b[^>]*\bcustomName="lake-tabs"[^>]*>/g;
  let count = 0;
  while (re.exec(body)) count += 1;
  return count;
}

type Listener = (message: string) => void;
const listeners = new Set<Listener>();

/** 订阅「已到页签卡上限」通知（桌面壳 showNotice / 测试用）。 */
export function subscribeTabsCardLimitNotice(listener: Listener): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function notifyTabsCardLimit(): void {
  for (const listener of listeners) {
    try { listener(TABS_CARD_LIMIT_MESSAGE); } catch { /* 单个 UI 订阅异常不影响拦截 */ }
  }
}

export interface TabsCardLimitEditor {
  getDocument(type: "text/lake"): string;
  execCommand?: (name: string, ...args: unknown[]) => unknown;
}

/** 当前文档的页签卡数是否已达上限（读失败不拦）。 */
export function tabsCardLimitReached(editor: Pick<TabsCardLimitEditor, "getDocument">): boolean {
  try {
    return countTabsCardsInLakeBody(editor.getDocument("text/lake")) >= TABS_CARD_LIMIT;
  } catch { return false; }
}

/**
 * 给一个 Lake editor 装「插入页签卡」的上限闸：只拦 insertCard('customBlock', {$name:'lake-tabs'})。
 * 返回 false 会让 insertCard 的调用方知道未插入（桌面 slash 的 insertCardByUI 不看返回值，用通知）。
 */
export function installTabsCardLimit(editor: TabsCardLimitEditor): void {
  const tagged = editor as TabsCardLimitEditor & { __lakeTabsLimitInstalled?: boolean };
  if (tagged.__lakeTabsLimitInstalled) return;
  const raw = editor.execCommand;
  if (typeof raw !== "function") return;
  const original = raw.bind(editor);
  tagged.__lakeTabsLimitInstalled = true;
  editor.execCommand = function (name: string, ...args: unknown[]): unknown {
    if (name === "insertCard" && args[0] === "customBlock") {
      const value = args[1] as { $name?: unknown } | null | undefined;
      if (value && value.$name === TABS_CARD_NAME && tabsCardLimitReached(editor)) {
        notifyTabsCardLimit();
        return false;
      }
    }
    return original(name, ...args);
  };
}
