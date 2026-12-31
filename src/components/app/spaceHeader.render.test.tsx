// @vitest-environment jsdom
/**
 * 六空间统一空间头（261231 用户定稿）：
 *  · SpaceHeader 结构 = SpaceGlyph（与活动轨同源）+ h1 空间名 + 可选计数/状态 + 右侧动作；
 *  · 六个空间全部接入同一组件/同一标题样式；「目录」改名知识库，日记补回空间名；
 *  · 样式 34px 工具行 / 0.5px 底线 / 名称 14px·600 / meta 12px，不再用 18px 页面标题当空间名。
 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { SpaceHeader, SpaceTitle } from "./SpaceHeader";

const read = (rel: string): string => readFileSync(new URL(rel, import.meta.url), "utf8");

let host: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;
afterEach(() => {
  act(() => { root?.unmount(); });
  host?.remove();
  host = null;
  root = null;
});

function render(node: React.ReactElement): void {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => { root!.render(node); });
}

describe("SpaceHeader（六空间统一空间头）", () => {
  it("渲染空间图标 + h1 名称 + meta + 右侧动作", () => {
    render(
      <SpaceHeader glyph="tags" name="标签" meta={4}>
        <button type="button" aria-label="新建标签">+</button>
      </SpaceHeader>,
    );
    const head = document.querySelector<HTMLElement>(".space-head")!;
    expect(head.getAttribute("data-space-header")).toBe("tags");
    expect(head.querySelector(".space-title__glyph svg")).not.toBeNull();
    const name = head.querySelector<HTMLHeadingElement>("h1")!;
    expect(name.textContent).toBe("标签");
    expect(name.title).toBe("标签");
    expect(head.querySelector(".space-title__meta")?.textContent).toBe("4");
    expect(head.querySelector('.space-head__actions button[aria-label="新建标签"]')).not.toBeNull();
  });

  it("SpaceTitle 可独立用于内容页头；无 meta 时不渲染空槽", () => {
    render(<SpaceTitle glyph="quick" name="小记" />);
    expect(document.querySelector(".space-head")).toBeNull();
    expect(document.querySelector(".space-title__name")?.textContent).toBe("小记");
    expect(document.querySelector(".space-title__meta")).toBeNull();
    expect(document.querySelector(".space-title__glyph svg")).not.toBeNull();
  });

  it("六个空间全部接入统一空间头（知识库/小记/标签/AI 写作/本地文件/日记）", () => {
    expect(read("./Sidebar.tsx")).toContain('<SpaceHeader glyph="library" name="知识库">');
    expect(read("../../features/quickNotes/QuickNotesWorkspace.tsx")).toContain('<SpaceTitle glyph="quick" name="小记" />');
    expect(read("../../features/tags/TagsWorkspace.tsx")).toContain('<SpaceHeader glyph="tags" name="标签" meta={directory.length} className="tags-dir__head">');
    expect(read("../../features/aiWriting/AiWritingSidebar.tsx")).toContain('<SpaceHeader glyph="ai" name="AI 写作" className="aiw-side__head">');
    const local = read("../../features/localMarkdown/LocalMarkdownWorkspace.tsx");
    expect(local).toContain('glyph="local"');
    expect(local).toContain('name="本地文件"');
    expect(local).toContain('space-title__chip');
    const diary = read("../../features/diary/DiaryWorkspace.tsx");
    expect(diary).toContain('<SpaceHeader glyph="diary" name="日记" className="diary-dir__head">');
    // 261231 D3：头下全宽「写今天」升级为今日卡（D1 A：写今天 = open 幂等；已写时另给「再写一篇」）。
    expect(diary).toContain('<section className="diary-today" aria-label="今日">');
    expect(diary).toContain("diary-today__write");
    expect(diary).toContain('todaySummary.wroteToday ? "继续写今天" : "写今天"');
    // 知识库不再用通用词「目录」当空间名；旧的 18px 小记页头样式已移除。
    expect(read("./Sidebar.tsx")).not.toContain('<span className="sidebar-toolbar-title">目录</span>');
    expect(read("../../styles/feature.css")).not.toContain(".quick-notes-header h1");
    expect(read("../../styles/app/quick-notes.css")).not.toContain(".quick-notes-header h1");
  });

  it("样式规格：34px 工具行 / 0.5px 底线 / 14px·600 名称 / 12px meta / 26px 动作由 ln-iconbtn 提供", () => {
    const css = read("./spaceHeader.css");
    expect(css).toContain("flex: 0 0 34px;");
    expect(css).toContain("min-height: 34px;");
    expect(css).toContain("border-bottom: 0.5px solid var(--lake-border-1);");
    expect(css).toContain("font-size: var(--lake-font-size-body);");
    expect(css).toContain("font-weight: var(--lake-font-weight-semibold);");
    expect(css).toContain("font-size: var(--lake-font-size-tiny);");
    expect(css).toContain("font-weight: var(--lake-font-weight-medium);");
    expect(css).not.toContain("font-size: var(--lake-font-size-title)");
    expect(css).not.toContain("font-size: var(--lake-font-size-h1)");
  });
});
