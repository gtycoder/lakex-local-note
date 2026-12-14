// @vitest-environment jsdom
/**
 * 261214 文档标题落位护栏：标题必须挂在内核**正文列**（.ne-editor-wrap-content，正文列几何 =
 * 居中/限宽/让位大纲）的第一个子节点 —— 工具栏在 .ne-editor-body 之外，因此这才是
 * 「工具栏下方、正文之上、与正文左内距对齐、随正文滚动」。
 * 内核重建正文列后要能重新落位；找不到（锁定态 Viewer）返回 false，由宿主回退原位渲染。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { docTitleWrap, ensureDocTitleHost } from "./docTitleHost";

const MARKUP = `<div class="lake-editor-main">
  <div class="ne-editor">
    <div class="ne-ui"></div>
    <div class="ne-ui-extra"></div>
    <div class="ne-editor-body">
      <div class="ne-editor-wrap">
        <div class="ne-inner-overlay-container"></div>
        <div class="ne-editor-wrap-content">
          <div class="ne-editor-outer-wrap-box"><div class="ne-editor-wrap-box"><div class="ne-editor-box"></div></div></div>
        </div>
      </div>
    </div>
  </div>
</div>`;

let mount: HTMLElement;
let host: HTMLDivElement;

beforeEach(() => {
  document.body.innerHTML = MARKUP;
  mount = document.querySelector<HTMLElement>(".lake-editor-main")!;
  host = document.createElement("div");
  host.className = "doc-title-host";
});

describe("ensureDocTitleHost", () => {
  it("把标题宿主放在正文列第一个子节点（工具栏之下、正文之上）", () => {
    expect(ensureDocTitleHost(mount, host)).toBe(true);
    const column = docTitleWrap(mount)!;
    expect(column.className).toBe("ne-editor-wrap-content");
    expect(column.firstElementChild).toBe(host);
    // 工具栏仍在 body 之外 ⇒ 标题在它下方；且与正文列同盒（左内距才能对齐）。
    expect(host.closest(".ne-ui")).toBeNull();
    expect(host.closest(".ne-editor-wrap")).toBeTruthy();
    expect(host.nextElementSibling?.className).toBe("ne-editor-outer-wrap-box");
  });

  it("幂等：已在正确位置时不重排 DOM", () => {
    ensureDocTitleHost(mount, host);
    const column = docTitleWrap(mount)!;
    const before = Array.from(column.children);
    expect(ensureDocTitleHost(mount, host)).toBe(true);
    expect(Array.from(column.children)).toEqual(before);
  });

  it("内核重建正文列（innerHTML 清空）后重新落位，复用同一宿主元素", () => {
    ensureDocTitleHost(mount, host);
    const column = docTitleWrap(mount)!;
    column.innerHTML = '<div class="ne-editor-outer-wrap-box"></div>';
    expect(host.isConnected).toBe(false);
    expect(ensureDocTitleHost(mount, host)).toBe(true);
    expect(docTitleWrap(mount)!.firstElementChild).toBe(host);
    expect(host.isConnected).toBe(true);
  });

  it("没有正文列（锁定态 Viewer / 未挂载）返回 false，宿主不动", () => {
    mount.innerHTML = '<div class="ne-viewer"></div>';
    expect(ensureDocTitleHost(mount, host)).toBe(false);
    expect(host.isConnected).toBe(false);
  });
});
