/**
 * 移动端 AI 页（261023 P1；会话状态在 aiChatStore，页面只负责渲染与交互）。
 *
 * 关键行为：离开页面不销毁会话（后台流式继续、再进来能看到完整回答）；App 进程结束才清空。
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, ArrowUp, Brain, Camera, Clock, Copy, FileStack, FileText, Image as ImageIcon, MessageCircle, Paperclip, Pencil, Plus, RotateCcw, Sparkles, Square, X } from "lucide-react";
import { bridge } from "../bridge";
import { pushBackHandler } from "../ui/backStack";
import { showToast } from "../ui/toastBus";
import { AiCorpusSheet, type CorpusCandidate } from "./AiCorpusSheet";
import { AiMarkdown } from "./AiMarkdown";
import { AiMessageImages } from "./AiMessageImages";
import { AiHistoryPage } from "./AiHistoryPage";
import { AiImageSheet } from "./AiImageSheet";
import {
  canChooseCorpus,
  selectCorpus,
  type AiCorpusDoc,
  clearAllConversations,
  deleteConversation,
  getSnapshot,
  forkQuestion,
  promptText,
  init,
  listConversations,
  newConversation,
  readConversationDetail,
  openConversation,
  retry,
  send,
  stop,
  subscribe,
  type AiMessage,
} from "./aiChatStore";
import { AI_IMAGES_MAX } from "./aiImages";
import { AI_LOCAL_FILE_ACCEPT, readAiLocalAttachment, type AiPendingAttachment } from "./aiLocalFiles";
import { AI_CORPUS_MAX_CHARS, AI_CORPUS_MAX_DOCS, AI_CORPUS_MIN_CHARS, answerTitle, suggestions } from "./aiSession";
import { DefaultNotebookPickerSheet, type DefaultNotebookOption } from "../settings/DefaultNotebookPickerSheet";
import { libraryNotebooks } from "../notebook/libraryNotebooks";
import { markdownToPlainText } from "../../lib/markdown/parseMarkdown";
import { pickLocalFiles } from "../ui/pickFile";
// takeCameraPhoto 动态引入（点击时才加载，不占 mobile-entry 预算）
import { toastActionError } from "../lib/actionError";
import { isImeConfirming } from "../../core/ime";
import { useStickToBottom } from "../../hooks/useStickToBottom";
import { ChatPromptEditor } from "../../lib/chat/ChatPromptEditor";
import { aiProviderDef, type AiThinkingMode } from "../../core/aiProviders";
import { inferAiProviderId, readAiProviderId } from "./aiProviderPrefs";
import { AI_WRITING_MODES, type AiWritingMode } from "../../core/aiWriting";
import { AiReplyStatus, AiReplyTime } from "./AiReplyMeta";
// 261227：AI 页专用外观随懒 chunk 加载（入口不再静态带入；设置抽屉/更新日志用到 .ai-* 的另一处各自引入）。
import "./ai.css";
import { AI_PAGE_SLEEP_IDLE_MS, canSleepAiPage } from "./aiPageLifecycle";
import { readAiPageSession, writeAiPageDraft, writeAiPageScroll } from "./aiPageSession";

export interface MobileAiPageProps {
  open: boolean;
  onClose: () => void;
  /** 新建了文档/小记后让首页刷新。 */
  onChanged?: () => void;
  /** 261217 修复：懒加载完成、命令式 actions 可用后通知宿主（快捷入口不能只等 aiMounted）。 */
  onReady?: () => void;
  /** 261227 生命周期：隐藏且安全、空闲到阈值后由宿主卸载本页（草稿/滚动由 aiPageSession 恢复）。 */
  onSleep?: () => void;
  /**
   * 261110：作为首页第 5 个分页（底部 Dock 的「AI」）内嵌 —— 不是全屏页、没有返回按钮、
   * 不注册返回栈（返回语义交给首页 tab 切换），根节点也不抢 z-index/inset。
   */
  embedded?: boolean;
}

const modeLabels: Record<AiWritingMode, string> = { chat: "对话写作", docs: "多文档推理" };

export interface MobileAiPageActions {
  openHistory(): void;
  newChat(): void;
  /** 261217：全局搜索命中 AI 对话 → 切到 AI 空间并打开该会话（HomePage 待消费 id 后调用）。 */
  openConversation(id: string): void;
}

export const MobileAiPage = forwardRef<MobileAiPageActions, MobileAiPageProps>(function MobileAiPage(
  { open, onClose, onChanged, onReady, onSleep, embedded = false }, actionsRef,
) {
  const chat = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const [draft, setDraft] = useState(() => readAiPageSession().draft);
  const [corpusOpen, setCorpusOpen] = useState(false);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [imageSheetOpen, setImageSheetOpen] = useState(false);
  const [pendingAttachments, setPendingAttachments] = useState<AiPendingAttachment[]>([]);
  /** 选择器/相机在途计数：在途时保持挂载，避免选完文件时组件已休眠导致附件丢失。 */
  const [pendingPicks, setPendingPicks] = useState(0);
  const pendingRef = useRef<AiPendingAttachment[]>([]);
  pendingRef.current = pendingAttachments;
  const [candidates, setCandidates] = useState<CorpusCandidate[]>([]);
  const [pickedDocs, setPickedDocs] = useState<AiCorpusDoc[]>([]);
  const corpusEpoch = useRef(0);
  const pendingDocReads = useRef(new Set<string>());
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [editingPrompt, setEditingPrompt] = useState<string | null>(null);
  const [thinkingOverride, setThinkingOverride] = useState<{ provider: string; mode: AiThinkingMode }>();
  const provider = useMemo(() => inferAiProviderId(chat.settings?.baseUrl ?? "") ?? readAiProviderId() ?? "", [chat.settings]);
  const thinking = aiProviderDef(provider)?.supportsThinking
    ? (thinkingOverride?.provider === provider ? thinkingOverride.mode : chat.settings?.thinking ?? "disabled")
    : undefined;
  const [showJump, setShowJump] = useState(false);
  /** 261217：AI 回答存为新文档必须先选笔记本（不能落到「默认笔记本」随便一个）；转换期间禁重复点。 */
  const [saveDocDraft, setSaveDocDraft] = useState<{ text: string; question: string } | null>(null);
  const [docNotebooks, setDocNotebooks] = useState<DefaultNotebookOption[]>([]);
  const [docNotebooksBusy, setDocNotebooksBusy] = useState(false);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const lastMessage = chat.messages.at(-1);
  const { scrollToBottom, detach } = useStickToBottom({
    scrollRef: listRef,
    contentSignal: [lastMessage?.id, lastMessage?.text.length, chat.messages.length, chat.busy].join(":"),
    enabled: open,
    threshold: 24,
  });

  useEffect(() => {
    if (!open) return;
    init();
    if (embedded) return () => {};
    return pushBackHandler(() => { onClose(); return true; });
  }, [open, onClose]);

  // 草稿每次变化即写模块级会话：空闲卸载后重进仍能恢复。
  useEffect(() => { writeAiPageDraft(draft); }, [draft]);

  // 阅读位置：滚动态持续记录；隐藏/卸载前（布局 effect cleanup）再落一次最终位置。
  useLayoutEffect(() => {
    if (!open) return;
    const el = listRef.current;
    return () => {
      if (el) {
        const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
        writeAiPageScroll(el.scrollTop, distance <= 24);
      }
    };
  }, [open]);

  // 重新可见/重新挂载：恢复上次阅读位置；原本在底部则交回 useStickToBottom 继续贴底。
  useLayoutEffect(() => {
    if (!open) return;
    const el = listRef.current;
    if (!el) return;
    const saved = readAiPageSession();
    if (!saved.atBottom) {
      detach();
      el.scrollTop = saved.scrollTop;
    }
  }, [open, detach]);

  const safeToSleep = canSleepAiPage({
    open,
    busy: chat.busy,
    pendingAttachmentCount: pendingAttachments.length,
    pendingPickCount: pendingPicks,
    overlayOpen: corpusOpen || actionsOpen || historyOpen || imageSheetOpen,
    editingPrompt: editingPrompt !== null,
    hasSaveDraft: saveDocDraft !== null,
    saving: savingAnswer,
  });
  const onSleepRef = useRef(onSleep);
  onSleepRef.current = onSleep;
  useEffect(() => {
    if (!safeToSleep) return;
    const timer = window.setTimeout(() => onSleepRef.current?.(), AI_PAGE_SLEEP_IDLE_MS);
    return () => window.clearTimeout(timer);
  }, [safeToSleep]);

  // MOB-11：附件 ActionSheet 也是浮层 —— 返回键先关它，不能直接退出整个 AI 页。
  useEffect(() => {
    if (!actionsOpen) return;
    return pushBackHandler(() => { setActionsOpen(false); return true; });
  }, [actionsOpen]);

  const onBodyScroll = useCallback(() => {
    const node = listRef.current;
    if (!node) return;
    const distance = node.scrollHeight - node.scrollTop - node.clientHeight;
    setShowJump(distance >= 24);
    writeAiPageScroll(node.scrollTop, distance <= 24);
  }, []);

  const jumpToBottom = useCallback(() => {
    scrollToBottom();
    setShowJump(false);
  }, [scrollToBottom]);

  const appendAttachments = useCallback((attachments: readonly AiPendingAttachment[]) => {
    setPendingAttachments((previous) => [...previous, ...attachments].slice(0, AI_IMAGES_MAX));
  }, []);

  const attachmentEpoch = useRef(0);
  const addPickedFiles = useCallback(async (files: readonly File[], epoch: number) => {
    if (epoch !== attachmentEpoch.current) return;
    const room = Math.max(0, AI_IMAGES_MAX - pendingRef.current.length);
    if (files.length > room) showToast("一次最多添加 " + AI_IMAGES_MAX + " 个附件");
    const picked: AiPendingAttachment[] = [];
    for (const file of files.slice(0, room)) {
      try {
        picked.push(await readAiLocalAttachment(file));
      } catch (error) {
        if (epoch === attachmentEpoch.current) toastActionError("读取附件", error);
      }
    }
    if (epoch !== attachmentEpoch.current || !picked.length) return;
    appendAttachments(picked);
    scrollToBottom();
  }, [appendAttachments, scrollToBottom]);

  const pickAttachments = (accept: string) => {
    const epoch = attachmentEpoch.current;
    setActionsOpen(false);
    setPendingPicks((count) => count + 1);
    void pickLocalFiles(accept)
      .then((files) => addPickedFiles(files, epoch))
      .finally(() => setPendingPicks((count) => Math.max(0, count - 1)));
  };

  const closeCorpus = useCallback(() => {
    corpusEpoch.current += 1;
    pendingDocReads.current.clear();
    setCorpusOpen(false);
  }, []);

  // 261227：切走/被工作区覆盖时收起瞬时弹层（不把菜单带到别的空间）；未发送附件与草稿保留。
  useEffect(() => {
    if (open) return;
    setHistoryOpen(false);
    setImageSheetOpen(false);
    setActionsOpen(false);
    closeCorpus();
  }, [open, closeCorpus]);

  const openCorpus = useCallback(() => {
    const epoch = ++corpusEpoch.current;
    const current = getSnapshot();
    const selected = current.corpus.filter((doc) => current.sendIds.includes(doc.id));
    const selectedRows: CorpusCandidate[] = selected.map((doc) => ({ id: doc.id, title: doc.title, chars: doc.totalChars }));
    setPickedDocs(selected);
    setCandidates(selectedRows);
    setCorpusOpen(true);
    if (!canChooseCorpus(current)) return;
    void bridge.getHomeSnapshot().then((home) => {
      if (epoch !== corpusEpoch.current) return;
      const known = new Set(selectedRows.map(({ id }) => id));
      setCandidates(selectedRows.concat(home.notes.filter((note) => !note.isPurged && !known.has(note.id))
        .map((note) => ({ id: note.id, title: note.title, chars: null }))));
    }).catch(() => {
      if (epoch === corpusEpoch.current) showToast("读取文档列表失败", { type: "error" });
    });
  }, []);

  const toggleCorpusDoc = useCallback(async (id: string) => {
    if (pendingDocReads.current.has(id)) return;
    if (pickedDocs.some((doc) => doc.id === id)) {
      setPickedDocs((previous) => previous.filter((doc) => doc.id !== id));
      return;
    }
    if (pickedDocs.length + pendingDocReads.current.size >= AI_CORPUS_MAX_DOCS) {
      showToast("最多选 " + AI_CORPUS_MAX_DOCS + " 篇资料");
      return;
    }
    const epoch = corpusEpoch.current;
    pendingDocReads.current.add(id);
    setCandidates((previous) => previous.map((row) => row.id === id ? { ...row, loading: true } : row));
    try {
      const doc = await bridge.aiReadDocText(id);
      if (epoch !== corpusEpoch.current) return;
      const reason = !doc ? "无法读取文档正文" : doc.totalChars < AI_CORPUS_MIN_CHARS ? "文档内容太少" : undefined;
      if (doc && !reason) setPickedDocs((previous) => [...previous, { ...doc, text: doc.text.slice(0, AI_CORPUS_MAX_CHARS), kind: "note" }]);
      setCandidates((previous) => previous.map((row) => row.id === id
        ? { ...row, loading: false, chars: doc?.totalChars ?? null, disabledReason: reason } : row));
    } catch (error) {
      if (epoch !== corpusEpoch.current) return;
      setCandidates((previous) => previous.map((row) => row.id === id ? { ...row, loading: false } : row));
      toastActionError("读取文档", error);
    } finally {
      if (epoch === corpusEpoch.current) pendingDocReads.current.delete(id);
    }
  }, [pickedDocs]);

  const startConversation = useCallback(async (mode: AiWritingMode, keepDraft = false) => {
    attachmentEpoch.current += 1;
    closeCorpus();
    setImageSheetOpen(false);
    setActionsOpen(false);
    setEditingPrompt(null);
    setPendingAttachments([]);
    if (!keepDraft) setDraft("");
    await newConversation(mode);
  }, [closeCorpus]);

  useImperativeHandle(actionsRef, () => ({
    openHistory: () => setHistoryOpen(true),
    newChat: () => { void startConversation("chat"); },
    openConversation: (id: string) => {
      attachmentEpoch.current += 1;
      closeCorpus();
      setImageSheetOpen(false);
      setActionsOpen(false);
      setEditingPrompt(null);
      setPendingAttachments([]);
      setDraft("");
      void openConversation(id);
    },
  }), [startConversation, closeCorpus]);

  // 懒 chunk 加载完并挂上 actionsRef 后通知宿主（useImperativeHandle 是 layout effect，先于本 effect 执行）。
  useEffect(() => { onReady?.(); }, [onReady]);

  const sendDraft = useCallback(async () => {
    const question = draft.trim();
    if (!question || chat.busy) return;
    scrollToBottom();
    const outcome = await send(question, { attachments: pendingAttachments, thinking });
    if (!outcome.ok) {
      if (outcome.reason) showToast(outcome.reason, { type: "error" });
      return;
    }
    setDraft((current) => current === draft ? "" : current);
    setPendingAttachments((current) => current === pendingAttachments ? [] : current);
  }, [chat.busy, draft, pendingAttachments, scrollToBottom, thinking]);

  const questionBefore = useCallback((index: number): string => {
    for (let i = index - 1; i >= 0; i -= 1) if (chat.messages[i].role === "user") return chat.messages[i].text;
    return "";
  }, [chat.messages]);

  const copyAnswer = useCallback(async (text: string) => {
    try { await navigator.clipboard.writeText(text); showToast("已复制"); }
    catch { showToast("复制失败", { type: "error" }); }
  }, []);

  /** AI 回答是 Markdown 文本：落库前必须走与桌面同源的 md→Lake 管线（不能把 ** / ## 直接当正文）。 */
  const convertAnswerToLake = useCallback(async (text: string): Promise<string> => {
    const { convertMarkdownToLake } = await import("../../features/import/markdownImportPipeline");
    const converted = await convertMarkdownToLake({ markdown: text, convertTimeoutMs: 60_000 });
    return converted.body;
  }, []);

  const openSaveDocPicker = useCallback((text: string, question: string) => {
    if (savingAnswer) return;
    setSaveDocDraft({ text, question });
    setDocNotebooksBusy(true);
    void bridge.getHomeSnapshot().then((home) => {
      setDocNotebooks(libraryNotebooks(home.treeNodes).map((node) => ({ id: node.id, title: node.title || "未命名" })));
    }).catch((error) => { toastActionError("读取笔记本", error); setSaveDocDraft(null); })
      .finally(() => setDocNotebooksBusy(false));
  }, [savingAnswer]);

  const saveAsDocTo = useCallback(async (notebookId: string) => {
    const draft = saveDocDraft;
    if (!draft || savingAnswer) return;
    setSaveDocDraft(null);
    setSavingAnswer(true);
    try {
      const title = answerTitle(draft.question);
      const body = await convertAnswerToLake(draft.text);
      const note = await bridge.createNote(title, notebookId);
      await bridge.saveNote(note.id, title, body, notebookId);
      showToast("已存为新文档《" + title + "》");
      onChanged?.();
    } catch (error) {
      toastActionError("保存", error);
    } finally {
      setSavingAnswer(false);
    }
  }, [saveDocDraft, savingAnswer, convertAnswerToLake, onChanged]);

  const saveAsQuickNote = useCallback(async (text: string) => {
    if (savingAnswer) return;
    setSavingAnswer(true);
    try {
      const body = await convertAnswerToLake(text);
      await bridge.createQuickNote(markdownToPlainText(text).trim() || text, body);
      showToast("已存为小记");
      onChanged?.();
    } catch (error) { toastActionError("保存", error); }
    finally { setSavingAnswer(false); }
  }, [savingAnswer, convertAnswerToLake, onChanged]);

  if (!open) return null;

  const docsMode = chat.mode === "docs";
  const docCount = chat.sendIds.length;
  const canEditCorpus = canChooseCorpus(chat);
  const hasContext = chat.corpus.some((doc) => chat.sendIds.includes(doc.id) && doc.text.trim());
  const canSend = chat.enabled && draft.trim().length > 0;

  return (
    <div className={"mobile-ai-page" + (embedded ? " mobile-ai-page--embedded" : "")} role={embedded ? "region" : "dialog"} aria-modal={embedded ? undefined : true} aria-label="AI 助手">
      {!embedded && (
        <header className="toolbar toolbar--border mobile-topbar" data-mb-topbar data-edge="overlay" data-size="regular">
          <button type="button" className="mb-iconbtn" onClick={onClose} aria-label="返回"><ArrowLeft size={20} /></button>
          <button type="button" className="mb-iconbtn" onClick={() => setHistoryOpen(true)} aria-label="历史对话"><Clock size={20} /></button>
          <span className="mobile-topbar-title">AI 写作</span>
          <button type="button" className="mb-iconbtn" onClick={() => void startConversation("chat")} aria-label="新对话"><Plus size={20} /></button>
        </header>
      )}

      <div className="mb-segment ai-modes" role="group" aria-label="对话模式">
        {AI_WRITING_MODES.map((mode) => {
          const selected = chat.mode === mode;
          const Icon = mode === "chat" ? MessageCircle : FileStack;
          return (
            <button key={mode} type="button" className={"mb-segment__item ai-mode" + (selected ? " is-active" : "")}
              aria-pressed={selected} disabled={chat.busy && !selected}
              onClick={() => {
                if (!selected) void startConversation(mode, chat.messages.length === 0);
              }}>
              <Icon size={16} aria-hidden="true" />
              {modeLabels[mode]}
            </button>
          );
        })}
      </div>

      {!chat.enabled && (
        <div className="ai-banner" role="status">
          AI 助手已关闭，请在设置中开启。
        </div>
      )}

      <div className="ai-body" ref={listRef} onScroll={onBodyScroll}>
        {chat.messages.length === 0 ? (
          <div className="ai-empty">
            <span className="ai-empty__logo" aria-hidden="true"><Sparkles size={24} /></span>
            <h1 className="ai-empty__title">想让我帮你做点什么？</h1>
            {(!docsMode || hasContext) && <div className="ai-sugg">
              {suggestions(docsMode, docCount).map((text) => (
                <button key={text} type="button" className="mb-btn mb-btn--secondary mb-btn--sm" onClick={() => { setDraft(text); inputRef.current?.focus(); }}>{text}</button>
              ))}
            </div>}
          </div>
        ) : (
          <div className="ai-thread">
            {chat.messages.map((message: AiMessage, index: number) => message.role === "user" ? (
              <div key={message.id} className="ai-msg ai-msg--user">
                {editingPrompt === message.id
                  ? <ChatPromptEditor initialText={promptText(message)} fieldClass="mb-input__field" cancelClass="mb-btn mb-btn--ghost"
                    submitClass="mb-btn mb-btn--primary" onCancel={() => setEditingPrompt(null)} onSubmit={async (text) => {
                      scrollToBottom();
                      const outcome = await forkQuestion(message.id, text, thinking);
                      if (!outcome.ok && outcome.reason) showToast(outcome.reason, { type: "error" });
                      return outcome.ok;
                    }} />
                  : promptText(message) && <div className="ai-bubble">{promptText(message)}</div>}
                {message.images && message.images.length > 0 && (
                  <AiMessageImages conversationId={chat.conversationId} images={message.images} />
                )}
                {message.files?.map(({ name }, index) => (
                  <span key={index} className="ai-file-label"><Paperclip size={14} aria-hidden="true" />{name}</span>
                ))}
                {editingPrompt !== message.id && <div className="ai-prompt-actions">
                  <button type="button" className="mb-iconbtn mb-tap" aria-label="复制提问" onClick={() => void copyAnswer(promptText(message))}><Copy size={16} /></button>
                  <button type="button" className="mb-iconbtn mb-tap" aria-label="编辑提问" disabled={chat.busy} onClick={() => setEditingPrompt(message.id)}><Pencil size={16} /></button>
                </div>}
              </div>
            ) : (
              <div key={message.id} className="ai-msg ai-msg--assistant">
                <div className="ai-msg__main">
                  <AiReplyStatus message={message} />
                  {message.error ? <div className="ai-error">{message.error.message}</div> : <AiMarkdown text={message.text} streaming={message.streaming} />}
                  {message.stopped && <div className="ai-stopped">已停止</div>}
                  {!message.streaming && (message.text || message.error) && (
                    <div className="ai-actions">
                      {message.text && <button type="button" className="mb-btn mb-btn--ghost mb-btn--sm" onClick={() => void copyAnswer(message.text)}>复制</button>}
                      {message.text && <button type="button" className="mb-btn mb-btn--ghost mb-btn--sm" disabled={savingAnswer} onClick={() => openSaveDocPicker(message.text, questionBefore(index))}>存为新文档</button>}
                      {message.text && <button type="button" className="mb-btn mb-btn--ghost mb-btn--sm" disabled={savingAnswer} onClick={() => void saveAsQuickNote(message.text)}>存为小记</button>}
                      <button type="button" className="mb-iconbtn mb-tap" aria-label="重新生成" disabled={chat.busy} onClick={() => {
                        scrollToBottom();
                        void retry(message.id, thinking).then((outcome) => {
                          if (!outcome.ok && outcome.reason) showToast(outcome.reason, { type: "error" });
                        });
                      }}><RotateCcw size={16} /></button>
                      <AiReplyTime completedAt={message.completedAt} />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>


      {showJump && (
        <button type="button" className="ai-jump" onClick={jumpToBottom}>回到底部</button>
      )}

      <div className="ai-composer">
        {pendingAttachments.length > 0 && (
          <div className="ai-thumbrow">
            {pendingAttachments.map((attachment) => attachment.kind === "file" ? (
              <span key={attachment.id} className="ai-file-label">
                <Paperclip size={14} aria-hidden="true" /><span className="mb-ellipsis">{attachment.name}</span>
                <button type="button" className="mb-iconbtn mb-iconbtn--compact" aria-label={"移除 " + attachment.name}
                  onClick={() => setPendingAttachments((prev) => prev.filter((item) => item.id !== attachment.id))}><X size={14} /></button>
              </span>
            ) : (
              <div key={attachment.id} className="ai-thumb">
                {attachment.dataUrl ? <img src={attachment.dataUrl} alt="" /> : <span className="ai-thumb__placeholder" />}
                <button type="button" className="ai-thumb__rm" aria-label="移除图片"
                  onClick={() => setPendingAttachments((prev) => prev.filter((item) => item.id !== attachment.id))}>×</button>
              </div>
            ))}
          </div>
        )}
        <span className="ai-composer__input">
          <textarea
            rows={1}
            ref={inputRef}
            aria-label="向 AI 提问"
            value={draft}
            placeholder={chat.enabled ? "发消息…" : undefined}
            disabled={!chat.enabled}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter" && !isImeConfirming(event) && (event.ctrlKey || event.metaKey)) { event.preventDefault(); void sendDraft(); } }}
          />
        </span>
        {/* 261217 DeepSeek 移动端样式：输入卡里「顶部输入 + 底部一行」——左 = 深度思考 / 文档 pill，右 = ＋ / 发送。
            没有语音 ⇒ 最右的语音位就是发送（忙碌时变停止）；深度思考默认关（见 thinking 默认 disabled）。 */}
        <div className="ai-composer__bar">
          <div className="ai-composer__tools">
            {thinking !== undefined && <button type="button" className="mb-btn mb-btn--secondary mb-btn--sm ai-tool-pill ai-think-toggle" aria-pressed={thinking === "enabled"} disabled={chat.busy}
              onClick={() => setThinkingOverride({ provider, mode: thinking === "enabled" ? "disabled" : "enabled" })}><Brain size={16} />深度思考</button>}
            {docsMode && (
              <button type="button" className="mb-btn mb-btn--secondary mb-btn--sm ai-tool-pill" onClick={openCorpus}>
                <FileText size={16} aria-hidden="true" />
                {hasContext ? "已选 " + docCount + " 篇" : "选择文档"}
              </button>
            )}
          </div>
          <div className="ai-composer__actions">
            <button type="button" className="ai-round" onClick={() => setActionsOpen(true)}
              aria-label="添加附件" aria-expanded={actionsOpen} disabled={chat.busy}><Plus size={20} /></button>
            <button
              type="button"
              className={"ai-round ai-round--primary" + (chat.busy ? " is-stop" : "")}
              aria-label={chat.busy ? "停止" : "发送"}
              disabled={!chat.busy && !canSend}
              onClick={() => { if (chat.busy) void stop(); else void sendDraft(); }}
            >
              {chat.busy ? <Square size={16} /> : <ArrowUp size={18} />}
            </button>
          </div>
        </div>
      </div>

      {/* 261217：存为新文档先选笔记本（不再默认落到任意一本）。 */}
      <DefaultNotebookPickerSheet
        open={saveDocDraft !== null}
        notebooks={docNotebooks}
        currentId={null}
        busy={docNotebooksBusy || savingAnswer}
        title="选择笔记本"
        onPick={(notebookId) => void saveAsDocTo(notebookId)}
        onClose={() => { if (!savingAnswer) setSaveDocDraft(null); }}
      />

      <AiHistoryPage
        generating={chat.busy}
        open={historyOpen}
        onClose={() => setHistoryOpen(false)}
        onList={listConversations}
        onDetail={readConversationDetail}
        onContinue={async (id) => {
          attachmentEpoch.current += 1;
          closeCorpus();
          setDraft("");
          setPendingAttachments([]);
          setEditingPrompt(null);
          return openConversation(id);
        }}
        onDelete={deleteConversation}
        onClearAll={clearAllConversations}
      />
      <AiImageSheet
        open={imageSheetOpen}
        used={pendingAttachments.length}
        selectedAssets={new Set(pendingAttachments.flatMap((file) => file.kind === "asset" ? [file.noteId + "/" + file.filename] : []))}
        onConfirm={(images) => { appendAttachments(images); setImageSheetOpen(false); }}
        onClose={() => setImageSheetOpen(false)}
      />
      <AiCorpusSheet
        open={corpusOpen}
        candidates={candidates}
        selectedIds={pickedDocs.map((doc) => doc.id)}
        editable={canEditCorpus}
        onToggle={(id) => void toggleCorpusDoc(id)}
        onStart={() => {
          if (canEditCorpus) selectCorpus(pickedDocs);
          closeCorpus();
        }}
        onClose={closeCorpus}
      />

      {actionsOpen && (
        <>
          <div className="mb-scrim" data-prevent-swipe onClick={() => setActionsOpen(false)} aria-hidden="true" />
          <div className="mb-actionsheet is-open" role="dialog" aria-modal="true" aria-label="附件">
            <div className="mb-actionsheet__group">
              <button type="button" className="mb-actionsheet__item" onClick={() => { setActionsOpen(false); setImageSheetOpen(true); }}>
                <FileStack size={18} />从文档里选附件
              </button>
              <button type="button" className="mb-actionsheet__item" onClick={() => pickAttachments(AI_LOCAL_FILE_ACCEPT)}><Paperclip size={18} />从本机选择文件</button>
              <button type="button" className="mb-actionsheet__item" onClick={() => {
                const epoch = attachmentEpoch.current;
                setActionsOpen(false);
                setPendingPicks((count) => count + 1);
                void import("../native/cameraCapture").then((m) => m.takeCameraPhoto())
                  .then((file) => addPickedFiles(file ? [file] : [], epoch))
                  .finally(() => setPendingPicks((count) => Math.max(0, count - 1)));
              }}>
                <Camera size={18} />拍照
              </button>
              <button type="button" className="mb-actionsheet__item" onClick={() => pickAttachments("image/*")}>
                <ImageIcon size={18} />相册
              </button>
            </div>
            <button type="button" className="mb-actionsheet__cancel" onClick={() => setActionsOpen(false)}>取消</button>
          </div>
        </>
      )}
    </div>
  );
});
