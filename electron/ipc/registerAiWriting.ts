import path from "node:path";
import { app, BrowserWindow, dialog, type IpcMainInvokeEvent, type OpenDialogOptions, type SaveDialogOptions } from "electron";
import type { IpcRegistrar } from "./registrar.js";
import { Store } from "../store.js";
import { IpcInputError } from "../ipcLimits.js";
import {
  AI_WRITING_MAX_ATTACHMENTS,
  aiWritingModeCapabilities,
  normalizeAiWritingAttachments,
  type AiWritingAttachment,
  type AiWritingComposerPatch,
  AiWritingConversationCreateInput,
  AiWritingDocRef,
  AiWritingMessageAppendInput,
  AiWritingMessagePatch,
  AiWritingMode,
} from "../../src/core/aiWriting.js";
import { AI_PASTED_IMAGE_MAX_BYTES, cleanupPastedImages, configurePastedImageDir, LOCAL_ATTACHMENT_IMAGE_EXTS, LOCAL_ATTACHMENT_PDF_EXTS, LOCAL_ATTACHMENT_TEXT_EXTS, pastedAttachmentDir, registerPickedLocalFile, readRegisteredLocalFile, removePrivateAiAttachment, retireLegacyAiAttachments, saveArchivedImage, savePastedImage } from "../ai/localAttachments.js";
import { toUint8Array } from "./bytes.js";
import { MAX_CHAT_IMAGE_BYTES } from "../../src/core/chatArchive/format.js";
import { searchTextForKind } from "../../src/core/noteSearchText.js";
import { mimeTypeForFilename } from "../../src/core/assetNaming.js";
import type { QuickNotesStore } from "../quickNotes.js";
import { importColdModule } from "../lazyImport.js";
import { parseThinkingOverride } from "../ai/aiThinking.js";

/**
 * AI 写作空间 IPC（261109，桌面本地）：会话/消息 CRUD。
 *
 * 边界：
 * - 数据只在本机 metadata.sqlite3（仓库 = electron/aiWritingRepository.ts），**不进 S3/树/搜索**；
 * - 网络（模型调用）仍走既有 ai_chat（Key 只出主进程），这里不碰供应商；
 * - 输入设上限（标题/正文/资料引用数），坏输入抛 IpcInputError（registrar 统一编码）。
 */

const MAX_TITLE = 200;
const MAX_CONTENT = 1_000_000;
const MAX_REASONING = 1_000_000;
const MAX_DOC_REFS = 200;
const MODES: readonly AiWritingMode[] = ["chat", "docs"];

function readString(value: unknown, field: string, max: number): string {
  if (typeof value !== "string") throw new IpcInputError(field + " 必须是字符串");
  if (value.length > max) throw new IpcInputError(field + " 超长");
  return value;
}

function readMode(value: unknown): AiWritingMode {
  if (typeof value !== "string" || !(MODES as readonly string[]).includes(value)) {
    throw new IpcInputError("mode 无效");
  }
  return value as AiWritingMode;
}

function readDocRefs(value: unknown): AiWritingDocRef[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new IpcInputError("docRefs 必须是数组");
  if (value.length > MAX_DOC_REFS) throw new IpcInputError("资料数量超限");
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new IpcInputError("docRefs 项无效");
    const row = item as Record<string, unknown>;
    const kind = row.kind === "quick-note" ? "quick-note" : row.kind === "note" ? "note" : null;
    if (!kind) throw new IpcInputError("docRefs.kind 无效");
    return {
      kind,
      id: readString(row.id, "docRefs.id", 200),
      title: typeof row.title === "string" ? readString(row.title, "docRefs.title", 500) : "未命名",
    };
  });
}

/**
 * 图片附件引用（261116 Phase 1）：只认 {noteId, filename, name?}；
 * 与渲染层/DB 共用 core 的 normalize（同一份形状判据），但 IPC 侧**不静默丢弃**：
 * 数量超限或存在坏项都直接报错（坏输入不该悄悄变成「少一张图」）。
 */
function readAttachments(value: unknown, role: "user" | "assistant"): AiWritingAttachment[] | undefined {
  if (value === undefined || value === null) return undefined;
  if (role !== "user") throw new IpcInputError("只有用户消息可以带附件");
  if (!Array.isArray(value)) throw new IpcInputError("attachRefs 必须是数组");
  if (value.length > AI_WRITING_MAX_ATTACHMENTS) throw new IpcInputError("一次最多发送 " + AI_WRITING_MAX_ATTACHMENTS + " 个附件");
  const normalized = normalizeAiWritingAttachments(value);
  if (normalized.length !== value.length) throw new IpcInputError("attachRefs 项无效或重复");
  return normalized;
}

/** 耗时：非负整数毫秒；其它（含 null）落 null。 */
function readDuration(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : null;
}

/** 启动后多久做一次粘贴目录过期清理（避开 whenReady 关键路径，见 registerAiWritingIpc 注释）。 */
export const AI_ATTACHMENTS_CLEANUP_DELAY_MS = 4_500;

function archiveDialogParent({ sender }: IpcMainInvokeEvent): BrowserWindow | undefined {
  const origin = typeof sender?.id === "number" ? BrowserWindow.fromWebContents(sender) : null;
  return origin ?? BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows().find((window) => window.isVisible());
}

export function registerAiWritingIpc(ipc: IpcRegistrar, store: Store, quickNotes?: Pick<QuickNotesStore, "readQuickNote">): void {
  const repo = () => store.getAiWritingRepository();
  const userData = app.getPath("userData");
  const pastedDir = pastedAttachmentDir(userData);
  configurePastedImageDir(pastedDir);
  // P1-1：过期清理**不在 whenReady 关键路径同步跑** —— 它要全表扫 ai_writing_messages 的 attach_refs
  // 再 readdir/stat 目录，成本随 AI 历史线性增长，压在启动上会拖 boot.ready（本仓有 [perf] 指标）。
  // 挪到就绪后 4.5s 的定时器（unref：不阻止退出）；失败只影响磁盘占用，不阻断任何流程。
  const cleanupTimer = setTimeout(() => {
    void retireLegacyAiAttachments(userData).catch((error) => console.warn("[ai-writing] 清理旧附件失败", error));
    try {
      cleanupPastedImages(repo().listPastedAttachmentTokens());
    } catch {
      // 清理失败不阻断启动（只影响磁盘占用）。
    }
  }, AI_ATTACHMENTS_CLEANUP_DELAY_MS);
  cleanupTimer.unref?.();

  ipc.handle("ai_writing_list", () => repo().listConversations());

  // A9（261231）：左栏搜索扩展到「完整首条用户提问」——只读既有消息表 LIKE，不建索引 / 不拆多词；
  // 空查询 / 无首条 user 消息的会话由仓库安全返回 []。
  ipc.handle("ai_writing_search", (query: unknown) => repo().searchFirstQuestion(readString(query, "搜索词", 10_000)));

  let archiveBusy = false;
  const runArchiveAction = async <T>(action: () => Promise<T>): Promise<T> => {
    if (archiveBusy) throw new IpcInputError("正在处理对话归档");
    archiveBusy = true;
    try { return await action(); }
    finally { archiveBusy = false; }
  };

  ipc.handleEvent("ai_writing_import_archive", (event) => runArchiveAction(async () => {
    const parent = archiveDialogParent(event);
    const options: OpenDialogOptions = {
      title: "导入对话历史", buttonLabel: "导入", defaultPath: app.getPath("downloads"),
      properties: ["openFile"], filters: [{ name: "DeepSeek ZIP", extensions: ["zip"] }],
    };
    const result = await (parent ? dialog.showOpenDialog(parent, options) : dialog.showOpenDialog(options));
    if (result.canceled || !result.filePaths[0]) return null;
    // 冷模块：ZIP 归档（fflate）只在导入/导出对话历史时加载。
    const { importAiWritingArchive } = await importColdModule("对话归档模块", () => import("../ai/aiWritingArchive.js"));
    return importAiWritingArchive(repo(), result.filePaths[0]);
  }));

  ipc.handleEvent("ai_writing_export_archive", (event, pinnedIds: unknown) => runArchiveAction(async () => {
    if (!Array.isArray(pinnedIds) || pinnedIds.some((id) => typeof id !== "string")) throw new IpcInputError("置顶会话无效");
    const parent = archiveDialogParent(event);
    const { chatArchiveName } = await importColdModule("对话归档命名模块", () => import("../../src/lib/chatArchive/history.js"));
    const options: SaveDialogOptions = {
      title: "导出对话历史", buttonLabel: "导出", defaultPath: path.join(app.getPath("downloads"), chatArchiveName()),
      filters: [{ name: "DeepSeek ZIP", extensions: ["zip"] }],
    };
    const result = await (parent ? dialog.showSaveDialog(parent, options) : dialog.showSaveDialog(options));
    if (result.canceled || !result.filePath) return false;
    const { exportAiWritingArchive } = await importColdModule("对话归档模块", () => import("../ai/aiWritingArchive.js"));
    await exportAiWritingArchive(repo(), result.filePath, new Set(pinnedIds), {
      readAsset: ({ noteId, filename }) => {
        const stat = store.orphanLifecycle.statAsset(noteId, filename);
        if (stat && stat.size > MAX_CHAT_IMAGE_BYTES) throw new Error("历史图片超过 32 MiB，无法导出");
        return { size: stat?.size ?? 0, mimeType: stat?.mimeType ?? mimeTypeForFilename(filename),
          bytes: store.orphanLifecycle.readAssetBytes(noteId, filename, MAX_CHAT_IMAGE_BYTES) };
      },
      readDocument: (ref) => {
        try {
          if (ref.kind === "quick-note") return quickNotes?.readQuickNote(ref.id).content.text.slice(0, 12_000);
          const digest = store.getNoteDigest(ref.id);
          if (!digest || digest.deleted) return undefined;
          const caches = store.readNoteCaches(ref.id);
          if (caches.markdown || caches.plain) return (caches.markdown || caches.plain)?.slice(0, 12_000);
          const note = store.readNote(ref.id);
          if (note.bodyMissing) return undefined;
          return searchTextForKind(note.kind ?? "doc", note.content).plain?.slice(0, 12_000);
        } catch { return undefined; }
      },
    });
    return true;
  }));

  ipc.handle("ai_writing_clear", () => runArchiveAction(async () => {
    const history = repo();
    let attachments: Set<string>;
    try {
      attachments = history.listPastedAttachmentTokens();
    } catch (error) {
      console.warn("[ai-writing] 读取历史图片引用失败", error);
      attachments = new Set();
    }
    const deleted = history.clearConversations();
    const results = await Promise.allSettled([...attachments].map(removePrivateAiAttachment));
    const failed = results.filter((result) => result.status === "rejected").length;
    if (failed) console.warn("[ai-writing] 历史图片清理失败", failed);
    return { deleted };
  }));

  ipc.handle("ai_writing_get", (id: unknown) => {
    const conversationId = readString(id, "会话 id", 200);
    const conversation = repo().getConversation(conversationId);
    if (!conversation) return null;
    return { conversation, messages: repo().listMessages(conversationId) };
  });

  ipc.handle("ai_writing_create", (input: unknown) => {
    if (!input || typeof input !== "object") throw new IpcInputError("参数无效");
    const row = input as Record<string, unknown>;
    const mode = readMode(row.mode);
    const body: AiWritingConversationCreateInput = {
      mode,
      title: readString(row.title, "标题", MAX_TITLE),
      promptText: row.promptText === undefined || row.promptText === null ? null : readString(row.promptText, "提示词", 20_000),
      // 对话写作 = 纯对话：不接受 docRefs（忽略而不是报错，旧渲染层也安全）。
      docRefs: aiWritingModeCapabilities(mode).docs ? readDocRefs(row.docRefs) : [],
    };
    if (row.forkFrom !== undefined) {
      if (!row.forkFrom || typeof row.forkFrom !== "object") throw new IpcInputError("分支来源无效");
      const fork = row.forkFrom as Record<string, unknown>;
      body.forkFrom = {
        conversationId: readString(fork.conversationId, "来源会话 id", 200),
        beforeMessageId: readString(fork.beforeMessageId, "来源问题 id", 200),
      };
    }
    return repo().createConversation(body);
  });

  ipc.handle("ai_writing_rename", (id: unknown, title: unknown) => {
    return repo().renameConversation(readString(id, "会话 id", 200), readString(title, "标题", MAX_TITLE));
  });

  ipc.handle("ai_writing_composer", (id: unknown, patch: unknown) => {
    if (!patch || typeof patch !== "object") throw new IpcInputError("参数无效");
    const row = patch as Record<string, unknown>;
    const conversationId = readString(id, "会话 id", 200);
    const current = repo().getConversation(conversationId);
    if (!current) return null;
    const nextMode = row.mode === undefined ? current.mode : readMode(row.mode);
    const body: AiWritingComposerPatch = {
      promptText: row.promptText === undefined ? undefined : row.promptText === null ? null : readString(row.promptText, "提示词", 20_000),
      mode: row.mode === undefined ? undefined : nextMode,
      // 对话写作 = 纯对话：docRefs 一律清空（切到 chat 的旧会话也在这里被收口）。
      // 多文档模式：没给 docRefs 就不动；给了就整组替换。
      docRefs: aiWritingModeCapabilities(nextMode).docs
        ? (row.docRefs === undefined ? undefined : readDocRefs(row.docRefs))
        : [],
    };
    return repo().updateConversationComposer(conversationId, body);
  });

  /**
   * 本机文件附件（261116 第四稿）：主进程 dialog 选文件，只回引用与元数据。
   * 渲染层从未接触绝对路径与字节；token 失效（重启/文件移动）由 resolver 明确报错。
   */
  ipc.handle("pick_ai_local_files", async () => {
    // 传父窗口（与 registerNotes/registerMarkdownImport 的既有约定一致）：macOS 上才会挂成 sheet，
    // 否则对话框可能出现在主窗口背后。
    const parent = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
    const result = await dialog.showOpenDialog(parent ?? undefined as unknown as BrowserWindow, {
      title: "选择附件（图片 / 文本 / 代码 / PDF）",
      buttonLabel: "添加附件",
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: "图片 / 文本 / 代码 / PDF", extensions: [...LOCAL_ATTACHMENT_IMAGE_EXTS, ...LOCAL_ATTACHMENT_TEXT_EXTS, ...LOCAL_ATTACHMENT_PDF_EXTS] },
        { name: "所有文件", extensions: ["*"] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return [];
    if (result.filePaths.length > AI_WRITING_MAX_ATTACHMENTS) {
      throw new IpcInputError("一次最多添加 " + AI_WRITING_MAX_ATTACHMENTS + " 个附件");
    }
    const picked = [];
    for (const filePath of result.filePaths) {
      // PDF 在这里解析一次（失败抛 AppError：加密/扫描件/坏文件的可执行中文提示）。
      const item = await registerPickedLocalFile(filePath);
      if (!item) continue;
      const ref = item.ref;
      if (ref.mimeType.startsWith("image/")) {
        const bytes = await readRegisteredLocalFile(ref, AI_PASTED_IMAGE_MAX_BYTES);
        if (bytes) {
          picked.push(await saveArchivedImage({ bytes, mimeType: ref.mimeType, name: ref.name }));
          continue;
        }
      }
      picked.push(ref);
    }
    if (picked.length === 0) throw new IpcInputError("所选文件无法作为附件（空文件/目录/无权限）");
    return picked;
  });

  /**
   * 粘贴图片（261116 用户需求）：渲染层把剪贴板图片字节**只在这一步**交给主进程；
   * 主进程校验图片类型/≤10MB，写到 <userData>/ai-attachments-v2/<uuid>.<ext> 并登记 token，
   * 之后渲染层只持有 AiLocalFileRef（取消/发送/历史都只传引用）。
   */
  ipc.handle("ai_save_pasted_image", async (bytes: unknown, mimeType: unknown, name?: unknown) => {
    const data = toUint8Array(bytes);
    if (!data || data.length === 0) throw new IpcInputError("粘贴图片数据无效");
    if (data.length > AI_PASTED_IMAGE_MAX_BYTES) {
      throw new IpcInputError("粘贴图片过大（上限 " + Math.round(AI_PASTED_IMAGE_MAX_BYTES / 1024 / 1024) + "MB）");
    }
    const mime = readString(mimeType, "图片类型", 100);
    const displayName = name === undefined || name === null ? undefined : readString(name, "文件名", 200);
    // 写盘是异步的（fs.promises + tmp/rename）：连粘多张时不占主进程事件循环。
    return await savePastedImage({ bytes: Buffer.from(data), mimeType: mime, name: displayName });
  });

  ipc.handle("ai_writing_delete", (id: unknown) => {
    repo().deleteConversation(readString(id, "会话 id", 200));
    return { ok: true };
  });

  ipc.handle("ai_writing_append_message", (input: unknown) => {
    if (!input || typeof input !== "object") throw new IpcInputError("参数无效");
    const row = input as Record<string, unknown>;
    const role = row.role === "assistant" ? "assistant" : row.role === "user" ? "user" : null;
    if (!role) throw new IpcInputError("role 无效");
    const conversationId = readString(row.conversationId, "会话 id", 200);
    const attachRefs = readAttachments(row.attachRefs, role);
    const body: AiWritingMessageAppendInput = {
      conversationId,
      role,
      content: typeof row.content === "string" ? readString(row.content, "正文", MAX_CONTENT) : "",
      attachRefs,
      thinkingMode: role === "assistant" ? parseThinkingOverride({ thinking: row.thinkingMode }) : undefined,
      reasoning: row.reasoning === undefined || row.reasoning === null ? null : readString(row.reasoning, "思考内容", MAX_REASONING),
      durationMs: readDuration(row.durationMs),
      stopped: row.stopped === true,
      error: row.error === undefined || row.error === null ? null : readString(row.error, "错误信息", 4000),
    };
    return repo().appendMessage(body);
  });

  ipc.handle("ai_writing_update_message", (id: unknown, patch: unknown) => {
    if (!patch || typeof patch !== "object") throw new IpcInputError("参数无效");
    const row = patch as Record<string, unknown>;
    const body: AiWritingMessagePatch = {
      content: row.content === undefined ? undefined : readString(row.content, "正文", MAX_CONTENT),
      reasoning: row.reasoning === undefined ? undefined : row.reasoning === null ? null : readString(row.reasoning, "思考内容", MAX_REASONING),
      durationMs: row.durationMs === undefined ? undefined : readDuration(row.durationMs),
      stopped: row.stopped === undefined ? undefined : row.stopped === true,
      error: row.error === undefined ? undefined : row.error === null ? null : readString(row.error, "错误信息", 4000),
    };
    return repo().updateMessage(readString(id, "消息 id", 200), body);
  });

  ipc.handle("ai_writing_delete_last_assistant", (conversationId: unknown) => {
    repo().deleteLastAssistantMessage(readString(conversationId, "会话 id", 200));
    return { ok: true };
  });
}
