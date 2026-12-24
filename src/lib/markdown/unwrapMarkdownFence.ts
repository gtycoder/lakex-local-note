/**
 * 261224：把「整篇回答被模型包进一个 markdown 代码块」的包壳拆掉，让里面的标题/列表/表格
 * 照常走 Markdown 展示样式，而不是显示一条代码块。
 *
 * 例：```markdown\n## 五、...\n**结论**...\n``` → 直接拿里面的 Markdown 原文解析。
 * 只认「整篇只有唯一一个 fenced code node，且 info 是 md / markdown」——正文里真正的
 * javascript 代码块、有前言的代码块、无语言围栏都不动（它们是用户要看的代码）。
 * 渲染器参考 chat-demo：https://github.com/deepseek-ai/chat-demo （MIT）。
 */
import type { Root } from "mdast";
import { parseMarkdown } from "./parseMarkdown";

const MARKDOWN_FENCE_LANGS = new Set(["md", "markdown"]);

function wholeMarkdownFence(ast: Root): string | null {
  if (ast.children.length !== 1) return null;
  const only = ast.children[0];
  if (only.type !== "code" || !only.lang) return null;
  if (!MARKDOWN_FENCE_LANGS.has(only.lang.trim().toLowerCase())) return null;
  if (!only.value.trim()) return null;
  return only.value;
}

export function unwrapMarkdownFence(source: string): string {
  if (!source.includes("```") && !source.includes("~~~")) return source;
  let text = source;
  // 最多剥两层（模型偶尔写 ```markdown 里再套一层 ```markdown）；防病态输入无限循环。
  for (let depth = 0; depth < 2; depth += 1) {
    const inner = wholeMarkdownFence(parseMarkdown(text));
    if (inner === null) break;
    text = inner;
  }
  return text;
}
