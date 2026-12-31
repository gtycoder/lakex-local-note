/**
 * 本地 Markdown 大纲（F4，261231）：在 localMarkdown 内自建标题提取与树/折叠/筛选逻辑。
 * - 不加载 Lakex 内核、不 import 笔记存储 / 大纲控制器；与源码态共用同一份 Markdown 来源；
 * - 忽略 frontmatter、围栏代码块、HTML 注释；ATX 与 Setext 标题都识别；
 * - 树按标题级别压缩深度（与知识库自建大纲的 OutlineList 同几何：depth 控制缩进/引导线，level 显示 H1–H6）。
 */

export interface LocalMarkdownOutlineHeading {
  /** 稳定 id（当前文档内顺序）：折叠集合 / 当前高亮用。 */
  id: string;
  /** 真实标题级别 1–6。 */
  level: number;
  /** 展示文本（去掉常见行内 Markdown 标记）。 */
  text: string;
  /** 压缩后的层级深度 1–6（顶层标题 = 1）。 */
  depth: number;
  /** Markdown 源码中的 1-based 行号（点击跳转用；Setext 指向标题文字行）。 */
  line: number;
  parentId: string | null;
  hasChildren: boolean;
}

export interface LocalMarkdownOutlineResult {
  headings: LocalMarkdownOutlineHeading[];
  /** 标题数量超过上限：仅返回前 MAX_OUTLINE_HEADINGS 个。 */
  truncated: boolean;
}

/** 单文档最多生成的大纲条目（防超大文件一次性铺满列表；配合提取防抖 = 大文件节流）。 */
export const MAX_OUTLINE_HEADINGS = 3000;

/** 去掉行首的引用块标记（>`>` 可嵌套），让引用块内的标题也能被识别并跳转。 */
function stripQuotePrefix(line: string): string {
  let value = line;
  for (;;) {
    const match = value.match(/^ {0,3}>[ \t]?/);
    if (!match) return value;
    value = value.slice(match[0].length);
  }
}

/** 标题展示文本：去掉常见行内 Markdown / HTML 标记（仅展示用，不改写正文）。 */
export function outlineHeadingText(raw: string): string {
  return raw
    .replace(/!\[\[([^\]]*)\]\]/g, "")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_match: string, target: string, alias?: string) => (alias ?? target).trim())
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/~~(.*?)~~/g, "$1")
    .replace(/==(.*?)==/g, "$1")
    .replace(/(^|[^A-Za-z0-9_])([*_])([^*_]+)\2/g, "$1$3")
    .replace(/<[^>]+>/g, "")
    .replace(/\\([\\`*_{}\[\]()#+\-.!>])/g, "$1")
    .trim();
}

interface RawHeading { level: number; text: string; line: number; }

/** 从 Markdown 源码提取标题（源码态 / 渲染态同一来源）；跳过 frontmatter、围栏代码块与 HTML 注释。 */
export function extractOutlineHeadings(markdown: string): LocalMarkdownOutlineResult {
  const source = typeof markdown === "string" ? markdown.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n") : "";
  const lines = source.split("\n");
  const raw: RawHeading[] = [];
  let start = 0;
  // YAML / TOML frontmatter：只在文档首行且能找到闭合行时跳过。
  if (lines.length > 0) {
    const first = lines[0].trim();
    if (first === "---" || first === "+++") {
      const closing = first === "---" ? (line: string) => line === "---" || line === "..." : (line: string) => line === "+++";
      const limit = Math.min(lines.length, 512);
      for (let i = 1; i < limit; i += 1) {
        if (closing(lines[i].trim())) { start = i + 1; break; }
      }
    }
  }
  let fence: { char: string; len: number } | null = null;
  let inComment = false;
  let previousText = "";
  let previousLine = 0;
  let previousEligible = false;
  for (let i = start; i < lines.length; i += 1) {
    const rawLine = lines[i];
    const lineNo = i + 1;
    const content = stripQuotePrefix(rawLine);
    const trimmed = content.trim();
    if (inComment) {
      if (content.includes("-->")) inComment = false;
      previousEligible = false;
      continue;
    }
    if (trimmed.startsWith("<!--")) {
      if (!content.includes("-->")) inComment = true;
      previousEligible = false;
      continue;
    }
    const fenceMatch = content.match(/^ {0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (fenceMatch && fenceMatch[1][0] === fence.char && fenceMatch[1].length >= fence.len && /^ {0,3}(`{3,}|~{3,})[ \t]*$/.test(content)) {
        fence = null;
      }
      previousEligible = false;
      continue;
    }
    if (fenceMatch) {
      fence = { char: fenceMatch[1][0], len: fenceMatch[1].length };
      previousEligible = false;
      continue;
    }
    const atx = content.match(/^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/);
    if (atx) {
      const text = (atx[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "").replace(/^#+[ \t]*$/, "").trim();
      raw.push({ level: atx[1].length, text: outlineHeadingText(text), line: lineNo });
      previousEligible = false;
      continue;
    }
    const setext = content.match(/^ {0,3}(=+|-+)[ \t]*$/);
    if (setext && previousEligible) {
      raw.push({ level: setext[1][0] === "=" ? 1 : 2, text: outlineHeadingText(previousText), line: previousLine });
      previousEligible = false;
      continue;
    }
    const eligible = trimmed.length > 0
      && !/^ {0,3}(?:[-*+][ \t]+|\d+[.)][ \t]+|>|#|<|\|| {4})/.test(content)
      && !/^ {0,3}(?:[-*_][ \t]*){3,}$/.test(trimmed);
    if (eligible) {
      previousText = trimmed;
      previousLine = lineNo;
      previousEligible = true;
    } else {
      previousEligible = false;
    }
  }
  const headings: LocalMarkdownOutlineHeading[] = [];
  const stack: LocalMarkdownOutlineHeading[] = [];
  let truncated = false;
  for (const item of raw) {
    if (headings.length >= MAX_OUTLINE_HEADINGS) { truncated = true; break; }
    while (stack.length > 0 && stack[stack.length - 1].level >= item.level) stack.pop();
    const parent = stack[stack.length - 1] ?? null;
    const node: LocalMarkdownOutlineHeading = {
      id: "h" + headings.length,
      level: item.level,
      text: item.text,
      depth: parent ? Math.min(6, parent.depth + 1) : 1,
      line: item.line,
      parentId: parent ? parent.id : null,
      hasChildren: false,
    };
    if (parent) parent.hasChildren = true;
    headings.push(node);
    stack.push(node);
  }
  return { headings, truncated };
}

/** 当前可见条目：无筛选时遵守折叠；筛选时只保留命中项及其祖先（自动展开，与知识库大纲一致）。 */
export function visibleOutlineHeadings(
  headings: readonly LocalMarkdownOutlineHeading[],
  collapsed: ReadonlySet<string>,
  filterText = "",
): LocalMarkdownOutlineHeading[] {
  const filter = filterText.trim().toLowerCase();
  if (filter) {
    const byId = new Map(headings.map((heading) => [heading.id, heading]));
    const matched = new Set<string>();
    for (const heading of headings) {
      if (!heading.text.toLowerCase().includes(filter)) continue;
      let current: LocalMarkdownOutlineHeading | undefined = heading;
      while (current) {
        matched.add(current.id);
        current = current.parentId ? byId.get(current.parentId) : undefined;
      }
    }
    return headings.filter((heading) => matched.has(heading.id));
  }
  const hidden = new Set<string>();
  const result: LocalMarkdownOutlineHeading[] = [];
  for (const heading of headings) {
    if (heading.parentId && (hidden.has(heading.parentId) || collapsed.has(heading.parentId))) {
      hidden.add(heading.id);
      continue;
    }
    result.push(heading);
  }
  return result;
}

/** 源码态：当前可见行号 → 当前标题序号（最后一个 line <= topLine 的标题；没有则第一条）。 */
export function activeOutlineIndexByLine(
  headings: readonly Pick<LocalMarkdownOutlineHeading, "line">[],
  topLine: number,
): number {
  if (headings.length === 0) return -1;
  let index = 0;
  for (let i = 0; i < headings.length; i += 1) {
    if (headings[i].line <= topLine) index = i;
    else break;
  }
  return index;
}

/** 渲染态：标题 DOM 顶部坐标（文档序）→ 当前标题序号（最后一个 top <= 阈值；没有则第一条）。 */
export function activeOutlineIndexByTops(tops: readonly number[], threshold: number): number {
  if (tops.length === 0) return -1;
  let index = 0;
  for (let i = 0; i < tops.length; i += 1) {
    if (tops[i] <= threshold) index = i;
    else break;
  }
  return index;
}

/** 折叠全部时只折叠有子级的标题。 */
export function collapsedOutlineIds(headings: readonly LocalMarkdownOutlineHeading[]): Set<string> {
  return new Set(headings.filter((heading) => heading.hasChildren).map((heading) => heading.id));
}
