import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 资产空间 IPC 护栏（261218）：copy_asset_image / copy_asset_path / save_asset_as 的 space 参数。
 * 小记已存资产 = quick-notes/assets/<id>/；小记编辑暂存 = quick-notes/staging/<draftId>/；
 * 缺省 space = 文档 note-assets/<id>/（旧行为不变）。
 */
vi.mock("electron", () => ({
  app: { getPath: () => os.tmpdir(), getVersion: () => "0.0.0-test" },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: {
    showOpenDialog: vi.fn(async () => ({ canceled: true, filePaths: [] })),
    showSaveDialog: vi.fn(async () => ({ canceled: true })),
  },
  shell: { openPath: async () => "", openExternal: async () => {}, showItemInFolder: () => {} },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (b: Buffer) => Buffer.from(b), decryptString: (b: Buffer) => b.toString() },
  net: { fetch: vi.fn() },
  clipboard: { write: vi.fn(async () => undefined), writeText: vi.fn(async () => undefined) },
  ClipboardItem: class { items: Record<string, unknown>; constructor(items: Record<string, unknown>) { this.items = items; } },
  nativeImage: { createFromPath: vi.fn(() => ({ isEmpty: () => false, toPNG: () => Buffer.from([137, 80, 78, 71]) })) },
}));

import type { IpcMainInvokeEvent } from "electron";
import { clipboard, dialog } from "electron";
const { registerNotesIpc } = await import("./registerNotes.js");
type IpcRegistrar = import("./registrar.js").IpcRegistrar;

interface Captured { handler: (event: IpcMainInvokeEvent, ...args: unknown[]) => unknown; withEvent: boolean; }

let root = "";
const QUICK_ID = "9fe30c7b-1cd5-426b-8969-3cae1da18674";
const DRAFT_ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const NOTE_ID = "123e4567-e89b-12d3-a456-426614174000";

function noopProxy<T extends object>(overrides: Partial<T>): T {
  return new Proxy(overrides as T, {
    get: (target, key) => {
      if (key in target) return (target as Record<string | symbol, unknown>)[key];
      return () => undefined;
    },
  });
}

function makeHandlers(): Map<string, Captured> {
  const handlers = new Map<string, Captured>();
  const ipc = {
    handle: (channel: string, handler: Captured["handler"]) => { handlers.set(channel, { handler, withEvent: false }); },
    handleEvent: (channel: string, handler: Captured["handler"]) => { handlers.set(channel, { handler, withEvent: true }); },
    registry: new Map(),
  } as unknown as IpcRegistrar;
  const store = noopProxy<Record<string, unknown>>({
    noteAssetsPathFor: (id: string) => path.join(root, "note-assets", id),
  });
  const quickNotes = noopProxy<Record<string, unknown>>({
    quickNoteAssetsPathFor: (id: string) => path.join(root, "quick-notes", "assets", id),
    quickNoteStagingPathFor: (id: string) => path.join(root, "quick-notes", "staging", id),
  });
  registerNotesIpc(
    ipc,
    store as unknown as import("../store.js").Store,
    quickNotes as unknown as import("../quickNotes.js").QuickNotesStore,
    noopProxy<object>({}) as unknown as import("../draftJournal.js").DraftJournal,
    "/tmp/lake-notes-test-workspace",
    () => {},
    async <T,>(task: () => Promise<T>): Promise<T> => task(),
  );
  return handlers;
}

function writeFile(rel: string, content: string | Buffer = "PNG"): string {
  const full = path.join(root, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
}

async function invoke(handlers: Map<string, Captured>, channel: string, args: unknown[]): Promise<unknown> {
  const entry = handlers.get(channel);
  if (!entry) throw new Error("channel not registered: " + channel);
  const event = { sender: { send: () => {} } } as unknown as IpcMainInvokeEvent;
  return entry.withEvent ? entry.handler(event, ...args) : (entry.handler as (...a: unknown[]) => unknown)(...args);
}

let handlers: Map<string, Captured>;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lake-asset-space-"));
  handlers = makeHandlers();
  vi.clearAllMocks();
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("copy_asset_image：quick-notes 与 staging 空间（261218）", () => {
  it("缺省 space：仍读文档 note-assets/<id>/<file>", async () => {
    writeFile(path.join("note-assets", NOTE_ID, "a.png"));
    await expect(invoke(handlers, "copy_asset_image", [NOTE_ID, "a.png"])).resolves.toEqual({ ok: true });
    expect(clipboard.write).toHaveBeenCalledTimes(1);
  });

  it("space=quickNotes：读 quick-notes/assets/<id>/<file>（并写剪贴板位图）", async () => {
    writeFile(path.join("quick-notes", "assets", QUICK_ID, "a.png"));
    await expect(invoke(handlers, "copy_asset_image", [QUICK_ID, "a.png", "quickNotes"])).resolves.toEqual({ ok: true });
    expect(clipboard.write).toHaveBeenCalledTimes(1);
  });

  it("space=quickNotesStaging：读 quick-notes/staging/<draftId>/<file>", async () => {
    writeFile(path.join("quick-notes", "staging", DRAFT_ID, "a.png"));
    await expect(invoke(handlers, "copy_asset_image", [DRAFT_ID, "a.png", "quickNotesStaging"])).resolves.toEqual({ ok: true });
    expect(clipboard.write).toHaveBeenCalledTimes(1);
  });

  it("空间不串：只有 note-assets 里的文件时 quickNotes space 必须报不存在", async () => {
    writeFile(path.join("note-assets", QUICK_ID, "a.png"));
    await expect(invoke(handlers, "copy_asset_image", [QUICK_ID, "a.png", "quickNotes"]))
      .rejects.toThrow("附件文件不存在（可能已清理）");
    expect(clipboard.write).not.toHaveBeenCalled();
  });

  it("quickNotesStaging 不会回退看 quick-notes/assets", async () => {
    writeFile(path.join("quick-notes", "assets", DRAFT_ID, "a.png"));
    await expect(invoke(handlers, "copy_asset_image", [DRAFT_ID, "a.png", "quickNotesStaging"]))
      .rejects.toThrow("附件文件不存在（可能已清理）");
  });

  it("非法路径段仍被 assertAttachmentSegments 拦下", async () => {
    await expect(invoke(handlers, "copy_asset_image", ["../escape", "a.png", "quickNotes"]))
      .rejects.toThrow("无效的附件路径");
  });
});

describe("同批 space 感知的其余资产入口", () => {
  it("copy_asset_path + quickNotesStaging ⇒ 返回 staging 绝对路径", async () => {
    const full = writeFile(path.join("quick-notes", "staging", DRAFT_ID, "a.png"));
    await expect(invoke(handlers, "copy_asset_path", [DRAFT_ID, "a.png", "quickNotesStaging"])).resolves.toBe(full);
    expect(clipboard.writeText).toHaveBeenCalledWith(full);
  });

  it("save_asset_as + quickNotesStaging ⇒ 从 staging 复制到另存位置", async () => {
    writeFile(path.join("quick-notes", "staging", DRAFT_ID, "a.png"), "STAGED");
    const out = path.join(root, "saved.png");
    (dialog.showSaveDialog as unknown as { mockResolvedValueOnce: (v: unknown) => void }).mockResolvedValueOnce({ canceled: false, filePath: out });
    await expect(invoke(handlers, "save_asset_as", [DRAFT_ID, "a.png", "展示名.png", "quickNotesStaging"]))
      .resolves.toEqual({ ok: true, path: out });
    expect(fs.readFileSync(out, "utf8")).toBe("STAGED");
  });
});


describe("copy_asset_image：动图保留原格式（261222）", () => {
  it("GIF 不再走 nativeImage（会返回空图）→ PNG 兜底 + HTML + 文件 URL + macOS GIF UTI", async () => {
    const gifPath = writeFile(
      path.join("note-assets", NOTE_ID, "anim.gif"),
      Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64"),
    );
    await expect(invoke(handlers, "copy_asset_image", [NOTE_ID, "anim.gif"])).resolves.toEqual({ ok: true });
    const calls = (clipboard.write as unknown as { mock: { calls: Array<[Array<{ items: Record<string, unknown> }>]> } }).mock.calls;
    const item = calls.at(-1)![0][0].items;
    expect(item["image/png"]).toBeInstanceOf(Blob);
    const html = String(item["text/html"]);
    expect(html).toContain("data:image/gif;base64,");
    expect(item["text/uri-list"]).toBe(pathToFileURL(gifPath).href);
    if (process.platform === "darwin") {
      expect(item['electron application/osclipboard;format="com.compuserve.gif"']).toBeInstanceOf(Blob);
      expect(item['electron application/osclipboard;format="public.gif"']).toBeInstanceOf(Blob);
      expect((item['electron application/osclipboard;format="com.compuserve.gif"'] as Blob).size).toBeGreaterThan(0);
    }
  });

  it("静态 PNG 保持原路径：只有 image/png，不往剪贴板塞 HTML / 文件 URL", async () => {
    writeFile(path.join("note-assets", NOTE_ID, "still.png"), "PNG");
    await expect(invoke(handlers, "copy_asset_image", [NOTE_ID, "still.png"])).resolves.toEqual({ ok: true });
    const calls = (clipboard.write as unknown as { mock: { calls: Array<[Array<{ items: Record<string, unknown> }>]> } }).mock.calls;
    expect(Object.keys(calls.at(-1)![0][0].items)).toEqual(["image/png"]);
  });
});
