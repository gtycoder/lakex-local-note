/**
 * AI 写作 · 消息列表（261116 P1-2 渲染边界）。
 *
 * 为什么单独成件：流式 delta 合帧后仍会以帧频更新 `stream`；如果父级把 `stream` 原样传给每一条
 * 消息，memo 全部失效。这里把 `stream` **只传给 messageId 命中的那条**（其余恒为 null），
 * 并让本组件整体 memo（input 打字等与消息无关的父级更新也不会重渲染历史列表）。
 *
 * 约定：所有回调由父级 useCallback 稳定；改动时先看 `AiMessageList.render.test.tsx` 的渲染次数回归。
 */
import { memo, useMemo } from "react";
import type { AiWritingMessage } from "../../core/aiWriting";
import { AiMessageView } from "./AiMessageView";
import type { AiWritingStream } from "./useAiWriting";

export interface AiMessageListProps {
  messages: readonly AiWritingMessage[];
  stream: AiWritingStream | null;
  busy: boolean;
  /** A4：本轮资料超出预算的助手消息 id（发送后轻提示脚注）。 */
  docsNoticeIds?: readonly string[];
  /** A5：快捷改写 / 追问 → 写入输入框（由父级稳定 useCallback）。 */
  onQuickAction?: (prompt: string) => void;
  /** A10（第三轮反馈：按钮显示「重试」）：仅最新一条助手回复；父级负责确认与覆盖。 */
  onRetryInPlace?: (id: string) => void;
  onRegenerate: (id: string) => void;
  onEditPrompt: (id: string, text: string) => Promise<boolean>;
  onCopy: (content: string) => void;
  onCopyAsLake: (content: string) => Promise<boolean>;
  onPublish: (content: string) => void;
  onSaveQuickNote: (content: string) => void;
}

export const AiMessageList = memo(function AiMessageList({
  messages, stream, busy, docsNoticeIds, onQuickAction, onRetryInPlace, onRegenerate, onEditPrompt, onCopy, onCopyAsLake, onPublish, onSaveQuickNote,
}: AiMessageListProps) {
  /** 最新一条助手回复：操作条常显（A3）与快捷改写 / 追问（A5）只给它。 */
  const latestAssistantId = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      if (messages[index].role === "assistant") return messages[index].id;
    }
    return null;
  }, [messages]);
  /**
   * A10：可重试覆盖的助手回复 = 最后一条消息且为助手、紧邻其前是用户提问
   * （覆盖最后一条助手回复；不重复追加用户提问，复用 delete_last_assistant 的“最后一条助手”语义）。
   */
  const retryableAssistantId = useMemo(() => {
    const last = messages[messages.length - 1];
    if (!last || last.role !== "assistant") return null;
    const question = messages.length >= 2 ? messages[messages.length - 2] : null;
    return question && question.role === "user" ? last.id : null;
  }, [messages]);
  return (
    <div className="aiw-thread">
      {messages.map((message) => (
        <AiMessageView
          key={message.id}
          message={message}
          // 只有正在流式的那条拿到 stream；其余恒 null（memo 才能 bail out）。
          stream={stream !== null && stream.messageId === message.id ? stream : null}
          busy={busy}
          isLatest={message.role === "assistant" && message.id === latestAssistantId}
          canRetryInPlace={message.role === "assistant" && message.id === retryableAssistantId}
          docsNotice={docsNoticeIds?.includes(message.id) ?? false}
          onQuickAction={onQuickAction}
          onRetryInPlace={onRetryInPlace}
          onRegenerate={onRegenerate}
          onEditPrompt={onEditPrompt}
          onCopy={onCopy}
          onCopyAsLake={onCopyAsLake}
          onPublish={onPublish}
          onSaveQuickNote={onSaveQuickNote}
        />
      ))}
    </div>
  );
});
