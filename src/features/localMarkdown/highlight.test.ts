// @vitest-environment jsdom
/** 高亮（Obsidian 原生 == 语法）：引擎切换、颜色 emoji 识别与实时预览渲染。 */
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { analyzeInlineMarkdown, planHighlightColor, planInlineToggle } from "./inlineStyles";
import type { HighlightColorChoice } from "./inlineStyles";
import { livePreview } from "./livePreview";
import { localMarkdownSyntax } from "./parsing";

let view: EditorView | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  view?.destroy();
  host?.remove();
  view = null;
  host = null;
  document.body.innerHTML = "";
});

function apply(source: string, from: number, to: number): string {
  const plan = planInlineToggle(source, { anchor: from, head: to }, "highlight");
  expect(plan).not.toBeNull();
  return source.slice(0, plan!.from) + plan!.insert + source.slice(plan!.to);
}

function applyColor(source: string, from: number, to: number, color: HighlightColorChoice): string {
  const plan = planHighlightColor(source, { anchor: from, head: to }, color);
  expect(plan).not.toBeNull();
  return source.slice(0, plan!.from) + plan!.insert + source.slice(plan!.to);
}

async function render(doc: string): Promise<EditorView> {
  host = document.createElement("div");
  document.body.appendChild(host);
  view = new EditorView({
    state: EditorState.create({ doc, extensions: [localMarkdownSyntax.language, livePreview({ resolveImage: async () => null })] }),
    parent: host,
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  return view;
}

describe("本地 Markdown 高亮（==）", () => {
  it("默认高亮可加可删", () => {
    expect(apply("hello world", 6, 11)).toBe("hello ==world==");
    expect(apply("hello ==world==", 8, 13)).toBe("hello world");
  });

  it("与加粗嵌套", () => {
    expect(apply("**hello**", 2, 7)).toBe("**==hello==**");
  });

  it("颜色 emoji 是起始标记的一部分，不进可见单元", () => {
    const analysis = analyzeInlineMarkdown("==🔴red==");
    expect(analysis.units.map((u) => u.text).join("")).toBe("red");
    expect([...analysis.units[0].styles]).toContain("highlight");
    expect(analysis.units[0].highlightColor).toBe("red");
  });

  it("设置高亮颜色会补上高亮并写入颜色 emoji", () => {
    expect(applyColor("hello world", 6, 11, "red")).toBe("hello ==🔴world==");
    expect(analyzeInlineMarkdown("hello ==🔴world==").units.find((u) => u.text === "w")?.highlightColor).toBe("red");
  });

  it("已有高亮可换色、改回默认、去掉，未选中的高亮保持原色", () => {
    expect(applyColor("hello ==🔴world==", 10, 15, "blue")).toBe("hello ==🔵world==");
    expect(applyColor("hello ==🔴world==", 10, 15, "default")).toBe("hello ==world==");
    expect(applyColor("hello ==🔴world==", 10, 15, null)).toBe("hello world");
    expect(applyColor("==🔴red== plain", 10, 15, "green")).toBe("==🔴red== ==🟢plain==");
  });

  it("普通高亮开关不动已有彩色高亮的颜色", () => {
    expect(apply("==🔴red== plain", 10, 15)).toBe("==🔴red== ==plain==");
  });

  it("渲染时隐藏 == 标记与颜色 emoji，并套高亮类", async () => {
    const v = await render("==普通== 和 ==🔴红色== 与 **粗体**");
    const dom = v.contentDOM;
    expect(dom.textContent).toBe("普通 和 红色 与 粗体");
    expect(dom.querySelectorAll(".cm-lp-highlight").length).toBe(2);
    expect(Array.from(dom.querySelectorAll(".cm-lp-highlight")).some((el) => (el.getAttribute("style") ?? "").includes("background-color"))).toBe(true);
    expect(dom.querySelector(".cm-lp-strong")?.textContent).toBe("粗体");
  });
});
