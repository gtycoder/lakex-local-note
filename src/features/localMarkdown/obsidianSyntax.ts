/**
 * Obsidian 常见语法的 Milkdown 最小扩展（261229）：
 * - `[[目标]]` / `[[目标|别名]]` / `![[嵌入]]`：保留原文并渲染为可读节点，避免 WYSIWYG 把 `[[` 转义掉；
 * - `==高亮==` / `==🔴高亮==`：渲染为 <mark>（可选六色），写回仍是 Obsidian 语法。
 * 只做「文本级」解析：高亮内部不支持嵌套 Markdown（如 ==**粗体**== 会按字面保留）；
 * Callout（> [!note]）仍按普通引用显示，不做破坏性改写；其余 Obsidian 语法（#tag / %% / 行内 HTML）保持原文。
 */
import { $markSchema, $nodeSchema, $remark } from "@milkdown/kit/utils";

type MdastNode = {
  type: string;
  value?: string;
  target?: string;
  alias?: string | null;
  embed?: boolean;
  children?: MdastNode[];
  [key: string]: unknown;
};

const WIKI_RE = /(!?)\[\[([^\[\]\n]+)\]\]/g;
const HIGHLIGHT_RE = /==(?=\S)([^=\n]*?\S)==/g;

/** Obsidian 原生高亮六色（2026 帮助文档：颜色 emoji 紧跟开头的 `==`）。 */
export const HIGHLIGHT_COLOR_IDS = ["red", "orange", "yellow", "green", "blue", "purple"] as const;
export type HighlightColorId = (typeof HIGHLIGHT_COLOR_IDS)[number];
export const HIGHLIGHT_COLOR_EMOJI: Readonly<Record<HighlightColorId, string>> = {
  red: "🔴", orange: "🟠", yellow: "🟡", green: "🟢", blue: "🔵", purple: "🟣",
};
export const HIGHLIGHT_COLOR_LABELS: Readonly<Record<HighlightColorId, string>> = {
  red: "红色", orange: "橙色", yellow: "黄色", green: "绿色", blue: "蓝色", purple: "紫色",
};

/** 拆分高亮正文里的可选颜色 emoji；默认高亮返回 color = null。 */
export function parseHighlightRaw(raw: string): { color: HighlightColorId | null; content: string } {
  for (const color of HIGHLIGHT_COLOR_IDS) {
    const emoji = HIGHLIGHT_COLOR_EMOJI[color];
    if (raw.startsWith(emoji)) return { color, content: raw.slice(emoji.length) };
  }
  return { color: null, content: raw };
}

function splitHighlight(text: string): MdastNode[] {
  const out: MdastNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  HIGHLIGHT_RE.lastIndex = 0;
  while ((match = HIGHLIGHT_RE.exec(text))) {
    if (match.index > last) out.push({ type: "text", value: text.slice(last, match.index) });
    const { color, content } = parseHighlightRaw(match[1]);
    if (content) {
      out.push({ type: "highlight", color, children: [{ type: "text", value: content }] });
    } else {
      out.push({ type: "text", value: match[0] });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push({ type: "text", value: text.slice(last) });
  return out;
}

function splitText(text: string): MdastNode[] {
  const out: MdastNode[] = [];
  let last = 0;
  let match: RegExpExecArray | null;
  WIKI_RE.lastIndex = 0;
  while ((match = WIKI_RE.exec(text))) {
    if (match.index > last) out.push(...splitHighlight(text.slice(last, match.index)));
    const raw = match[2];
    const pipe = raw.indexOf("|");
    const target = (pipe >= 0 ? raw.slice(0, pipe) : raw).trim();
    const alias = pipe >= 0 ? raw.slice(pipe + 1).trim() : null;
    if (target) {
      out.push({ type: match[1] ? "wikiEmbed" : "wikiLink", target, alias, embed: Boolean(match[1]) });
    } else {
      out.push({ type: "text", value: match[0] });
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) out.push(...splitHighlight(text.slice(last)));
  return out;
}

function transformChildren(node: MdastNode): void {
  if (!Array.isArray(node.children)) return;
  const next: MdastNode[] = [];
  for (const child of node.children) {
    if (child.type === "text" && typeof child.value === "string") {
      next.push(...splitText(child.value));
    } else {
      transformChildren(child);
      next.push(child);
    }
  }
  node.children = next;
}

function handleWiki(node: MdastNode, _parent: unknown, _state: unknown, _info: unknown): string {
  const embed = node.type === "wikiEmbed" || node.embed === true;
  return (embed ? "!" : "") + "[[" + String(node.target ?? "") + (node.alias ? "|" + node.alias : "") + "]]";
}

function handleHighlight(node: MdastNode, _parent: unknown, state: { containerPhrasing(node: MdastNode, info: unknown): string }, info: unknown): string {
  const color = typeof node.color === "string" && (HIGHLIGHT_COLOR_IDS as readonly string[]).includes(node.color)
    ? (node.color as HighlightColorId)
    : null;
  return "==" + (color ? HIGHLIGHT_COLOR_EMOJI[color] : "") + state.containerPhrasing(node, info) + "==";
}

const remarkObsidian = $remark("obsidianSyntax", () => (function obsidianSyntaxPlugin(this: unknown) {
  const data = (this as { data?: () => { toMarkdownExtensions?: unknown[] } }).data?.();
  if (data) {
    data.toMarkdownExtensions ??= [];
    data.toMarkdownExtensions.push({
      handlers: {
        wikiLink: handleWiki,
        wikiEmbed: handleWiki,
        highlight: handleHighlight,
      },
    });
  }
  return (tree: MdastNode) => { transformChildren(tree); };
}) as never);

const wikiLinkSchema = $nodeSchema("wiki_link", () => ({
  group: "inline",
  inline: true,
  atom: true,
  attrs: {
    target: { default: "" },
    alias: { default: null },
    embed: { default: false },
  },
  parseDOM: [{
    tag: "span[data-wiki-link]",
    getAttrs: (dom) => {
      if (!(dom instanceof HTMLElement)) return false;
      return { target: dom.dataset.wikiTarget ?? "", alias: dom.dataset.wikiAlias ?? null, embed: dom.dataset.wikiEmbed === "true" };
    },
  }],
  toDOM: (node) => [
    "span",
    {
      class: "mdstudio-wikilink" + (node.attrs.embed ? " mdstudio-wikilink--embed" : ""),
      "data-wiki-link": "true",
      "data-wiki-target": node.attrs.target,
      "data-wiki-alias": node.attrs.alias ?? undefined,
      "data-wiki-embed": node.attrs.embed ? "true" : undefined,
    },
    (node.attrs.embed ? "!" : "") + "[[" + (node.attrs.alias || node.attrs.target) + "]]",
  ],
  parseMarkdown: {
    match: (node) => node.type === "wikiLink" || node.type === "wikiEmbed",
    runner: (state, node, type) => {
      state.addNode(type, { target: node.target as string, alias: (node.alias as string | null) ?? null, embed: node.type === "wikiEmbed" });
    },
  },
  toMarkdown: {
    match: (node) => node.type.name === "wiki_link",
    runner: (state, node) => {
      const embed = node.attrs.embed === true;
      state.addNode(embed ? "wikiEmbed" : "wikiLink", undefined, undefined, { target: node.attrs.target, alias: node.attrs.alias, embed });
    },
  },
}));

export const highlightSchema = $markSchema("highlight", () => ({
  attrs: {
    color: { default: null },
  },
  parseDOM: [{
    tag: "mark",
    getAttrs: (dom) => {
      const color = dom instanceof HTMLElement ? dom.dataset.highlightColor : null;
      return { color: color && (HIGHLIGHT_COLOR_IDS as readonly string[]).includes(color) ? color : null };
    },
  }],
  toDOM: (mark) => {
    const color = typeof mark.attrs.color === "string" && (HIGHLIGHT_COLOR_IDS as readonly string[]).includes(mark.attrs.color)
      ? (mark.attrs.color as HighlightColorId)
      : null;
    return ["mark", {
      class: "mdstudio-highlight" + (color ? " mdstudio-highlight--" + color : ""),
      "data-highlight-color": color ?? undefined,
    }, 0];
  },
  parseMarkdown: {
    match: (node) => node.type === "highlight",
    runner: (state, node, markType) => {
      const color = typeof node.color === "string" && (HIGHLIGHT_COLOR_IDS as readonly string[]).includes(node.color) ? node.color : null;
      state.openMark(markType, { color });
      state.next(node.children ?? []);
      state.closeMark(markType);
    },
  },
  toMarkdown: {
    match: (mark) => mark.type.name === "highlight",
    runner: (state, mark) => {
      const color = typeof mark.attrs.color === "string" ? mark.attrs.color : null;
      state.withMark(mark, "highlight", undefined, { color });
    },
  },
}));

export const obsidianSyntax = [...remarkObsidian, ...wikiLinkSchema, ...highlightSchema];

/**
 * Crepe 的序列化器会把行首 `> [!note]` 的 `[` 转义成 `\[`，也会把 WYSIWYG 里
 * 新输入、尚未变成 wiki 节点的 `[[...]]` 转义。保存前只做这两类定向还原，避免
 * 编辑 Callout 所在块时悄悄破坏 Obsidian 语法；其余块仍由 preserveSource 原样保留。
 */
export function restoreObsidianSource(markdown: string): string {
  return markdown
    .replace(/^([ \t]*(?:>[ \t]*)+)[\\]\[!/gm, "$1[!")
    .replace(/(!?)[\\]\[[\\]\[([^\[\]\n]+)\]\](?!\])/g, "$1[[$2]]");
}
