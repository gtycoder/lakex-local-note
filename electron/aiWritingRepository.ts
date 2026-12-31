/**
 * AI 写作空间（桌面）本地仓库：会话 + 消息。
 *
 * 存储 = 主库 metadata.sqlite3 的两张独立表（**不**进树/搜索/同步/S3；设备本地）。
 * 表结构在 electron/schemaInit.ts；形状/上限的单一来源是 src/core/aiWriting.ts。
 */
import crypto from "node:crypto";
import type { DbLike } from "./dbLike.js";
import {
  AI_WRITING_MODES,
  normalizeAiWritingAttachments,
  type AiWritingConversation,
  type AiWritingDocRef,
  type AiWritingMessage,
  type AiWritingMode,
  type AiWritingQuestionMatch,
} from "../src/core/aiWriting.js";
import type { AiWritingAttachment } from "../src/core/aiWriting.js";
import type { ImportedChat } from "../src/lib/chatArchive/history.js";
import type { AiLocalFileRef } from "../src/core/aiProviders.js";
import type { AiThinkingMode } from "../src/core/aiProviders.js";

interface ConversationRow {
  id: string;
  mode: string;
  title: string;
  prompt_text: string | null;
  doc_refs: string | null;
  created_at: string;
  updated_at: string;
  archive_source?: string | null;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  role: string;
  content: string;
  attach_refs: string | null;
  reasoning: string | null;
  thinking_mode: AiThinkingMode | null;
  duration_ms: number | null;
  stopped: number;
  error: string | null;
  sort_order: number;
  created_at: string;
}

export interface CreateConversationInput {
  mode: AiWritingMode;
  title: string;
  promptText?: string | null;
  docRefs?: readonly AiWritingDocRef[];
  forkFrom?: { conversationId: string; beforeMessageId: string };
}

export interface AppendMessageInput {
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  attachRefs?: readonly AiWritingAttachment[];
  reasoning?: string | null;
  thinkingMode?: AiThinkingMode;
  durationMs?: number | null;
  stopped?: boolean;
  error?: string | null;
  createdAt?: string;
  id?: string;
}

export interface UpdateMessageInput {
  content?: string;
  reasoning?: string | null;
  durationMs?: number | null;
  stopped?: boolean;
  error?: string | null;
}

function nowIso(): string {
  return new Date().toISOString();
}

function newId(prefix: string): string {
  return prefix + "-" + crypto.randomUUID();
}

const QUESTION_SEARCH_SNIPPET_RADIUS = 24;

/** A9：LIKE 字面量转义（\\ % _）；整条查询按单个字符串匹配，不做多词拆分。 */
function escapeLikeLiteral(value: string): string {
  let out = "";
  for (const ch of value) {
    if (ch === "\\" || ch === "%" || ch === "_") out += "\\";
    out += ch;
  }
  return out;
}

/** A9：命中片段 = 围绕首次命中位置取前后 ~24 字，折叠空白并加首尾省略号（用于行内「提问命中」tooltip）。 */
function questionMatchSnippet(content: string, keyword: string): string {
  const index = content.toLowerCase().indexOf(keyword.toLowerCase());
  const center = index >= 0 ? index : 0;
  const start = Math.max(0, center - QUESTION_SEARCH_SNIPPET_RADIUS);
  const end = Math.min(content.length, center + keyword.length + QUESTION_SEARCH_SNIPPET_RADIUS);
  const body = content.slice(start, end).replace(/\s+/g, " ").trim();
  return (start > 0 ? "…" : "") + body + (end < content.length ? "…" : "");
}

function normalizeMode(value: string): AiWritingMode {
  return (AI_WRITING_MODES as readonly string[]).includes(value) ? (value as AiWritingMode) : "chat";
}

function safeJsonArray(value: string | null): unknown[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function parseDocRefs(value: string | null): AiWritingDocRef[] {
  const out: AiWritingDocRef[] = [];
  for (const item of safeJsonArray(value)) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const kind = row.kind === "quick-note" ? "quick-note" : row.kind === "note" ? "note" : null;
    const id = typeof row.id === "string" ? row.id : "";
    const title = typeof row.title === "string" ? row.title : "";
    if (!kind || !id) continue;
    out.push({ kind, id, title: title || "未命名" });
  }
  return out;
}

function toConversation(row: ConversationRow): AiWritingConversation {
  return {
    id: row.id,
    mode: normalizeMode(row.mode),
    title: row.title,
    promptText: row.prompt_text ?? null,
    docRefs: parseDocRefs(row.doc_refs),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseAttachRefs(value: string | null): AiWritingAttachment[] {
  if (!value) return [];
  return normalizeAiWritingAttachments(safeJsonArray(value));
}

function toMessage(row: MessageRow): AiWritingMessage {
  const attachRefs = parseAttachRefs(row.attach_refs);
  return {
    id: row.id,
    conversationId: row.conversation_id,
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    ...(attachRefs.length > 0 ? { attachRefs } : {}),
    reasoning: row.reasoning ?? null,
    ...(row.thinking_mode ? { thinkingMode: row.thinking_mode } : {}),
    durationMs: typeof row.duration_ms === "number" ? row.duration_ms : null,
    stopped: row.stopped === 1,
    error: row.error ?? null,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

function parseArchiveSource(raw: unknown): ImportedChat<AiLocalFileRef> | undefined {
  return typeof raw === "string" ? JSON.parse(raw) as ImportedChat<AiLocalFileRef> : undefined;
}

function clipTitle(title: string): string {
  const compact = title.replace(/\s+/g, " ").trim();
  return compact ? Array.from(compact).slice(0, 80).join("") : "新的对话";
}

export class AiWritingRepository {
  private readonly db: DbLike;

  constructor(db: DbLike) {
    this.db = db;
  }

  /** 历史列表（按最近更新倒序；消息不预读）。 */
  listConversations(): AiWritingConversation[] {
    const rows = this.db
      .prepare("SELECT id, mode, title, prompt_text, doc_refs, created_at, updated_at FROM ai_writing_conversations ORDER BY updated_at DESC")
      .all() as ConversationRow[];
    return rows.map(toConversation);
  }

  /**
   * A9（261231）：按「完整首条用户提问」检索会话（只读既有消息表 LIKE；不建 FTS / 索引、不做多词拆分）。
   * - 空查询 / 没有首条 user 消息的会话安全返回（不进结果）；
   * - 整条查询按单个字符串匹配，% _ \\ 按字面量转义（SQLite LIKE ... ESCAPE '\\'）；
   * - 大小写沿用 SQLite LIKE 的 ASCII 不敏感；返回会话 id + 单行片段，顺序 = 会话最近更新倒序。
   */
  searchFirstQuestion(query: string): AiWritingQuestionMatch[] {
    const keyword = query.trim();
    if (!keyword) return [];
    const rows = this.db
      .prepare(
        "SELECT c.id AS conversationId, m.content AS content " +
        "FROM ai_writing_conversations c " +
        "JOIN ai_writing_messages m ON m.id = (" +
        "  SELECT u.id FROM ai_writing_messages u " +
        "  WHERE u.conversation_id = c.id AND u.role = 'user' " +
        "  ORDER BY u.sort_order ASC, u.created_at ASC, u.id ASC LIMIT 1" +
        ") " +
        "WHERE m.content LIKE ? ESCAPE '\\' " +
        "ORDER BY c.updated_at DESC",
      )
      .all("%" + escapeLikeLiteral(keyword) + "%") as Array<{ conversationId: string; content: string }>;
    return rows.map((row) => ({
      conversationId: row.conversationId,
      snippet: questionMatchSnippet(row.content ?? "", keyword),
    }));
  }

  getConversation(id: string): AiWritingConversation | null {
    const row = this.db
      .prepare("SELECT id, mode, title, prompt_text, doc_refs, created_at, updated_at, archive_source FROM ai_writing_conversations WHERE id = ?")
      .get(id) as ConversationRow | undefined;
    if (!row) return null;
    const conversation = toConversation(row);
    const archive = parseArchiveSource(row.archive_source);
    if (archive?.session.lakex) conversation.archiveDocs = archive.session.lakex.docs;
    return conversation;
  }

  createConversation(input: CreateConversationInput): AiWritingConversation {
    const id = newId("aiw");
    const now = nowIso();
    const docRefs = JSON.stringify((input.docRefs ?? []).slice(0, 200));
    return this.db.transaction(() => {
      this.db.prepare("INSERT INTO ai_writing_conversations(id, mode, title, prompt_text, doc_refs, created_at, updated_at) VALUES(?,?,?,?,?,?,?)")
        .run(id, normalizeMode(input.mode), clipTitle(input.title), input.promptText ?? null, docRefs, now, now);
      if (input.forkFrom) {
        const history = this.listMessages(input.forkFrom.conversationId);
        const index = history.findIndex((message) => message.id === input.forkFrom?.beforeMessageId && message.role === "user");
        if (index < 0) throw new Error("分支的原提问已不存在");
        for (const message of history.slice(0, index)) this.appendMessage({ ...message, id: undefined, conversationId: id });
        const source = this.readArchiveSource(input.forkFrom.conversationId);
        if (source?.session.lakex?.docs.length) {
          const session = {
            ...source.session, id, pinned: false, inserted_at: now, updated_at: now, current_message_id: 0, messages: [],
            lakex: { ...source.session.lakex, replies: undefined },
          };
          this.db.prepare("UPDATE ai_writing_conversations SET archive_source = ? WHERE id = ?")
            .run(JSON.stringify({ session, images: [] }), id);
        }
      }
      return this.getConversation(id)!;
    })();
  }

  renameConversation(id: string, title: string): AiWritingConversation | null {
    const now = nowIso();
    this.db.prepare("UPDATE ai_writing_conversations SET title = ?, updated_at = ? WHERE id = ?").run(clipTitle(title), now, id);
    return this.getConversation(id);
  }

  /** 输入卡状态（提示词 chip / 文档 chip / 模式）：重开会话时恢复。 */
  updateConversationComposer(
    id: string,
    patch: { promptText?: string | null; docRefs?: readonly AiWritingDocRef[]; mode?: AiWritingMode },
  ): AiWritingConversation | null {
    const current = this.getConversation(id);
    if (!current) return null;
    const promptText = patch.promptText === undefined ? current.promptText : patch.promptText;
    const docRefs = patch.docRefs === undefined ? current.docRefs : patch.docRefs;
    const mode = patch.mode === undefined ? current.mode : normalizeMode(patch.mode);
    this.db
      .prepare("UPDATE ai_writing_conversations SET prompt_text = ?, doc_refs = ?, mode = ? WHERE id = ?")
      .run(promptText, JSON.stringify(docRefs.slice(0, 200)), mode, id);
    return this.getConversation(id);
  }

  readArchiveSource(id: string): ImportedChat<AiLocalFileRef> | undefined {
    const row = this.db.prepare("SELECT archive_source FROM ai_writing_conversations WHERE id = ?").get(id) as Pick<ConversationRow, "archive_source"> | undefined;
    return parseArchiveSource(row?.archive_source);
  }

  importArchiveConversations(items: Array<{
    conversation: AiWritingConversation;
    source: ImportedChat<AiLocalFileRef>;
    messages: AppendMessageInput[];
  }>): void {
    this.db.transaction(() => {
      const insert = this.db.prepare(
        "INSERT INTO ai_writing_conversations(id, mode, title, prompt_text, doc_refs, created_at, updated_at, archive_source) VALUES(?,?,?,?,?,?,?,?)",
      );
      const restoreDate = this.db.prepare("UPDATE ai_writing_conversations SET updated_at = ? WHERE id = ?");
      for (const { conversation, source, messages } of items) {
        const { id, mode, title, promptText, docRefs, createdAt, updatedAt } = conversation;
        insert.run(id, mode, title, promptText, JSON.stringify(docRefs), createdAt, updatedAt, JSON.stringify(source));
        for (const message of messages) this.appendMessage(message);
        restoreDate.run(updatedAt, id);
      }
    })();
  }

  /** 删除会话（消息级联）。 */
  deleteConversation(id: string): void {
    this.db.transaction(() => {
      this.db.prepare("DELETE FROM ai_writing_messages WHERE conversation_id = ?").run(id);
      this.db.prepare("DELETE FROM ai_writing_conversations WHERE id = ?").run(id);
    })();
  }

  clearConversations(): number {
    return this.db.transaction(() => {
      this.db.prepare("DELETE FROM ai_writing_messages").run();
      return this.db.prepare("DELETE FROM ai_writing_conversations").run().changes;
    })();
  }

  listMessages(conversationId: string): AiWritingMessage[] {
    const rows = this.db
      .prepare("SELECT id, conversation_id, role, content, attach_refs, reasoning, thinking_mode, duration_ms, stopped, error, sort_order, created_at FROM ai_writing_messages WHERE conversation_id = ? ORDER BY sort_order ASC")
      .all(conversationId) as MessageRow[];
    return rows.map(toMessage);
  }

  /** 追加消息（同时把会话 updated_at 推到最新 = 历史列表排序依据）。 */
  appendMessage(input: AppendMessageInput): AiWritingMessage {
    if (!this.db.prepare("SELECT 1 FROM ai_writing_conversations WHERE id = ?").get(input.conversationId)) throw new Error("会话不存在：" + input.conversationId);
    const row = this.db
      .prepare("SELECT COALESCE(MAX(sort_order), -1) AS maxOrder FROM ai_writing_messages WHERE conversation_id = ?")
      .get(input.conversationId) as { maxOrder: number } | undefined;
    const sortOrder = (row?.maxOrder ?? -1) + 1;
    const id = input.id ?? newId("aiwm");
    const now = nowIso();
    this.db.transaction(() => {
      this.db
        .prepare(
          "INSERT INTO ai_writing_messages(id, conversation_id, role, content, attach_refs, reasoning, thinking_mode, duration_ms, stopped, error, sort_order, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(id, input.conversationId, input.role, input.content ?? "", input.role === "user" && input.attachRefs?.length ? JSON.stringify(normalizeAiWritingAttachments(input.attachRefs)) : null, input.reasoning ?? null, input.role === "assistant" ? input.thinkingMode ?? null : null, input.durationMs ?? null, input.stopped ? 1 : 0, input.error ?? null, sortOrder, input.createdAt ?? now);
      this.db.prepare("UPDATE ai_writing_conversations SET updated_at = ? WHERE id = ?").run(now, input.conversationId);
    })();
    const saved = this.db
      .prepare("SELECT id, conversation_id, role, content, attach_refs, reasoning, thinking_mode, duration_ms, stopped, error, sort_order, created_at FROM ai_writing_messages WHERE id = ?")
      .get(id) as MessageRow | undefined;
    if (!saved) throw new Error("消息写入失败");
    return toMessage(saved);
  }

  /** 流式结束/失败时回填内容、思考、耗时、停止与错误。 */
  updateMessage(id: string, patch: UpdateMessageInput): AiWritingMessage | null {
    const current = this.db
      .prepare("SELECT id, conversation_id, role, content, attach_refs, reasoning, thinking_mode, duration_ms, stopped, error, sort_order, created_at FROM ai_writing_messages WHERE id = ?")
      .get(id) as MessageRow | undefined;
    if (!current) return null;
    const content = patch.content === undefined ? current.content : patch.content;
    const reasoning = patch.reasoning === undefined ? current.reasoning : patch.reasoning;
    const durationMs = patch.durationMs === undefined ? current.duration_ms : patch.durationMs;
    const stopped = patch.stopped === undefined ? current.stopped : patch.stopped ? 1 : 0;
    const error = patch.error === undefined ? current.error : patch.error;
    this.db
      .prepare("UPDATE ai_writing_messages SET content = ?, reasoning = ?, duration_ms = ?, stopped = ?, error = ? WHERE id = ?")
      .run(content, reasoning, durationMs, stopped, error, id);
    const saved = this.db
      .prepare("SELECT id, conversation_id, role, content, attach_refs, reasoning, thinking_mode, duration_ms, stopped, error, sort_order, created_at FROM ai_writing_messages WHERE id = ?")
      .get(id) as MessageRow | undefined;
    return saved ? toMessage(saved) : null;
  }

  deleteMessage(id: string): void {
    this.db.prepare("DELETE FROM ai_writing_messages WHERE id = ?").run(id);
  }

  /** 启动清理粘贴图片目录用：所有历史 attach_refs 里的 paste- token（不读正文）。 */
  listPastedAttachmentTokens(): Set<string> {
    const rows = this.db
      .prepare("SELECT attach_refs FROM ai_writing_messages WHERE attach_refs IS NOT NULL")
      .all() as Array<{ attach_refs: string | null }>;
    const tokens = new Set<string>();
    for (const row of rows) {
      for (const item of safeJsonArray(row.attach_refs)) {
        if (!item || typeof item !== "object") continue;
        const ref = item as { kind?: unknown; token?: unknown };
        if (ref.kind === "local" && typeof ref.token === "string" && ref.token.startsWith("paste-")) tokens.add(ref.token);
      }
    }
    const archiveRows = this.db.prepare("SELECT archive_source FROM ai_writing_conversations WHERE archive_source IS NOT NULL").all() as Array<Pick<ConversationRow, "archive_source">>;
    for (const row of archiveRows) {
      for (const { image } of parseArchiveSource(row.archive_source)?.images ?? []) tokens.add(image.token);
    }
    return tokens;
  }

  /** 「重新生成」：删掉最后一条助手消息（不存在则无操作）。 */
  deleteLastAssistantMessage(conversationId: string): void {
    this.db
      .prepare("DELETE FROM ai_writing_messages WHERE id = (SELECT id FROM ai_writing_messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY sort_order DESC LIMIT 1)")
      .run(conversationId);
  }
}
