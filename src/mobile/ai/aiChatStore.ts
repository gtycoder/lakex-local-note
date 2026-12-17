/**
 * 移动端 AI 会话控制器（261023；P1.6 多会话历史）。
 *
 * 生命周期：
 *  · 页离开 ≠ 会话结束：状态在模块级 store + 常驻流订阅 → 后台继续、再进来能看完整回答；
 *  · App 进程结束：内存丢失，启动时从**设备本地**恢复「最近一次」会话；
 *  · 历史：每次会话落 `ai/history/{id}.json` + SQLite 索引，可列表/搜索/切回/删除；
 *  · 不存 Key/端点/温度，不进 S3。
 */
import type { AiWritingMode } from "../../core/aiWriting";
import { assertMessages } from "../../core/aiChatMessages";
import { buildAiSystemPrompt } from "../../core/aiCorpus";
import { aiErrorInfoFromCode } from "../../core/aiErrors";
import { aiCanTouchNetwork, aiNetworkHint } from "../../core/aiNetwork";
import { AI_SYSTEM_PROMPT } from "../../features/ai/aiPrompts";
import { bridge } from "../bridge";
import { ensureDb } from "../bridge/context";
import { reportMobileActionError } from "../lib/reportMobileActionError";
import {
  clearAiConversations,
  deleteAiConversation,
  latestAiConversationId,
  listAiConversations,
  listAiConversationIds,
  upsertAiConversation,
  type AiConversationMeta,
} from "../data/aiConversationRepository";
import { mimeTypeForFilename } from "../../core/assetNaming.js";
import { onAiStream, type AiChatSettingsView, type AiRequestPart } from "../native/aiChat";
import { loadAssetBytesFs } from "../native/assetFs";
import { AI_IMAGES_MAX, imagePartsOf, type AiPendingImage } from "./aiImages";
import { attachmentTextOf, type AiPendingAttachment, type AiPendingFile } from "./aiLocalFiles";
import {
  dataUrlToBytes,
  deleteConversationImages,
  imageExtOf,
  readConversationImageDataUrl,
  sweepOrphanConversationDirs,
  saveConversationImage,
  type AiStoredImageRef,
} from "./aiImageStore";
import {
  conversationFilePath,
  deleteConversationFile,
  readConversationFile,
  writeConversationFile,
  type StoredAiConversation,
  type StoredAiCorpusDoc,
  type StoredAiMessage,
} from "./aiConversationPersist";
import { loadAiEnabled } from "./aiSettings";
import {
  AI_CORPUS_MAX_DOCS,
  buildChatMessages,
  corpusBlockOf,
  takeCorpus,
  type ChatTurn,
} from "./aiSession";

export interface AiMessage extends StoredAiMessage {
  pendingFiles?: AiPendingFile[];
  id: string;
  streaming?: boolean;
}

export type AiCorpusDoc = StoredAiCorpusDoc;

export interface AiChatState {
  mode: AiWritingMode;
  enabled: boolean;
  settings: AiChatSettingsView | null;
  messages: AiMessage[];
  busy: boolean;
  corpus: AiCorpusDoc[];
  sendIds: string[];
  /** 当前会话 id（无消息时为空）；UI 用它加载消息图片。 */
  conversationId: string | null;
}

export type SendOutcome = { ok: true } | { ok: false; reason: string };

const EMPTY: AiChatState = { mode: "chat", enabled: false, settings: null, messages: [], busy: false, corpus: [], sendIds: [], conversationId: null };

let state: AiChatState = EMPTY;
let snapshot: AiChatState = EMPTY;
const listeners = new Set<() => void>();

let currentId: string | null = null;
let currentCreatedAt: string | null = null;
let currentSource: Partial<Pick<StoredAiConversation, "title" | "archive" | "promptText">> | undefined;
const pendingForks = new Set<string>();
let suppressPersist = false;
/** 上次写入的内容指纹（不含时间）：避免启动恢复后把 updatedAt 刷新、打乱历史排序。 */
let lastFingerprint = "";

function contentFingerprint(): string {
  return JSON.stringify({
    mode: state.mode,
    c: state.corpus.map((doc) => [doc.id, doc.title, doc.totalChars]),
    s: state.sendIds,
    m: state.messages.map((message) => [
      message.role, message.text, message.stopped, message.error?.message, message.streaming, message.completedAt,
      message.durationMs, message.thinkingMode, message.reasoning, message.images,
    ]),
  });
}

function set(patch: Partial<AiChatState>): void {
  state = { ...state, ...patch };
  snapshot = state;
  for (const listener of listeners) listener();
  if (!suppressPersist) schedulePersist();
}

function replaceLastAssistant(patch: Partial<AiMessage>): void {
  set({ messages: state.messages.map((m, i) => (i === state.messages.length - 1 && m.role === "assistant" ? { ...m, ...patch } : m)) });
}

export function getSnapshot(): AiChatState {
  return snapshot;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// ---- 持久化（1s 防抖写；会话文件 + SQLite 索引）----
let persistTimer: ReturnType<typeof setTimeout> | null = null;
let persistInFlight: Promise<void> | null = null;
let initialRestore: Promise<void> | null = null;
let historySelectionEpoch = 0;

function schedulePersist(): void {
  if (typeof setTimeout !== "function") return;
  if (persistTimer) clearTimeout(persistTimer);
  persistTimer = setTimeout(() => {
    persistTimer = null;
    void persistNow();
  }, 1000);
}

function ensureCurrentId(): { id: string; createdAt: string } | null {
  if (!currentId || !currentCreatedAt) {
    currentId = crypto.randomUUID();
    currentCreatedAt = new Date().toISOString();
  }
  return { id: currentId, createdAt: currentCreatedAt };
}

async function persistNow(): Promise<void> {
  if (persistInFlight) {
    await persistInFlight;
    return persistNow();
  }
  // 只有“真的问过”的会话才落盘：仅勾选资料不应在历史里留下空对话。
  if (state.messages.length === 0) return;
  const fingerprint = contentFingerprint();
  if (fingerprint === lastFingerprint) return;
  const ids = ensureCurrentId();
  if (!ids) return;
  const snapshot = {
    ...currentSource, id: ids.id, createdAt: ids.createdAt, mode: state.mode, corpus: state.corpus,
    sendIds: state.sendIds, messages: state.messages,
  };
  persistInFlight = (async () => {
    try {
      const meta = await writeConversationFile(snapshot);
      if (!meta) return;
      const db = await ensureDb();
      await upsertAiConversation(db, meta);
      if (currentId === ids.id) lastFingerprint = fingerprint;
    } catch { /* 落盘失败不打断对话（下次变更会再试）。 */ }
  })().finally(() => { persistInFlight = null; });
  await persistInFlight;
}

function toMessages(stored: StoredAiConversation): AiMessage[] {
  return stored.messages.map((message) => ({ ...message, id: crypto.randomUUID(), streaming: false }));
}

function applyStored(stored: StoredAiConversation): void {
  currentId = stored.id;
  currentCreatedAt = stored.createdAt;
  currentSource = { title: stored.title, archive: stored.archive, promptText: stored.promptText ?? stored.archive?.session.lakex?.promptText };
  suppressPersist = true;
  set({ mode: stored.mode ?? (stored.corpus.length ? "docs" : "chat"), messages: toMessages(stored), corpus: stored.corpus, sendIds: stored.sendIds, busy: false, conversationId: stored.id });
  suppressPersist = false;
  // 恢复的内容即落盘内容：不因「打开 App/切会话」刷新 updatedAt。
  lastFingerprint = contentFingerprint();
}

async function restoreLatest(): Promise<void> {
  const epoch = historySelectionEpoch;
  if (state.messages.length > 0) return;
  try {
    const db = await ensureDb();
    const ids = await listAiConversationIds(db);
    await sweepOrphanConversationDirs(ids, (id) => id === currentId || pendingForks.has(id));
    const id = await latestAiConversationId(db);
    if (!id || state.messages.length > 0 || epoch !== historySelectionEpoch) return;
    const stored = await readConversationFile(id);
    if (stored && epoch === historySelectionEpoch && !state.messages.length) applyStored(stored);
  } catch (error) {
    reportMobileActionError("恢复 AI 历史", error);
  }
}

export function ensureAiHistoryRestored(): Promise<void> {
  initialRestore ??= restoreLatest();
  return initialRestore;
}

export async function flushAiConversation(requireSaved = false): Promise<void> {
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  await persistNow();
  if (requireSaved && state.messages.length && lastFingerprint !== contentFingerprint()) {
    throw new Error("当前会话未能保存，请稍后重试");
  }
}

/** 历史列表 / 搜索（title + preview）。 */
export async function listConversations(query = ""): Promise<AiConversationMeta[]> {
  if (!state.busy) await flushAiConversation();
  const db = await ensureDb();
  return await listAiConversations(db, query);
}

/** 只读取某条历史会话（不切换当前会话；历史详情页用）。 */
export async function readConversationDetail(id: string): Promise<StoredAiConversation | null> {
  return readConversationFile(id);
}

/** 切到某条历史会话（会先取消在途请求）。 */
export async function openConversation(id: string): Promise<boolean> {
  const epoch = ++historySelectionEpoch;
  if (state.busy) await stop();
  try {
    await flushAiConversation();
    const stored = await readConversationFile(id);
    if (!stored) {
      const db = await ensureDb();
      await deleteAiConversation(db, id);
      return false;
    }
    if (historySelectionEpoch !== epoch) return false;
    applyStored(stored);
    return true;
  } catch {
    return false;
  }
}

/** 删除一条历史会话；删的是当前会话时回到空白新会话。 */
export async function deleteConversation(id: string): Promise<void> {
  if (id === currentId) {
    historySelectionEpoch += 1;
    if (state.busy) await stop();
    await flushAiConversation();
  }
  try {
    const db = await ensureDb();
    await deleteAiConversation(db, id);
    await deleteConversationFile(id);
    await deleteConversationImages(id);
  } catch (error) { reportMobileActionError("删除历史对话", error); }
  if (id === currentId) {
    // 正在流的会话被删除：先取消请求，否则 delta 会继续写进已被清空的 messages（busy 卡死）。
    if (activeRequestId) {
      await bridge.aiCancel(activeRequestId).catch(() => undefined);
      activeRequestId = null;
      assistantText = "";
      if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
    }
    currentId = null;
    currentCreatedAt = null;
    currentSource = undefined;
    lastFingerprint = "";
    suppressPersist = true;
    set({ mode: "chat", messages: [], corpus: [], sendIds: [], busy: false, conversationId: null });
    suppressPersist = false;
  }
}

/** 清空全部历史（设置页入口）。 */
export async function clearAllConversations(): Promise<void> {
  historySelectionEpoch += 1;
  await initialRestore;
  initialRestore ??= Promise.resolve();
  if (state.busy) await stop();
  if (persistTimer) { clearTimeout(persistTimer); persistTimer = null; }
  await persistInFlight;
  const db = await ensureDb();
  const ids = await listAiConversationIds(db);
  await clearAiConversations(db);
  currentId = null;
  currentCreatedAt = null;
  currentSource = undefined;
  lastFingerprint = "";
  suppressPersist = true;
  set({ mode: "chat", messages: [], corpus: [], sendIds: [], busy: false, conversationId: null });
  suppressPersist = false;
  for (const id of ids) {
    await deleteConversationFile(id);
    await deleteConversationImages(id);
  }
  await sweepOrphanConversationDirs([]);
}

// ---- 原生流（模块级常驻：页面关掉也不丢 delta）----
let nativeReady = false;
let activeRequestId: string | null = null;
let assistantText = "";
let startedAt = 0;
let rafHandle = 0;
let settingsLoading = false;

function finishAssistant(patch: Partial<AiMessage> = {}): void {
  const now = Date.now();
  set({ busy: false });
  replaceLastAssistant({ streaming: false, text: assistantText, completedAt: new Date(now).toISOString(), durationMs: Math.max(0, now - startedAt), ...patch });
}

function flushAssistant(): void {
  rafHandle = 0;
  replaceLastAssistant({ text: assistantText });
}

function ensureNative(): void {
  if (nativeReady) return;
  nativeReady = true;
  onAiStream({
    onDelta: (event) => {
      if (event.requestId !== activeRequestId) return;
      assistantText += event.delta;
      if (!rafHandle && typeof requestAnimationFrame === "function") rafHandle = requestAnimationFrame(flushAssistant);
      else if (!rafHandle) flushAssistant();
    },
    onError: (event) => {
      if (event.requestId !== activeRequestId) return;
      const info = aiErrorInfoFromCode({ code: event.code, status: event.status, detail: event.detail });
      activeRequestId = null;
      if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
      finishAssistant({ error: { message: info.message, retryable: info.retryable } });
    },
    onDone: (event) => {
      if (event.requestId !== activeRequestId) return;
      activeRequestId = null;
      if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
      finishAssistant({ reasoning: event.reasoning });
    },
  });
}

/** 页面每次打开都调（幂等）：装载开关/设置、订阅原生流、恢复最近一次会话。 */
export function init(): void {
  ensureNative();
  void ensureAiHistoryRestored();
  if (state.settings || settingsLoading) return;
  settingsLoading = true;
  set({ enabled: loadAiEnabled() });
  void bridge.aiGetSettings()
    .then((settings) => { settingsLoading = false; set({ settings }); })
    .catch(() => { settingsLoading = false; });
}

/**
 * 261217：设置保存 / 「AI 助手」开关切换后，立即刷新运行中的 AI 页状态（无需重启 App）。
 * 旧实现只改 localStorage，而 aiChatStore 的 enabled 只在首次 init() 时读一次 ⇒ 已挂载的
 * AI 页一直显示「AI 助手已关闭，请在设置中开启」；settings 也停在旧值。
 */
export function refreshSettings(): void {
  settingsLoading = false;
  set({ enabled: loadAiEnabled() });
  void bridge.aiGetSettings().then((settings) => set({ settings })).catch(() => undefined);
}

// ---- 会话/资料 ----
export async function newConversation(mode: AiWritingMode = "chat"): Promise<void> {
  const epoch = ++historySelectionEpoch;
  if (state.busy) await stop();
  await flushAiConversation();
  if (historySelectionEpoch !== epoch) return;
  currentId = null;
  currentCreatedAt = null;
  currentSource = undefined;
  lastFingerprint = "";
  suppressPersist = true;
  set({ mode, messages: [], busy: false, corpus: [], sendIds: [], conversationId: null });
  suppressPersist = false;
}

export function canChooseCorpus(chat: Pick<AiChatState, "mode" | "messages" | "corpus" | "sendIds" | "busy">): boolean {
  return chat.mode === "docs" && !chat.busy &&
    (!chat.messages.length || !chat.corpus.some((doc) => chat.sendIds.includes(doc.id) && doc.text.trim()));
}

export function selectCorpus(docs: AiCorpusDoc[]): void {
  if (!canChooseCorpus(state) || docs.length > AI_CORPUS_MAX_DOCS) return;
  set({ corpus: docs, sendIds: docs.map(({ id }) => id) });
}

// ---- 图片归档（历史展示用；模型侧仍只发当轮附件）----
async function archiveTurnImages(conversationId: string, images: readonly AiPendingImage[]): Promise<AiStoredImageRef[]> {
  const archived: AiStoredImageRef[] = [];
  for (const image of images.slice(0, 10)) {
    let bytes: Uint8Array | null = null;
    let mime = "";
    if (image.kind === "temp") {
      bytes = dataUrlToBytes(image.dataUrl);
      mime = image.mimeType;
    } else {
      try {
        bytes = await loadAssetBytesFs(image.noteId + "/" + image.filename);
        mime = mimeTypeForFilename(image.filename);
      } catch {
        bytes = null;
      }
    }
    if (!bytes || bytes.length === 0) continue;
    const ref: AiStoredImageRef = { id: crypto.randomUUID(), mime: mime || "image/jpeg", ext: imageExtOf(mime) };
    if (await saveConversationImage(conversationId, ref, bytes)) archived.push(ref);
  }
  return archived;
}

// ---- 发送 ----
export interface SendOptions {
  attachments?: readonly AiPendingAttachment[];
  history?: ChatTurn[];
  thinking?: AiChatSettingsView["thinking"];
}

export async function send(raw: string, options: SendOptions = {}): Promise<SendOutcome> {
  const question = raw.trim();
  if (!question) return { ok: false, reason: "" };
  if (state.busy) return { ok: false, reason: "正在生成中" };
  const online = typeof navigator === "undefined" ? true : navigator.onLine;
  if (!state.enabled) return { ok: false, reason: aiNetworkHint({ aiEnabled: false, online }) };
  if (!aiCanTouchNetwork({ aiEnabled: true, online })) return { ok: false, reason: aiNetworkHint({ aiEnabled: true, online }) };

  const docs = state.mode === "docs" ? state.corpus.filter((doc) => state.sendIds.includes(doc.id) && doc.text.trim()) : [];
  const budget = takeCorpus(docs);
  const corpusBlock = corpusBlockOf(budget);
  const history: ChatTurn[] = options.history ?? state.messages
    .filter((message) => !message.error && message.text.trim().length > 0)
    .map((message) => ({ role: message.role, text: message.text }));
  const attachments = options.attachments ?? [];
  if (attachments.length > AI_IMAGES_MAX) return { ok: false, reason: "一次最多发送 " + AI_IMAGES_MAX + " 个附件" };
  const files = attachments.filter((item) => item.kind === "file");
  const images = attachments.filter((item) => item.kind !== "file");
  let payload;
  try {
    const guarded = assertMessages(buildChatMessages({
      system: [buildAiSystemPrompt(AI_SYSTEM_PROMPT, Boolean(corpusBlock)), currentSource?.promptText].filter(Boolean).join("\n\n"),
      corpusBlock,
      history,
      question: [question, attachmentTextOf(files)].filter(Boolean).join("\n\n"),
    }));
    const imageParts = imagePartsOf(images);
    payload = guarded.map((message, index) => {
      const text = typeof message.content === "string"
        ? message.content
        : message.content.filter((part) => part.type === "text").map((part) => (part.type === "text" ? part.text : "")).join("");
      const isLastUser = index === guarded.length - 1 && message.role === "user";
      const content: string | AiRequestPart[] = isLastUser && imageParts.length > 0
        ? [{ type: "text", text }, ...imageParts]
        : text;
      return { role: message.role, content };
    });
  } catch (error) {
    return { ok: false, reason: (error as Error).message || "内容过长" };
  }

  const displayText = question + (images.length > 0 ? "\n[图片]" : "");
  const ids = ensureCurrentId();
  const conversationId = ids?.id ?? null;
  // 先归档图片再入状态（历史里能显示图；归档失败只保留 [图片] 占位，不影响发送）
  const archivedImages = conversationId && images.length ? await archiveTurnImages(conversationId, images) : [];
  if (currentId !== conversationId || state.busy) return { ok: false, reason: "" };
  const requestId = crypto.randomUUID();
  activeRequestId = requestId;
  startedAt = Date.now();
  const thinking = options.thinking ?? state.settings?.thinking;
  assistantText = "";
  set({
    busy: true,
    conversationId,
    messages: [
      ...state.messages,
      { id: crypto.randomUUID(), role: "user", createdAt: new Date(startedAt).toISOString(), text: displayText,
        ...(archivedImages.length ? { images: archivedImages } : {}),
        ...(files.length ? { pendingFiles: files, files: files.map(({ name, size }) => ({ name, size })) } : {}) },
      { id: crypto.randomUUID(), role: "assistant", createdAt: new Date(startedAt).toISOString(), text: "", streaming: true, thinkingMode: thinking ?? undefined },
    ],
  });
  try {
    const result = await bridge.aiChat({ requestId, messages: payload, model: state.settings?.model, thinking: options.thinking ?? undefined });
    if (activeRequestId !== requestId) return { ok: true };
    if (!result.ok) {
      const info = aiErrorInfoFromCode({ code: result.code, status: result.status, detail: result.detail });
      activeRequestId = null;
      if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
      finishAssistant({ error: { message: info.message, retryable: info.retryable } });
      return { ok: true };
    }
    if (!assistantText && result.text) assistantText = result.text;
    if (activeRequestId === requestId) {
      activeRequestId = null;
      if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
      finishAssistant({ reasoning: result.reasoning });
    }
    return { ok: true };
  } catch (error) {
    if (activeRequestId !== requestId) return { ok: true };
    const info = aiErrorInfoFromCode({ detail: (error as Error).message });
    activeRequestId = null;
    if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
    finishAssistant({ error: { message: info.message, retryable: info.retryable } });
    return { ok: true };
  }
}

export async function stop(): Promise<void> {
  const requestId = activeRequestId;
  if (!requestId) return;
  activeRequestId = null;
  if (rafHandle) { cancelAnimationFrame(rafHandle); rafHandle = 0; }
  finishAssistant({ stopped: true });
  await bridge.aiCancel(requestId).catch(() => undefined);
}

/** 通过同一问题的上下文创建新分支，保留来源会话及后续回答。 */
export async function forkQuestion(questionId: string, text: string, thinking?: AiChatSettingsView["thinking"]): Promise<SendOutcome> {
  const sourceId = currentId;
  const createdAt = currentCreatedAt;
  const source = state;
  const origin = currentSource;
  const index = source.messages.findIndex((message) => message.id === questionId && message.role === "user");
  const epoch = historySelectionEpoch;
  if (!sourceId || !createdAt || index < 0 || source.busy || !text.trim()) return { ok: false, reason: "" };
  if (!source.enabled) return { ok: false, reason: "AI 助手已关闭" };
  if (!aiCanTouchNetwork({ aiEnabled: true, online: navigator.onLine })) return { ok: false, reason: "当前网络不可用" };
  const question = source.messages[index];
  if (question.files?.length && !question.pendingFiles?.length) {
    return { ok: false, reason: "原提问包含本机文件，请在新对话中重新添加后发送" };
  }
  const forkId = crypto.randomUUID();
  let attached = false;
  pendingForks.add(forkId);
  set({ busy: true });
  try {
    const meta = await writeConversationFile({ ...origin, id: sourceId, createdAt, mode: source.mode, corpus: source.corpus, sendIds: source.sendIds, messages: source.messages });
    if (!meta) return { ok: false, reason: "保存原对话失败" };
    await upsertAiConversation(await ensureDb(), meta);
    const prefix = source.messages.slice(0, index).map((message) => ({ ...message, archiveId: undefined }));
    for (const message of prefix) {
      for (const image of message.images ?? []) {
        const url = await readConversationImageDataUrl(sourceId, image);
        const bytes = url ? dataUrlToBytes(url) : null;
        if (bytes && !(await saveConversationImage(forkId, image, bytes, { archive: true }))) return { ok: false, reason: "复制对话图片失败" };
      }
    }
    const images: AiPendingImage[] = [];
    for (const image of question.images ?? []) {
      const dataUrl = await readConversationImageDataUrl(sourceId, image);
      if (!dataUrl) return { ok: false, reason: "原提问图片已失效" };
      images.push({ id: image.id, kind: "temp", dataUrl, mimeType: image.mime, bytes: dataUrlToBytes(dataUrl)?.length ?? 0 });
    }
    if (currentId !== sourceId || historySelectionEpoch !== epoch) return { ok: false, reason: "" };
    currentId = forkId;
    currentSource = origin?.promptText ? { promptText: origin.promptText } : undefined;
    currentCreatedAt = new Date().toISOString();
    lastFingerprint = "";
    set({ messages: prefix, conversationId: forkId, busy: false });
    const outcome = await send(text, { attachments: [...images, ...(question.pendingFiles ?? [])], thinking });
    attached = outcome.ok;
    if (!attached && currentId === forkId) {
      currentId = sourceId;
      currentCreatedAt = createdAt;
      currentSource = origin;
      set(source);
    }
    return outcome;
  } catch {
    return { ok: false, reason: "创建对话分支失败" };
  } finally {
    pendingForks.delete(forkId);
    if (!attached) {
      if (currentId === forkId) {
        currentId = sourceId;
        currentCreatedAt = createdAt;
        currentSource = origin;
        set(source);
      } else if (currentId === sourceId && state.busy) {
        set({ busy: false });
      }
      await deleteConversationFile(forkId);
      await deleteConversationImages(forkId);
      try { await deleteAiConversation(await ensureDb(), forkId); } catch { /* 分支尚未写入索引。 */ }
    }
  }
}

export function retry(assistantId: string, thinking?: AiChatSettingsView["thinking"]): Promise<SendOutcome> {
  const index = state.messages.findIndex((message) => message.id === assistantId && message.role === "assistant");
  const question = index < 1 ? undefined : state.messages.slice(0, index).findLast((message) => message.role === "user");
  return question
    ? forkQuestion(question.id, promptText(question), thinking)
    : Promise.resolve({ ok: false, reason: "" });
}

export function promptText(message: Pick<AiMessage, "text" | "images">): string {
  return message.images?.length ? message.text.replace(/\n\[图片\]$/, "") : message.text;
}

/** 当前会话 id（调试/测试用；正常 UI 不需要）。 */
export function currentConversationId(): string | null {
  return currentId;
}

export { conversationFilePath };
