/**
 * AI 写作空间（桌面，v1）：左栏历史 + 主区对话。
 *
 * 对话页面的整体布局与交互模仿 DeepSeek 开源的 chat-demo 项目（MIT）：
 *   https://github.com/deepseek-ai/chat-demo
 * （Markdown 解析/流式渲染的来源同见 src/lib/markdown/ 对应文件头。）
 *
 * 语雀同款交互；落点全部本地：
 * - 会话/消息 = 本地 SQLite（不进 S3）；
 * - 生成文档 = 选知识库（笔记本）→ Markdown 转 Lake 正文 → 新建文档；
 * - 保存到小记 = 既有小记（含正文转换）；复制 = 复制 Markdown 原文。
 */
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowDown, FileStack, MessageCircle, MessageCirclePlus, PanelLeftClose, PanelLeftOpen, Settings2 } from "lucide-react";
import type { TreeNode } from "../../lib/types";
import { native } from "../../lib/native";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { convertAiMarkdown } from "./convertAiMarkdown";
import { copyMarkdownAsLakeFromAnywhere } from "../ai/aiLakeCopyAction";
import { markdownToPlainText } from "../../lib/markdown/parseMarkdown";
import { isSaveConflict } from "../../lib/types";
import { aiWritingTitleFrom } from "../../core/aiWriting";
import { AiWritingSidebar } from "./AiWritingSidebar";
import { AiComposer } from "./AiComposer";
import { AiMessageList } from "./AiMessageList";
import { PublishDocDialog } from "../../components/app/PublishDocDialog";
import { selectableNotebooks, toggleDocRef } from "./aiWritingDocs";
import { SaveQuickNoteDialog } from "./SaveQuickNoteDialog";
import { AI_WRITING_SUGGESTIONS, aiWritingChatTitle, aiWritingDocsTitle, featuredAiWritingSuggestions } from "./aiWritingPrompts";
import { useAiWriting } from "./useAiWriting";
import { useStickToBottom } from "../../hooks/useStickToBottom";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { loadPinnedIds, prunePinnedIds, savePinnedIds, togglePinnedId } from "./aiWritingPins";
import { subscribeAiWritingHistory } from "./aiWritingHistoryTransfer";
import { AiWritingDialogueNav } from "./AiWritingDialogueNav";
import { AiDocPicker } from "./AiDocPicker";
import { Popover } from "../../components/ui/Overlay";
import { SplitPane } from "../../components/ui/SplitPane";

const SIDEBAR_COLLAPSED_KEY = "lakex-local-notes-v3.aiwriting.sidebar-collapsed";

/** 「生成文档」的默认标题：首行摘要；摘要为空/兜底文案时用固定名。 */
function publishTitleOf(markdown: string): string {
  const title = aiWritingTitleFrom(markdown);
  return title && title !== "新的对话" ? title : "AI 生成文档";
}

export interface AiWritingWorkspaceProps {
  active: boolean;
  treeNodes: readonly TreeNode[];
  /** 261221：左上工作区菜单 + 云同步/磁盘状态由 App 通过这个槽注入。 */
  topbarLeading?: ReactNode;
  /** 261217/261218：顶栏最右侧 = 全文搜索 + 云同步。 */
  topbarTrailing?: ReactNode;
  /** 261217：全局搜索命中 AI 写作会话时由 App 传入；消费一次并回调 onPendingOpenConversationConsumed。 */
  pendingOpenConversationId?: string | null;
  onPendingOpenConversationConsumed?: () => void;
  onOpenSettings: () => void;
  onNotice: (text: string, action?: { label: string; onClick: () => void }) => void;
  onOpenNote: (noteId: string) => void;
}

export function AiWritingWorkspace({ active, treeNodes, topbarLeading, topbarTrailing, pendingOpenConversationId, onPendingOpenConversationConsumed, onOpenSettings, onNotice, onOpenNote }: AiWritingWorkspaceProps) {
  const controller = useAiWriting({ active, onNotice });
  /** 261217：搜索结果打开会话 = App 设 pending id → 这里消费一次 → 回调清 pending。 */
  const consumedPendingOpenIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingOpenConversationId) { consumedPendingOpenIdRef.current = null; return; }
    if (consumedPendingOpenIdRef.current === pendingOpenConversationId) return;
    consumedPendingOpenIdRef.current = pendingOpenConversationId;
    controller.selectConversation(pendingOpenConversationId);
    onPendingOpenConversationConsumed?.();
  }, [pendingOpenConversationId, onPendingOpenConversationConsumed, controller.selectConversation]);
  const sidebarId = useId();
  const sidebarToggleRef = useRef<HTMLButtonElement>(null);
  const focusSidebarToggle = useRef(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === "1"; } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed ? "1" : "0"); } catch { /* 设备偏好不可写。 */ }
  }, [sidebarCollapsed]);
  useLayoutEffect(() => {
    if (!focusSidebarToggle.current) return;
    focusSidebarToggle.current = false;
    sidebarToggleRef.current?.focus({ preventScroll: true });
  }, [sidebarCollapsed]);
  /** 置顶会话（设备本地偏好；261110 用户定稿：搜索 + 置顶，不做对话分组）。 */
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedIds());
  useEffect(() => {
    // 会话被删后剪掉幽灵置顶；列表尚未加载出来时不动（避免启动瞬间把置顶清空）。
    if (controller.conversations.length === 0) return;
    setPinnedIds((prev) => {
      const next = prunePinnedIds(prev, new Set(controller.conversations.map((item) => item.id)));
      if (next.length !== prev.length) savePinnedIds(next);
      return next;
    });
  }, [controller.conversations]);
  const togglePin = useCallback((id: string) => {
    setPinnedIds((prev) => {
      const next = togglePinnedId(prev, id);
      savePinnedIds(next);
      return next;
    });
  }, []);
  const { reloadHistory, resetHistoryView } = controller;
  useEffect(() => subscribeAiWritingHistory((cleared) => {
    setPinnedIds(loadPinnedIds());
    if (cleared) resetHistoryView();
    else if (active) void reloadHistory().catch((error) => onNotice(getNativeErrorMessage(error) || "读取历史记录失败"));
  }), [active, onNotice, reloadHistory, resetHistoryView]);

  /** A7：空态「更多建议」气泡（完整清单仍可达，不全堆在空态里）。 */
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const morePos = usePopoverPosition({ open: Boolean(moreAnchor), anchor: moreAnchor, gap: 6, margin: 10, width: 360 });
  /** A7：docs 空态未选文档时的「选择文档」主操作锚点。 */
  const [emptyDocAnchor, setEmptyDocAnchor] = useState<HTMLElement | null>(null);
  /** A5：快捷改写 / 追问写入输入框后聚焦输入框（值变化触发一次）。 */
  const [composerFocusKey, setComposerFocusKey] = useState(0);
  const activeConversationId = controller.activeConversation?.id ?? null;
  useEffect(() => {
    setMoreAnchor(null);
    setEmptyDocAnchor(null);
  }, [activeConversationId, active, controller.mode, controller.docRefs.length]);
  const { appendInput } = controller;
  const applyQuickAction = useCallback((prompt: string) => {
    appendInput(prompt);
    setComposerFocusKey((key) => key + 1);
  }, [appendInput]);
  /** A9：完整首条提问检索（IPC 提问检索 / native.aiWritingSearch）；回调保持稳定，避免侧栏防抖 effect 重跑。 */
  const searchQuestions = useCallback((query: string) => native.aiWritingSearch(query), []);
  /** A7：chat 空态默认 6 个、docs 选好资料后 4 个；docs 未选文档 = 空（先给「选择文档」主操作）。 */
  const featuredSuggestions = useMemo(
    () => featuredAiWritingSuggestions(controller.mode, controller.docRefs.length > 0),
    [controller.mode, controller.docRefs.length],
  );

  const [publish, setPublish] = useState<{ open: boolean; content: string; busy: boolean; error: string | null }>({ open: false, content: "", busy: false, error: null });
  const [quickNote, setQuickNote] = useState<{ open: boolean; content: string; busy: boolean; error: string | null }>({ open: false, content: "", busy: false, error: null });
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  /** 转换在途的取消句柄（弹窗「取消」/关闭要真的停下来，别把内核队列堵住）。 */
  const publishAbortRef = useRef<AbortController | null>(null);
  const quickNoteAbortRef = useRef<AbortController | null>(null);

  // 流式/新消息时贴底（P2）：原来的 nearBottom 近似已删，统一复用 useStickToBottom
  // （来源 https://github.com/deepseek-ai/chat-demo 的 MessageList；阈值 80px、用户上滚立即脱离、回到底部重新吸附，
  //  监听器 passive、卸载时清 ResizeObserver/事件）。这里只提供滚动容器与内容信号。
  const lastMessage = controller.messages[controller.messages.length - 1];
  const stickSignal = [
    controller.activeConversation?.id ?? "",
    controller.messages.length,
    lastMessage?.content.length ?? 0,
    controller.stream?.content.length ?? 0,
    controller.busy ? 1 : 0,
  ].join(":");
  const { scrollToBottom } = useStickToBottom({ scrollRef, contentSignal: stickSignal, enabled: active });
  useEffect(() => { setAwayFromBottom(false); }, [controller.activeConversation?.id]);

  const title = useMemo(() => {
    if (controller.mode === "docs") return aiWritingDocsTitle(controller.docRefs);
    return aiWritingChatTitle(controller.providerLabel);
  }, [controller.mode, controller.docRefs, controller.providerLabel]);

  const copyContent = useCallback((content: string) => {
    void navigator.clipboard.writeText(content)
      .then(() => onNotice("复制完成"))
      .catch(() => onNotice("复制失败，请手动选择文本"));
  }, [onNotice]);
  /** 复制为 Lake：与文档 AI 弹窗同一能力（内核来源由 copyMarkdownAsLakeFromAnywhere 解析）。 */
  const copyAsLake = useCallback((content: string) => copyMarkdownAsLakeFromAnywhere(content), []);
  /** 消息行回调必须稳定，AiMessageList/AiMessageView 的 memo 才有意义（261116 P1-2）。 */
  const openPublish = useCallback((content: string) => setPublish({ open: true, content, busy: false, error: null }), []);
  const openQuickNote = useCallback((content: string) => setQuickNote({ open: true, content, busy: false, error: null }), []);

  const closePublish = useCallback(() => {
    publishAbortRef.current?.abort();
    publishAbortRef.current = null;
    setPublish({ open: false, content: "", busy: false, error: null });
  }, []);

  const closeQuickNote = useCallback(() => {
    quickNoteAbortRef.current?.abort();
    quickNoteAbortRef.current = null;
    setQuickNote({ open: false, content: "", busy: false, error: null });
  }, []);

  /** 生成文档：标题由弹窗传入（用户 261110 可编辑），空标题回落到回答摘要。 */
  const publishDoc = useCallback(async (notebookId: string, nextTitle?: string) => {
    setPublish((prev) => ({ ...prev, busy: true, error: null }));
    const controller = new AbortController();
    publishAbortRef.current = controller;
    try {
      const markdown = publish.content;
      const converted = await convertAiMarkdown(markdown, undefined, { signal: controller.signal });
      if (controller.signal.aborted) return;
      const parsedTitle = aiWritingTitleFrom(markdown);
      const docTitle = nextTitle?.trim() || (parsedTitle && parsedTitle !== "新的对话" ? parsedTitle : "AI 生成文档");
      const note = await native.createNoteIn(notebookId, docTitle);
      const saved = await native.saveNote(note.id, docTitle, converted.body);
      if (isSaveConflict(saved)) throw new Error("正文写入被拦截（磁盘已有改动）");
      closePublish();
      onNotice("已生成文档：" + docTitle, { label: "打开", onClick: () => onOpenNote(note.id) });
    } catch (error) {
      if (controller.signal.aborted) return;
      setPublish((prev) => ({ ...prev, busy: false, error: getNativeErrorMessage(error) || "生成文档失败" }));
    } finally {
      if (publishAbortRef.current === controller) publishAbortRef.current = null;
    }
  }, [publish.content, closePublish, onNotice, onOpenNote]);

  const saveQuickNote = useCallback(async (text: string) => {
    setQuickNote((prev) => ({ ...prev, busy: true, error: null }));
    const controller = new AbortController();
    quickNoteAbortRef.current = controller;
    try {
      const converted = await convertAiMarkdown(text, undefined, { signal: controller.signal });
      if (controller.signal.aborted) return;
      await native.createQuickNote({
        // 小记的纯文本镜像 = 去 Markdown 标记的正文（列表/标题等不该以 "## " 形式出现在卡片预览里）。
        text: markdownToPlainText(text).trim() || text,
        body: converted.body || undefined,
        draftId: "aiw-" + Date.now().toString(36),
        stagedImageIds: [],
      });
      closeQuickNote();
      onNotice("小记成功");
    } catch (error) {
      if (controller.signal.aborted) return;
      setQuickNote((prev) => ({ ...prev, busy: false, error: getNativeErrorMessage(error) || "保存小记失败" }));
    } finally {
      if (quickNoteAbortRef.current === controller) quickNoteAbortRef.current = null;
    }
  }, [closeQuickNote, onNotice]);

  const modeLocked = controller.loading || controller.busy;
  const aiGate = !controller.aiEnabled
    ? { title: "AI 助手已关闭", desc: "AI 写作依赖 AI 助手：开启后才会向你的供应商发起请求。", action: "去开启" }
    : { title: "还没有配置 AI 供应商", desc: "到「设置 → AI 助手」填好服务地址、模型与 API Key 后即可使用。", action: "去配置" };
  const toggleLabel = sidebarCollapsed ? "展开侧栏" : "收起侧栏";
  const sidebarToggle = (
    <button ref={sidebarToggleRef} type="button" className="ln-iconbtn ln-iconbtn--compact ln-iconbtn--accent" aria-controls={sidebarId}
      aria-expanded={!sidebarCollapsed} aria-label={toggleLabel} title={toggleLabel} onClick={() => {
        focusSidebarToggle.current = true;
        setSidebarCollapsed((collapsed) => !collapsed);
      }}>
      {sidebarCollapsed ? <PanelLeftOpen size={16} aria-hidden="true" /> : <PanelLeftClose size={16} aria-hidden="true" />}
    </button>
  );

  return (
    <>
      <header className="tab-bar desktop-only" aria-label="顶栏">
        {topbarLeading && (
          <div className="tabbar-leading">
            {/* 槽位归属由 App 包裹（features 不得反向 import desktop，check-arch 门禁）。 */}
            {topbarLeading}
          </div>
        )}
        <div className="tab-items" />
        {topbarTrailing && <div className="tabbar-trailing">{topbarTrailing}</div>}
      </header>
      {/* 左栏可拖（SplitPane：与日记/回收站同一分隔条实现；宽度设备本地记忆）。 */}
      <SplitPane
        ariaLabel="调整 AI 写作侧栏宽度"
        storageKey="ai-writing-side"
        minWidth={200}
        maxWidth={520}
        minRight={480}
        showHandle={!sidebarCollapsed}
        className="aiw"
      >
      <AiWritingSidebar
        id={sidebarId}
        hidden={sidebarCollapsed}
        headerAction={!sidebarCollapsed && sidebarToggle}
        conversations={controller.conversations}
        activeId={controller.activeConversation?.id ?? null}
        pinnedIds={pinnedIds}
        draftIds={controller.draftIds}
        searchQuestions={searchQuestions}
        onNew={controller.newConversation}
        onSelect={controller.selectConversation}
        onRename={(id, value) => { void controller.renameConversation(id, value); }}
        onDelete={(id) => { void controller.deleteConversation(id); }}
        onTogglePin={togglePin}
      />
      <main className="aiw-main">
        <header className="aiw-main__bar">
          {sidebarCollapsed && (
            <div className="aiw-collapsed-actions" role="group" aria-label="对话操作">
              {sidebarToggle}
              <button type="button" className="ln-iconbtn" aria-label="新对话" title="新对话" onClick={controller.newConversation}>
                <MessageCirclePlus size={16} aria-hidden="true" />
              </button>
            </div>
          )}
          <div className="ln-segment aiw-mode" role="group" aria-label="对话模式">
            <button type="button" className={"ln-segment__item" + (controller.mode === "chat" ? " is-active" : "")}
              aria-pressed={controller.mode === "chat"} disabled={modeLocked && controller.mode !== "chat"} onClick={() => controller.setMode("chat")}>
              <MessageCircle size={15} aria-hidden="true" /> 对话写作
            </button>
            <button type="button" className={"ln-segment__item" + (controller.mode === "docs" ? " is-active" : "")}
              aria-pressed={controller.mode === "docs"} disabled={modeLocked && controller.mode !== "docs"} onClick={() => controller.setMode("docs")}>
              <FileStack size={15} aria-hidden="true" /> 多文档推理
            </button>
          </div>
        </header>
        {!controller.ready ? (
          <div className="aiw-gate">
            <span className="aiw-gate__icon" aria-hidden="true"><Settings2 size={22} /></span>
            <h1 className="aiw-gate__title">{aiGate.title}</h1>
            <p className="aiw-gate__desc">{aiGate.desc}</p>
            <button type="button" className="ln-btn ln-btn--primary" onClick={onOpenSettings}>{aiGate.action}</button>
          </div>
        ) : (
          <>
            <div className="aiw-scroll" ref={scrollRef} onScroll={(event) => {
              const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
              setAwayFromBottom(scrollHeight - scrollTop - clientHeight > 80);
            }}>
              {controller.loadError && <p className="aiw-banner" role="alert">{controller.loadError}</p>}
              {controller.messages.length === 0 && !controller.loading ? (
                <div className="aiw-empty">
                  <h1 className="aiw-empty__title">{title}</h1>
                  <AiComposer
                    mode={controller.mode}
                    input={controller.input}
                    busy={controller.busy}
                    promptText={controller.promptText}
                    docRefs={controller.docRefs}
                    attachRefs={controller.attachRefs}
                    treeNodes={treeNodes}
                    thinking={controller.thinking}
                    thinkingUnsupported={controller.thinking === undefined}
                    model={controller.modelName}
                    modelOptions={controller.modelOptions}
                    modelListLoading={controller.modelListLoading}
                    onLoadModels={controller.loadModels}
                    onSelectModel={controller.selectModel}
                    onOpenSettings={onOpenSettings}
                    attachRestoreHint={controller.attachRestoreHint}
                    focusSignal={composerFocusKey}
                    onInput={controller.setInput}
                    onSend={() => controller.send()}
                    onStop={controller.stop}
                    onThinkingChange={controller.setThinking}
                    onSetPrompt={controller.setPromptText}
                    onSetDocRefs={controller.setDocRefs}
                    onAddAttachments={controller.addAttachments}
                    onRemoveAttachment={controller.removeAttachment}
                    onPickLocalFiles={() => { void controller.pickLocalFiles(); }}
                    onPasteImages={(files) => { void controller.pasteImages(files); }}
                  />
                  {controller.mode === "docs" && controller.docRefs.length === 0 ? (
                    /* A7：docs 空态未选文档时先给「选择文档」主操作（没有资料不提供会编造的回答入口）。 */
                    <div className="aiw-suggest">
                      <p className="aiw-suggest__label">先选几篇文档作为资料，再基于资料提问（正文只在发送时读取）。</p>
                      <button
                        type="button"
                        className="ln-btn ln-btn--primary aiw-suggest__pick"
                        onClick={(event) => setEmptyDocAnchor(emptyDocAnchor ? null : event.currentTarget)}
                      >
                        选择文档
                      </button>
                      <AiDocPicker
                        open={Boolean(emptyDocAnchor)}
                        anchor={emptyDocAnchor}
                        treeNodes={treeNodes}
                        selected={controller.docRefs}
                        onToggle={(ref) => controller.setDocRefs(toggleDocRef(controller.docRefs, ref))}
                        onReplace={controller.setDocRefs}
                        onDismiss={() => setEmptyDocAnchor(null)}
                      />
                    </div>
                  ) : featuredSuggestions.length > 0 ? (
                    /* A7：空态建议收敛（chat 6 个 / docs 4 个）；「更多建议」保留完整清单，点击即发送。 */
                    <div className="aiw-suggest">
                      <div className="aiw-suggest__head">
                        <p className="aiw-suggest__label">点一点试试（点击直接开始）：</p>
                        <button
                          type="button"
                          className="ln-btn ln-btn--ghost ln-btn--compact aiw-suggest__more"
                          aria-expanded={Boolean(moreAnchor)}
                          onClick={(event) => setMoreAnchor(moreAnchor ? null : event.currentTarget)}
                        >
                          更多建议
                        </button>
                      </div>
                      <div className="aiw-suggest__chips">
                        {featuredSuggestions.map((item) => (
                          <button key={item.label} type="button" className="ln-btn ln-btn--secondary ln-btn--compact aiw-suggest__chip" onClick={() => controller.send(item.prompt)}>
                            {item.label}
                          </button>
                        ))}
                      </div>
                      <Popover
                        open={Boolean(moreAnchor)}
                        onDismiss={() => setMoreAnchor(null)}
                        label="更多建议"
                        className="aiw-more"
                        style={morePos.style ?? undefined}
                        surfaceRef={morePos.surfaceRef}
                      >
                        {AI_WRITING_SUGGESTIONS[controller.mode].map((item) => (
                          <button
                            key={item.label}
                            type="button"
                            className="aiw-more__item"
                            onClick={() => { setMoreAnchor(null); controller.send(item.prompt); }}
                          >
                            <span className="aiw-more__label ln-ellipsis">{item.label}</span>
                            <span className="aiw-more__prompt ln-ellipsis">{item.prompt}</span>
                          </button>
                        ))}
                      </Popover>
                    </div>
                  ) : null}
                </div>
              ) : (
                <AiMessageList
                  messages={controller.messages}
                  stream={controller.stream}
                  busy={controller.busy}
                  docsNoticeIds={controller.docsNoticeIds}
                  onQuickAction={applyQuickAction}
                  onRetryInPlace={controller.retryInPlace}
                  onRegenerate={controller.regenerate}
                  onEditPrompt={controller.editPrompt}
                  onCopy={copyContent}
                  onCopyAsLake={copyAsLake}
                  onPublish={openPublish}
                  onSaveQuickNote={openQuickNote}
                />
              )}
            </div>
            {controller.messages.length > 0 && (
              <div className="aiw-dock">
                {awayFromBottom && <button type="button" className="ln-iconbtn aiw-jump" aria-label="回到底部" title="回到底部" onClick={scrollToBottom}><ArrowDown size={16} /></button>}
                <AiComposer
                  mode={controller.mode}
                  input={controller.input}
                  busy={controller.busy}
                  promptText={controller.promptText}
                  docRefs={controller.docRefs}
                  attachRefs={controller.attachRefs}
                  treeNodes={treeNodes}
                  thinking={controller.thinking}
                  thinkingUnsupported={controller.thinking === undefined}
                  model={controller.modelName}
                  modelOptions={controller.modelOptions}
                  modelListLoading={controller.modelListLoading}
                  onLoadModels={controller.loadModels}
                  onSelectModel={controller.selectModel}
                  onOpenSettings={onOpenSettings}
                  attachRestoreHint={controller.attachRestoreHint}
                  focusSignal={composerFocusKey}
                  onInput={controller.setInput}
                  onSend={() => controller.send()}
                  onStop={controller.stop}
                  onThinkingChange={controller.setThinking}
                  onSetPrompt={controller.setPromptText}
                  onSetDocRefs={controller.setDocRefs}
                  onAddAttachments={controller.addAttachments}
                  onRemoveAttachment={controller.removeAttachment}
                  onPickLocalFiles={() => { void controller.pickLocalFiles(); }}
                  onPasteImages={(files) => { void controller.pasteImages(files); }}
                />
              </div>
            )}
          </>
        )}
        {controller.ready && <AiWritingDialogueNav messages={controller.messages} scrollRef={scrollRef} />}
      </main>
      </SplitPane>

      <PublishDocDialog
        open={publish.open}
        title={publishTitleOf(publish.content)}
        notebooks={selectableNotebooks(treeNodes)}
        busy={publish.busy}
        busyLabel="生成中…"
        error={publish.error}
        onConfirm={(notebookId, nextTitle) => { void publishDoc(notebookId, nextTitle); }}
        onClose={closePublish}
      />
      <SaveQuickNoteDialog
        open={quickNote.open}
        content={quickNote.content}
        busy={quickNote.busy}
        error={quickNote.error}
        onConfirm={(text) => { void saveQuickNote(text); }}
        onClose={closeQuickNote}
      />
    </>
  );
}
