/**
 * AI 写作 · 单条消息：右侧用户气泡 / 左侧助手正文。
 *
 * 流式与完成态都使用共用 Markdown 渲染器。
 */
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, Feather, FilePlus2, Pencil, RefreshCw, RotateCcw } from "lucide-react";
import { MarkdownView } from "../../components/ui/markdown/MarkdownView";
import { Popover } from "../../components/ui/Overlay";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { unwrapMarkdownFence } from "../../lib/markdown/unwrapMarkdownFence";
import { AiThinkingBlock } from "./AiThinkingBlock";
import { FileKindIcon } from "../bitable/FileKindIcon";
import { aiWritingAttachmentKey, isAiWritingLocalAttachment, type AiWritingMessage } from "../../core/aiWriting";
import { formatDateTime } from "../../core/dateFormat";
import { aiWritingAttachmentUrl, aiWritingLocalImageUrl, formatAttachmentBytes } from "./aiWritingAttachments";
import { openImagePreview } from "../editor/imagePreview";
import type { AiWritingStream } from "./useAiWriting";
import type { AiAssetRef } from "../../core/aiProviders";
import { ChatPromptEditor } from "../../lib/chat/ChatPromptEditor";
import { AI_WRITING_QUICK_ACTIONS } from "./aiWritingPrompts";

export interface AiMessageViewProps {
  message: AiWritingMessage;
  stream: AiWritingStream | null;
  busy: boolean;
  /** A3/A5：是否为最新一条助手回复（操作条常显 + 快捷改写 / 追问只给它）。 */
  isLatest?: boolean;
  /** A4：本轮资料超出预算的脚注（发送后由现有解析结果给出）。 */
  docsNotice?: boolean;
  /** A5：快捷改写 / 追问 → 写入输入框（不自动发送）。 */
  onQuickAction?: (prompt: string) => void;
  /** A10（第三轮反馈：按钮显示「重试」）：仅最新一条助手回复（且是最后一条消息）可重试覆盖。 */
  canRetryInPlace?: boolean;
  /** A10：重试覆盖当前回复（由父级弹确认后调用 controller.retryInPlace）。 */
  onRetryInPlace?: (id: string) => void;
  onRegenerate: (id: string) => void;
  onEditPrompt: (id: string, text: string) => Promise<boolean>;
  onCopy: (content: string) => void;
  /** 复制为 Lake（Markdown → 内核剪贴板负载；与文档 AI 弹窗同一能力，内核来源由父级解析）。 */
  onCopyAsLake: (content: string) => Promise<boolean>;
  onPublish: (content: string) => void;
  onSaveQuickNote: (content: string) => void;
}

function durationLabel(ms: number): string {
  const seconds = ms / 1000;
  return "（用时 " + (seconds >= 10 ? seconds.toFixed(1) : seconds.toFixed(2)) + " 秒）";
}

/**
 * **memo 边界（261116 P1-2）**：流式期间父级每个 delta 都会重渲染，但如果历史消息拿到的
 * props 完全相等（message 同引用、stream=null、busy 不变、回调稳定），这里直接 bail out。
 * 调用约定：`stream` 只传给 messageId 命中的那一条（见 AiMessageList），回调必须 useCallback 稳定。
 */
export const AiMessageView = memo(function AiMessageView(props: AiMessageViewProps) {
  const { message, stream, busy, isLatest = false, docsNotice = false, onQuickAction, canRetryInPlace = false, onRetryInPlace, onRegenerate, onEditPrompt, onCopy, onCopyAsLake, onPublish, onSaveQuickNote } = props;
  const [editing, setEditing] = useState(false);
  /** 「复制为 Lake」成功反馈：勾 1200ms 后复原（与文档 AI 弹窗 markCopied 同口径）。 */
  const [lakeCopied, setLakeCopied] = useState(false);
  /** A10：重试确认气泡（覆盖当前回复 = 破坏性动作，先确认再执行；不静默覆盖）。 */
  const [retryAnchor, setRetryAnchor] = useState<HTMLElement | null>(null);
  const retryPop = usePopoverPosition({ open: Boolean(retryAnchor), anchor: retryAnchor, gap: 6, margin: 10, width: 300 });
  const lakeTimerRef = useRef<number | null>(null);
  useEffect(() => () => {
    if (lakeTimerRef.current !== null) window.clearTimeout(lakeTimerRef.current);
  }, []);
  const streaming = stream !== null && stream.messageId === message.id;
  /** 生成中 / 停止中（busy 仍为 true）时关闭确认气泡，动作条整条不渲染。 */
  useEffect(() => {
    if (busy || streaming) setRetryAnchor(null);
  }, [busy, streaming]);
  const content = streaming ? stream.content : message.content;
  // 261224：整篇被模型包成 markdown 代码块时，展示与「复制 / 生成文档 / 保存小记」都用拆壳后的正文。
  const displayContent = useMemo(() => unwrapMarkdownFence(content), [content]);
  if (message.role === "user") {
    const attachRefs = message.attachRefs ?? [];
    // 历史轮里的图片可点开大图：资产图走全尺寸档；本机图片走 /ai-local/<token>（261116 用户反馈：本机图片不能预览）。
    const imagePreviews = attachRefs.flatMap((ref) => {
      const src = isAiWritingLocalAttachment(ref)
        ? aiWritingLocalImageUrl(ref, null)
        : aiWritingAttachmentUrl(ref, null);
      return src ? [{ key: aiWritingAttachmentKey(ref), src }] : [];
    });
    return (
      <div className="aiw-msg aiw-msg--user" data-aiw-message-id={message.id}>
        <div className="aiw-user-block">
          {editing ? (
            <ChatPromptEditor initialText={message.content} fieldClass="ln-input__field" cancelClass="ln-btn ln-btn--ghost"
              submitClass="ln-btn ln-btn--primary" enterSends onCancel={() => setEditing(false)} onSubmit={(text) => onEditPrompt(message.id, text)} />
          ) : <div className="aiw-bubble">{message.content}</div>}
          {attachRefs.length > 0 && (
            <div className="aiw-bubble-attach" aria-label={"随发附件 " + attachRefs.length + " 个"}>
              {attachRefs.map((ref) => {
                const localImage = isAiWritingLocalAttachment(ref) ? aiWritingLocalImageUrl(ref) : null;
                // 本机非图片（文本 / PDF / 未知）仍是文件名 chip（渲染层没有可预览 URL）。
                if (isAiWritingLocalAttachment(ref) && !localImage) {
                  return (
                    <span key={aiWritingAttachmentKey(ref)} className="aiw-bubble-file" title={ref.name}>
                      <FileKindIcon name={ref.name} size={16} className="aiw-bubble-file__icon" />
                      <span className="ln-ellipsis">{ref.name}</span>
                      <span className="aiw-bubble-file__size">{formatAttachmentBytes(ref.size)}</span>
                    </span>
                  );
                }
                // 走到这里 = 资产图或本机图片（上方已 return 本机非图片）。
                const label = ref.name ?? (ref as AiAssetRef).filename;
                const src = localImage ?? aiWritingAttachmentUrl(ref as AiAssetRef);
                return (
                  <button
                    key={aiWritingAttachmentKey(ref)}
                    type="button"
                    className="aiw-bubble-attach__preview"
                    aria-label={"预览附件：" + label}
                    title="点击预览"
                    onClick={() => {
                      const index = imagePreviews.findIndex((item) => item.key === aiWritingAttachmentKey(ref));
                      openImagePreview(imagePreviews.map((item) => ({ src: item.src })), index);
                    }}
                  >
                    <img
                      className="aiw-bubble-attach__img"
                      src={src}
                      alt={label}
                      title={label}
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                );
              })}
            </div>
          )}
          {!editing && <div className="aiw-user-actions">
            <button type="button" className="ln-iconbtn ln-iconbtn--compact" title="复制提问" aria-label="复制提问" onClick={() => onCopy(message.content)}><Copy size={14} /></button>
            <button type="button" className="ln-iconbtn ln-iconbtn--compact" title="编辑提问" aria-label="编辑提问" disabled={busy} onClick={() => setEditing(true)}><Pencil size={14} /></button>
          </div>}
        </div>
      </div>
    );
  }
  /** 空助手消息（崩溃/重启打断了流）：给一句说明，别留一个空气泡。 */
  const interrupted = !busy && !streaming && !content && !message.reasoning && !message.error && !message.stopped;
  /** 复制为 Lake：成功才显示勾（失败静默，不新增 toast 语义）。 */
  const copyAsLake = () => {
    void onCopyAsLake(displayContent).then((ok) => {
      if (!ok) return;
      setLakeCopied(true);
      if (lakeTimerRef.current !== null) window.clearTimeout(lakeTimerRef.current);
      lakeTimerRef.current = window.setTimeout(() => {
        setLakeCopied(false);
        lakeTimerRef.current = null;
      }, 1200);
    });
  };
  const thought = message.thinkingMode === "enabled" ? "已深度思考" : "已思考";
  /** A2：生成中按真实耗时计时（只刷新状态行，不进流式合帧）。 */
  const thinkingLive = streaming && message.thinkingMode === "enabled" && !content;
  const liveLabel = streaming ? (thinkingLive ? "正在深度思考" : "生成中") : undefined;
  const thinkingLabel = streaming
    ? (thinkingLive ? "正在深度思考…" : "生成中…")
    : message.durationMs != null
      ? (content || message.reasoning ? thought : "") + durationLabel(message.durationMs)
      : message.reasoning ? thought : null;
  const createdMs = Date.parse(message.createdAt);
  const startedAt = Number.isFinite(createdMs) ? createdMs : null;
  const responseTime = new Date(createdMs + (message.durationMs ?? 0));

  return (
    <div className={"aiw-msg aiw-msg--assistant" + (isLatest ? " aiw-msg--latest" : "")} data-aiw-message-id={message.id}>
      <div className="aiw-msg__main">
        <AiThinkingBlock reasoning={message.reasoning ?? ""} label={thinkingLabel} live={streaming} liveLabel={liveLabel} startedAt={startedAt} />
        {content && (
          <div className="aiw-answer">
            <MarkdownView source={displayContent} streaming={streaming} />
          </div>
        )}
        {message.stopped && !busy && <p className="aiw-msg__note">已停止生成</p>}
        {interrupted && <p className="aiw-msg__note">生成已中断（应用重启或窗口关闭），可以重新生成。</p>}
        {message.error && !busy && <p className="aiw-msg__error" role="alert">生成失败：{message.error}</p>}
        {!streaming && (content || message.error || interrupted || message.stopped || message.reasoning) && (
          <div className="aiw-msg__footer">
            {!busy && (
              <div className="aiw-actions">
                <button type="button" className="ln-iconbtn ln-iconbtn--compact aiw-actions__icon" title="重新生成（新对话分支）" aria-label="重新生成（新对话分支）" onClick={() => onRegenerate(message.id)}>
                  <RotateCcw size={14} aria-hidden="true" />
                </button>
                {isLatest && canRetryInPlace && onRetryInPlace && (
                  <button
                    type="button"
                    className="ln-btn ln-btn--ghost aiw-actions__btn aiw-retry"
                    title="重试（覆盖当前回复，原回复不保留）"
                    aria-label="重试（覆盖当前回复，原回复不保留）"
                    aria-haspopup="dialog"
                    aria-expanded={Boolean(retryAnchor)}
                    onClick={(event) => setRetryAnchor(retryAnchor ? null : event.currentTarget)}
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    <span>重试</span>
                  </button>
                )}
                {content && (
                  <button type="button" className="ln-iconbtn ln-iconbtn--compact aiw-actions__icon" title="复制" aria-label="复制" onClick={() => onCopy(displayContent)}>
                    <Copy size={14} aria-hidden="true" />
                  </button>
                )}
                {content && (
                  <button
                    type="button"
                    className={"ln-iconbtn ln-iconbtn--compact aiw-actions__icon" + (lakeCopied ? " is-selected" : "")}
                    title="复制为 Lake"
                    aria-label="复制为 Lake"
                    onClick={copyAsLake}
                  >
                    {lakeCopied ? <Check size={14} aria-hidden="true" /> : <span className="aiw-lake-badge" aria-hidden="true">lake</span>}
                  </button>
                )}
                {content && <span className="aiw-actions__sep" aria-hidden="true" />}
                {content && (
                  <>
                    <button type="button" className="ln-btn ln-btn--ghost aiw-actions__btn" onClick={() => onPublish(displayContent)}>
                      <FilePlus2 size={14} aria-hidden="true" />
                      <span>生成文档</span>
                    </button>
                    {/* 「保存到小记」与「生成文档」同级（用户 261110：不要强调成主操作），图标 = 小记空间的 Feather。 */}
                    <button type="button" className="ln-btn ln-btn--ghost aiw-actions__btn" onClick={() => onSaveQuickNote(displayContent)}>
                      <Feather size={14} aria-hidden="true" />
                      <span>保存到小记</span>
                    </button>
                  </>
                )}
              </div>
            )}
            {content && Number.isFinite(responseTime.getTime()) && (
              <time className="aiw-msg__meta" dateTime={responseTime.toISOString()}>{formatDateTime(responseTime, true)}</time>
            )}
          </div>
        )}
        {docsNotice && !streaming && (content || message.error || message.stopped) && (
          <p className="aiw-msg__note aiw-msg__docs-note">部分资料内容超出范围，未纳入</p>
        )}
        {isLatest && canRetryInPlace && onRetryInPlace && (
          <Popover
            open={Boolean(retryAnchor)}
            onDismiss={() => setRetryAnchor(null)}
            label="重试确认"
            style={retryPop.style ?? undefined}
            surfaceRef={retryPop.surfaceRef}
          >
            <div className="aiw-confirm">
              <p className="aiw-confirm__title">覆盖当前回复？</p>
              <p className="aiw-confirm__text">重试会重新生成这条回复并覆盖当前内容，原回复不保留。</p>
              <div className="aiw-confirm__actions">
                <button type="button" className="ln-btn ln-btn--ghost" onClick={() => setRetryAnchor(null)}>取消</button>
                <button
                  type="button"
                  className="ln-btn ln-btn--primary ln-btn--danger"
                  onClick={() => { const id = message.id; setRetryAnchor(null); onRetryInPlace(id); }}
                >
                  重试
                </button>
              </div>
            </div>
          </Popover>
        )}
        {/* A5：快捷改写 / 追问只出现在最新助手回复下方；点击只写入输入框，不自动发送。 */}
        {isLatest && !streaming && !busy && content && onQuickAction && (
          <div className="aiw-quick" aria-label="快捷改写与追问">
            <span className="aiw-quick__label">接着改（填入输入框，可改再发）</span>
            <div className="aiw-quick__chips">
              {AI_WRITING_QUICK_ACTIONS.map((action) => (
                <button
                  key={action.id}
                  type="button"
                  className="ln-chip ln-chip--compact aiw-quick__chip"
                  title={"填入输入框：" + action.label}
                  onClick={() => onQuickAction(action.prompt)}
                >
                  {action.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
});
