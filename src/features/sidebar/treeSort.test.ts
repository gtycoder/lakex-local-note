// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { buildTreeIndex, visibleTreeChildren } from "../../core/treeIndex";
import type { TreeNode } from "../../lib/types";
import { TREE_SORT_KEY, compareTreeNodes, readTreeSortMode, sortTreeIndex, writeTreeSortMode } from "./treeSort";

const node = (id: string, parentId: string | null, title: string, sortOrder: number, updatedAt = "2026-01-01T00:00:00Z", nodeType: TreeNode["nodeType"] = "note"): TreeNode => ({
  id, workspaceId: "default", parentId, nodeType, title, noteFileId: nodeType === "note" ? id : null,
  sortOrder, createdAt: "t", updatedAt, isConflict: false,
});

const NODES = [
  node("nb", null, "笔记本", 0, "2026-01-01T00:00:00Z", "notebook"),
  node("yi", "nb", "乙", 0, "2026-01-01T00:00:00Z"),
  node("jia", "nb", "甲", 1, "2026-03-01T00:00:00Z"),
  node("bing", "nb", "丙", 2, "2026-02-01T00:00:00Z"),
];

beforeEach(() => { localStorage.clear(); });

describe("K6 目录纯视图排序（纯逻辑）", () => {
  it("manual 返回原索引（按 sortOrder）；name 用 zh-CN 比较；updated 最近更新在前", () => {
    const index = buildTreeIndex(NODES, "");
    expect(visibleTreeChildren(index, "nb").map((n) => n.title)).toEqual(["乙", "甲", "丙"]);
    expect(sortTreeIndex(index, "manual")).toBe(index);
    const byName = sortTreeIndex(index, "name");
    expect(visibleTreeChildren(byName, "nb").map((n) => n.title)).toEqual(["丙", "甲", "乙"]);
    const byUpdated = sortTreeIndex(index, "updated");
    expect(visibleTreeChildren(byUpdated, "nb").map((n) => n.title)).toEqual(["甲", "丙", "乙"]);
    // 原索引/原节点不被修改（纯视图、不写 sort_order）。
    expect(visibleTreeChildren(index, "nb").map((n) => n.title)).toEqual(["乙", "甲", "丙"]);
    expect(NODES.find((n) => n.id === "yi")?.sortOrder).toBe(0);
  });

  it("名称/时间相同回退手动 sortOrder，保证稳定", () => {
    const a = node("a", "nb", "同名", 3, "2026-01-01T00:00:00Z");
    const b = node("b", "nb", "同名", 1, "2026-01-01T00:00:00Z");
    expect(compareTreeNodes("name")(a, b)).toBeGreaterThan(0);
    expect(compareTreeNodes("updated")(a, b)).toBeGreaterThan(0);
    expect(compareTreeNodes("manual")(a, b)).toBeGreaterThan(0);
  });

  it("坏时间不抛错（回退 0 再按手动顺序）", () => {
    const a = node("a", "nb", "A", 0, "not-a-date");
    const b = node("b", "nb", "B", 1, "2026-01-01T00:00:00Z");
    expect(compareTreeNodes("updated")(a, b)).toBeGreaterThan(0);
  });

  it("设备本地偏好读写：默认 manual；非法值回退 manual", () => {
    expect(readTreeSortMode()).toBe("manual");
    writeTreeSortMode("name");
    expect(localStorage.getItem(TREE_SORT_KEY)).toBe("name");
    expect(readTreeSortMode()).toBe("name");
    localStorage.setItem(TREE_SORT_KEY, "bogus");
    expect(readTreeSortMode()).toBe("manual");
  });
});
