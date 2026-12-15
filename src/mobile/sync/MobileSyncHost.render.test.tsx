// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MobileSyncHost } from "./MobileSyncHost";
import { beginSyncProgress, endSyncProgress, pushSyncProgress } from "./syncProgressStore";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  beginSyncProgress();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  endSyncProgress();
  vi.unstubAllGlobals();
});

describe("顶部常驻同步进度条（261215）", () => {
  it("显示与气泡同源的阶段/计数文案 + 百分比 progress", async () => {
    pushSyncProgress({ phase: "assets", done: 1, total: 4, bytesDone: 2048, bytesTotal: 4096 });
    await act(async () => { root.render(createElement(MobileSyncHost)); });
    const bar = host.querySelector(".mb-sync-progress");
    expect(bar?.textContent).toContain("下载附件");
    expect(bar?.textContent).toContain("1/4");
    const progress = host.querySelector("progress");
    expect((progress as HTMLProgressElement).value).toBe(25);
  });
});
