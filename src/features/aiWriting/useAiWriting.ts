/**
 * AI 写作空间控制器（桌面，v1）。
 *
 * 分层（唯一职责边界）：
 * - 本 hook：会话列表 / 当前会话 / 输入卡状态 / 把「一轮」交给 aiWritingTurn；
 * - aiWritingTurn：流式聚合 + 停止 / 失败语义（纯异步、可单测）；
 * - aiWritingContext：多文档资料读取（注入 reader、可单测）；
 * - core/aiWriting：形状 / 预算 / 消息组装（纯函数）；
 * - 主进程：本地 SQLite 仓库 + IPC；网络仍只走既有 ai_chat（Key 不出主进程）。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cancelAiChat, loadAiSettings, newAiRequestId, runAiChat } from "../../lib/ai";
import { loadAiEnabled } from "../../lib/aiEnabled";
import { AI_SETTINGS_CHANGED_EVENT } from "../../lib/aiSettingsEvents";
import { native } from "../../lib/native";
import { AI_PROVIDERS, aiProviderDef, type AiThinkingMode } from "../../core/aiProviders";
import {
  AI_WRITING_MAX_ATTACHMENTS,
  aiWritingAttachmentErrorHint,
  aiWritingAttachmentKey,
  aiWritingModeCapabilities,
  aiWritingTitleFrom,
  buildAiWritingMessages,
  normalizeAiWritingAttachments,
  type AiWritingAttachment,
  type AiWritingConversation,
  type AiWritingDocRef,
  type AiWritingMessage,
  type AiWritingMode,
} from "../../core/aiWriting";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { AI_PASTED_IMAGE_MAX_BYTES } from "../../core/aiChatMessages";
import { resolveAiWritingDocs, type AiWritingDocReader } from "./aiWritingContext";
import { startAiWritingTurn, type AiWritingTurn } from "./aiWritingTurn";
import { createFrameCoalescer, type Coalescer } from "./aiWritingStreamBatching";
import {
  cachedAiWritingModels,
  fetchAiWritingModels,
  invalidateAiWritingModelCache,
  mergeAiWritingModelOptions,
} from "./aiWritingModels";
import { aiWritingDocsBudgetTruncated } from "./aiWritingDocs";
import {
  AI_WRITING_DRAFT_DEBOUNCE_MS,
  AI_WRITING_NEW_DRAFT_ID,
  aiWritingDraftConversationIds,
  loadAiWritingDrafts,
  moveAiWritingDraft,
  pruneAiWritingDrafts,
  removeAiWritingDraft,
  saveAiWritingDrafts,
  upsertAiWritingDraft,
  type AiWritingDraftMap,
} from "./aiWritingDrafts";

export interface AiWritingStream {
  messageId: string;
  content: string;
}

export interface AiWritingController {
  conversations: AiWritingConversation[];
  reloadHistory: () => Promise<void>;
  resetHistoryView: () => void;
  activeConversation: AiWritingConversation | null;
  messages: AiWritingMessage[];
  loading: boolean;
  loadError: string | null;
  busy: boolean;
  stream: AiWritingStream | null;
  /** 输入卡 */
  mode: AiWritingMode;
  setMode: (mode: AiWritingMode) => void;
  input: string;
  setInput: (value: string) => void;
  /** 快捷改写 / 追问：把固定指令写进输入框（空则填入，已有内容换行追加；不自动发送）。 */
  appendInput: (text: string) => void;
  promptText: string | null;
  setPromptText: (text: string | null) => void;
  docRefs: AiWritingDocRef[];
  setDocRefs: (refs: AiWritingDocRef[]) => void;
  /** 待发送的图片附件（只随下一轮 user 消息；发送后清空；不进会话 composer 状态）。 */
  attachRefs: AiWritingAttachment[];
  addAttachments: (refs: readonly AiWritingAttachment[]) => void;
  removeAttachment: (asset: AiWritingAttachment) => void;
  clearAttachments: () => void;
  thinking: boolean | undefined;
  setThinking: (value: boolean) => void;
  /** 主进程 dialog 选本机文件。 */
  pickLocalFiles: () => Promise<void>;
  /** 粘贴剪贴板图片（第三方复制）：字节只此一次进主进程，落盘后只加引用。 */
  pasteImages: (files: File[]) => Promise<void>;
  /** AI 可用性（总开关 + 供应商配置 + 供应商名） */
  ready: boolean;
  aiEnabled: boolean;
  providerLabel: string;
  /** 当前生效模型（本次会话覆盖 ?? 设置默认；空 = 未配置模型）。 */
  modelName: string;
  /** 同供应商可选模型（静态 models 兜底 + 懒加载 + 默认/当前值；不混其他供应商）。 */
  modelOptions: readonly string[];
  /** 拉取当前供应商模型列表（打开模型菜单时调用；缓存 + 在途去重；失败静默回落）。 */
  loadModels: () => void;
  /** 选择本次 AI 写作会话的模型覆盖（null/空 = 回到设置默认；不改设置、不落库、不持久化）。 */
  selectModel: (model: string | null) => void;
  /** 模型列表是否正在拉取（仅供菜单提示；失败后静默回落静态列表）。 */
  modelListLoading: boolean;
  /** 设备本地草稿（A1）：有草稿的会话 id（不含新对话草稿槽）。 */
  draftIds: readonly string[];
  /** 草稿恢复后提示「请重新添加附件」（附件不跨会话恢复）。 */
  attachRestoreHint: boolean;
  /** 资料超出预算的助手消息 id（A4 发送后轻提示）。 */
  docsNoticeIds: readonly string[];
  /** 会话操作 */
  newConversation: () => void;
  selectConversation: (id: string) => void;
  renameConversation: (id: string, title: string) => Promise<void>;
  deleteConversation: (id: string) => Promise<void>;
  /** 发送（override = 「点一点试试」直接发送） */
  send: (override?: string) => void;
  stop: () => void;
  regenerate: (assistantId: string) => void;
  /** A10（第三轮文案：按钮显示「重试」）：覆盖当前回复、不新建会话、不重复追加用户提问。 */
  retryInPlace: (assistantId: string) => boolean;
  editPrompt: (messageId: string, text: string) => Promise<boolean>;
}

function providerLabelOf(activeProviderId: string): string {
  return AI_PROVIDERS.find((def) => def.id === activeProviderId)?.label ?? "AI";
}

export function useAiWriting(options: { active: boolean; onNotice?: (text: string) => void }): AiWritingController {
  const { active } = options;
  const onNoticeRef = useRef(options.onNotice);
  onNoticeRef.current = options.onNotice;
  const [conversations, setConversations] = useState<AiWritingConversation[]>([]);
  const [activeConversation, setActiveConversation] = useState<AiWritingConversation | null>(null);
  const [messages, setMessages] = useState<AiWritingMessage[]>([]);
  const [loading, setLoading] = useState(false);
  const loadingRef = useRef(false);
  loadingRef.current = loading;
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [stream, setStream] = useState<AiWritingStream | null>(null);
  const [mode, setModeState] = useState<AiWritingMode>("chat");
  /**
   * 设备本地草稿（A1）：会话 id → 未发送文本；新对话单独一个槽位。
   * 只存文本 + 一个「当时有未发送附件」提示位；不进 DB / S3 / 便携包。
   */
  const draftsRef = useRef<AiWritingDraftMap | null>(null);
  if (draftsRef.current === null) draftsRef.current = loadAiWritingDrafts();
  /** 刷新 / 重启后：新对话槽位的草稿直接回填输入卡（已存在会话的草稿在选中时恢复）。 */
  const newSlotDraft = draftsRef.current[AI_WRITING_NEW_DRAFT_ID];
  const [input, setInputState] = useState(() => newSlotDraft?.text ?? "");
  const inputRef = useRef(newSlotDraft?.text ?? "");
  inputRef.current = input;
  const [draftIds, setDraftIds] = useState<string[]>(() => aiWritingDraftConversationIds(draftsRef.current ?? {}));
  const draftKeyRef = useRef<string>(AI_WRITING_NEW_DRAFT_ID);
  const draftPersistTimerRef = useRef<number | null>(null);
  const [attachRestoreHint, setAttachRestoreHint] = useState(() => Boolean(newSlotDraft?.hadAttachments) && (newSlotDraft?.text.length ?? 0) > 0);
  const attachHintRef = useRef(attachRestoreHint);
  attachHintRef.current = attachRestoreHint;
  const [docsNoticeIds, setDocsNoticeIds] = useState<string[]>([]);
  const [promptText, setPromptTextState] = useState<string | null>(null);
  const [docRefs, setDocRefsState] = useState<AiWritingDocRef[]>([]);
  /** 待发送图片附件（合并按 key 去重；上限 = core 的 AI_WRITING_MAX_ATTACHMENTS）。 */
  const [attachRefs, setAttachRefs] = useState<AiWritingAttachment[]>([]);
  const [aiEnabled, setAiEnabled] = useState(false);
  /** 设置里的默认模型（同供应商）；写作区选择是会话覆盖（不落库、不改设置）。 */
  const [defaultModel, setDefaultModel] = useState("");
  const [modelOverride, setModelOverride] = useState<string | null>(null);
  const [fetchedModels, setFetchedModels] = useState<{ providerId: string; models: string[] } | null>(null);
  const [modelListLoading, setModelListLoading] = useState(false);
  const modelListLoadingRef = useRef(false);
  const modelLoadSeqRef = useRef(0);
  const [aiSettingsRevision, setAiSettingsRevision] = useState(0);
  const [activeProvider, setActiveProvider] = useState<{ id: string; defaultThinking?: AiThinkingMode; thinking?: AiThinkingMode }>({
    id: AI_PROVIDERS[0].id,
  });
  /** 最近一次刷新读到的供应商 / 默认模型：用于判断设置变更是否要清 session 模型覆盖。 */
  const providerIdRef = useRef(activeProvider.id);
  const defaultModelRef = useRef("");
  const thinkingMode = aiProviderDef(activeProvider.id)?.supportsThinking
    ? activeProvider.thinking ?? activeProvider.defaultThinking ?? "enabled"
    : undefined;
  const thinking = thinkingMode === undefined ? undefined : thinkingMode === "enabled";
  const setThinking = useCallback((value: boolean) => {
    setActiveProvider((provider) => ({ ...provider, thinking: value ? "enabled" : "disabled" }));
  }, []);
  const [ready, setReady] = useState(false);
  const effectiveModel = modelOverride ?? defaultModel;
  const modelOptions = useMemo(() => mergeAiWritingModelOptions({
    providerId: activeProvider.id,
    fetched: fetchedModels && fetchedModels.providerId === activeProvider.id ? fetchedModels.models : [],
    defaultModel,
    selectedModel: effectiveModel,
  }), [activeProvider.id, fetchedModels, defaultModel, effectiveModel]);

  const messagesRef = useRef<AiWritingMessage[]>([]);
  messagesRef.current = messages;
  const conversationRef = useRef<AiWritingConversation | null>(null);
  conversationRef.current = activeConversation;
  const busyRef = useRef(false);
  /** 发送中的哨兵：busyRef 要等占位消息写入后才置位，连点 Enter 会在这之前重复建会话。 */
  const sendingRef = useRef(false);
  const turnRef = useRef<AiWritingTurn | null>(null);
  const composerRef = useRef({ mode, promptText, docRefs, attachRefs, thinkingMode, model: effectiveModel });
  composerRef.current = { mode, promptText, docRefs, attachRefs, thinkingMode, model: effectiveModel };
  /**
   * 流式 delta 合帧（261116 P1-2）：delta 最高 50+/s，逐条 setStream 会让整个 AI 写作工作区
   * 每 delta 重渲染一次。这里合并到一帧一次；**结束/停止时同步 flush**（见 runAssistant finally），
   * 保证「结束当帧就是完整内容」，不残留截断。
   */
  const streamCoalescerRef = useRef<Coalescer<AiWritingStream> | null>(null);

  /**
   * 生成 epoch（review P1-1）：任何「结束当前视图/切换模式/会话」的动作递增 epoch 并 abort 当前 turn；
   * 所有 await 后校验 epoch + 当前会话身份，旧异步不得回写新视图，也不得用新 composerRef 组装旧请求。
   */
  const epochRef = useRef(0);
  useEffect(() => () => {
    epochRef.current += 1;
    turnRef.current?.stop();
    turnRef.current = null;
    streamCoalescerRef.current?.cancel();
    streamCoalescerRef.current = null;
  }, []);
  const bumpEpoch = useCallback((): number => {
    epochRef.current += 1;
    return epochRef.current;
  }, []);
  /** 统一取消当前一轮：stop turn、丢弃合帧待提交值、清 busy/sending 哨兵。 */
  const abortActiveRun = useCallback(() => {
    turnRef.current?.stop();
    turnRef.current = null;
    streamCoalescerRef.current?.cancel();
    streamCoalescerRef.current = null;
    setStream(null);
    busyRef.current = false;
    setBusy(false);
    sendingRef.current = false;
  }, []);

  // ---- 设备本地草稿（A1）：按会话 id / 新对话槽保存未发送输入 ----
  const syncDraftIds = useCallback((map: AiWritingDraftMap) => {
    const ids = aiWritingDraftConversationIds(map);
    setDraftIds((prev) => (prev.length === ids.length && prev.every((id, index) => id === ids[index]) ? prev : ids));
  }, []);
  const scheduleDraftPersist = useCallback(() => {
    if (typeof window === "undefined") return;
    if (draftPersistTimerRef.current !== null) window.clearTimeout(draftPersistTimerRef.current);
    draftPersistTimerRef.current = window.setTimeout(() => {
      draftPersistTimerRef.current = null;
      saveAiWritingDrafts(draftsRef.current ?? {});
    }, AI_WRITING_DRAFT_DEBOUNCE_MS);
  }, []);
  /** 卸载 / 刷新（pagehide）时立即落盘，避免防抖窗口内的输入丢在内存里。 */
  useEffect(() => {
    const flush = () => {
      if (draftPersistTimerRef.current !== null) {
        window.clearTimeout(draftPersistTimerRef.current);
        draftPersistTimerRef.current = null;
      }
      saveAiWritingDrafts(draftsRef.current ?? {});
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);
  const setAttachHint = useCallback((value: boolean) => {
    attachHintRef.current = value;
    setAttachRestoreHint(value);
  }, []);
  const commitDraft = useCallback((key: string, text: string, hadAttachments: boolean) => {
    const next = upsertAiWritingDraft(draftsRef.current ?? {}, key, text, hadAttachments);
    if (next === draftsRef.current) return;
    draftsRef.current = next;
    syncDraftIds(next);
    scheduleDraftPersist();
  }, [scheduleDraftPersist, syncDraftIds]);
  const clearDraftKey = useCallback((key: string) => {
    const next = removeAiWritingDraft(draftsRef.current ?? {}, key);
    if (next === draftsRef.current) return;
    draftsRef.current = next;
    syncDraftIds(next);
    scheduleDraftPersist();
  }, [scheduleDraftPersist, syncDraftIds]);
  const adoptDraftKey = useCallback((fromKey: string, toKey: string) => {
    const next = moveAiWritingDraft(draftsRef.current ?? {}, fromKey, toKey);
    if (next !== draftsRef.current) {
      draftsRef.current = next;
      syncDraftIds(next);
      scheduleDraftPersist();
    }
    draftKeyRef.current = toKey;
  }, [scheduleDraftPersist, syncDraftIds]);
  /** 输入卡当前内容 + 附件提示位写回当前槽位。 */
  const saveCurrentDraft = useCallback(() => {
    const text = inputRef.current;
    commitDraft(draftKeyRef.current, text, text.length > 0 && (attachHintRef.current || composerRef.current.attachRefs.length > 0));
  }, [commitDraft]);
  /** 切换草稿槽：先保存旧槽，再把新槽文本 / 附件提示恢复进输入卡。 */
  const switchDraftSlot = useCallback((nextKey: string) => {
    saveCurrentDraft();
    draftKeyRef.current = nextKey;
    const record = draftsRef.current?.[nextKey];
    const text = record?.text ?? "";
    inputRef.current = text;
    setInputState(text);
    const hint = Boolean(record?.hadAttachments) && text.length > 0;
    attachHintRef.current = hint;
    setAttachRestoreHint(hint);
  }, [saveCurrentDraft]);
  const writeInput = useCallback((value: string) => {
    inputRef.current = value;
    setInputState(value);
    if (value.length === 0) setAttachHint(false);
    const hadAttachments = value.length > 0 && (attachHintRef.current || composerRef.current.attachRefs.length > 0);
    commitDraft(draftKeyRef.current, value, hadAttachments);
  }, [commitDraft, setAttachHint]);
  const appendInput = useCallback((text: string) => {
    const base = inputRef.current.replace(/\s+$/, "");
    writeInput(base.length > 0 ? base + "\n" + text : text);
  }, [writeInput]);
  /** 会话列表加载后剪掉已不存在的会话草稿（保留新对话槽与当前编辑中的槽）。 */
  const pruneDraftsTo = useCallback((items: readonly AiWritingConversation[]) => {
    const live = new Set(items.map((item) => item.id));
    const current = conversationRef.current?.id;
    if (current) live.add(current);
    const next = pruneAiWritingDrafts(draftsRef.current ?? {}, live);
    if (next === draftsRef.current) return;
    draftsRef.current = next;
    syncDraftIds(next);
    scheduleDraftPersist();
  }, [scheduleDraftPersist, syncDraftIds]);

  /** 主进程读取端口（多文档上下文）；集中一处，便于替换成移动端/Host 实现。 */
  const docReader = useMemo<AiWritingDocReader>(() => ({
    readNoteCaches: (id) => native.readNoteCaches(id),
    readNote: (id) => native.readNote(id),
    readQuickNote: (id) => native.readQuickNote(id),
  }), []);

  const notifyComposer = useCallback((patch: { mode?: AiWritingMode; promptText?: string | null; docRefs?: AiWritingDocRef[] }) => {
    const conversation = conversationRef.current;
    if (!conversation) return;
    void native.aiWritingComposer(conversation.id, patch).catch(() => undefined);
  }, []);

  /**
   * 模式切换 = **结束当前会话视图（新会话）+ 清空上下文**（261116 第四稿强判据）：
   * 取消在途请求、detach 当前会话、清 docRefs/attachRefs/输入（以及提示词 chip，避免沿用上一模式的约束）。
   * 只切 mode 本身不持久化到旧会话——旧会话保留其原本模式，切回来看到的是干净的新视图。
   */
  const setMode = useCallback((next: AiWritingMode) => {
    if (next === composerRef.current.mode) return;
    bumpEpoch();
    abortActiveRun();
    setModeState(next);
    conversationRef.current = null;
    setActiveConversation(null);
    setMessages([]);
    setPromptTextState(null);
    setDocRefsState([]);
    setAttachRefs([]);
    setLoadError(null);
    setDocsNoticeIds([]);
    // A1：切模式 = 新对话视图；新对话槽位的未发送文本照常恢复（不清空用户输入）。
    switchDraftSlot(AI_WRITING_NEW_DRAFT_ID);
  }, [abortActiveRun, bumpEpoch, switchDraftSlot]);

  const setPromptText = useCallback((next: string | null) => {
    setPromptTextState(next);
    notifyComposer({ promptText: next });
  }, [notifyComposer]);

  const setDocRefs = useCallback((next: AiWritingDocRef[]) => {
    setDocRefsState(next);
    notifyComposer({ docRefs: next });
  }, [notifyComposer]);

  /** 两种来源共用去重和个数上限。 */
  const addAttachments = useCallback((refs: readonly AiWritingAttachment[]) => {
    // 用户重新添加了附件（草稿恢复后的「请重新添加附件」提示即时收起）。
    if (refs.length > 0) setAttachHint(false);
    setAttachRefs((prev) => {
      const seen = new Set(prev.map(aiWritingAttachmentKey));
      const merged = [...prev];
      for (const ref of refs) {
        if (merged.length >= AI_WRITING_MAX_ATTACHMENTS) break;
        const key = aiWritingAttachmentKey(ref);
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(ref);
      }
      return merged;
    });
  }, [setAttachHint]);

  const removeAttachment = useCallback((asset: AiWritingAttachment) => {
    const key = aiWritingAttachmentKey(asset);
    setAttachRefs((prev) => prev.filter((item) => aiWritingAttachmentKey(item) !== key));
  }, []);

  const clearAttachments = useCallback(() => {
    setAttachHint(false);
    setAttachRefs([]);
  }, [setAttachHint]);

  /** 与主进程 AI_PASTED_IMAGE_MAX_BYTES 同口径（10MB/张；附件总数沿用 AI_WRITING_MAX_ATTACHMENTS）。 */
  const pasteImages = useCallback(async (files: File[]) => {
    const epoch = epochRef.current;
    const remaining = AI_WRITING_MAX_ATTACHMENTS - composerRef.current.attachRefs.length;
    if (remaining <= 0) {
      setLoadError("附件已达 " + AI_WRITING_MAX_ATTACHMENTS + " 个上限，请先移除部分附件再粘贴。");
      return;
    }
    const picked: AiWritingAttachment[] = [];
    for (const file of files.slice(0, remaining)) {
      if (!file.type.startsWith("image/")) {
        setLoadError("只能粘贴图片（剪贴板里的其它类型请用「从电脑选择文件」）。");
        continue;
      }
      if (file.size > AI_PASTED_IMAGE_MAX_BYTES) {
        setLoadError("粘贴图片过大：" + (file.name || "剪贴板图片") + "（上限 10MB）");
        continue;
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        picked.push(await native.aiSavePastedImage(bytes, file.type, file.name || undefined));
      } catch (error) {
        setLoadError(getNativeErrorMessage(error) || "粘贴图片保存失败，请重试");
      }
    }
    if (epoch !== epochRef.current) return; // 粘贴期间切走：已落盘文件交给启动 GC，不再加进新视图。
    if (files.length > remaining) setLoadError("一次最多 " + AI_WRITING_MAX_ATTACHMENTS + " 个附件：本次粘贴 " + files.length + " 张，只添加了前 " + remaining + " 张。");
    if (picked.length > 0) addAttachments(picked);
  }, [addAttachments]);

  const pickLocalFiles = useCallback(async () => {
    const epoch = epochRef.current;
    try {
      const refs = await native.pickAiLocalFiles();
      if (epoch === epochRef.current && refs.length > 0) addAttachments(refs);
    } catch (error) {
      setLoadError(getNativeErrorMessage(error) || "选择本机文件失败");
    }
  }, [addAttachments]);

  // ---- AI 可用性：进入空间时 + 窗口重新聚焦时刷新（用户去设置里配好回来要立刻生效） ----
  const refreshReadiness = useCallback(async () => {
    setAiEnabled(loadAiEnabled());
    try {
      const settings = await loadAiSettings();
      const provider = settings.providers.find((item) => item.id === settings.activeProviderId);
      const id = settings.activeProviderId;
      const defaultThinking = provider?.thinking;
      const model = provider?.model?.trim() ?? "";
      const previousProviderId = providerIdRef.current;
      const previousDefaultModel = defaultModelRef.current;
      const providerChanged = previousProviderId !== id;
      const defaultModelChanged = previousDefaultModel !== model;
      providerIdRef.current = id;
      defaultModelRef.current = model;
      setDefaultModel(model);
      // 设置默认模型 / 供应商变化 ⇒ 清 session 模型覆盖并回到新默认；只改 Key / 温度等则保留覆盖。
      if (providerChanged || defaultModelChanged) setModelOverride(null);
      if (providerChanged) {
        // 供应商变了：旧供应商的模型列表缓存 / 在途请求作废；菜单下次打开（或已打开时）按新供应商拉取。
        invalidateAiWritingModelCache();
        modelLoadSeqRef.current += 1;
        modelListLoadingRef.current = false;
        setModelListLoading(false);
        setFetchedModels(null);
        setAiSettingsRevision((value) => value + 1);
      }
      setActiveProvider((previous) => previous.id === id && previous.defaultThinking === defaultThinking
        ? previous
        : { id, defaultThinking });
      setReady(Boolean(provider?.hasApiKey && model));
    } catch {
      setDefaultModel("");
      setReady(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    // 进入空间（含离开期间去设置改过 Key / 地址 / 供应商后再回来）：旧模型列表缓存可能已过期 ⇒ 作废并让菜单重拉。
    invalidateAiWritingModelCache();
    modelLoadSeqRef.current += 1;
    modelListLoadingRef.current = false;
    setModelListLoading(false);
    setFetchedModels(null);
    setAiSettingsRevision((value) => value + 1);
    void refreshReadiness();
    const onFocus = () => { void refreshReadiness(); };
    /** 设置页保存 AI 配置成功：清模型列表缓存 / 在途状态并立即重读；默认模型 / 供应商变化时 refresh 会清 session 覆盖。 */
    const onSettingsChanged = () => {
      invalidateAiWritingModelCache();
      modelLoadSeqRef.current += 1;
      modelListLoadingRef.current = false;
      setModelListLoading(false);
      setFetchedModels(null);
      setAiSettingsRevision((value) => value + 1);
      void refreshReadiness();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener(AI_SETTINGS_CHANGED_EVENT, onSettingsChanged);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(AI_SETTINGS_CHANGED_EVENT, onSettingsChanged);
    };
  }, [active, refreshReadiness]);

  /**
   * 懒加载当前供应商模型列表（打开模型菜单时调用）：缓存命中直接回填；同 provider 在途去重由 aiWritingModels 负责；
   * 失败静默回落（菜单仍有静态兜底 + 默认/当前值）。设置保存 / 供应商变化后缓存已作废，会重新拉取。
   */
  const loadModels = useCallback(() => {
    const targetProviderId = activeProvider.id;
    const cached = cachedAiWritingModels(targetProviderId);
    if (cached.length > 0) {
      setFetchedModels((prev) => (prev?.providerId === targetProviderId && prev.models.join("\n") === cached.join("\n") ? prev : { providerId: targetProviderId, models: cached }));
      return;
    }
    if (modelListLoadingRef.current) return;
    modelListLoadingRef.current = true;
    setModelListLoading(true);
    const seq = modelLoadSeqRef.current + 1;
    modelLoadSeqRef.current = seq;
    void fetchAiWritingModels(targetProviderId).then((models) => {
      if (seq !== modelLoadSeqRef.current) return;
      modelListLoadingRef.current = false;
      setModelListLoading(false);
      setFetchedModels({ providerId: targetProviderId, models });
    });
  }, [activeProvider.id, aiSettingsRevision]);

  /** 选择本次写作会话的模型覆盖（不改设置 / 不落库 / 不持久化）；选回默认值 = 清空覆盖。 */
  const selectModel = useCallback((model: string | null) => {
    const next = typeof model === "string" ? model.trim() : "";
    setModelOverride(next && next !== defaultModel ? next : null);
  }, [defaultModel]);

  const historyRevision = useRef(0);
  const reloadHistory = useCallback(async () => {
    const revision = historyRevision.current;
    const items = await native.aiWritingList();
    if (revision === historyRevision.current) {
      setConversations(items);
      pruneDraftsTo(items);
    }
  }, [pruneDraftsTo]);

  // ---- 会话列表：进入空间时加载 ----
  useEffect(() => {
    if (!active) return;
    let alive = true;
    const revision = historyRevision.current;
    setLoading(true);
    void native.aiWritingList()
      .then((items) => {
        if (alive && revision === historyRevision.current) {
          setConversations(items);
          pruneDraftsTo(items);
          setLoadError(null);
        }
      })
      .catch((error) => {
        if (alive && revision === historyRevision.current) setLoadError(getNativeErrorMessage(error) || "读取历史记录失败");
      })
      .finally(() => { if (alive && revision === historyRevision.current) setLoading(false); });
    return () => { alive = false; };
  }, [active, pruneDraftsTo]);

  // ---- 会话切换 ----
  const selectConversation = useCallback((id: string) => {
    // 切会话 = 结束当前视图：先递增 epoch + stop，正在生成的旧请求即使晚到也不回写。
    const epoch = bumpEpoch();
    abortActiveRun();
    setLoading(true);
    // 先清空当前视图：否则加载期间会短暂看到上一篇（切换闪烁）。
    setMessages([]);
    setActiveConversation(null);
    setDocsNoticeIds([]);
    // A1：旧会话草稿留在旧槽，加载目标会话的草稿进输入卡（不等 IPC 返回）。
    switchDraftSlot(id);
    // 附件只属于上一视图：不跨会话恢复（草稿恢复时的提示由 hadAttachments 位给出）。
    setAttachRefs([]);
    void native.aiWritingGet(id)
      .then((payload) => {
        if (!payload || epoch !== epochRef.current) return;
        conversationRef.current = payload.conversation;
        setActiveConversation(payload.conversation);
        setMessages(payload.messages);
        setModeState(payload.conversation.mode);
        setPromptTextState(payload.conversation.promptText);
        // 对话写作 = 纯对话：即使旧数据里存过 docRefs 也不加载（模式判据单一来源）。
        setDocRefsState(aiWritingModeCapabilities(payload.conversation.mode).docs ? payload.conversation.docRefs : []);
        setAttachRefs([]);
      })
      .catch((error) => { if (epoch === epochRef.current) setLoadError(getNativeErrorMessage(error) || "打开会话失败"); })
      .finally(() => { if (epoch === epochRef.current) setLoading(false); });
  }, [abortActiveRun, bumpEpoch, switchDraftSlot]);

  const newConversation = useCallback(() => {
    // 新会话 = 结束当前视图：取消在途生成（不留下旧异步回写）。
    bumpEpoch();
    abortActiveRun();
    conversationRef.current = null;
    setActiveConversation(null);
    setMessages([]);
    setPromptTextState(null);
    setDocRefsState([]);
    setAttachRefs([]);
    setDocsNoticeIds([]);
    // A1：当前会话的草稿留在它的槽位；新对话视图恢复新对话槽位（点新对话不丢输入）。
    switchDraftSlot(AI_WRITING_NEW_DRAFT_ID);
  }, [abortActiveRun, bumpEpoch, switchDraftSlot]);

  const resetHistoryView = useCallback(() => {
    historyRevision.current += 1;
    newConversation();
    // 清空全部历史 = 设备本地草稿一起清掉（不留幽灵草稿）。
    if (draftPersistTimerRef.current !== null) {
      window.clearTimeout(draftPersistTimerRef.current);
      draftPersistTimerRef.current = null;
    }
    draftsRef.current = {};
    saveAiWritingDrafts({});
    draftKeyRef.current = AI_WRITING_NEW_DRAFT_ID;
    inputRef.current = "";
    setInputState("");
    setDraftIds([]);
    setAttachHint(false);
    setDocsNoticeIds([]);
    setConversations([]);
    setLoading(false);
    setLoadError(null);
  }, [newConversation, setAttachHint]);

  const renameConversation = useCallback(async (id: string, title: string) => {
    try {
      const updated = await native.aiWritingRename(id, title);
      if (!updated) return;
      setConversations((prev) => prev.map((item) => (item.id === id ? updated : item)));
      setActiveConversation((prev) => (prev && prev.id === id ? updated : prev));
    } catch (error) {
      setLoadError(getNativeErrorMessage(error) || "重命名失败");
    }
  }, []);

  const deleteConversation = useCallback(async (id: string) => {
    // 删除「当前正在看的会话」才需要结束视图/取消生成；删其它会话不应打断当前一轮。
    const active = conversationRef.current?.id === id;
    const currentDraft = draftKeyRef.current === id;
    const epoch = active ? bumpEpoch() : epochRef.current;
    if (active) abortActiveRun();
    try {
      await native.aiWritingDelete(id);
      setConversations((prev) => prev.filter((item) => item.id !== id));
      // A1：删除会话同时清掉它的草稿；若正在看它，视图回到新对话槽。
      if (active || currentDraft) switchDraftSlot(AI_WRITING_NEW_DRAFT_ID);
      clearDraftKey(id);
      if (active && epoch === epochRef.current) {
        conversationRef.current = null;
        setActiveConversation(null);
        setMessages([]);
        setDocsNoticeIds([]);
      }
    } catch (error) {
      if (epoch === epochRef.current) setLoadError(getNativeErrorMessage(error) || "删除失败");
    }
  }, [abortActiveRun, bumpEpoch, clearDraftKey, switchDraftSlot]);

  /** A4：资料超出预算时，在对应助手消息下给轻提示（只在本会话视图内有效，不改数据模型）。 */
  const markDocsNotice = useCallback((messageId: string) => {
    setDocsNoticeIds((prev) => (prev.includes(messageId) ? prev : [...prev, messageId]));
  }, []);

  // ---- 一轮生成：UI 占位 → 交给 turn → 回填占位消息 ----
  const runAssistant = useCallback(async (params: {
    conversation: AiWritingConversation;
    /** 请求上下文（**不含本轮 user**：本轮由 userText 单独组装，避免同一句问两遍）。 */
    history: AiWritingMessage[];
    /** 消息列表里占位前要显示的轮次（通常 = history + 本轮 user；重新生成时含 lastUser）。 */
    displayMessages?: AiWritingMessage[];
    userText: string;
    /** 本轮随发的附件（重新生成时沿用最后 user 消息的 attachRefs）。 */
    attachRefs?: readonly AiWritingAttachment[];
    /** send/regenerate 在 await 前捕获的请求快照（不在本轮中途重读 composerRef，避免模式/资料错配）。 */
    request: { mode: AiWritingMode; promptText: string | null; docRefs: AiWritingDocRef[]; thinkingMode?: AiThinkingMode; model?: string };
    /** 生成 epoch：await 后与当前 epoch/会话比对，不匹配就丢弃 UI 回写。 */
    epoch: number;
  }) => {
    const {
      conversation, history, displayMessages, userText, attachRefs: turnAttachments = [], request, epoch,
    } = params;
    const isStale = () => epoch !== epochRef.current || conversationRef.current?.id !== conversation.id;
    if (isStale()) return;
    const streamCoalescer = createFrameCoalescer<AiWritingStream>((value) => {
      if (!isStale()) setStream(value);
    });
    streamCoalescerRef.current = streamCoalescer;
    busyRef.current = true;
    setBusy(true);
    setLoadError(null);
    let placeholder: AiWritingMessage | null = null;
    let turn: AiWritingTurn | null = null;
    /** 旧异步被切换打断时：把已写的占位消息落成「已取消」，避免历史里留一个空白气泡。 */
    const settleStalePlaceholder = async () => {
      if (!placeholder) return;
      try {
        await native.aiWritingUpdateMessage(placeholder.id, {
          content: "", durationMs: null, stopped: true, error: "已切换会话，本次生成已取消",
        });
      } catch { /* 会话可能已被删除：忽略 */ }
    };

    try {
      const placeholderMessage = await native.aiWritingAppendMessage({
        conversationId: conversation.id, role: "assistant", content: "", thinkingMode: request.thinkingMode,
      });
      placeholder = placeholderMessage;
      if (isStale()) { await settleStalePlaceholder(); return; }
      const base = [...(displayMessages ?? history), placeholderMessage];
      setMessages(base);
      setStream({ messageId: placeholderMessage.id, content: "" });

      const docs = request.mode === "docs" ? await resolveAiWritingDocs(request.docRefs, docReader, conversation.archiveDocs) : [];
      if (isStale()) { await settleStalePlaceholder(); return; }
      if (request.mode === "docs" && aiWritingDocsBudgetTruncated(docs)) markDocsNotice(placeholderMessage.id);
      const requestMessages = buildAiWritingMessages({
        mode: request.mode,
        input: userText,
        promptText: request.promptText,
        docs,
        attachments: turnAttachments,
        history: history.map((message) => ({ role: message.role, content: message.content })),
      });
      let hasVisibleDelta = false;
      turn = startAiWritingTurn({
        requestId: newAiRequestId(),
        messages: requestMessages,
        deps: { run: runAiChat, cancel: cancelAiChat },
        thinking: request.thinkingMode,
        model: request.model,
        startedAt: Date.parse(placeholderMessage.createdAt),
        onPartial: (content) => {
          // 切换后旧 turn 的 delta 一律丢弃（合帧器可能还有一帧待提交）。
          if (isStale()) return;
          const next = { messageId: placeholderMessage.id, content };
          if (hasVisibleDelta) {
            streamCoalescer.push(next);
          } else if (content.trim()) {
            // 第一段正文直接提交，后续高频增量再按帧合并。
            hasVisibleDelta = true;
            setStream(next);
          }
        },
      });
      turnRef.current = turn;
      const outcome = await turn.result;
      if (turnRef.current === turn) turnRef.current = null;

      const patch = {
        content: outcome.content,
        reasoning: outcome.reasoning ?? null,
        durationMs: outcome.durationMs,
        stopped: outcome.stopped,
        error: aiWritingAttachmentErrorHint(outcome.error, turnAttachments.length),
      };
      const saved = await native.aiWritingUpdateMessage(placeholderMessage.id, patch);
      if (isStale()) return;
      setMessages([...base.slice(0, -1), saved ?? { ...placeholderMessage, ...patch }]);
      return { stopped: outcome.stopped, error: outcome.error };
    } catch (error) {
      if (!isStale()) {
        // 占位消息写入失败 / 上下文读取异常：给出页面级错误，别把输入区永久卡在「生成中」。
        setLoadError(getNativeErrorMessage(error) || "发送失败");
      }
    } finally {
      if (turn && turnRef.current === turn) turnRef.current = null;
      if (streamCoalescerRef.current === streamCoalescer) streamCoalescerRef.current = null;
      if (isStale()) {
        streamCoalescer.cancel();
        return;
      }
      // 结束或停止当帧提交最新片段，再清空流。
      streamCoalescer.flush();
      setStream(null);
      busyRef.current = false;
      setBusy(false);
      // 历史列表的检索依据是 updated_at：轻量重拉一次排序。
      void reloadHistory().catch(() => undefined);
    }
  }, [docReader, markDocsNotice, reloadHistory]);

  // ---- 发送 ----
  const send = useCallback((override?: string, forkBeforeId?: string, forkReason?: "regenerate" | "edit"): boolean => {
    if (busyRef.current || sendingRef.current || loadingRef.current) return false;
    const text = (override ?? input).trim();
    if (!text) return false;
    const source = conversationRef.current;
    const originalQuestion = forkBeforeId ? messagesRef.current.find((message) => message.id === forkBeforeId && message.role === "user") : undefined;
    if (forkBeforeId && (!source || !originalQuestion)) return false;

    sendingRef.current = true;
    const { attachRefs: pendingAttachments, ...request } = composerRef.current;
    const epoch = epochRef.current;
    /** A1：发送前捕获草稿槽——消息落库成功后清掉这条草稿（失败则保留，可重试）。 */
    const draftKeyAtSend = draftKeyRef.current;
    const currentAttachments = normalizeAiWritingAttachments(originalQuestion ? originalQuestion.attachRefs : pendingAttachments);
    let history = messagesRef.current;
    void (async () => {
      let pendingForkId: string | undefined;
      let sentDraftKey = draftKeyAtSend;
      try {
        let conversation = originalQuestion ? null : source;
        if (!conversation) {
          conversation = await native.aiWritingCreate({
            mode: request.mode,
            title: aiWritingTitleFrom(text),
            promptText: request.promptText,
            docRefs: request.docRefs,
            ...(originalQuestion && source ? { forkFrom: { conversationId: source.id, beforeMessageId: originalQuestion.id } } : {}),
          });
          pendingForkId = conversation.id;
          if (originalQuestion) {
            const detail = await native.aiWritingGet(conversation.id);
            if (!detail) throw new Error("读取分支失败");
            history = detail.messages;
          }
          if (epoch !== epochRef.current) return;
          conversationRef.current = conversation;
          setActiveConversation(conversation);
          setConversations((prev) => [conversation!, ...prev]);
          pendingForkId = undefined;
          if (originalQuestion) {
            // 重新生成 / 编辑提问 = 新分支：原会话的未发送草稿留在原会话，新分支从空输入开始。
            switchDraftSlot(conversation.id);
            setDocsNoticeIds([]);
          } else {
            // 新对话落库：把新对话槽位的草稿迁到该会话 id，直到用户消息成功落库才清。
            adoptDraftKey(draftKeyAtSend, conversation.id);
            sentDraftKey = conversation.id;
          }
        }
        const userMessage = await native.aiWritingAppendMessage({
          conversationId: conversation.id,
          role: "user",
          content: text,
          ...(currentAttachments.length > 0 ? { attachRefs: [...currentAttachments] } : {}),
        });
        if (!originalQuestion) {
          // 清草稿以「用户消息成功落库」为准（即使已切走也清掉旧会话的这条草稿）。
          clearDraftKey(sentDraftKey);
          if (epoch === epochRef.current) {
            inputRef.current = "";
            setInputState("");
            setAttachHint(false);
            if (currentAttachments.length > 0) setAttachRefs([]);
          }
        }
        if (epoch !== epochRef.current) return;
        const outcome = await runAssistant({
          conversation,
          history,
          displayMessages: [...history, userMessage],
          userText: text,
          attachRefs: currentAttachments,
          request,
          epoch,
        });
        // A10：重新生成 = 新对话分支；完成后轻提示原对话保留（失败/切走不提示）。
        if (originalQuestion && forkReason === "regenerate" && outcome && !outcome.error && epoch === epochRef.current) {
          onNoticeRef.current?.("已在新对话中重新生成，原对话保留");
        }
      } catch (error) {
        if (epoch === epochRef.current) setLoadError(getNativeErrorMessage(error) || "发送失败");
      } finally {
        if (pendingForkId) void native.aiWritingDelete(pendingForkId).catch(() => undefined);
        if (epoch === epochRef.current) sendingRef.current = false;
      }
    })();
    return true;
  }, [adoptDraftKey, clearDraftKey, input, runAssistant, setAttachHint, switchDraftSlot]);

  const stop = useCallback(() => {
    turnRef.current?.stop();
  }, []);

  const editPrompt = useCallback(async (messageId: string, text: string) => send(text, messageId, "edit"), [send]);

  const regenerate = useCallback((assistantId: string) => {
    const list = messagesRef.current;
    const index = list.findIndex((message) => message.id === assistantId && message.role === "assistant");
    if (index < 1) return;
    const question = list.slice(0, index).findLast((message) => message.role === "user");
    if (question) send(question.content, question.id, "regenerate");
  }, [send]);

  /**
   * A10（261231，第三轮文案称「重试」）：仅最新一条助手回复，且它是最后一条消息、紧邻其前是用户提问。
   * 复用既有「删除最后一条助手消息」IPC（native.aiWritingDeleteLastAssistant）删掉该条助手回复，再在同一会话里用同一提问重新生成：
   * - 不新建会话、不重复追加用户提问、不建分支（旧回复被覆盖、不保留 —— 覆盖前由 UI 确认气泡说明）；
   * - 请求快照在点击时捕获；停止 / 失败 / 合帧 / 落库沿用 runAssistant（与正常发送同一条路径）；
   * - 生成中 / 发送哨兵 / 加载中禁用。
   */
  const retryInPlace = useCallback((assistantId: string): boolean => {
    if (busyRef.current || sendingRef.current || loadingRef.current) return false;
    const source = conversationRef.current;
    if (!source) return false;
    const list = messagesRef.current;
    const index = list.length - 1;
    const target = list[index];
    if (!target || target.id !== assistantId || target.role !== "assistant") return false;
    const question = list[index - 1];
    if (!question || question.role !== "user" || !question.content.trim()) return false;
    const history = list.slice(0, index - 1);
    const displayMessages = list.slice(0, index);
    // 发送前请求快照（不在异步中途重读 composerRef，避免模式/资料错配）。
    const composer = composerRef.current;
    const request = { mode: composer.mode, promptText: composer.promptText, docRefs: composer.docRefs, thinkingMode: composer.thinkingMode, model: composer.model };
    const attachments = normalizeAiWritingAttachments(question.attachRefs);
    const epoch = epochRef.current;
    sendingRef.current = true;
    void (async () => {
      let deleted = false;
      try {
        await native.aiWritingDeleteLastAssistant(source.id);
        deleted = true;
        if (epoch !== epochRef.current || conversationRef.current?.id !== source.id) return;
        const outcome = await runAssistant({
          conversation: source,
          history,
          displayMessages,
          userText: question.content,
          attachRefs: attachments,
          request,
          epoch,
        });
        // 删除成功但新占位写入失败：DB 里旧回复已删，UI 同步移除以避免幽灵消息（错误已由 runAssistant 给出）。
        if (outcome === undefined && deleted && epoch === epochRef.current && conversationRef.current?.id === source.id) {
          setMessages(displayMessages);
        }
      } catch (error) {
        if (epoch === epochRef.current) setLoadError(getNativeErrorMessage(error) || "重试失败");
      } finally {
        if (epoch === epochRef.current) sendingRef.current = false;
      }
    })();
    return true;
  }, [runAssistant]);

  return useMemo(() => ({
    conversations, reloadHistory, resetHistoryView, activeConversation, messages, loading, loadError, busy, stream,
    mode, setMode, input, setInput: writeInput, appendInput, promptText, setPromptText, docRefs, setDocRefs,
    attachRefs, addAttachments, removeAttachment, clearAttachments, pickLocalFiles, pasteImages,
    thinking, setThinking,
    ready, aiEnabled, providerLabel: providerLabelOf(activeProvider.id), modelName: effectiveModel,
    modelOptions, loadModels, selectModel, modelListLoading,
    draftIds, attachRestoreHint, docsNoticeIds,
    newConversation, selectConversation, renameConversation, deleteConversation,
    send, stop, regenerate, retryInPlace, editPrompt,
  }), [
    conversations,
    reloadHistory, resetHistoryView, activeConversation, messages, loading, loadError, busy, stream,
    mode, setMode, input, writeInput, appendInput, promptText, setPromptText, docRefs, setDocRefs, attachRefs, addAttachments, removeAttachment, clearAttachments, pickLocalFiles, pasteImages,
    thinking, setThinking, ready, aiEnabled, activeProvider.id, effectiveModel, modelOptions, loadModels, selectModel, modelListLoading, draftIds, attachRestoreHint, docsNoticeIds,
    newConversation, selectConversation, renameConversation, deleteConversation, send, stop, regenerate, editPrompt,
    retryInPlace,
  ]);
}
