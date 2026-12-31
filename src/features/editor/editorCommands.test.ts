import { describe, it, expect } from "vitest";
import {
  KNOWN_COMMAND_NAMES, isKnownEditorCommand, STYLE_BLOCKS, PARAGRAPH_STYLES, TOOLBAR_LIST_ITEMS, TOOLBAR_MORE_ITEMS,
  MARK_COMMANDS, BLOCK_INSERT_COMMANDS, HISTORY_COMMANDS,
} from "./editorCommands";

describe("editorCommands registry", () => {
  it("KNOWN_COMMAND_NAMES covers every registered command + style", () => {
    const registered = [...MARK_COMMANDS, ...BLOCK_INSERT_COMMANDS, ...HISTORY_COMMANDS].map((c) => c.name);
    for (const name of registered) expect(KNOWN_COMMAND_NAMES.has(name)).toBe(true);
    expect(KNOWN_COMMAND_NAMES.has("style")).toBe(true);
  });

  it("rejects true lakex no-op command names (HANDOFF §8.2/§8.8)", () => {
    const noOps = [
      "strike", "justifyLeft", "justifyCenter", "justifyRight",
      "formatBlock", "heading", "setHeading", "insertUnorderedList", "insertBulletList",
    ];
    for (const name of noOps) expect(isKnownEditorCommand(name)).toBe(false);
  });

  it("accepts desktop-verified commands (260924 P0: strikethrough/fontsize/…)", () => {
    for (const name of ["strikethrough", "fontsize", "indent", "outdent", "clearFormat", "alignment", "link", "unlink", "color", "bgColor", "sup", "sub"]) {
      expect(isKnownEditorCommand(name)).toBe(true);
    }
  });

  it("style blocks are p/h1..h4", () => {
    expect(STYLE_BLOCKS.map((b) => b.value)).toEqual(["p", "h1", "h2", "h3", "h4", "h5", "h6"]);
  });

  it("group filter returns only that group", () => {
    const markNames = MARK_COMMANDS.map((c) => c.name);
    expect(markNames).toEqual(["bold", "italic", "underline", "strikethrough", "code"]);
  });

  it("PARAGRAPH_STYLES：正文/标题独立下拉，与固定栏同序（261231 用户定稿）", () => {
    expect(PARAGRAPH_STYLES.map((s) => s.menuLabel)).toEqual(["正文", "标题1", "标题2", "标题3", "标题4", "标题5", "标题6"]);
  });

  it("TOOLBAR_LIST_ITEMS：无序/有序/待办收进一个「列表」下拉（无序第一位），不再各占一级按钮", () => {
    expect(TOOLBAR_LIST_ITEMS.map((i) => i.name)).toEqual(["unorderedList", "orderedList", "taskList"]);
    expect(TOOLBAR_LIST_ITEMS.map((i) => i.label)).toEqual(["无序列表", "有序列表", "待办列表"]);
  });

  it("TOOLBAR_MORE_ITEMS：上标/下标/行内代码沿用 Lakex mixedTextStyle 分组在前，引用/链接在后", () => {
    expect(TOOLBAR_MORE_ITEMS.map((i) => i.key)).toEqual(["sup", "sub", "code", "quote", "link"]);
    const inline = TOOLBAR_MORE_ITEMS.filter((i) => i.kind === "mark");
    expect(inline.map((i) => i.label)).toEqual(["上标", "下标", "行内代码"]);
    expect(inline.map((i) => i.icon)).toEqual(["editor-sup", "editor-sub", "editor-inlinecode"]);
    expect(TOOLBAR_MORE_ITEMS.filter((i) => i.kind !== "mark").map((i) => i.label)).toEqual(["引用", "链接"]);
    expect(TOOLBAR_MORE_ITEMS.some((i) => i.label.includes("高亮"))).toBe(false);
  });
});
