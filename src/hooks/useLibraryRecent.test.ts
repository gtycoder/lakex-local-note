// @vitest-environment jsdom
/** 知识库打开历史 hook：记录激活、去重/上限、排除日记/无效、树加载门、改名即时标题、删除过滤、移除/清空。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LIBRARY_RECENT_KEY, writeLibraryRecent, type LibraryRecentStorage } from "../features/editor/libraryRecent";
import { useLibraryRecent, type UseLibraryRecentOptions } from "./useLibraryRecent";

type Api = ReturnType<typeof useLibraryRecent>;
let host: HTMLDivElement;
let root: Root;
let api: Api;
let clock = 1000;
const now = () => clock;

function Harness(props: UseLibraryRecentOptions) {
  api = useLibraryRecent(props);
  return null;
}

const memoryStorage = (): LibraryRecentStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => { map.set(key, String(value)); },
    removeItem: (key: string) => { map.delete(key); },
  };
};

const doc = (noteId: string, title = noteId) => ({ noteId, title });

function mount(over: Partial<UseLibraryRecentOptions> = {}) {
  const options: UseLibraryRecentOptions = {
    documents: [],
    treeLoaded: true,
    activeNoteId: null,
    now,
    ...over,
  };
  act(() => { root.render(createElement(Harness, options)); });
  return options;
}

function update(base: UseLibraryRecentOptions, patch: Partial<UseLibraryRecentOptions>): UseLibraryRecentOptions {
  const next = { ...base, ...patch };
  act(() => { root.render(createElement(Harness, next)); });
  return next;
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  clock = 1000;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("useLibraryRecent", () => {
  it("激活知识库文档即记录：最新在前、重复激活去重并刷新时间", () => {
    const storage = memoryStorage();
    const docs = [doc("a", "A"), doc("b", "B")];
    let opts = mount({ documents: docs, storage });
    expect(api.recentNotes).toEqual([]);
    expect(storage.map.has(LIBRARY_RECENT_KEY)).toBe(false);

    clock = 1000;
    opts = update(opts, { activeNoteId: "a" });
    expect(api.recentNotes).toEqual([{ noteId: "a", title: "A", openedAt: 1000 }]);
    expect(JSON.parse(storage.map.get(LIBRARY_RECENT_KEY)!)).toEqual([{ noteId: "a", title: "A", openedAt: 1000 }]);

    clock = 2000;
    opts = update(opts, { activeNoteId: "b" });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["b", "a"]);

    clock = 3000;
    update(opts, { activeNoteId: "a" });
    expect(api.recentNotes.map((n) => [n.noteId, n.openedAt])).toEqual([["a", 3000], ["b", 2000]]);
    expect(JSON.parse(storage.map.get(LIBRARY_RECENT_KEY)!)).toHaveLength(2);
  });

  it("只记知识库活跃文档：日记 id / 未知 id / 非 note 不在 live 集合 ⇒ 不记录", () => {
    const storage = memoryStorage();
    let opts = mount({ documents: [doc("a", "A")], activeNoteId: "diary-1", storage });
    expect(api.recentNotes).toEqual([]);
    expect(storage.map.has(LIBRARY_RECENT_KEY)).toBe(false);
    opts = update(opts, { activeNoteId: "missing" });
    expect(api.recentNotes).toEqual([]);
    expect(storage.map.has(LIBRARY_RECENT_KEY)).toBe(false);
    update(opts, { activeNoteId: "a" });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["a"]);
  });

  it("树加载中不记录、不裁剪、不展示；加载完才记录并过滤旧记录", () => {
    const storage = memoryStorage();
    writeLibraryRecent([
      { noteId: "old", title: "旧文档", openedAt: 500 },
      { noteId: "gone", title: "回收站", openedAt: 400 },
    ], storage);
    clock = 6000;
    let opts = mount({ documents: [doc("a", "当前")], treeLoaded: false, activeNoteId: "a", storage });
    expect(api.recentNotes).toEqual([]);
    // 加载中不裁剪存储（旧记录还在，避免启动期空树误清）。
    expect(JSON.parse(storage.map.get(LIBRARY_RECENT_KEY)!).map((e: { noteId: string }) => e.noteId)).toEqual(["old", "gone"]);

    opts = update(opts, { treeLoaded: true });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["a"]);
    expect(JSON.parse(storage.map.get(LIBRARY_RECENT_KEY)!)).toEqual([{ noteId: "a", title: "当前", openedAt: 6000 }]);
  });

  it("改名后显示当前标题，且不刷新 openedAt（同一次激活只记一次）", () => {
    const storage = memoryStorage();
    clock = 1000;
    let opts = mount({ documents: [doc("a", "旧标题")], activeNoteId: "a", storage });
    expect(api.recentNotes).toEqual([{ noteId: "a", title: "旧标题", openedAt: 1000 }]);
    clock = 2000;
    update(opts, { documents: [doc("a", "新标题")] });
    expect(api.recentNotes).toEqual([{ noteId: "a", title: "新标题", openedAt: 1000 }]);
    expect(JSON.parse(storage.map.get(LIBRARY_RECENT_KEY)!)[0].openedAt).toBe(1000);
  });

  it("删除/进回收站：从历史过滤并写回存储；当前活动文档被删不记录", () => {
    const storage = memoryStorage();
    clock = 1000;
    let opts = mount({ documents: [doc("a"), doc("b")], activeNoteId: "a", storage });
    clock = 2000;
    opts = update(opts, { activeNoteId: "b" });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["b", "a"]);
    opts = update(opts, { documents: [doc("b")] });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["b"]);
    expect(JSON.parse(storage.map.get(LIBRARY_RECENT_KEY)!).map((e: { noteId: string }) => e.noteId)).toEqual(["b"]);
    // 当前活动文档 A 进回收站/被删（live 集合无 A）⇒ 不入历史。
    clock = 3000;
    update(opts, { activeNoteId: "a" });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["b"]);
  });

  it("移除单条 / 清空记录写回设备本地；清空后同一激活不自动回填", () => {
    const storage = memoryStorage();
    clock = 1000;
    let opts = mount({ documents: [doc("a"), doc("b")], activeNoteId: "a", storage });
    clock = 2000;
    opts = update(opts, { activeNoteId: "b" });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["b", "a"]);
    act(() => { api.removeRecentNote("a"); });
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["b"]);
    expect(JSON.parse(storage.map.get(LIBRARY_RECENT_KEY)!).map((e: { noteId: string }) => e.noteId)).toEqual(["b"]);

    act(() => { api.clearRecentNotes(); });
    expect(api.recentNotes).toEqual([]);
    expect(storage.map.has(LIBRARY_RECENT_KEY)).toBe(false);
    // 清空后同一 activeNoteId 保持激活不会立刻回填；重新激活（切走再回来）才记录。
    clock = 3000;
    update(opts, { activeNoteId: null });
    update(opts, { activeNoteId: "b" });
    expect(api.recentNotes).toEqual([{ noteId: "b", title: "b", openedAt: 3000 }]);
  });

  it("最多 8 条（hook 侧同样生效）", () => {
    const storage = memoryStorage();
    const docs = Array.from({ length: 10 }, (_, i) => doc("n" + i));
    let opts = mount({ documents: docs, activeNoteId: null, storage });
    for (let i = 0; i < 10; i += 1) {
      clock = 1000 + i;
      opts = update(opts, { activeNoteId: "n" + i });
    }
    expect(api.recentNotes).toHaveLength(8);
    expect(api.recentNotes.map((n) => n.noteId)).toEqual(["n9", "n8", "n7", "n6", "n5", "n4", "n3", "n2"]);
  });
});
