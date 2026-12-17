import os from "node:os";
import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { getPath: () => os.tmpdir(), getVersion: () => "0.0.0-test" },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  shell: { openPath: async () => "", openExternal: async () => {} },
  safeStorage: { isEncryptionAvailable: () => false, encryptString: (b: Buffer) => Buffer.from(b), decryptString: (b: Buffer) => b.toString() },
  net: { fetch: vi.fn() },
}));

const { registerNotesIpc } = await import("./registerNotes.js");
type IpcRegistrar = import("./registrar.js").IpcRegistrar;

function register() {
  const handlers = new Map<string, { handler: (...args: unknown[]) => unknown; withEvent: boolean }>();
  const store = {
    trashLifecycle: { emptyTrash: vi.fn((scope: string, ids: string[]) => ({ scope, ids })) },
  };
  const quickNotes = { emptyTrash: vi.fn((ids: string[]) => ({ ids })) };
  const noop = () => undefined;
  const empty = new Proxy({}, { get: () => noop });
  const ipc = {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, { handler, withEvent: false }),
    handleEvent: (channel: string, handler: (...args: unknown[]) => unknown) => handlers.set(channel, { handler, withEvent: true }),
    registry: new Map(),
  } as unknown as IpcRegistrar;
  registerNotesIpc(
    ipc,
    { trashLifecycle: store.trashLifecycle, ...empty } as unknown as import("../store.js").Store,
    quickNotes as unknown as import("../quickNotes.js").QuickNotesStore,
    empty as unknown as import("../draftJournal.js").DraftJournal,
    "/tmp/lake-empty-trash-ipc-test",
    noop,
    async <T,>(task: () => Promise<T>): Promise<T> => task(),
  );
  return { handlers, store, quickNotes };
}

describe("empty_trash IPC", () => {
  it("按页签和确认快照分派文档、日记与小记", () => {
    const { handlers, store, quickNotes } = register();
    const entry = handlers.get("empty_trash")!;
    const call = (...args: unknown[]) => entry.withEvent ? entry.handler({ sender: { send: () => {} } } as never, ...args) : entry.handler(...args);
    expect(call("docs", ["n1", "n2"])).toEqual({ scope: "docs", ids: ["n1", "n2"] });
    expect(call("diary", ["d1"])).toEqual({ scope: "diary", ids: ["d1"] });
    expect(call("quick", ["q1"])).toEqual({ ids: ["q1"] });
    expect(store.trashLifecycle.emptyTrash).toHaveBeenNthCalledWith(1, "docs", ["n1", "n2"]);
    expect(store.trashLifecycle.emptyTrash).toHaveBeenNthCalledWith(2, "diary", ["d1"]);
    expect(quickNotes.emptyTrash).toHaveBeenCalledWith(["q1"]);
  });

  it("拒绝非法分区和非字符串 id 列表", () => {
    const { handlers } = register();
    const entry = handlers.get("empty_trash")!;
    const call = (...args: unknown[]) => entry.withEvent ? entry.handler({ sender: { send: () => {} } } as never, ...args) : entry.handler(...args);
    expect(() => call("other", ["n1"])).toThrow("无效的回收站分区");
    expect(() => call("docs", "n1")).toThrow("无效的回收站条目列表");
  });
});
