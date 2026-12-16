import { Atom, ChevronRight } from "lucide-react";
import { formatDateTime } from "../../core/dateFormat";
import { AiMarkdown } from "./AiMarkdown";
import type { StoredAiMessage } from "./aiConversationPersist";

export function AiReplyStatus({ message }: { message: StoredAiMessage & { streaming?: boolean } }) {
  if (!message.streaming && message.durationMs === undefined) return null;
  const deep = message.thinkingMode === "enabled";
  const duration = message.durationMs === undefined ? "" : "（用时 " + (message.durationMs / 1000).toFixed(1) + " 秒）";
  const status = message.streaming ? (deep && !message.text ? "正在深度思考…" : "生成中…") : (deep ? "已深度思考" : "已思考") + duration;
  const label = <><Atom size={14} aria-hidden="true" />{status}</>;
  return message.reasoning ? (
    <details className="ai-reply-reasoning">
      <summary className="ai-reply-status">{label}<ChevronRight size={12} aria-hidden="true" /></summary>
      <AiMarkdown text={message.reasoning} />
    </details>
  ) : <div className="ai-reply-status" role={message.streaming ? "status" : undefined}>{label}</div>;
}

export function AiReplyTime({ completedAt }: { completedAt: string | undefined }) {
  if (!completedAt) return null;
  return <time className="ai-reply-time" dateTime={completedAt}>{formatDateTime(new Date(completedAt), true)}</time>;
}
