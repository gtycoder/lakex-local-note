import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getUri: vi.fn(async ({ path }: { path: string }) => ({ uri: "file:///files/" + path })),
  open: vi.fn(async () => undefined),
  saveAs: vi.fn(async () => undefined),
}));

vi.mock("@capacitor/filesystem", () => ({
  Filesystem: { getUri: mocks.getUri },
  Directory: { Data: "DATA" },
}));
vi.mock("@capacitor/core", () => ({
  registerPlugin: () => ({ open: mocks.open, saveAs: mocks.saveAs }),
  Capacitor: { isNativePlatform: () => true, getPlatform: () => "android", isPluginAvailable: () => false },
}));
vi.mock("../native/assetFs", () => ({
  loadAssetBytesFs: vi.fn(async () => null),
  removeAssetBytesFs: vi.fn(async () => undefined),
  saveAssetBytesFs: vi.fn(async () => undefined),
  bytesToBase64: vi.fn(() => ""),
  listQuickNoteAssetKeysFs: vi.fn(async () => []),
  scanQuickAssetDirsFs: vi.fn(async () => null),
}));
vi.mock("../native/nativeAssetSync", () => ({ NativeAssetSync: {}, nativeAssetSyncSupported: () => false }));
vi.mock("../native/assetUsage", () => ({ readAssetUsage: vi.fn(async () => null) }));
vi.mock("./context", () => ({
  assets: new Map<string, Uint8Array>(),
  assertResourceBytes: vi.fn(),
  ensureDb: vi.fn(async () => { throw new Error("not used"); }),
  runWrite: vi.fn(async (_name: string, fn: () => Promise<unknown>) => fn()),
}));
vi.mock("../data/noteBodies", () => ({ readQuickNoteBody: vi.fn(async () => null) }));
vi.mock("../data/quickOrphanLedger", () => ({ reconcileQuickOrphans: vi.fn(async () => undefined) }));
vi.mock("../data/quickNoteHistoryRepository", () => ({ listQuickNoteHistoryRefs: vi.fn(async () => new Set<string>()) }));
vi.mock("../data/orphanAssetRepository", () => ({}));

import { loadAssetBytesFs } from "../native/assetFs";
import { assetsDomain, mobileAssetRelativePath } from "./assets";

describe("移动端资产 space → filesDir 路径（261224 ImageLightbox 修复）", () => {
  beforeEach(() => {
    mocks.getUri.mockClear();
    mocks.open.mockClear();
    mocks.saveAs.mockClear();
  });

  it("quickNotes → quick-notes/assets/<id>/<file>；doc 默认不变", () => {
    expect(mobileAssetRelativePath("q1", "photo.png", "quickNotes")).toBe("quick-notes/assets/q1/photo.png");
    expect(mobileAssetRelativePath("q1", "photo.png", "quickNotesStaging")).toBe("quick-notes/staging/q1/photo.png");
    expect(mobileAssetRelativePath("n1", "photo.png")).toBe("note-assets/n1/photo.png");
  });

  it("saveAssetAs 按 space 选对路径（小记图片不再落到 note-assets）", async () => {
    await assetsDomain.saveAssetAs("q1", "photo.png", "photo.png", "quickNotes");
    expect(mocks.getUri).toHaveBeenCalledWith({ path: "quick-notes/assets/q1/photo.png", directory: "DATA" });
    expect(mocks.saveAs).toHaveBeenCalledWith({ path: "/files/quick-notes/assets/q1/photo.png", name: "photo.png" });
  });

  it("openAttachment 按 space 选对路径（小记图片）", async () => {
    await assetsDomain.openAttachment("q1", "photo.png", "quickNotes");
    expect(mocks.getUri).toHaveBeenCalledWith({ path: "quick-notes/assets/q1/photo.png", directory: "DATA" });
    expect(mocks.open).toHaveBeenCalledWith({ path: "/files/quick-notes/assets/q1/photo.png" });
  });

  it("readAssetPreview 按 space 读小记 quick-notes 路径（资源管理里的缺引用图片）", async () => {
    await assetsDomain.readAssetPreview("q1", "photo.png", "quickNotes");
    expect(loadAssetBytesFs).toHaveBeenCalledWith("quick-notes/q1/photo.png", 32 * 1024 * 1024);
  });
});
