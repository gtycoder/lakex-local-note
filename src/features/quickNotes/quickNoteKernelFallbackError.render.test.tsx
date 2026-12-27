// @vitest-environment jsdom
/** 小记内核兜底的失败出口（261227）：onError 回快路径 + 懒加载/渲染抛错走 ErrorBoundary。 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuickNotePreview } from "./QuickNotePreview";

const mocks = vi.hoisted(() => ({ mode: "error-callback" as "error-callback" | "throw" | "ok", calls: 0 }));

vi.mock("./QuickNoteKernelPreview", async () => {
  const React = await import("react");
  return {
    QuickNoteKernelPreview: (props: { body: string; noteId: string; onError?: (message: string) => void }) => {
      mocks.calls += 1;
      React.useEffect(() => { if (mocks.mode === "error-callback") props.onError?.("boom"); }, []);
      if (mocks.mode === "throw") throw new Error("chunk lost");
      return React.createElement("div", { className: "kernel-mock" }, props.noteId);
    },
  };
});

let host: HTMLDivElement;
let root: Root;
const body = '<p>普通文字</p><table><tbody><tr><td>格</td></tr></tbody></table>';

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  mocks.mode = "error-callback";
  mocks.calls = 0;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

const render = async (b: string) => {
  await act(async () => {
    root.render(createElement(QuickNotePreview, { body: b, noteId: "q1", assets: [], onImageClick: () => undefined }));
    await Promise.resolve();
    await Promise.resolve();
  });
  await act(async () => { await Promise.resolve(); });
};

describe("小记内核兜底失败出口", () => {
  it("useReadOnlyKernelViewer onError → 退回自研快路径（显示 unsupported 占位，不是空白）", async () => {
    await render(body);
    expect(mocks.calls).toBeGreaterThan(0);
    expect(host.querySelector(".kernel-mock")).toBeNull();
    expect(host.querySelector(".quick-note-preview-unsupported")).toBeTruthy();
    expect(host.textContent).toContain("table");
  });

  it("lazy chunk / 渲染期抛错被 ErrorBoundary 接住 → 同样退回快路径", async () => {
    mocks.mode = "throw";
    await render(body);
    expect(mocks.calls).toBeGreaterThan(0);
    expect(host.querySelector(".quick-note-preview-unsupported")).toBeTruthy();
    expect(host.textContent).toContain("普通文字");
  });
});
