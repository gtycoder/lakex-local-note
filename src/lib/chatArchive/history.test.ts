import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import type { ArchiveSession } from "./history";
import { activeArchiveBranch, archiveAttachment, archiveReply, buildArchiveSession, localArchiveId, readChatHistory, writeChatHistory } from "./history";

const at = "2024-01-02T03:04:05.123456Z";
const doc = { kind: "note" as const, id: "source-doc", title: "资料", text: "资料快照" };
const setup = { id: "migration-session", title: "多文档推理", mode: "docs" as const, createdAt: at, updatedAt: at, pinned: true, docs: [doc] };

function fixture() {
  const bytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
  const file = archiveAttachment(setup.id, "image-id", "图.png", at, bytes.length, true, true);
  const session = buildArchiveSession(setup, [
    { role: "user", content: "问题", createdAt: at, files: [file] },
    { role: "assistant", content: "另一分支", createdAt: at, thinkingMode: "disabled" },
    { role: "assistant", content: "当前分支", createdAt: at, reasoning: "思考内容", thinkingMode: "enabled",
      durationMs: 2570, completedAt: "2024-01-02T03:04:07.693Z" },
  ]);
  return { session, file, bytes };
}

const asFile = (blob: Blob) => new File([blob], "history.zip");

function externalZip(session: ArchiveSession, version = 3) {
  const index = [{ ...setup, id: session.id, message_count: session.messages.length, inserted_at: at, updated_at: at }];
  return new File([Uint8Array.from(zipSync({
    "manifest.json": strToU8(JSON.stringify({ export_format_version: version })),
    "user.json": strToU8('{"account":"test@example.com"}'),
    ["chat_sessions/" + session.id + ".json"]: strToU8(JSON.stringify(session)),
    "chat_session_index.json": strToU8(JSON.stringify(index)),
  }, { level: 6 }))], "history.zip");
}

describe("DeepSeek V3 history ZIP", () => {
  it("writes and reads a tree, its selected branch, UTF-8 images, and document context", async () => {
    const { session, file, bytes } = fixture();
    const zip = await writeChatHistory([{ session, images: [{ path: file.export_path!, image: new Blob([bytes]) }] }]);
    const [imported] = await readChatHistory(asFile(zip));

    expect(imported.session).toMatchObject({ pinned: true, current_message_id: 3, messages: session.messages, lakex: { docs: [doc], mode: "docs" } });
    const [question, reply] = activeArchiveBranch(imported.session);
    expect(question.id).toBe(1);
    expect(archiveReply(imported.session, reply)).toMatchObject({
      content: "当前分支", reasoning: "思考内容", thinkingMode: "enabled", durationMs: 2570,
      completedAt: "2024-01-02T03:04:07.693Z",
    });
    expect(imported.images[0].image.type).toBe("image/png");
    expect(new Uint8Array(await imported.images[0].image.arrayBuffer())).toEqual(bytes);

    const continued = buildArchiveSession(setup, [
      { role: "user", content: "问题", archiveId: question.id, createdAt: at },
      { role: "assistant", content: "当前分支", archiveId: reply.id, createdAt: at },
      { role: "user", content: "继续", createdAt: at },
    ], imported.session);
    expect(continued.messages.map(({ id, parent_id }) => [id, parent_id])).toEqual([[1, null], [2, 1], [3, 1], [4, 3]]);
  });

  it("accepts a deflated V3 export with an account file and rejects invalid trees, corrupt ZIPs and other versions", async () => {
    const { session } = fixture();
    const parsed = await readChatHistory(externalZip(session));
    expect(parsed[0].session.id).toBe(session.id);
    expect(JSON.stringify(parsed)).not.toContain("test@example.com");

    await expect(readChatHistory(externalZip(session, 4))).rejects.toThrow("较新");
    await expect(readChatHistory(externalZip({ ...session, current_message_id: 900 }))).rejects.toThrow("分支");
    const corrupt = externalZip(session);
    await expect(readChatHistory(asFile(corrupt.slice(0, -6)))).rejects.toThrow("损坏或不完整");
  });

  it("reuses the session identity for an unchanged import and creates a stable copy for a different revision", async () => {
    const { session } = fixture();
    expect(await localArchiveId(session, new Map())).toBe(session.id);
    const existing = new Map([[session.id, at]]);
    expect(await localArchiveId(session, existing)).toBeNull();
    const changed = { ...session, updated_at: "2025-12-30T13:01:02Z" };
    const copy = await localArchiveId(changed, existing);
    expect(copy).not.toBe(session.id);
    existing.set(copy!, changed.updated_at);
    expect(await localArchiveId(changed, existing)).toBeNull();
  });
});
