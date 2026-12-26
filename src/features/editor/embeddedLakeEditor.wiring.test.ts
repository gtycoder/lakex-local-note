import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const SRC = readFileSync(new URL("./embeddedLakeEditor.tsx", import.meta.url), "utf8");

describe("EmbeddedLakeEditor 固定工具条（261226 晚）", () => {
  it("用 Lake 固定工具条，不挂浮动工具栏", () => {
    expect(SRC).toContain("showToolbar: true");
    expect(SRC).not.toContain("floatingToolbar");
  });
});
