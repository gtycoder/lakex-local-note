import type { AiWritingDocRef, AiWritingMode } from "../../core/aiWriting.js";
import { fail } from "../../core/chatArchive/errors.js";
import { EXPORT_FORMAT_VERSION, MAX_CHAT_ARCHIVE_BYTES, MAX_CHAT_SESSION_BYTES, MAX_CHAT_IMAGE_BYTES, type ChatMessage, type FileEntry, type Fragment, type SessionFile } from "../../core/chatArchive/format.js";
import { INDEX_PATH, MANIFEST_PATH, USER_PATH, imagePath, parseSessionPath, sessionFilesDir, sessionPath } from "../../core/chatArchive/paths.js";
import { checkManifest, readSessionFile, readSessionIndex } from "../../core/chatArchive/schema.js";
import { ArchiveError, isZipFile, readArchive, readEntry, skipEntry, type ArchiveEntry } from "./zipReader.js";
import { writeArchive } from "./zipWriter.js";

export { ARCHIVE_IMAGE_MIMES, MAX_CHAT_IMAGE_BYTES } from "../../core/chatArchive/format.js";

export interface ArchiveDocument extends AiWritingDocRef {
  text?: string;
  selected?: boolean;
}

interface ReplyMetadata {
  durationMs?: number;
  completedAt?: string;
  error?: string;
  stopped?: boolean;
}

export interface ArchiveSession extends SessionFile {
  lakex?: {
    mode: AiWritingMode;
    docs: ArchiveDocument[];
    promptText?: string;
    replies?: Record<number, ReplyMetadata>;
  };
}

/** Retain the full tree when the platform displays only the current branch. */
export interface ImportedChat<Image> {
  session: ArchiveSession;
  images: Array<{ path: string; image: Image }>;
}

export function activeArchiveBranch(session: SessionFile): ChatMessage[] {
  const byId = new Map<number, ChatMessage>();
  // Same tree contract as chat-demo's toLocalSession.
  for (const message of [...session.messages].sort((a, b) => a.id - b.id)) {
    const parent = message.parent_id === null ? undefined : byId.get(message.parent_id);
    if (byId.has(message.id) || (message.parent_id === null
      ? message.role !== "USER"
      : !parent || parent.role === message.role)) fail("backupInvalidBranches");
    byId.set(message.id, message);
  }
  if (!byId.size) return [];
  const branch: ChatMessage[] = [];
  let message = byId.get(session.current_message_id) ?? fail("backupInvalidBranches");
  for (;;) {
    branch.push(message);
    if (message.parent_id === null) break;
    message = byId.get(message.parent_id)!;
  }
  return branch.reverse();
}

export function archiveFiles(message: ChatMessage): FileEntry[] {
  return message.fragments.flatMap((fragment) => fragment.type === "FILE" ? fragment.files : []);
}

function readExtension(raw: unknown): ArchiveSession["lakex"] {
  if (!raw || typeof raw !== "object") return undefined;
  const { mode, docs, promptText, replies } = raw as Record<string, unknown>;
  if (mode !== "chat" && mode !== "docs") return undefined;
  const safeDocs = Array.isArray(docs) ? docs.slice(0, 200).flatMap((doc: Partial<ArchiveDocument> | null) => {
    if (!doc || (doc.kind !== "note" && doc.kind !== "quick-note") ||
      typeof doc.id !== "string" || doc.id.length > 200 || typeof doc.title !== "string") return [];
    return [{
      kind: doc.kind, id: doc.id, title: doc.title.slice(0, 500),
      ...(typeof doc.text === "string" ? { text: doc.text.slice(0, 60_000) } : {}),
      ...(doc.selected === false ? { selected: false } : {}),
    }];
  }) : [];
  const safeReplies: Record<number, ReplyMetadata> = {};
  if (replies && typeof replies === "object") {
    for (const [key, value] of Object.entries(replies)) {
      if (!/^\d+$/.test(key) || !value || typeof value !== "object") continue;
      const { durationMs, completedAt, error, stopped } = value as ReplyMetadata;
      safeReplies[Number(key)] = {
        ...(Number.isFinite(durationMs) && durationMs! >= 0 ? { durationMs } : {}),
        ...(typeof completedAt === "string" && Number.isFinite(Date.parse(completedAt)) ? { completedAt } : {}),
        ...(typeof error === "string" ? { error } : {}),
        ...(stopped === true ? { stopped } : {}),
      };
    }
  }
  return { mode, docs: safeDocs, ...(typeof promptText === "string" ? { promptText: promptText.slice(0, 1_000_000) } : {}), replies: safeReplies };
}

async function readJson(entry: ArchiveEntry): Promise<unknown> {
  if (entry.size > MAX_CHAT_SESSION_BYTES) throw new Error("对话归档中的单条会话或索引过大");
  const json = await (await readEntry(entry)).text();
  try { return JSON.parse(json); }
  catch { return fail("backupInvalidJson"); }
}

function imageType(bytes: Uint8Array): string {
  const magic = (...prefix: number[]) => prefix.every((byte, index) => bytes[index] === byte);
  const header = new TextDecoder("ascii").decode(bytes);
  if (magic(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (magic(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (header.startsWith("GIF87a") || header.startsWith("GIF89a")) return "image/gif";
  if (header.startsWith("RIFF") && header.slice(8, 12) === "WEBP") return "image/webp";
  if (header.startsWith("BM")) return "image/bmp";
  if (magic(0x49, 0x49, 0x2a, 0) || magic(0x4d, 0x4d, 0, 0x2a)) return "image/tiff";
  if (header.slice(4, 8) === "ftyp") {
    const brand = header.slice(8, 12);
    if (["avif", "avis"].includes(brand)) return "image/avif";
    if (["heic", "heix", "hevc", "hevx"].includes(brand)) return "image/heic";
    if (["mif1", "msf1"].includes(brand)) return "image/heif";
  }
  return "application/octet-stream";
}

export async function readChatHistory(file: File): Promise<Array<ImportedChat<Blob>>> {
  if (file.size > MAX_CHAT_ARCHIVE_BYTES) throw new Error("对话归档超过 256 MiB");
  if (!(await isZipFile(file))) fail("backupUnrecognized");
  const sessions = new Map<string, ImportedChat<Blob>>();
  const referencedImages = new Map<string, ImportedChat<Blob>>();
  let index: ReturnType<typeof readSessionIndex> | undefined;
  let manifest = false;
  let user = false;
  let currentId = "";
  let total = 0;
  try {
    for await (const entry of readArchive(file)) {
      total += entry.size;
      if (total > MAX_CHAT_ARCHIVE_BYTES) throw new Error("对话归档解压后超过 256 MiB");
      const { path } = entry;
      const id = parseSessionPath(path);
      if (!manifest) {
        if (path !== MANIFEST_PATH) fail("backupUnrecognized");
        checkManifest(await readJson(entry));
        manifest = true;
      } else if (path === USER_PATH && !user && !index && !sessions.size) {
        user = true;
        await skipEntry(entry);
      } else if (id !== null && !index) {
        const raw = await readJson(entry) as Record<string, unknown>;
        const session = readSessionFile(raw) as ArchiveSession;
        if (session.id !== id || sessions.has(id)) fail("backupIncomplete");
        activeArchiveBranch(session);
        const extension = readExtension(raw.lakex);
        if (extension) session.lakex = extension;
        const imported: ImportedChat<Blob> = { session, images: [] };
        const files = new Map<string, string>();
        for (const attachment of session.messages.flatMap(archiveFiles)) {
          if (!attachment.is_image || attachment.export_path === null) continue;
          const path = attachment.export_path.normalize("NFC");
          if (!path.startsWith(sessionFilesDir(id)) || (files.has(path) && files.get(path) !== attachment.id)) {
            fail("backupInvalidFiles");
          }
          files.set(path, attachment.id);
          referencedImages.set(path, imported);
        }
        sessions.set(id, imported);
        currentId = id;
      } else if (path === INDEX_PATH && !index) {
        index = readSessionIndex(await readJson(entry));
      } else {
        const owner = /^chat_sessions\/([^/]+)_files\//.exec(path)?.[1] ?? "";
        if (!sessions.has(owner) || (!index && owner !== currentId)) fail("backupIncomplete");
        const imported = referencedImages.get(path);
        if (!imported) {
          await skipEntry(entry);
          continue;
        }
        if (entry.size === 0) { await skipEntry(entry); continue; }
        if (entry.size > MAX_CHAT_IMAGE_BYTES) throw new Error("对话归档中的单张图片超过 32 MiB");
        imported.images.push({ path, image: await readEntry(entry, imageType) });
      }
    }
  } catch (error) {
    if (error instanceof ArchiveError) fail("backupIncomplete");
    throw error;
  }
  const listed = new Set(index?.map(({ id }) => id));
  if (!manifest || !index || listed.size !== index.length || listed.size !== sessions.size ||
      [...sessions.keys()].some((id) => !listed.has(id))) fail("backupIncomplete");
  return [...sessions.values()];
}

export async function writeChatHistory(chats: AsyncIterable<ImportedChat<Blob>> | Iterable<ImportedChat<Blob>>): Promise<Blob> {
  const json = (value: unknown) => new Blob([JSON.stringify(value)], { type: "application/json" });
  const sessions = [{ name: MANIFEST_PATH, blob: json({ export_format_version: EXPORT_FORMAT_VERSION }) }];
  const images: typeof sessions = [];
  const index = [];
  let total = 0;
  for await (const { session, images: attachments } of chats) {
    const body = json(session);
    if (body.size > MAX_CHAT_SESSION_BYTES) throw new Error("单条会话过大，无法导出");
    sessions.push({ name: sessionPath(session.id), blob: body });
    index.push({ id: session.id, title: session.title, pinned: session.pinned, message_count: session.messages.length,
      inserted_at: session.inserted_at, updated_at: session.updated_at });
    total += body.size;
    for (const { path, image } of attachments) {
      if (image.size > MAX_CHAT_IMAGE_BYTES) throw new Error("单张图片超过 32 MiB，无法导出");
      images.push({ name: path, blob: image });
      total += image.size;
    }
    if (total > MAX_CHAT_ARCHIVE_BYTES) throw new Error("会话与图片合计超过 256 MiB");
  }
  const result = await writeArchive([...sessions, { name: INDEX_PATH, blob: json(index) }, ...images]);
  if (result.size > MAX_CHAT_ARCHIVE_BYTES) throw new Error("对话归档超过 256 MiB");
  return result;
}

export function archiveReply(session: ArchiveSession, message: ChatMessage) {
  const details = session.lakex?.replies?.[message.id];
  const content = message.fragments.flatMap((fragment) => {
    if (fragment.type === "REQUEST" || fragment.type === "TEMPLATE_RESPONSE") return [fragment.content];
    if (fragment.type === "RESPONSE" && message.status !== "CONTENT_FILTER") return [fragment.content];
    return [];
  }).join("");
  const thoughts = message.status === "CONTENT_FILTER" ? [] : message.fragments.filter((fragment) => fragment.type === "THINK");
  const thinkingSeconds = thoughts.flatMap(({ elapsed_secs }) => elapsed_secs === null ? [] : [elapsed_secs]);
  return {
    content,
    reasoning: thoughts.map(({ content }) => content).join("\n") || null,
    thinkingMode: message.thinking_enabled ? "enabled" as const : "disabled" as const,
    completedAt: details?.completedAt ?? message.inserted_at,
    durationMs: details?.durationMs ?? (thinkingSeconds.length ? Math.max(0, Math.round(thinkingSeconds.reduce((a, b) => a + b, 0) * 1000)) : null),
    stopped: details?.stopped ?? (message.status === "INCOMPLETE" || message.status === "WIP"),
    error: details?.error ?? (!content && ["FAILED", "TIMEOUT", "CONTENT_FILTER", "CONTEXT_LENGTH_EXCEEDED"].includes(message.status)
      ? "原会话中的这条回复未完成" : null),
  };
}

export interface ArchiveTurn extends ReplyMetadata {
  archiveId?: number;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  reasoning?: string | null;
  thinkingMode?: "enabled" | "disabled";
  files?: FileEntry[];
}

export interface ArchiveConversation {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  pinned: boolean;
  mode: AiWritingMode;
  docs: ArchiveDocument[];
  promptText?: string;
}

export function buildArchiveSession(conversation: ArchiveConversation, turns: ArchiveTurn[], original?: ArchiveSession): ArchiveSession {
  const messages = [...(original?.messages ?? [])];
  const known = new Map(messages.map((message) => [message.id, message]));
  let lastId = messages.reduce((max, message) => Math.max(max, message.id), 0);
  const replies = { ...original?.lakex?.replies };
  let parent: number | null = null;
  for (const [index, turn] of turns.entries()) {
    if (turn.archiveId !== undefined && known.has(turn.archiveId)) {
      parent = turn.archiveId;
      continue;
    }
    if (!Number.isSafeInteger(lastId + 1)) fail("backupInvalidBranches");
    const id = ++lastId;
    const user = turn.role === "user";
    const role = user ? "USER" : "ASSISTANT";
    const previous = parent === null ? undefined : known.get(parent);
    if (previous?.role === role) parent = previous.parent_id;
    if (!user && parent === null) fail("backupInvalidBranches");
    const fragments: Fragment[] = [];
    if (user) {
      if (turn.content) fragments.push({ type: "REQUEST", content: turn.content });
      if (turn.files?.length) fragments.push({ type: "FILE", files: turn.files });
    } else {
      if (turn.reasoning) fragments.push({ type: "THINK", content: turn.reasoning, elapsed_secs: null });
      if (turn.content) fragments.push({ type: "RESPONSE", content: turn.content });
    }
    const message: ChatMessage = {
      id, parent_id: parent, role,
      status: turn.error ? "FAILED" : turn.stopped ? "INCOMPLETE" : "FINISHED",
      thinking_enabled: (user ? turns[index + 1]?.thinkingMode : turn.thinkingMode) === "enabled",
      search_enabled: false, accumulated_token_usage: 0, inserted_at: turn.createdAt, fragments,
    };
    messages.push(message);
    known.set(id, message);
    if (!user) {
      replies[id] = { durationMs: turn.durationMs, completedAt: turn.completedAt, error: turn.error, stopped: turn.stopped };
    }
    parent = id;
  }
  return {
    id: conversation.id, title: conversation.title, pinned: conversation.pinned,
    inserted_at: conversation.createdAt, updated_at: conversation.updatedAt,
    current_message_id: parent ?? 0, messages,
    lakex: { mode: conversation.mode, docs: conversation.docs, promptText: conversation.promptText, replies },
  };
}

export function archiveAttachment(sessionId: string, id: string, name: string, time: string, size: number,
  image: boolean, hasOriginal: boolean): FileEntry {
  // A locally generated id is independent of a filesystem path or desktop attachment token.
  return { id, file_name: name, file_size: size, inserted_at: time, is_image: image, token_usage: null,
    width: null, height: null, export_path: hasOriginal ? imagePath(sessionId, id, name) : null };
}

export function relocateArchiveImages(chat: ImportedChat<Blob>, originalId: string): ImportedChat<Blob> {
  if (chat.session.id === originalId) return chat;
  const dir = sessionFilesDir(originalId);
  const relocate = (path: string) => path.startsWith(dir) ? sessionFilesDir(chat.session.id) + path.slice(dir.length) : path;
  return {
    session: {
      ...chat.session, messages: chat.session.messages.map((message) => ({
        ...message, fragments: message.fragments.map((fragment) => fragment.type !== "FILE" ? fragment : {
          ...fragment, files: fragment.files.map((file) => ({
            ...file, export_path: file.export_path === null ? null : relocate(file.export_path.normalize("NFC")),
          })),
        }),
      })),
    },
    images: chat.images.map(({ path, image }) => ({ path: relocate(path), image })),
  };
}

export async function localArchiveId(session: ArchiveSession, existing: ReadonlyMap<string, string>): Promise<string | null> {
  const digest = async (text: string) => {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
    return Array.from(hash.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  const id = /^[A-Za-z0-9-]{8,64}$/.test(session.id) ? session.id : "ai-archive-" + await digest(session.id);
  const current = existing.get(id);
  if (current === undefined) return id;
  if (current === session.updated_at) return null;
  const copy = "ai-archive-" + await digest(JSON.stringify([session.id, session.updated_at]));
  if (existing.get(copy) === session.updated_at) return null;
  return existing.has(copy) ? crypto.randomUUID() : copy;
}

export const chatArchiveName = () => "deepseek_data-" + new Date().toISOString().slice(0, 10) + ".zip";
