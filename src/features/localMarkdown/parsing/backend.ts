/** 本地 Markdown 语法后端的内部契约。 */
import type { LanguageSupport } from "@codemirror/language";
import type { Parser } from "@lezer/common";

/**
 * 解析层与编辑器/样式命令之间的唯一接口。
 * 业务模块只依赖这个接口和约定的解析树节点词汇，不直接 import 具体解析库；
 * 将来替换后端时，在 parsing/index.ts 换绑实现，并让新后端满足同一契约。
 */
export interface LocalMarkdownSyntaxBackend {
  readonly id: string;
  readonly language: LanguageSupport;
  readonly parser: Parser;
}
