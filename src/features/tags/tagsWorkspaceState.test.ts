/** 标签空间上次状态（纯逻辑）：坏值兜底 / 标签已删清选中 / 预览不在聚合里清预览 / T5 多标签与旧 tagId 兼容。 */
import { describe, expect, it } from "vitest";
import {
  DEFAULT_TAG_SPACE_STATE,
  TAG_STATE_STORAGE_KEY,
  parseTagSpaceState,
  readTagSpaceState,
  resolveTagSpaceState,
  samePreviewRef,
  writeTagSpaceState,
  type TagSpaceState,
  type TagStateStorage,
} from "./tagsWorkspaceState";

function memoryStorage(initial: Record<string, string> = {}): TagStateStorage & { data: Map<string, string> } {
  const data = new Map(Object.entries(initial));
  return { data, getItem: (key) => data.get(key) ?? null, setItem: (key, value) => { data.set(key, value); } };
}

describe("标签空间状态：解析与坏值兜底", () => {
  it("非对象/缺字段 ⇒ 全默认（无选中、匹配 and、筛选 all、无预览、滚动 0）", () => {
    for (const raw of [null, undefined, 42, "x", []]) {
      expect(parseTagSpaceState(raw)).toEqual(DEFAULT_TAG_SPACE_STATE);
    }
  });

  it("逐项校验：坏 filter ⇒ all；坏 mode ⇒ and；坏 preview ⇒ 清；负/非数滚动 ⇒ 0", () => {
    expect(parseTagSpaceState({ tagId: "t1", filter: "bogus" })).toMatchObject({ tagIds: ["t1"], filter: "all" });
    expect(parseTagSpaceState({ tagId: "t1", preview: { kind: "bogus", id: "n1" } }).preview).toBeNull();
    expect(parseTagSpaceState({ tagId: "t1", preview: { kind: "doc" } }).preview).toBeNull();
    expect(parseTagSpaceState({ tagId: 7, preview: { kind: "doc", id: "n1" } })).toEqual(DEFAULT_TAG_SPACE_STATE);
    expect(parseTagSpaceState({ tagId: "t1", scrollTop: -5 }).scrollTop).toBe(0);
    expect(parseTagSpaceState({ tagId: "t1", scrollTop: Number.NaN }).scrollTop).toBe(0);
    expect(parseTagSpaceState({ tagId: "t1", scrollTop: 128.9 }).scrollTop).toBe(128);
    expect(parseTagSpaceState({ tagIds: ["t1"], mode: "xor" })).toMatchObject({ tagIds: ["t1"], mode: "and" });
    expect(parseTagSpaceState({ tagIds: ["t1", "t1", "", 7, "t2"] })).toMatchObject({ tagIds: ["t1", "t2"] });
  });

  it("T5 旧状态兼容：只有 tagId ⇒ 读成单元素 tagIds + mode and", () => {
    const legacy = parseTagSpaceState({ tagId: "t1", filter: "doc", preview: { kind: "doc", id: "n1" }, scrollTop: 24 });
    expect(legacy).toEqual({ tagIds: ["t1"], mode: "and", filter: "doc", preview: { kind: "doc", id: "n1" }, scrollTop: 24 });
  });

  it("T5 新状态：tagIds + mode 往返保留", () => {
    const state = parseTagSpaceState({ tagIds: ["t1", "t2"], mode: "or", filter: "quickNote", preview: null, scrollTop: 8 });
    expect(state).toEqual({ tagIds: ["t1", "t2"], mode: "or", filter: "quickNote", preview: null, scrollTop: 8 });
  });

  it("没有选中标签时预览必然清掉（避免返回时右栏凭空出现一条）", () => {
    expect(parseTagSpaceState({ tagId: null, preview: { kind: "doc", id: "n1" } }).preview).toBeNull();
    expect(parseTagSpaceState({ tagIds: [], preview: { kind: "doc", id: "n1" } }).preview).toBeNull();
  });
});

describe("标签空间状态：与真实数据对齐", () => {
  it("选中的标签已删除 ⇒ 回落默认（预览/滚动一起清）", () => {
    const resolved = resolveTagSpaceState(
      { tagIds: ["gone"], mode: "and", filter: "doc", preview: { kind: "doc", id: "n1" }, scrollTop: 200 },
      { tagIds: ["t1", "t2"], items: [{ kind: "doc", id: "n1" }] },
    );
    expect(resolved).toEqual({ ...DEFAULT_TAG_SPACE_STATE });
  });

  it("T5 多标签：只剔除已删的标签，保留剩余选中/匹配方式/预览/滚动", () => {
    const state: TagSpaceState = { tagIds: ["t1", "gone", "t2"], mode: "or", filter: "all", preview: { kind: "doc", id: "n1" }, scrollTop: 32 };
    const resolved = resolveTagSpaceState(state, {
      tagIds: ["t1", "t2"], items: [{ kind: "doc", id: "n1" }],
    });
    expect(resolved).toEqual({ ...state, tagIds: ["t1", "t2"] });
  });

  it("预览条目不在该标签的聚合里 ⇒ 只清预览，保留标签/筛选/滚动", () => {
    const state: TagSpaceState = { tagIds: ["t1"], mode: "and", filter: "quickNote", preview: { kind: "doc", id: "n9" }, scrollTop: 64 };
    const resolved = resolveTagSpaceState(state, { tagIds: ["t1"], items: [{ kind: "quickNote", id: "q1" }] });
    expect(resolved).toEqual({ ...state, preview: null });
  });

  it("数据都还在 ⇒ 原样返回（含预览）", () => {
    const state: TagSpaceState = { tagIds: ["t1"], mode: "and", filter: "all", preview: { kind: "quickNote", id: "q1" }, scrollTop: 32 };
    expect(resolveTagSpaceState(state, {
      tagIds: ["t1"], items: [{ kind: "doc", id: "n1" }, { kind: "quickNote", id: "q1" }],
    })).toEqual(state);
  });

  it("直接传旧形态 state（只有 tagId）也不崩：运行时按兼容形态归一", () => {
    const legacy = { tagId: "t1", filter: "doc", preview: null, scrollTop: 0 } as unknown as TagSpaceState;
    expect(resolveTagSpaceState(legacy, { tagIds: ["t1"], items: [] })).toEqual({
      tagIds: ["t1"], mode: "and", filter: "doc", preview: null, scrollTop: 0,
    });
  });
});

describe("标签空间状态：存取", () => {
  it("写入后能读回同一份状态；坏 JSON 读成默认", () => {
    const storage = memoryStorage();
    const state: TagSpaceState = { tagIds: ["t1", "t2"], mode: "or", filter: "quickNote", preview: { kind: "quickNote", id: "q1" }, scrollTop: 40 };
    expect(writeTagSpaceState(state, storage)).toBe(true);
    expect(readTagSpaceState(storage)).toEqual(state);
    // 存储里写的是新结构（tagIds + mode），不再写单 tagId
    const stored = JSON.parse(storage.data.get(TAG_STATE_STORAGE_KEY)!);
    expect(stored.tagIds).toEqual(["t1", "t2"]);
    expect(stored.mode).toBe("or");
    expect(stored).not.toHaveProperty("tagId");
    storage.data.set(TAG_STATE_STORAGE_KEY, "{坏了");
    expect(readTagSpaceState(storage)).toEqual(DEFAULT_TAG_SPACE_STATE);
  });

  it("旧存储（只有 tagId）读出兼容为 tagIds=[tagId] + mode=and", () => {
    const storage = memoryStorage({
      [TAG_STATE_STORAGE_KEY]: JSON.stringify({ tagId: "t1", filter: "all", preview: null, scrollTop: 0 }),
    });
    expect(readTagSpaceState(storage)).toEqual({ tagIds: ["t1"], mode: "and", filter: "all", preview: null, scrollTop: 0 });
  });

  it("存储不可用（隐私模式）时读默认、写失败，不抛错", () => {
    expect(readTagSpaceState(null)).toEqual(DEFAULT_TAG_SPACE_STATE);
    expect(writeTagSpaceState(DEFAULT_TAG_SPACE_STATE, null)).toBe(false);
  });
});

describe("预览引用比较", () => {
  it("kind + id 都相同才算同一条", () => {
    expect(samePreviewRef({ kind: "doc", id: "n1" }, { kind: "doc", id: "n1" })).toBe(true);
    expect(samePreviewRef({ kind: "doc", id: "n1" }, { kind: "quickNote", id: "n1" })).toBe(false);
    expect(samePreviewRef(null, null)).toBe(true);
    expect(samePreviewRef({ kind: "doc", id: "n1" }, null)).toBe(false);
  });
});
