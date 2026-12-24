/**
 * AI 写作 · 右侧「对话列表」的纯逻辑（无 React / 无 DOM）。
 *
 * 交互参照 DeepSeek 官网对话页右侧的 ScrollNav（常驻细轨 → 悬停展开提问列表 → 点击跳转）：
 *   参考项目（整体对话页面 / Markdown 渲染的出处）：https://github.com/deepseek-ai/chat-demo
 * 这里只负责把 AiWritingMessage[] 投影成「用户提问」条目，以及按滚动位置挑当前高亮项。
 */
import type { AiWritingMessage } from "../../core/aiWriting";

export interface AiWritingDialogueEntry {
  id: string;
  /** 单行化后的用户提问全文（渲染层再截断/省略）。 */
  text: string;
  /** 从 1 开始的提问序号。 */
  order: number;
}

export interface AiWritingDialogueRect {
  top: number;
  bottom: number;
}

/** 只收用户提问；把换行/多空格压成一行，供列表单行省略。 */
export function aiWritingDialogueEntries(messages: readonly AiWritingMessage[]): AiWritingDialogueEntry[] {
  const entries: AiWritingDialogueEntry[] = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const text = message.content.replace(/\s+/g, " ").trim();
    entries.push({
      id: message.id,
      text: text || (message.attachRefs && message.attachRefs.length > 0 ? "（仅附件）" : "（无文本）"),
      order: entries.length + 1,
    });
  }
  return entries;
}

/**
 * 取离「阅读线」最近的那条用户提问。line 是 .aiw-scroll 的 40% 高度处（与 DeepSeek 的取法一致：
 * 用提问气泡中心距 line 的最近值，比「最后一条 top 已过线」更像当前正在读的那条）。
 */
export function pickAiWritingDialogueActive(
  entries: readonly AiWritingDialogueEntry[],
  rects: ReadonlyMap<string, AiWritingDialogueRect>,
  line: number,
): string | null {
  let bestId: string | null = null;
  let bestDistance = Infinity;
  for (const entry of entries) {
    const rect = rects.get(entry.id);
    if (!rect) continue;
    const center = (rect.top + rect.bottom) / 2;
    const distance = Math.abs(center - line);
    if (distance < bestDistance) {
      bestDistance = distance;
      bestId = entry.id;
    }
  }
  return bestId;
}
