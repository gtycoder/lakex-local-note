import { Directory, Filesystem } from "@capacitor/filesystem";
import {
  activeArchiveBranch, ARCHIVE_IMAGE_MIMES, archiveAttachment, archiveFiles, archiveReply, buildArchiveSession,
  chatArchiveName, localArchiveId, readChatHistory, relocateArchiveImages, writeChatHistory,
  type ArchiveDocument, type ArchiveTurn, type ImportedChat,
} from "../../lib/chatArchive/history";
import { ensureDb } from "../bridge/context";
import { listAllAiConversations, upsertAiConversation, type AiConversationMeta } from "../data/aiConversationRepository";
import { bytesToBase64 } from "../native/assetFs";
import { saveFileToUserVisible } from "../native/openFileSave";
import { deleteConversationFile, readConversationFile, writeConversationFile, type StoredAiConversation } from "./aiConversationPersist";
import { dataUrlToBytes, deleteConversationImages, readConversationImageDataUrl, saveConversationImage, type AiStoredImageRef } from "./aiImageStore";

export async function importMobileChatHistory(file: File) {
  const chats = await readChatHistory(file);
  const db = await ensureDb();
  const existing = new Map((await listAllAiConversations(db)).map(({ id, updatedAt }) => [id, updatedAt]));
  const staged: string[] = [];
  const metas: AiConversationMeta[] = [];
  try {
    for (const { session, images } of chats) {
      const id = await localArchiveId(session, existing);
      if (!id) continue;
      existing.set(id, session.updated_at);
      staged.push(id);
      const archive: ImportedChat<AiStoredImageRef> = { session, images: [] };
      for (const { path, image } of images) {
        const ref = { id: crypto.randomUUID(), mime: image.type, ext: ARCHIVE_IMAGE_MIMES[image.type] };
        if (!await saveConversationImage(id, ref, new Uint8Array(await image.arrayBuffer()), { archive: true })) {
          throw new Error("保存历史图片失败");
        }
        archive.images.push({ path, image: ref });
      }
      const files = new Map(archive.images.map(({ path, image }) => [path, image]));
      const messages = activeArchiveBranch(session).map((message) => {
        const { content, completedAt, durationMs, reasoning, thinkingMode, stopped, error } = archiveReply(session, message);
        const images = [];
        const filesWithoutOriginal = [];
        for (const file of archiveFiles(message)) {
          const image = files.get(file.export_path?.normalize("NFC") ?? "");
          if (image?.mime.startsWith("image/")) images.push(image);
          else filesWithoutOriginal.push({ name: file.file_name, size: file.file_size });
        }
        return {
          role: message.role === "USER" ? "user" as const : "assistant" as const,
          text: content, archiveId: message.id, createdAt: message.inserted_at,
          ...(message.role === "ASSISTANT" ? {
            completedAt, durationMs: durationMs ?? undefined, reasoning: reasoning ?? undefined, thinkingMode, stopped,
            error: error ? { message: error, retryable: true } : undefined,
          } : {}),
          images, files: filesWithoutOriginal,
        };
      });
      const documents = session.lakex?.docs ?? [];
      const corpus = documents.map((doc) => ({ ...doc, text: doc.text ?? "", totalChars: doc.text?.length ?? 0 }));
      const meta = await writeConversationFile({
        id, createdAt: session.inserted_at, title: session.title || "新的对话", mode: session.lakex?.mode ?? "chat",
        corpus, sendIds: documents.filter((doc) => doc.selected !== false).map(({ id }) => id), messages, archive,
      }, session.updated_at);
      if (!meta) throw new Error("会话太大，无法存到设备");
      metas.push(meta);
    }
    await db.transaction(async () => {
      for (const meta of metas) await upsertAiConversation(db, meta);
    });
  } catch (error) {
    await Promise.allSettled(staged.map(async (id) => {
      await deleteConversationFile(id);
      await deleteConversationImages(id);
    }));
    throw error;
  }
  return { imported: metas.length, skipped: chats.length - metas.length };
}

async function exportConversation(conversation: StoredAiConversation): Promise<ImportedChat<Blob>> {
  const images: ImportedChat<Blob>["images"] = [];
  const readImage = async (image: AiStoredImageRef): Promise<Blob> => {
    const url = await readConversationImageDataUrl(conversation.id, image);
    const bytes = url ? dataUrlToBytes(url) : null;
    if (!bytes?.length) throw new Error("历史图片原件无法读取");
    return new Blob([Uint8Array.from(bytes)], { type: image.mime });
  };
  for (const { path, image } of conversation.archive?.images ?? []) {
    images.push({ path, image: await readImage(image) });
  }
  const turns: ArchiveTurn[] = [];
  for (const message of conversation.messages) {
    const at = message.createdAt ?? message.completedAt ?? conversation.createdAt;
    const files = [];
    for (const ref of message.archiveId === undefined ? message.images ?? [] : []) {
      const image = await readImage(ref);
      const file = archiveAttachment(conversation.id, ref.id, "图片." + ref.ext, at, image.size, true, true);
      images.push({ path: file.export_path!, image });
      files.push(file);
    }
    if (message.archiveId === undefined) {
      for (const { name, size } of message.files ?? []) {
        files.push(archiveAttachment(conversation.id, crypto.randomUUID(), name, at, size, false, false));
      }
    }
    turns.push({
      archiveId: message.archiveId, role: message.role, content: message.images?.length ? message.text.replace(/\n\[图片\]$/, "") : message.text,
      createdAt: at, completedAt: message.completedAt, durationMs: message.durationMs, stopped: message.stopped,
      reasoning: message.reasoning, thinkingMode: message.thinkingMode, error: message.error?.message, files,
    });
  }
  const docs: ArchiveDocument[] = conversation.corpus.map((doc) => ({
    kind: doc.kind ?? "note", id: doc.id, title: doc.title, text: doc.text || undefined,
    selected: conversation.sendIds.includes(doc.id),
  }));
  const original = conversation.archive?.session;
  const session = buildArchiveSession({
    ...conversation, mode: conversation.mode ?? (docs.length ? "docs" : "chat"), docs,
    pinned: original?.pinned ?? false, promptText: conversation.promptText ?? original?.lakex?.promptText,
  }, turns, original);
  const originals = new Map(images.map((attachment) => [attachment.path, attachment]));
  return relocateArchiveImages({ session, images: [...originals.values()] }, original?.id ?? session.id);
}

export async function exportMobileChatHistory() {
  const metas = await listAllAiConversations(await ensureDb());
  if (!metas.length) throw new Error("还没有可导出的对话");
  const chats = async function* () {
    for (const meta of metas) {
      const conversation = await readConversationFile(meta.id);
      if (!conversation) throw new Error("无法读取会话 " + meta.title);
      yield await exportConversation(conversation);
    }
  };
  const archive = await writeChatHistory(chats());
  const directory = Directory.Data;
  const path = "ai/export-" + crypto.randomUUID() + ".zip";
  try {
    // Send bounded chunks across the Android bridge instead of one base64 string for the whole ZIP.
    const chunkSize = 512 * 1024;
    for (let start = 0; start < archive.size; start += chunkSize) {
      const chunk = archive.slice(start, start + chunkSize);
      const data = bytesToBase64(new Uint8Array(await chunk.arrayBuffer()));
      if (start === 0) await Filesystem.writeFile({ path, directory, data, recursive: true });
      else await Filesystem.appendFile({ path, directory, data });
    }
    const { uri } = await Filesystem.getUri({ path, directory });
    const saved = await saveFileToUserVisible({
      path: decodeURIComponent(new URL(uri).pathname), name: chatArchiveName(), mime: "application/zip", toDownloads: true,
    });
    if (!saved.ok && saved.error) throw new Error(saved.error);
    return saved.ok ? saved.name : undefined;
  } finally {
    await Filesystem.deleteFile({ path, directory }).catch(() => undefined);
  }
}
