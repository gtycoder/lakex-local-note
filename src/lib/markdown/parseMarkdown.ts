// Adapted from https://github.com/deepseek-ai/chat-demo (MIT), cdf9617. See public/vendor/deepseek-chat-demo/LICENSE.
import type { Nodes, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { mathFromMarkdown } from "mdast-util-math";
import { gfm } from "micromark-extension-gfm";
import { math } from "micromark-extension-llm-math";

const extensions = [
  { ...gfm(), disable: { null: ["codeIndented" as const] } },
  math({ singleDollarTextMath: true }),
];
const mdastExtensions = [gfmFromMarkdown(), mathFromMarkdown()];

export function parseMarkdown(source: string): Root {
  return fromMarkdown(source, { extensions, mdastExtensions });
}

function plainText(node: Nodes): string {
  switch (node.type) {
    case "image":
    case "imageReference":
      return node.alt ?? "";
    case "html":
    case "definition":
    case "footnoteDefinition":
      return "";
    case "list":
      return node.children.map(plainText).filter(Boolean).join("，");
    case "listItem":
    case "blockquote":
    case "table":
    case "tableRow":
    case "root":
      return node.children.map(plainText).filter(Boolean).join(" ");
    case "break":
      return " ";
    default:
      if ("value" in node) return node.value;
      return "children" in node ? node.children.map(plainText).join("") : "";
  }
}

/** 单元格摘要与发布标题使用和正文相同的解析结果。 */
export function markdownToPlainText(source: string): string {
  return plainText(parseMarkdown(source)).replace(/\s*\n\s*/g, " ").trim();
}
