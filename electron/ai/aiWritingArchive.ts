import crypto from "node:crypto";
import { openAsBlob } from "node:fs";
import { rename, rm, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import {
  activeArchiveBranch, archiveAttachment, archiveFiles, archiveReply, buildArchiveSession, localArchiveId,
  MAX_CHAT_IMAGE_BYTES, readChatHistory, relocateArchiveImages, writeChatHistory,
  type ArchiveDocument, type ArchiveTurn, type ImportedChat,
} from "../../src/lib/chatArchive/history.js";
import { isAiWritingLocalAttachment, type AiWritingAttachment } from "../../src/core/aiWriting.js";
import type { AiLocalFileRef } from "../../src/core/aiProviders.js";
import { mimeTypeForFilename } from "../../src/core/assetNaming.js";
import type { AiWritingRepository, AppendMessageInput } from "../aiWritingRepository.js";
import { readRegisteredLocalFile, removePrivateAiAttachment, saveArchivedImage } from "./localAttachments.js";

const localMessageId = (conversationId: string, messageId: number) => conversationId + ":archive:" + messageId;

export async function importAiWritingArchive(repo: AiWritingRepository, path: string) {
  const source = await openAsBlob(path);
  const chats = await readChatHistory(new File([source], "history.zip"));
  const existing = new Map(repo.listConversations().map(({ id, updatedAt }) => [id, updatedAt]));
  const staged: AiLocalFileRef[] = [];
  const batch: Parameters<AiWritingRepository["importArchiveConversations"]>[0] = [];
  try {
    for (const { session, images } of chats) {
      const id = await localArchiveId(session, existing);
      if (!id) continue;
      existing.set(id, session.updated_at);
      const archive: ImportedChat<AiLocalFileRef> = { session, images: [] };
      const names = new Map(session.messages.flatMap(archiveFiles).map((file) => [file.export_path?.normalize("NFC"), file.file_name]));
      for (const { path, image } of images) {
        const ref = await saveArchivedImage({ name: names.get(path), bytes: Buffer.from(await image.arrayBuffer()), mimeType: image.type });
        staged.push(ref);
        archive.images.push({ path, image: ref });
      }
      const files = new Map(archive.images.map(({ path, image }) => [path, image]));
      const messages: AppendMessageInput[] = activeArchiveBranch(session).map((message) => {
        const { content, durationMs, reasoning, thinkingMode, stopped, error } = archiveReply(session, message);
        return {
          conversationId: id, id: localMessageId(id, message.id), role: message.role === "USER" ? "user" : "assistant",
          createdAt: message.inserted_at, content, durationMs, reasoning, thinkingMode, stopped, error,
          attachRefs: archiveFiles(message).map((file) => files.get(file.export_path?.normalize("NFC") ?? "") ?? {
            kind: "local", name: file.file_name || "附件", token: "archive-metadata-" + crypto.randomUUID(),
            size: file.file_size, mimeType: "application/octet-stream",
          }),
        };
      });
      const extension = session.lakex;
      batch.push({
        conversation: {
          id, title: session.title || "新的对话", mode: extension?.mode ?? "chat", createdAt: session.inserted_at,
          updatedAt: session.updated_at, promptText: extension?.promptText ?? null,
          docRefs: (extension?.docs ?? []).filter((doc) => doc.selected !== false).map(({ kind, id, title }) => ({ kind, id, title })),
        },
        source: archive, messages,
      });
    }
    repo.importArchiveConversations(batch);
  } catch (error) {
    await Promise.allSettled(staged.map(({ token }) => removePrivateAiAttachment(token)));
    throw error;
  }
  return {
    imported: batch.length,
    skipped: chats.length - batch.length,
    pinnedIds: batch.filter(({ source }) => source.session.pinned).map(({ conversation }) => conversation.id),
  };
}

interface ExportReaders {
  readAsset(ref: Exclude<AiWritingAttachment, AiLocalFileRef>): { bytes: Buffer | null; size: number; mimeType: string };
  readDocument(ref: ArchiveDocument): string | undefined;
}

export async function exportAiWritingArchive(repo: AiWritingRepository, path: string, pinned: Set<string>, readers: ExportReaders) {
  async function* chats(): AsyncGenerator<ImportedChat<Blob>> {
    for (const conversation of repo.listConversations()) {
      if (!repo.getConversation(conversation.id)) throw new Error("导出期间有会话被删除，请重试");
      const messages = repo.listMessages(conversation.id);
      const original = repo.readArchiveSource(conversation.id);
      const images: ImportedChat<Blob>["images"] = [];
      const ids = new Map((original?.session.messages ?? []).map(({ id }) => [localMessageId(conversation.id, id), id]));
      for (const { path, image } of original?.images ?? []) {
        const bytes = await readRegisteredLocalFile(image, MAX_CHAT_IMAGE_BYTES);
        if (!bytes) throw new Error("历史归档中的图片原件无法读取");
        images.push({ path, image: new Blob([Uint8Array.from(bytes)], { type: image.mimeType }) });
      }
      const turns: ArchiveTurn[] = [];
      for (const message of messages) {
        const files = [];
        const archiveId = ids.get(message.id);
        for (const ref of archiveId === undefined ? message.attachRefs ?? [] : []) {
          const isLocal = isAiWritingLocalAttachment(ref);
          const name = isLocal ? ref.name : ref.name || ref.filename;
          if (isLocal && ref.mimeType.startsWith("image/") && ref.size > MAX_CHAT_IMAGE_BYTES) {
            throw new Error("历史图片超过 32 MiB，无法导出");
          }
          const asset = isLocal ? { size: ref.size, mimeType: ref.mimeType, bytes: ref.mimeType.startsWith("image/")
            ? await readRegisteredLocalFile(ref, MAX_CHAT_IMAGE_BYTES) : null } : readers.readAsset(ref);
          const isImage = (asset.mimeType || mimeTypeForFilename(name)).startsWith("image/");
          const file = archiveAttachment(conversation.id, crypto.randomUUID(), name, message.createdAt, asset.size,
            isImage, Boolean(isImage && asset.bytes));
          if (file.export_path && asset.bytes) images.push({ path: file.export_path, image: new Blob([Uint8Array.from(asset.bytes)], { type: asset.mimeType }) });
          files.push(file);
        }
        turns.push({
          archiveId, role: message.role, content: message.content, createdAt: message.createdAt, reasoning: message.reasoning,
          thinkingMode: message.thinkingMode, durationMs: message.durationMs ?? undefined, stopped: message.stopped,
          error: message.error ?? undefined, files,
        });
      }
      const oldDocs = original?.session.lakex?.docs ?? [];
      const docs: ArchiveDocument[] = conversation.docRefs.map((ref) => {
        const saved = oldDocs.find((doc) => doc.kind === ref.kind && doc.id === ref.id);
        return { ...ref, text: readers.readDocument(ref) ?? saved?.text };
      });
      for (const doc of oldDocs) {
        if (doc.selected === false && !docs.some((ref) => ref.kind === doc.kind && ref.id === doc.id)) docs.push(doc);
      }
      const session = buildArchiveSession({
        ...conversation, pinned: pinned.has(conversation.id), docs, promptText: conversation.promptText ?? undefined,
      }, turns, original?.session);
      yield relocateArchiveImages({ session, images }, original?.session.id ?? session.id);
    }
  }

  const archive = await writeChatHistory(chats());
  const temp = path + "." + crypto.randomUUID() + ".tmp";
  try {
    await writeFile(temp, Readable.from(archive.stream()), { flag: "wx", mode: 0o600 });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true }).catch(() => undefined);
  }
}
