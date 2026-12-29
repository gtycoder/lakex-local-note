import type { LocalMarkdownSyntaxBackend } from "./backend";
import { mnaoumovSyntaxBackend } from "./mnaoumov";

export type { LocalMarkdownSyntaxBackend } from "./backend";

/**
 * 当前解析后端。换后端只改这一处（以及新增对应实现）；
 * 编辑器和行内样式引擎都从这里取 parser，避免出现两套解析来源。
 */
export const localMarkdownSyntax: LocalMarkdownSyntaxBackend = mnaoumovSyntaxBackend;
