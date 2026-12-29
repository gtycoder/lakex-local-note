import { commonmarkLanguage, markdown } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { obsidianMarkdown } from "@mnaoumov/obsidian-markdown-parser/lezer";
import type { LocalMarkdownSyntaxBackend } from "./backend";

// CommonMark + obsidianMarkdown（其自带 GFM 的表格/删除线/自动链接/任务列表，避免重复配置）。
const language = markdown({
  base: commonmarkLanguage,
  codeLanguages: languages,
  extensions: obsidianMarkdown,
});

export const mnaoumovSyntaxBackend: LocalMarkdownSyntaxBackend = {
  id: "mnaoumov/obsidian-markdown-parser@1.2.1",
  language,
  parser: language.language.parser,
};
