import { describe, expect, it } from "vitest";
import { MAX_CLOSED_TABS, dropClosedTab, isLibraryClosedTab, peekClosedTab, popClosedTab, pushClosedTab, type ClosedTabEntry } from "./closedTabs";

const entry = (noteId: string, title = noteId): ClosedTabEntry => ({ noteId, title });

describe("K2 重开页签栈（纯逻辑）", () => {
  it("按关闭顺序入栈，最近关闭的在栈顶；重复关闭同一篇只保留最新一次", () => {
    let stack = pushClosedTab([], entry("a"));
    stack = pushClosedTab(stack, entry("b"));
    expect(stack.map((item) => item.noteId)).toEqual(["a", "b"]);
    expect(peekClosedTab(stack)?.noteId).toBe("b");
    stack = pushClosedTab(stack, entry("a", "A 新标题"));
    expect(stack.map((item) => item.noteId)).toEqual(["b", "a"]);
    expect(peekClosedTab(stack)?.title).toBe("A 新标题");
  });

  it("最多保留 10 个（更早的丢弃）", () => {
    let stack: ClosedTabEntry[] = [];
    for (let i = 0; i < 14; i += 1) stack = pushClosedTab(stack, entry("n" + i));
    expect(stack).toHaveLength(MAX_CLOSED_TABS);
    expect(stack.map((item) => item.noteId)).toEqual(["n4", "n5", "n6", "n7", "n8", "n9", "n10", "n11", "n12", "n13"]);
  });

  it("pop 只弹栈顶；drop 用于保存闸拦下时撤回乐观记录", () => {
    const stack = [entry("a"), entry("b"), entry("c")];
    expect(popClosedTab(stack).map((item) => item.noteId)).toEqual(["a", "b"]);
    expect(dropClosedTab(stack, "b").map((item) => item.noteId)).toEqual(["a", "c"]);
    expect(dropClosedTab(stack, "missing").map((item) => item.noteId)).toEqual(["a", "b", "c"]);
    expect(stack).toHaveLength(3);
    expect(popClosedTab([])).toEqual([]);
    expect(peekClosedTab([])).toBeNull();
  });

  it("只记知识库页签：日记页签不混入；旧会话缺 space 时按日记条目集合兜底", () => {
    const diary = new Set(["day-1"]);
    expect(isLibraryClosedTab({ noteId: "doc-1" }, diary)).toBe(true);
    expect(isLibraryClosedTab({ noteId: "doc-1", space: "library" }, diary)).toBe(true);
    expect(isLibraryClosedTab({ noteId: "day-1", space: "diary" }, diary)).toBe(false);
    expect(isLibraryClosedTab({ noteId: "day-1" }, diary)).toBe(false);
  });
});
