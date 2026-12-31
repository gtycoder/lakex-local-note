/**
 * 本地 Markdown 插入数据（261229）：
 * · 顶部 `+` 面板走 Lakex SearchCardMenu 同构的搜索卡片分组（`LAKEX_INSERT_GROUPS` + 最近使用）；
 *   只收录 Markdown 能落盘的工具：图片 / 表格 / 引用 / 分割线 / 高亮块 / 代码块 / 公式，
 *   Lakex 私有的画板、数据表、日历、附件、分栏等不出现。
 * · 块菜单「在下方添加」仍用 `QUICK_INSERT_ITEMS` / `INSERT_GROUPS` 的紧凑网格（两处入口互不影响）。
 * · 261231 第四轮 `/` 斜杠菜单（`LAKEX_SLASH_QUICK_ITEMS` + `LAKEX_SLASH_GROUPS`）：
 *   复用同一套 SearchCardMenu 视觉/搜索/最近使用；`+` 面板仍只保留 7 项。
 *   Lakex 的 slash 顶部有一行 12 个纯图标快捷项（`p/h1–h6/无序/有序/待办/链接/行内代码`，
 *   `vendor/lakex-doc-react/src/configs/slash.ts`）；本地按同一顺序收录 12 项：文本/标题/列表直接
 *   作用于当前块；链接沿用 Crepe 链接编辑气泡（空块选它 = 在光标处插入链接），行内代码设置当前输入 mark。
 */
import type { LocalMdCommand } from "./editorToolbar";
import type { LocalMdLakexIconKey } from "./lakexToolbarIcons";

export interface LocalMdQuickInsertItem {
  readonly key: string;
  readonly label: string;
  readonly icon: LocalMdLakexIconKey;
}

export const QUICK_INSERT_ITEMS: readonly LocalMdQuickInsertItem[] = [
  { key: "paragraph", label: "正文", icon: "editor-paragraph" },
  { key: "heading1", label: "标题1", icon: "editor-h1" },
  { key: "heading2", label: "标题2", icon: "editor-h2" },
  { key: "heading3", label: "标题3", icon: "editor-h3" },
  { key: "heading4", label: "标题4", icon: "editor-h4" },
  { key: "heading5", label: "标题5", icon: "editor-h5" },
  { key: "heading6", label: "标题6", icon: "editor-h6" },
  { key: "unorderedList", label: "无序列表", icon: "editor-unorderedList" },
  { key: "orderedList", label: "有序列表", icon: "editor-orderedList" },
  { key: "taskList", label: "待办列表", icon: "editor-taskList" },
  { key: "link", label: "链接", icon: "editor-link" },
  { key: "inlineCode", label: "行内代码", icon: "t-code" },
];

export interface LocalMdInsertGroupItem {
  readonly key: string;
  readonly label: string;
  readonly icon: LocalMdLakexIconKey;
  readonly command?: LocalMdCommand;
  readonly callout?: boolean;
}

export interface LocalMdInsertGroup {
  readonly title: string;
  readonly items: readonly LocalMdInsertGroupItem[];
}

/** 块菜单「在下方添加」的分组（紧凑网格；保持既有顺序与文案）。 */
export const INSERT_GROUPS: readonly LocalMdInsertGroup[] = [
  { title: "基础", items: [
    { key: "image", label: "图片", icon: "editor-image", command: "image" },
    { key: "table", label: "表格", icon: "editor-table", command: "table" },
  ] },
  { title: "布局", items: [
    { key: "quote", label: "引用", icon: "editor-quote", command: "quote" },
    { key: "hr", label: "分割线", icon: "editor-hr", command: "hr" },
    { key: "callout", label: "高亮块", icon: "editor-card", callout: true },
  ] },
  { title: "编程", items: [
    { key: "codeBlock", label: "代码块", icon: "editor-codeblock", command: "codeBlock" },
    { key: "mathBlock", label: "公式块", icon: "editor-math", command: "mathBlock" },
  ] },
];

/* -------------------------------------------------------------------------- */
/* Lakex SearchCardMenu 风格：`+` 插入面板                                        */
/* -------------------------------------------------------------------------- */

export interface LocalMdLakexInsertItem {
  readonly key: string;
  readonly label: string;
  /** 副标题（Lakex 风格一行说明）；两列分组里由 Lakex CSS 隐藏。 */
  readonly description: string;
  /** 搜索关键词：中文、拼音、Lakex 旧 `/xx` 助记（不含斜杠）、英文。 */
  readonly keywords: readonly string[];
  /** 右侧提示：真实 Markdown 语法（不照抄 Lakex 私有 `/yy` 斜杠指令）。 */
  readonly markdownHint: string;
  readonly icon: LocalMdLakexIconKey;
  readonly command?: LocalMdCommand;
  readonly callout?: boolean;
}

export interface LocalMdLakexInsertGroup {
  readonly key: string;
  readonly title: string;
  readonly type: "two-column" | "normal";
  readonly items: readonly LocalMdLakexInsertItem[];
}

/** `+` 面板分组（顺序、标题、两列/单列与 Lakex 插入面板一致；只保留 Markdown 支持的 7 项）。 */
export const LAKEX_INSERT_GROUPS: readonly LocalMdLakexInsertGroup[] = [
  {
    key: "base",
    title: "基础",
    type: "two-column",
    items: [
      {
        key: "image",
        label: "图片",
        description: "从本机选择图片或粘贴截图",
        keywords: ["图片", "tupian", "tp", "image", "img", "photo", "picture"],
        markdownHint: "![]()",
        icon: "insert-image",
        command: "image",
      },
      {
        key: "table",
        label: "表格",
        description: "插入可直接编辑的表格",
        keywords: ["表格", "biaoge", "bg", "table"],
        markdownHint: "| --- |",
        icon: "insert-table",
        command: "table",
      },
    ],
  },
  {
    key: "layout",
    title: "布局和样式",
    type: "normal",
    items: [
      {
        key: "quote",
        label: "引用",
        description: "插入引用格式",
        keywords: ["引用", "yinyong", "yy", "quote", "blockquote"],
        markdownHint: ">",
        icon: "insert-quote",
        command: "quote",
      },
      {
        key: "hr",
        label: "分割线",
        description: "插入分割线",
        keywords: ["分割线", "fengexian", "fgx", "divider", "hr", "line"],
        markdownHint: "---",
        icon: "insert-hr",
        command: "hr",
      },
      {
        key: "callout",
        label: "高亮块",
        description: "用彩色背景来高亮提示",
        keywords: ["高亮块", "gaoliangkuai", "glk", "callout", "alert", "高亮提示"],
        markdownHint: "> [!note]",
        icon: "insert-callout",
        callout: true,
      },
    ],
  },
  {
    key: "programmer",
    title: "程序员",
    type: "normal",
    items: [
      {
        key: "codeBlock",
        label: "代码块",
        description: "支持多种语言和主题切换",
        keywords: ["代码块", "daimakuai", "dmk", "code", "codeblock"],
        markdownHint: "```",
        icon: "insert-code",
        command: "codeBlock",
      },
      {
        key: "mathBlock",
        label: "公式",
        description: "支持 LaTeX 语法",
        keywords: ["公式", "gongshi", "gs", "math", "latex", "formula", "数学公式"],
        markdownHint: "$$",
        icon: "insert-math",
        command: "mathBlock",
      },
    ],
  },
];

export const LAKEX_INSERT_ITEM_BY_KEY: Readonly<Record<string, LocalMdLakexInsertItem>> = Object.fromEntries(
  LAKEX_INSERT_GROUPS.flatMap((group) => group.items.map((item) => [item.key, item] as const)),
);

/* -------------------------------------------------------------------------- */
/* Lakex `/` 斜杠菜单（261231 第四轮）：图标行 + 同一套 + 面板分组                          */
/* -------------------------------------------------------------------------- */

/** 斜杠顶部纯图标行（对齐 Lakex slash 的 12 图标行：正文 / H1–H6 / 无序 / 有序 / 待办 / 链接 / 行内代码）。 */
export const LAKEX_SLASH_QUICK_ITEMS: readonly LocalMdLakexInsertItem[] = [
  {
    key: "paragraph", label: "正文", description: "普通段落", keywords: ["正文", "zhengwen", "zw", "p", "text", "paragraph"],
    markdownHint: "", icon: "editor-paragraph", command: "paragraph",
  },
  {
    key: "heading1", label: "标题1", description: "一级标题", keywords: ["标题1", "biaoti1", "bt1", "h1", "heading1", "一级标题", "标题"],
    markdownHint: "#", icon: "editor-h1", command: "heading1",
  },
  {
    key: "heading2", label: "标题2", description: "二级标题", keywords: ["标题2", "biaoti2", "bt2", "h2", "heading2", "二级标题", "标题"],
    markdownHint: "##", icon: "editor-h2", command: "heading2",
  },
  {
    key: "heading3", label: "标题3", description: "三级标题", keywords: ["标题3", "biaoti3", "bt3", "h3", "heading3", "三级标题", "标题"],
    markdownHint: "###", icon: "editor-h3", command: "heading3",
  },
  {
    key: "heading4", label: "标题4", description: "四级标题", keywords: ["标题4", "biaoti4", "bt4", "h4", "heading4", "四级标题", "标题"],
    markdownHint: "####", icon: "editor-h4", command: "heading4",
  },
  {
    key: "heading5", label: "标题5", description: "五级标题", keywords: ["标题5", "biaoti5", "bt5", "h5", "heading5", "五级标题", "标题"],
    markdownHint: "#####", icon: "editor-h5", command: "heading5",
  },
  {
    key: "heading6", label: "标题6", description: "六级标题", keywords: ["标题6", "biaoti6", "bt6", "h6", "heading6", "六级标题", "标题"],
    markdownHint: "######", icon: "editor-h6", command: "heading6",
  },
  {
    key: "unorderedList", label: "无序列表", description: "插入无序列表", keywords: ["无序列表", "wuxuliebiao", "wxlb", "ul", "bullet", "list"],
    markdownHint: "-", icon: "editor-unorderedList", command: "unorderedList",
  },
  {
    key: "orderedList", label: "有序列表", description: "插入有序列表", keywords: ["有序列表", "youxuliebiao", "yxlb", "ol", "ordered", "list"],
    markdownHint: "1.", icon: "editor-orderedList", command: "orderedList",
  },
  {
    key: "taskList", label: "待办列表", description: "插入待办列表", keywords: ["待办列表", "daibanliebiao", "rwlb", "todo", "task", "list"],
    markdownHint: "- [ ]", icon: "editor-taskList", command: "taskList",
  },
  {
    key: "link", label: "链接", description: "插入链接", keywords: ["链接", "lianjie", "lj", "link", "url"],
    markdownHint: "[]()", icon: "editor-link", command: "link",
  },
  {
    key: "inlineCode", label: "行内代码", description: "插入行内代码", keywords: ["行内代码", "hangneidaima", "hndm", "code", "inlinecode"],
    markdownHint: "`", icon: "t-code", command: "inlineCode",
  },
];

/** 「文档属性」是 Crepe 原有 slash 能力（Frontmatter 特性），保留为独立的「文档」分组。 */
export const LAKEX_SLASH_FRONTMATTER_ITEM: LocalMdLakexInsertItem = {
  key: "frontmatter", label: "文档属性", description: "在文档开头添加属性",
  keywords: ["文档属性", "wendangshuxing", "wdss", "frontmatter", "properties", "属性"],
  markdownHint: "---", icon: "editor-card", command: "frontmatter",
};

/** 斜杠分组：与 `+` 面板同一套分组名与视觉（基础 / 布局和样式 / 程序员），末尾补 Crepe 的文档属性。 */
export const LAKEX_SLASH_GROUPS: readonly LocalMdLakexInsertGroup[] = [
  {
    key: "base", title: "基础", type: "two-column",
    items: [LAKEX_INSERT_ITEM_BY_KEY.image, LAKEX_INSERT_ITEM_BY_KEY.table].filter(Boolean),
  },
  {
    key: "layout", title: "布局和样式", type: "normal",
    items: [LAKEX_INSERT_ITEM_BY_KEY.quote, LAKEX_INSERT_ITEM_BY_KEY.hr, LAKEX_INSERT_ITEM_BY_KEY.callout].filter(Boolean),
  },
  {
    key: "programmer", title: "程序员", type: "normal",
    items: [LAKEX_INSERT_ITEM_BY_KEY.codeBlock, LAKEX_INSERT_ITEM_BY_KEY.mathBlock].filter(Boolean),
  },
  { key: "document", title: "文档", type: "normal", items: [LAKEX_SLASH_FRONTMATTER_ITEM] },
];

export const LAKEX_SLASH_ITEM_BY_KEY: Readonly<Record<string, LocalMdLakexInsertItem>> = Object.fromEntries(
  [...LAKEX_SLASH_QUICK_ITEMS, ...LAKEX_SLASH_GROUPS.flatMap((group) => group.items)].map((item) => [item.key, item] as const),
);

/** 两个菜单共用同一份「最近使用」：只要在任一菜单出现过就允许记住。 */
const ALL_MENU_ITEM_BY_KEY: Readonly<Record<string, LocalMdLakexInsertItem>> = {
  ...LAKEX_INSERT_ITEM_BY_KEY,
  ...LAKEX_SLASH_ITEM_BY_KEY,
};

/** 搜索 `+` 面板条目：中文 / 拼音 / 英文 / Lakex 助记均可，支持以 `/` 开头；空查询返回空数组。 */
export function searchLakexInsertItems(query: string): LocalMdLakexInsertItem[] {
  return searchMenuItems(query, LAKEX_INSERT_GROUPS.flatMap((group) => group.items));
}

/** 搜索斜杠菜单条目：图标行 + 分组条目（中英文、拼音、Lakex 助记均可）。 */
export function searchLakexSlashItems(query: string): LocalMdLakexInsertItem[] {
  return searchMenuItems(query, dedupeMenuItems([...LAKEX_SLASH_QUICK_ITEMS, ...LAKEX_SLASH_GROUPS.flatMap((group) => group.items)]));
}

function dedupeMenuItems(items: readonly LocalMdLakexInsertItem[]): LocalMdLakexInsertItem[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.key) ? false : (seen.add(item.key), true)));
}

function searchMenuItems(query: string, items: readonly LocalMdLakexInsertItem[]): LocalMdLakexInsertItem[] {
  const raw = query.trim().toLowerCase();
  if (!raw) return [];
  const needle = raw.replace(/^\/+/, "");
  if (!needle) return [...items];
  return items.filter((item) =>
    [item.label, item.description, item.key, item.markdownHint, ...item.keywords]
      .some((value) => value.toLowerCase().includes(needle)),
  );
}

/* -------------------------------------------------------------------------- */
/* 最近使用（localStorage，最多 3 项；读写失败只影响记忆）                         */
/* -------------------------------------------------------------------------- */

export const LOCAL_MD_INSERT_RECENT_STORAGE_KEY = "lakex-local-md-insert-recent";
export const LOCAL_MD_INSERT_RECENT_MAX = 3;

export interface LocalMdInsertStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultInsertStorage(): LocalMdInsertStorage | null {
  try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; }
}

function isKnownInsertKey(key: string): boolean {
  return Object.prototype.hasOwnProperty.call(ALL_MENU_ITEM_BY_KEY, key);
}

export function readRecentLakexInsertKeys(storage: LocalMdInsertStorage | null = defaultInsertStorage()): string[] {
  try {
    const raw = storage?.getItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const keys: string[] = [];
    for (const value of parsed) {
      if (typeof value !== "string" || !isKnownInsertKey(value) || keys.includes(value)) continue;
      keys.push(value);
      if (keys.length >= LOCAL_MD_INSERT_RECENT_MAX) break;
    }
    return keys;
  } catch { return []; }
}

export function rememberRecentLakexInsertKey(key: string, storage: LocalMdInsertStorage | null = defaultInsertStorage()): string[] {
  if (!isKnownInsertKey(key)) return readRecentLakexInsertKeys(storage);
  const next = [key, ...readRecentLakexInsertKeys(storage).filter((item) => item !== key)].slice(0, LOCAL_MD_INSERT_RECENT_MAX);
  try { storage?.setItem(LOCAL_MD_INSERT_RECENT_STORAGE_KEY, JSON.stringify(next)); } catch { /* 隐私模式 / 配额满：本次仍按内存结果更新 */ }
  return next;
}

export function readRecentLakexInsertItems(storage: LocalMdInsertStorage | null = defaultInsertStorage()): LocalMdLakexInsertItem[] {
  return readRecentLakexInsertKeys(storage)
    .map((key) => ALL_MENU_ITEM_BY_KEY[key])
    .filter((item): item is LocalMdLakexInsertItem => Boolean(item));
}
