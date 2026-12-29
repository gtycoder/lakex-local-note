import { describe, expect, it } from "vitest";
import {
  LAKEX_INSERT_GROUPS,
  LAKEX_INSERT_ITEM_BY_KEY,
  LOCAL_MD_INSERT_RECENT_MAX,
  LOCAL_MD_INSERT_RECENT_STORAGE_KEY,
  readRecentLakexInsertItems,
  readRecentLakexInsertKeys,
  rememberRecentLakexInsertKey,
  searchLakexInsertItems,
  type LocalMdInsertStorage,
} from "./insertMenuData";

function memoryStorage(initial?: string): LocalMdInsertStorage & { value: string | null } {
  const store: LocalMdInsertStorage & { value: string | null } = {
    value: initial ?? null,
    getItem(key) { return key === LOCAL_MD_INSERT_RECENT_STORAGE_KEY ? store.value : null; },
    setItem(key, value) { if (key === LOCAL_MD_INSERT_RECENT_STORAGE_KEY) store.value = value; },
  };
  return store;
}

describe("Lakex 风格 + 插入面板数据（只保留 Markdown 支持的工具）", () => {
  it("三个分组：基础（两列）/ 布局和样式 / 程序员；共 7 个 Markdown 条目且无 Lakex 私有卡片", () => {
    expect(LAKEX_INSERT_GROUPS.map((group) => ({ title: group.title, type: group.type, keys: group.items.map((item) => item.key) }))).toEqual([
      { title: "基础", type: "two-column", keys: ["image", "table"] },
      { title: "布局和样式", type: "normal", keys: ["quote", "hr", "callout"] },
      { title: "程序员", type: "normal", keys: ["codeBlock", "mathBlock"] },
    ]);
    expect(Object.keys(LAKEX_INSERT_ITEM_BY_KEY)).toEqual(["image", "table", "quote", "hr", "callout", "codeBlock", "mathBlock"]);
    const labels = LAKEX_INSERT_GROUPS.flatMap((group) => group.items.map((item) => item.label));
    expect(labels).toEqual(["图片", "表格", "引用", "分割线", "高亮块", "代码块", "公式"]);
    const all = JSON.stringify(LAKEX_INSERT_GROUPS);
    for (const privateTool of ["画板", "流程图", "思维导图", "数据表", "日历", "附件", "本地视频", "本地音频", "分栏", "折叠块", "加密文本", "投票", "图册", "语雀内容", "状态", "文本绘图"]) {
      expect(all).not.toContain(privateTool);
    }
  });

  it("每项都带描述、真实 Markdown 语法提示与 -light 彩色卡片图标；命令/高亮块标记正确", () => {
    const items = LAKEX_INSERT_GROUPS.flatMap((group) => group.items);
    for (const item of items) {
      expect(item.description.length).toBeGreaterThan(0);
      expect(item.markdownHint.length).toBeGreaterThan(0);
      expect(item.icon.startsWith("insert-")).toBe(true);
      expect(item.keywords.length).toBeGreaterThan(0);
    }
    expect(items.find((item) => item.key === "image")?.command).toBe("image");
    expect(items.find((item) => item.key === "table")?.command).toBe("table");
    expect(items.find((item) => item.key === "quote")?.command).toBe("quote");
    expect(items.find((item) => item.key === "hr")?.command).toBe("hr");
    expect(items.find((item) => item.key === "codeBlock")?.command).toBe("codeBlock");
    expect(items.find((item) => item.key === "mathBlock")?.command).toBe("mathBlock");
    expect(items.find((item) => item.key === "callout")?.callout).toBe(true);
    expect(items.find((item) => item.key === "callout")?.command).toBeUndefined();
    expect(items.map((item) => item.markdownHint)).toEqual(["![]()", "| --- |", ">", "---", "> [!note]", "```", "$$"]);
  });
});

describe("Lakex 风格 + 插入面板搜索", () => {
  it("中文、拼音、英文、Lakex 旧助记（可带 /）都能命中；空查询返回空数组", () => {
    expect(searchLakexInsertItems("表格").map((item) => item.key)).toEqual(["table"]);
    expect(searchLakexInsertItems("bg").map((item) => item.key)).toEqual(["table"]);
    expect(searchLakexInsertItems("/bg").map((item) => item.key)).toEqual(["table"]);
    expect(searchLakexInsertItems("  LaTeX ").map((item) => item.key)).toEqual(["mathBlock"]);
    expect(searchLakexInsertItems("/gs").map((item) => item.key)).toEqual(["mathBlock"]);
    expect(searchLakexInsertItems("dmk").map((item) => item.key)).toEqual(["codeBlock"]);
    expect(searchLakexInsertItems("glk").map((item) => item.key)).toEqual(["callout"]);
    expect(searchLakexInsertItems("yy").map((item) => item.key)).toEqual(["quote"]);
    expect(searchLakexInsertItems("fgx").map((item) => item.key)).toEqual(["hr"]);
    expect(searchLakexInsertItems("tupian").map((item) => item.key)).toEqual(["image"]);
    expect(searchLakexInsertItems("代码").map((item) => item.key)).toEqual(["codeBlock"]);
    expect(searchLakexInsertItems("zzzz")).toEqual([]);
    expect(searchLakexInsertItems("")).toEqual([]);
    expect(searchLakexInsertItems("   ")).toEqual([]);
    expect(searchLakexInsertItems("/").map((item) => item.key)).toEqual(["image", "table", "quote", "hr", "callout", "codeBlock", "mathBlock"]);
  });
});

describe("最近使用（localStorage，最多 3 项）", () => {
  it("去重置顶、最多保留 3 项，并过滤未知/损坏数据", () => {
    const storage = memoryStorage();
    expect(readRecentLakexInsertKeys(storage)).toEqual([]);
    expect(rememberRecentLakexInsertKey("table", storage)).toEqual(["table"]);
    expect(rememberRecentLakexInsertKey("image", storage)).toEqual(["image", "table"]);
    expect(rememberRecentLakexInsertKey("table", storage)).toEqual(["table", "image"]);
    expect(rememberRecentLakexInsertKey("quote", storage)).toEqual(["quote", "table", "image"]);
    expect(rememberRecentLakexInsertKey("hr", storage)).toEqual(["hr", "quote", "table"]);
    expect(JSON.parse(storage.value ?? "[]")).toEqual(["hr", "quote", "table"]);
    expect(readRecentLakexInsertItems(storage).map((item) => item.label)).toEqual(["分割线", "引用", "表格"]);
    expect(rememberRecentLakexInsertKey("not-a-tool", storage)).toEqual(["hr", "quote", "table"]);
    expect(LOCAL_MD_INSERT_RECENT_MAX).toBe(3);

    expect(readRecentLakexInsertKeys(memoryStorage("not-json"))).toEqual([]);
    expect(readRecentLakexInsertKeys(memoryStorage("{\"a\":1}"))).toEqual([]);
    expect(readRecentLakexInsertKeys(memoryStorage(JSON.stringify(["table", 3, "nope", "table", "image", "quote", "hr"])))).toEqual(["table", "image", "quote"]);
  });

  it("存储不可用/抛错时不崩，仍返回本次结果", () => {
    const throwing: LocalMdInsertStorage = {
      getItem() { throw new Error("denied"); },
      setItem() { throw new Error("quota"); },
    };
    expect(readRecentLakexInsertKeys(throwing)).toEqual([]);
    expect(rememberRecentLakexInsertKey("image", throwing)).toEqual(["image"]);
    expect(rememberRecentLakexInsertKey("unknown", throwing)).toEqual([]);
  });
});
