/**
 * 261217 桌面全局搜索的「AI 写作」命中：纯匹配 + 既有 IPC 装载。
 *
 * 复用 AI 写作左栏搜索的同一数据源 `aiWritingList`：只按会话标题 / 提示词匹配，
 * **不读消息正文**（产品裁决：不必做消息全文检索）。拿不到 IPC（旧主进程 / 测试桩）⇒ 空结果，
 * 文档 / 小记 / 标签搜索完全不受影响。
 */
import { native } from "../../lib/native";
import { buildSnippet } from "../../core/search/snippet";
import type { AiWritingMode } from "../../core/aiWriting";
import type { SearchHit } from "./searchScope";

/** AI 写作命中的单次上限（不挤掉主进程 50 条文档/小记命中）。 */
export const AI_WRITING_SEARCH_LIMIT = 20;

/** 搜索只需要会话摘要字段；结构上兼容 AiWritingConversation。 */
export interface AiWritingSearchConversation {
  id: string;
  title: string;
  promptText?: string | null;
  mode?: AiWritingMode;
  updatedAt?: string;
}

type AiWritingListBridge = { aiWritingList?: () => Promise<unknown> };

/** 装载 AI 写作会话列表（`aiWritingList` 不存在 / 失败 ⇒ []，绝不抛错）。 */
export async function loadAiWritingSearchConversations(): Promise<AiWritingSearchConversation[]> {
  const api = native as unknown as AiWritingListBridge;
  if (typeof api.aiWritingList !== "function") return [];
  try {
    const raw = await api.aiWritingList();
    if (!Array.isArray(raw)) return [];
    const conversations: AiWritingSearchConversation[] = [];
    for (const item of raw) {
      if (!item || typeof item !== "object") continue;
      const value = item as Record<string, unknown>;
      if (typeof value.id !== "string" || typeof value.title !== "string") continue;
      conversations.push({
        id: value.id,
        title: value.title,
        promptText: typeof value.promptText === "string" ? value.promptText : null,
        mode: value.mode === "docs" ? "docs" : "chat",
        updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : undefined,
      });
    }
    return conversations;
  } catch {
    return [];
  }
}

/**
 * 关键词 → AI 写作会话命中：标题包含关键词优先（matchType = title）；
 * 否则提示词包含关键词（matchType = body，界面显示「提示词命中」）。
 * 顺序沿用 aiWritingList 的「最近更新倒序」，不改排序；title 命中的摘要为空。
 */
export function matchAiWritingSearch(
  conversations: readonly AiWritingSearchConversation[] | null | undefined,
  query: string,
): SearchHit[] {
  if (!conversations || conversations.length === 0) return [];
  const trimmed = query.trim();
  const needle = trimmed.toLowerCase();
  if (!needle) return [];
  const hits: SearchHit[] = [];
  for (const conversation of conversations) {
    const title = conversation.title ?? "";
    const promptText = conversation.promptText ?? "";
    const titleMatch = title.toLowerCase().includes(needle);
    const promptMatch = !titleMatch && promptText.toLowerCase().includes(needle);
    if (!titleMatch && !promptMatch) continue;
    hits.push({
      id: conversation.id,
      kind: "ai-writing",
      title: title || "新的对话",
      snippet: promptMatch ? buildSnippet(promptText, trimmed) : "",
      matchType: titleMatch ? "title" : "body",
      updatedAt: conversation.updatedAt,
      aiWritingMode: conversation.mode ?? "chat",
    });
    if (hits.length >= AI_WRITING_SEARCH_LIMIT) break;
  }
  return hits;
}
