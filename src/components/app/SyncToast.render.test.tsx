// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SyncToast, type SyncToastData } from "./SyncToast";

/**
 * 261215 用户：桌面点击开始同步后要有本轮动态进度，上传/下载都要计数。
 * 锁定：busy 进度行显示主进程 message 里的阶段计数（去内部前缀），百分比由 current/total 算出。
 */
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function render(data: SyncToastData) {
  act(() => root.render(createElement(SyncToast, { data, onClose: () => undefined })));
}

describe("SyncToast 本轮同步进度（261215）", () => {
  it("下载阶段显示 done/total 与百分比", () => {
    render({ kind: "busy", title: "正在同步", message: "正在同步本地与云端…", progress: { phase: "download", message: "v3：下载附件 2/4", current: 2, total: 4 } });
    expect(host.textContent).toContain("下载附件 2/4");
    expect(host.textContent).toContain("50%");
    expect(host.querySelector(".sync-toast-progress")).not.toBeNull();
  });

  it("进度条用 transform: scaleX 驱动并保留 progressbar 语义（不写 width）", () => {
    render({ kind: "busy", title: "正在同步", message: "正在同步本地与云端…", progress: { phase: "upload", message: "v3：上传变更 4/8", current: 4, total: 8 } });
    const bar = host.querySelector<HTMLElement>(".sync-toast-bar")!;
    expect(bar.style.transform).toBe("scaleX(0.5)");
    expect(bar.style.width).toBe("");
    const track = host.querySelector<HTMLElement>(".sync-toast-track")!;
    expect(track.getAttribute("role")).toBe("progressbar");
    expect(track.getAttribute("aria-valuemin")).toBe("0");
    expect(track.getAttribute("aria-valuemax")).toBe("100");
    expect(track.getAttribute("aria-valuenow")).toBe("50");
  });

  it("indeterminate 不写 transform，也不虚报 aria-valuenow", () => {
    render({ kind: "busy", title: "正在同步", message: "正在同步", progress: { phase: "connect", message: "连接" } });
    const bar = host.querySelector<HTMLElement>(".sync-toast-bar")!;
    expect(bar.classList.contains("indeterminate")).toBe(true);
    expect(bar.style.width).toBe("");
    expect(bar.style.transform).toBe("");
    const track = host.querySelector<HTMLElement>(".sync-toast-track")!;
    expect(track.hasAttribute("aria-valuenow")).toBe(false);
  });

  it("上传阶段同样显示 done/total 与百分比", () => {
    render({ kind: "busy", title: "正在同步", message: "正在同步本地与云端…", progress: { phase: "upload", message: "v3：上传变更 1/3", current: 1, total: 3 } });
    expect(host.textContent).toContain("上传变更 1/3");
    expect(host.textContent).toContain("33%");
  });

  it("非 busy 不渲染本轮进度条", () => {
    render({ kind: "ok", title: "同步完成", message: "完成" });
    expect(host.querySelector(".sync-toast-progress")).toBeNull();
  });
});
