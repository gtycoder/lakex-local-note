/**
 * AI 历史对话的**文件正文**与序列化（261023 P1.6，多会话）。
 *
 * 分工：
 *  · 正文（消息 + 资料快照）→ App 私有 Data `ai/history/{id}.json`（BodyStore 原子写，≤2 MiB/份）；
 *  · 列表/搜索元数据 → SQLite `ai_conversations`（见 data/aiConversationRepository.ts）；
 *  · **不进 S3、不存 API Key / baseUrl / 温度**；历史迁移走 V3 ZIP。
 */
import { MAX_CHAT_SESSION_BYTES } from "../../core/chatArchive/format";
import type { ArchiveDocument, ImportedChat } from "../../lib/chatArchive/history";
import type { AiWritingMode } from "../../core/aiWriting";
import type { AiConversationMeta } from "../data/aiConversationRepository";
import { isValidImageRef, type AiStoredImageRef } from "./aiImageStore";
import { getBodyStore } from "../native/bodyStore";

import { AI_CONVERSATION_DIR } from "./aiHistoryFiles";
export const AI_CONVERSATION_VERSION = 3;
export const AI_CONVERSATION_MAX_BYTES = 2 * 1024 * 1024;
const MAX_IMPORTED_BODY_BYTES = 2 * MAX_CHAT_SESSION_BYTES + AI_CONVERSATION_MAX_BYTES;

const ID_RE = /^[A-Za-z0-9-]{8,64}$/;

export interface StoredAiMessage {
  role: "user" | "assistant";
  text: string;
  stopped?: boolean;
  archiveId?: number;
  createdAt?: string;
  files?: Array<{ name: string; size: number }>;
  completedAt?: string;
  durationMs?: number;
  thinkingMode?: "enabled" | "disabled";
  reasoning?: string;
  error?: { message: string; retryable: boolean };
  /** 存档图片引用（字节在 ai/history/{id}/images/，JSON 不存 base64）。 */
  images?: AiStoredImageRef[];
}

export interface StoredAiCorpusDoc extends Omit<ArchiveDocument, "kind"> {
  kind?: ArchiveDocument["kind"];
  text: string;
  totalChars: number;
}

export interface StoredAiConversation {
  v: number;
  id: string;
  title: string;
  preview: string;
  createdAt: string;
  updatedAt: string;
  corpus: StoredAiCorpusDoc[];
  sendIds: string[];
  mode?: AiWritingMode;
  archive?: ImportedChat<AiStoredImageRef>;
  promptText?: string;
  messages: StoredAiMessage[];
}

export interface ConversationSnapshot {
  id: string;
  createdAt: string;
  title?: string;
  corpus: StoredAiCorpusDoc[];
  sendIds: string[];
  mode?: AiWritingMode;
  archive?: ImportedChat<AiStoredImageRef>;
  promptText?: string;
  messages: Array<StoredAiMessage & { streaming?: boolean }>;
}

export interface SerializedConversation {
  json: string;
  meta: AiConversationMeta;
}

/** 会话标题：首条用户消息前 30 字；没有就「AI 对话」。 */
export function conversationTitle(messages: readonly { role: string; text: string }[]): string {
  const first = messages.find((message) => message.role === "user" && message.text.trim());
  const title = (first?.text ?? "").replace(/\s+/g, " ").trim().slice(0, 30);
  return title || "AI 对话";
}

/** 列表副标题/搜索用摘录：首问 + 最后一条回答（≤240 字）。 */
export function conversationPreview(messages: readonly { role: string; text: string }[]): string {
  const firstUser = messages.find((message) => message.role === "user" && message.text.trim())?.text ?? "";
  const lastAnswer = messages.toReversed().find((message) => message.role === "assistant" && message.text.trim())?.text ?? "";
  return (firstUser.replace(/\s+/g, " ").trim() + " " + lastAnswer.replace(/\s+/g, " ").trim()).trim().slice(0, 240);
}

function messageTiming(message: StoredAiMessage): Partial<StoredAiMessage> {
  return {
    ...(Number.isSafeInteger(message.archiveId) && message.archiveId! >= 0 ? { archiveId: message.archiveId } : {}),
    ...(typeof message.createdAt === "string" && Number.isFinite(Date.parse(message.createdAt)) ? { createdAt: message.createdAt } : {}),
    ...(Array.isArray(message.files) && message.files.length ? { files: message.files
      .filter((file) => file && typeof file.name === "string" && Number.isSafeInteger(file.size) && file.size >= 0)
      .map(({ name, size }) => ({ name, size })) } : {}),
    ...(typeof message.completedAt === "string" && Number.isFinite(Date.parse(message.completedAt)) ? { completedAt: message.completedAt } : {}),
    ...(typeof message.durationMs === "number" && Number.isFinite(message.durationMs) && message.durationMs >= 0 ? { durationMs: message.durationMs } : {}),
    ...(message.thinkingMode === "enabled" || message.thinkingMode === "disabled" ? { thinkingMode: message.thinkingMode } : {}),
  };
}

/** 序列化 + 生成索引元数据；空会话/超限返回 null。纯函数，可单测。 */
export function serializeConversation(snapshot: ConversationSnapshot, now: number = Date.now(), updatedAt = new Date(now).toISOString()): SerializedConversation | null {
  const messages: StoredAiMessage[] = [];
  for (const message of snapshot.messages) {
    if (!message.text && !message.error && !message.reasoning && !message.images?.length && !message.stopped && message.archiveId === undefined) continue;
    const images = (message.images ?? []).filter(isValidImageRef).map((image) => ({ id: image.id, mime: image.mime, ext: image.ext }));
    messages.push({
      role: message.role,
      text: message.text,
      ...messageTiming(message),
      ...(typeof message.reasoning === "string" && message.reasoning ? { reasoning: message.archiveId === undefined ? message.reasoning.slice(0, 32_000) : message.reasoning } : {}),
      ...(message.stopped || message.streaming ? { stopped: true } : {}),
      ...(message.error ? { error: message.error } : {}),
      ...(images.length > 0 ? { images } : {}),
    });
  }
  if (messages.length === 0 && snapshot.corpus.length === 0 && !snapshot.archive) return null;
  const payload: StoredAiConversation = {
    v: AI_CONVERSATION_VERSION,
    id: snapshot.id,
    title: snapshot.title ?? conversationTitle(messages),
    preview: conversationPreview(messages),
    createdAt: snapshot.createdAt,
    updatedAt,
    corpus: snapshot.corpus.map(({ id, kind, title, text, totalChars }) => ({ id, kind, title, text, totalChars })),
    mode: snapshot.mode ?? (snapshot.corpus.length ? "docs" : "chat"),
    archive: snapshot.archive,
    promptText: snapshot.promptText,
    sendIds: [...snapshot.sendIds],
    messages,
  };
  const encoder = new TextEncoder();
  let json = JSON.stringify(payload);
  let bytes = encoder.encode(json).length;
  const limit = snapshot.archive ? MAX_IMPORTED_BODY_BYTES : AI_CONVERSATION_MAX_BYTES;
  if (bytes > limit && !snapshot.archive && messages.some((message) => message.reasoning)) {
    for (const message of messages) delete message.reasoning;
    json = JSON.stringify(payload);
    bytes = encoder.encode(json).length;
  }
  if (bytes > limit) return null;
  return {
    json,
    meta: {
      id: payload.id,
      title: payload.title,
      preview: payload.preview,
      createdAt: payload.createdAt,
      updatedAt: payload.updatedAt,
      messageCount: messages.length,
      bytes,
      docs: payload.corpus.map((doc) => ({ id: doc.id, title: doc.title })),
    },
  };
}

/** 反序列化（版本/损坏/超限/空 ⇒ null）。纯函数，可单测。 */
export function parseConversation(raw: string | null): StoredAiConversation | null {
  if (!raw) return null;
  const bytes = new TextEncoder().encode(raw).length;
  if (bytes > MAX_IMPORTED_BODY_BYTES) return null;
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }
  const data = parsed as Partial<StoredAiConversation>;
  if (!data || data.v !== AI_CONVERSATION_VERSION) return null;
  if (typeof data.id !== "string" || !ID_RE.test(data.id)) return null;
  if (typeof data.createdAt !== "string" || typeof data.updatedAt !== "string") return null;
  const updated = Date.parse(data.updatedAt);
  if (!Number.isFinite(updated)) return null;
  if (bytes > AI_CONVERSATION_MAX_BYTES && !data.archive) return null;
  if (!Array.isArray(data.messages) || !Array.isArray(data.corpus) || !Array.isArray(data.sendIds)) return null;
  const messages: StoredAiMessage[] = [];
  for (const message of data.messages) {
    if (!message || (message.role !== "user" && message.role !== "assistant")) continue;
    if (typeof message.text !== "string") continue;
    const images = Array.isArray(message.images) ? message.images.filter(isValidImageRef).map((image) => ({ id: image.id, mime: image.mime, ext: image.ext })) : [];
    messages.push({
      role: message.role,
      text: message.text,
      ...messageTiming(message),
      ...(typeof message.reasoning === "string" && message.reasoning ? { reasoning: message.archiveId === undefined ? message.reasoning.slice(0, 32_000) : message.reasoning } : {}),
      ...(message.stopped ? { stopped: true } : {}),
      ...(message.error && typeof message.error.message === "string"
        ? { error: { message: message.error.message, retryable: Boolean(message.error.retryable) } }
        : {}),
      ...(images.length > 0 ? { images } : {}),
    });
  }
  const corpus = data.corpus
    .filter((doc) => doc && typeof doc.id === "string" && typeof doc.title === "string" && typeof doc.text === "string" && typeof doc.totalChars === "number")
    .map((doc) => ({ id: doc.id, kind: doc.kind === "quick-note" ? "quick-note" as const : "note" as const, title: doc.title, text: doc.text, totalChars: doc.totalChars }));
  const sendIds = data.sendIds.filter((id): id is string => typeof id === "string" && corpus.some((doc) => doc.id === id));
  if (messages.length === 0 && corpus.length === 0 && !data.archive) return null;
  return {
    v: AI_CONVERSATION_VERSION,
    id: data.id,
    title: typeof data.title === "string" && data.title ? data.title : conversationTitle(messages),
    preview: typeof data.preview === "string" ? data.preview : conversationPreview(messages),
    createdAt: data.createdAt,
    updatedAt: data.updatedAt,
    corpus,
    mode: data.mode === "chat" || data.mode === "docs" ? data.mode : corpus.length ? "docs" : "chat",
    archive: data.archive,
    promptText: typeof data.promptText === "string" ? data.promptText : undefined,
    sendIds,
    messages,
  };
}

export function conversationFilePath(id: string): string {
  if (!ID_RE.test(id)) throw new Error("非法会话 id");
  return AI_CONVERSATION_DIR + "/" + id + ".json";
}

export async function readConversationFile(id: string): Promise<StoredAiConversation | null> {
  try {
    const raw = await getBodyStore().readText(conversationFilePath(id));
    return parseConversation(raw);
  } catch {
    return null;
  }
}

export async function writeConversationFile(snapshot: ConversationSnapshot, updatedAt?: string): Promise<AiConversationMeta | null> {
  const serialized = serializeConversation(snapshot, updatedAt === undefined ? undefined : Date.parse(updatedAt), updatedAt);
  if (!serialized) return null;
  const body = getBodyStore();
  await body.writeText(conversationFilePath(snapshot.id), serialized.json);
  return serialized.meta;
}

export async function deleteConversationFile(id: string): Promise<void> {
  try { await getBodyStore().remove(conversationFilePath(id)); } catch { /* 不存在/失败都算删掉 */ }
}
