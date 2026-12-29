/**
 * 本地 Markdown 的 CM6 解析配置。
 *
 * 语法 = CommonMark + @mnaoumov/obsidian-markdown-parser 的 Obsidian 扩展。该扩展
 * 自带 GFM 的表格/删除线/自动链接/任务列表，所以 base 用 commonmarkLanguage，
 * 不用带 GFM 的 markdownLanguage（否则同一批 GFM 扩展会被配置两遍）。
 * 只引 /lezer：包根会带入 micromark/markdown-it/CodeMirror 5；/editor 依赖
 * node:module，浏览器打包不可用。版本精确锁在 package.json，升级规则见
 * docs/LOCAL-MARKDOWN.md「解析层与版本策略」。
 */
import { commonmarkLanguage, markdown } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { obsidianMarkdown } from "@mnaoumov/obsidian-markdown-parser/lezer";

export const localMarkdownLanguage = markdown({
  base: commonmarkLanguage,
  codeLanguages: languages,
  extensions: obsidianMarkdown,
});
