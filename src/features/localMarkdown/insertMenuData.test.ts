import { describe, expect, it } from "vitest";
import {
  LAKEX_INSERT_GROUPS,
  LAKEX_INSERT_ITEM_BY_KEY,
  LAKEX_SLASH_GROUPS,
  LAKEX_SLASH_ITEM_BY_KEY,
  LAKEX_SLASH_QUICK_ITEMS,
  LOCAL_MD_INSERT_RECENT_MAX,
  LOCAL_MD_INSERT_RECENT_STORAGE_KEY,
  readRecentLakexInsertItems,
  readRecentLakexInsertKeys,
  rememberRecentLakexInsertKey,
  searchLakexInsertItems,
  searchLakexSlashItems,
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

describe("Lakex 风格 / 斜杠菜单数据（261231 第四轮）", () => {
  it("顶部 12 个图标项对齐 Lakex slash 顺序（正文 / H1–H6 / 无序 / 有序 / 待办 / 链接 / 行内代码）", () => {
    expect(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.key)).toEqual([
      "paragraph", "heading1", "heading2", "heading3", "heading4", "heading5", "heading6",
      "unorderedList", "orderedList", "taskList", "link", "inlineCode",
    ]);
    expect(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.label)).toEqual([
      "正文", "标题1", "标题2", "标题3", "标题4", "标题5", "标题6", "无序列表", "有序列表", "待办列表", "链接", "行内代码",
    ]);
    expect(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.icon)).toEqual([
      "editor-paragraph", "editor-h1", "editor-h2", "editor-h3", "editor-h4", "editor-h5", "editor-h6",
      "editor-unorderedList", "editor-orderedList", "editor-taskList", "editor-link", "t-code",
    ]);
    expect(LAKEX_SLASH_QUICK_ITEMS.map((item) => item.command)).toEqual([
      "paragraph", "heading1", "heading2", "heading3", "heading4", "heading5", "heading6",
      "unorderedList", "orderedList", "taskList", "link", "inlineCode",
    ]);
    for (const item of LAKEX_SLASH_QUICK_ITEMS) {
      expect(item.description.length).toBeGreaterThan(0);
      expect(item.keywords.length).toBeGreaterThan(0);
    }
  });

  it("分组与 + 面板同名同款（基础 / 布局和样式 / 程序员），末尾补 Crepe 文档属性；共享 item 复用同一对象", () => {
    expect(LAKEX_SLASH_GROUPS.map((group) => ({ title: group.title, type: group.type, keys: group.items.map((item) => item.key) }))).toEqual([
      { title: "基础", type: "two-column", keys: ["image", "table"] },
      { title: "布局和样式", type: "normal", keys: ["quote", "hr", "callout"] },
      { title: "程序员", type: "normal", keys: ["codeBlock", "mathBlock"] },
      { title: "文档", type: "normal", keys: ["frontmatter"] },
    ]);
    for (const key of ["image", "table", "quote", "hr", "callout", "codeBlock", "mathBlock"]) {
      expect(LAKEX_SLASH_ITEM_BY_KEY[key]).toBe(LAKEX_INSERT_ITEM_BY_KEY[key]);
    }
    expect(LAKEX_SLASH_ITEM_BY_KEY.frontmatter).toMatchObject({ label: "文档属性", command: "frontmatter", icon: "editor-card", markdownHint: "---" });
    expect(Object.keys(LAKEX_SLASH_ITEM_BY_KEY)).toHaveLength(12 + 8);
  });

  it("斜杠搜索：中文 / 拼音 / Lakex 助记 / 英文均可，空查询返回空数组；只搜 slash 数据（不混 + 面板以外的私有卡片）", () => {
    expect(searchLakexSlashItems("bt2").map((item) => item.key)).toEqual(["heading2"]);
    expect(searchLakexSlashItems("h3").map((item) => item.key)).toEqual(["heading3"]);
    expect(searchLakexSlashItems("wxlb").map((item) => item.key)).toEqual(["unorderedList"]);
    expect(searchLakexSlashItems("yxlb").map((item) => item.key)).toEqual(["orderedList"]);
    expect(searchLakexSlashItems("rwlb").map((item) => item.key)).toEqual(["taskList"]);
    expect(searchLakexSlashItems("hndm").map((item) => item.key)).toEqual(["inlineCode"]);
    expect(searchLakexSlashItems("链接").map((item) => item.key)).toEqual(["link"]);
    expect(searchLakexSlashItems("lj").map((item) => item.key)).toEqual(["link"]);
    expect(searchLakexSlashItems("图片").map((item) => item.key)).toEqual(["image"]);
    expect(searchLakexSlashItems("/bg").map((item) => item.key)).toEqual(["table"]);
    expect(searchLakexSlashItems("文档属性").map((item) => item.key)).toEqual(["frontmatter"]);
    expect(searchLakexSlashItems("".trim())).toEqual([]);
    expect(searchLakexSlashItems("   ")).toEqual([]);
    expect(searchLakexSlashItems("zzzz")).toEqual([]);
    // 搜索覆盖图标行 + 分组（例如「标题」命中 6 个标题；「列表」命中 4 项：无序/有序/待办/待办列表描述）
    expect(searchLakexSlashItems("标题").map((item) => item.key)).toEqual(["heading1", "heading2", "heading3", "heading4", "heading5", "heading6"]);
  });

  it("最近使用：slash 专属项也可记住（与 + 面板共用存储，+ 面板渲染时按自己的目录过滤）", () => {
    const storage = memoryStorage();
    expect(rememberRecentLakexInsertKey("heading2", storage)).toEqual(["heading2"]);
    expect(rememberRecentLakexInsertKey("frontmatter", storage)).toEqual(["frontmatter", "heading2"]);
    expect(rememberRecentLakexInsertKey("image", storage)).toEqual(["image", "frontmatter", "heading2"]);
    expect(readRecentLakexInsertKeys(storage)).toEqual(["image", "frontmatter", "heading2"]);
    expect(readRecentLakexInsertItems(storage).map((item) => item.key)).toEqual(["image", "frontmatter", "heading2"]);
    expect(readRecentLakexInsertItems(storage).map((item) => item.key).filter((key) => key in LAKEX_INSERT_ITEM_BY_KEY)).toEqual(["image"]);
  });
});
