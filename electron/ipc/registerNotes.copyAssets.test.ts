import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * `copy_note_assets` 的 handler 级护栏（261209 内联数据表卡跨文档粘贴）。
 *
 * 钉住三件事：① 通道真的注册了（漏改三处之一时 parity 测试也会红，但这里保证装配的
 * 依赖指向 Store 的正确方法）；② 复制走 Store 的 note-assets 目录 + assetUrlFor；
 * ③ 目标孤儿登记调的是 registerAssetOrphan（目标 id + 新磁盘名）。
 */

vi.mock("electron", () => ({
  app: { getPath: () => os.tmpdir(), getVersion: () => "0.0.0-test" },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openPath: async () => "", openExternal: async () => {} },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (b: Buffer) => Buffer.from(b), decryptString: (b: Buffer) => b.toString() },
  net: { fetch: vi.fn() },
}));

import type { IpcMainInvokeEvent } from "electron";

const { registerNotesIpc } = await import("./registerNotes.js");
type IpcRegistrar = import("./registrar.js").IpcRegistrar;

interface Captured {
  handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown;
  withEvent: boolean;
}

function captureIpc(): { ipc: IpcRegistrar; handlers: Map<string, Captured> } {
  const handlers = new Map<string, Captured>();
  const ipc = {
    handle: (channel: string, handler: Captured["handler"]) => { handlers.set(channel, { handler, withEvent: false }); },
    handleEvent: (channel: string, handler: Captured["handler"]) => { handlers.set(channel, { handler, withEvent: true }); },
    registry: new Map(),
  } as unknown as IpcRegistrar;
  return { ipc, handlers };
}

function noopProxy<T extends object>(overrides: Partial<T>): T {
  return new Proxy(overrides as T, {
    get: (target, key) => {
      if (key in target) return (target as Record<string | symbol, unknown>)[key];
      return () => undefined;
    },
  });
}

let root = "";
let orphanCalls: Array<{ noteId: string; filename: string; size: number; mimeType: string }> = [];

/** 只实现被测通道需要的方法；其余 store/quickNotes/drafts 方法一律 no-op。 */
async function callCopyAssets(request: unknown): Promise<unknown> {
  const { ipc, handlers } = captureIpc();
  const store = noopProxy<Record<string, unknown>>({
    noteAssetsPathFor: (noteId: string) => path.join(root, noteId),
    assetUrlFor: (noteId: string, filename: string) => `http://127.0.0.1:19877/${noteId}/${filename}`,
    registerAssetOrphan: (noteId: string, filename: string, size: number, mimeType: string) => {
      orphanCalls.push({ noteId, filename, size, mimeType });
    },
  });
  registerNotesIpc(
    ipc,
    store as unknown as import("../store.js").Store,
    noopProxy<object>({}) as unknown as import("../quickNotes.js").QuickNotesStore,
    noopProxy<object>({}) as unknown as import("../draftJournal.js").DraftJournal,
    "/tmp/lake-notes-test-workspace",
    () => {},
    async <T,>(task: () => Promise<T>): Promise<T> => task(),
  );
  const entry = handlers.get("copy_note_assets");
  if (!entry) throw new Error("channel not registered: copy_note_assets");
  const event = { sender: { send: () => {} } } as unknown as IpcMainInvokeEvent;
  return entry.withEvent ? entry.handler(event, request) : (entry.handler as (...a: unknown[]) => unknown)(request);
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lake-copy-note-assets-"));
  orphanCalls = [];
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe("copy_note_assets（handler 装配）", () => {
  it("复制到目标目录、返回目标 url，并按目标 id 登记孤儿", async () => {
    const sourceFilename = "1700000000000_aaaaaaaa.pdf";
    fs.mkdirSync(path.join(root, "source-note"), { recursive: true });
    fs.writeFileSync(path.join(root, "source-note", sourceFilename), Buffer.from("bytes"));

    const result = await callCopyAssets({
      sourceNoteId: "source-note",
      targetNoteId: "target-note",
      filenames: [sourceFilename],
    }) as { refs: Array<{ sourceFilename: string; filename: string; url: string; size: number; mime: string }>; failures: unknown[] };

    expect(result.failures).toEqual([]);
    expect(result.refs).toHaveLength(1);
    const [ref] = result.refs;
    expect(ref.sourceFilename).toBe(sourceFilename);
    expect(ref.filename).not.toBe(sourceFilename);
    expect(ref.url).toBe(`http://127.0.0.1:19877/target-note/${ref.filename}`);
    expect(fs.existsSync(path.join(root, "target-note", ref.filename))).toBe(true);
    expect(orphanCalls).toEqual([{ noteId: "target-note", filename: ref.filename, size: 5, mimeType: "application/pdf" }]);
  });

  it("目标 id 非法 ⇒ handler 整条拒绝（IpcInputError）", async () => {
    await expect(callCopyAssets({
      sourceNoteId: "source-note",
      targetNoteId: "../escape",
      filenames: [],
    })).rejects.toThrow("目标文档 id 无效");
    expect(orphanCalls).toEqual([]);
  });
});
