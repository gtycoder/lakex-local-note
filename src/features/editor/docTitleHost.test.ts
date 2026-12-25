// @vitest-environment jsdom
/**
 * 261214 文档标题落位护栏：标题必须挂在内核**正文列**（.ne-editor-wrap-content，正文列几何 =
 * 居中/限宽/让位大纲）的第一个子节点 —— 工具栏在 .ne-editor-body 之外，因此这才是
 * 「工具栏下方、正文之上、与正文左内距对齐、随正文滚动」。
 * 内核重建正文列后要能重新落位。锁定态 Viewer 没有正文列：宿主挂在滚动容器 .ne-viewer 下、
 * .ne-viewer-body 紧前（滚动内容第一块，随正文滚走，不固定悬浮）。
 */
import { beforeEach, describe, expect, it } from "vitest";
import { docTitleViewerBody, docTitleWrap, ensureDocTitleHost, focusFirstBodyLine } from "./docTitleHost";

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

const VIEWER_MARKUP = `<div class="lake-editor-main">
  <div class="ne-viewer">
    <div class="ne-viewer-header"></div>
    <div class="ne-viewer-body"><ne-h1>正文</ne-h1></div>
    <div class="ne-inner-overlay-container"></div>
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

  it("既没有正文列也没有 Viewer body（未挂载）返回 false，宿主不动", () => {
    mount.innerHTML = '<div class="ne-viewer"></div>';
    expect(ensureDocTitleHost(mount, host)).toBe(false);
    expect(host.isConnected).toBe(false);
  });

  it("锁定态 Viewer：宿主在 .ne-viewer 下、.ne-viewer-body 紧前面（滚动内容第一块）", () => {
    mount.innerHTML = VIEWER_MARKUP;
    expect(ensureDocTitleHost(mount, host)).toBe(true);
    const viewer = mount.querySelector<HTMLElement>(".ne-viewer")!;
    const body = docTitleViewerBody(mount)!;
    expect(host.parentElement).toBe(viewer);
    expect(host.nextElementSibling).toBe(body);
    expect(host.previousElementSibling?.className).toBe("ne-viewer-header");
    expect(body.contains(host)).toBe(false); // 不插入正文块之间（不污染 Viewer 的直接子节点）
  });

  it("锁定态幂等；Viewer body 被重建后同一宿主重新落位", () => {
    mount.innerHTML = VIEWER_MARKUP;
    ensureDocTitleHost(mount, host);
    const viewer = mount.querySelector<HTMLElement>(".ne-viewer")!;
    const before = Array.from(viewer.children);
    expect(ensureDocTitleHost(mount, host)).toBe(true);
    expect(Array.from(viewer.children)).toEqual(before);
    const oldBody = docTitleViewerBody(mount)!;
    oldBody.remove();
    const nextBody = document.createElement("div");
    nextBody.className = "ne-viewer-body";
    viewer.append(nextBody);
    expect(ensureDocTitleHost(mount, host)).toBe(true);
    expect(host.nextElementSibling).toBe(nextBody);
    expect(host.isConnected).toBe(true);
  });
});

describe("focusFirstBodyLine（标题 Enter 交还正文光标）", () => {
  it("把折叠选区放到第一个正文块的文本开头并聚焦 .ne-engine", () => {
    document.body.innerHTML = '<div id="tab"><div class="ne-engine" contenteditable="true"><ne-h1><span>长文案复制问题</span></ne-h1><ne-p>第一段</ne-p></div></div>';
    const tab = document.getElementById("tab")!;
    const engine = tab.querySelector<HTMLElement>(".ne-engine")!;
    expect(focusFirstBodyLine(tab)).toBe(true);
    expect(document.activeElement).toBe(engine);
    const sel = window.getSelection()!;
    expect(sel.isCollapsed).toBe(true);
    expect(sel.anchorNode?.textContent).toContain("长文案复制问题");
    expect(sel.anchorOffset).toBe(0);
  });

  it("无 .ne-engine 或空正文返回 false", () => {
    expect(focusFirstBodyLine(null)).toBe(false);
    document.body.innerHTML = '<div id="tab"></div>';
    expect(focusFirstBodyLine(document.getElementById("tab"))).toBe(false);
    document.body.innerHTML = '<div id="tab"><div class="ne-engine"></div></div>';
    expect(focusFirstBodyLine(document.getElementById("tab"))).toBe(false);
  });
});
