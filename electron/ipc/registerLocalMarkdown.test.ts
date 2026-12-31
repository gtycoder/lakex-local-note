/** 本地 Markdown IPC：261231 第四轮新增拖入 .md 登记通道 local_md_register_dropped_files（复用 service.registerTempFiles）。 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

// 主进程模块 import electron（dialog/BrowserWindow/shell）；这里只走注册与 handler，用轻量 mock 隔离。
vi.mock("electron", () => ({
  dialog: { showOpenDialog: vi.fn() },
  BrowserWindow: { getFocusedWindow: () => null, getAllWindows: () => [] },
  shell: { trashItem: vi.fn(), openPath: vi.fn(), showItemInFolder: vi.fn() },
}));

import { registerLocalMarkdownIpc } from "./registerLocalMarkdown.js";

type Handler = (...args: unknown[]) => unknown;
const roots: string[] = [];
function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lake-lmd-ipc-"));
  roots.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of roots.splice(0)) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
});

function harness(existingStateFile?: string) {
  const stateFile = existingStateFile ?? path.join(tempRoot(), "userdata", "local-markdown.json");
  const handlers = new Map<string, Handler>();
  const ipc = {
    handle: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    handleEvent: (channel: string, handler: Handler) => { handlers.set(channel, handler); },
    registry: new Map(),
  };
  registerLocalMarkdownIpc(ipc as unknown as Parameters<typeof registerLocalMarkdownIpc>[0], {
    stateFile,
    trashFile: async () => undefined,
  });
  return {
    stateFile,
    channels: () => [...handlers.keys()].sort(),
    call: (channel: string, ...args: unknown[]) => handlers.get(channel)!(...args),
  };
}

interface DroppedResult {
  state: { tempFiles: Array<{ id: string; name: string; path: string }> };
  added: Array<{ id: string; name: string; path: string }>;
}

describe("registerLocalMarkdownIpc：local_md_register_dropped_files（261231 第四轮）", () => {
  it("注册通道并与既有本地 Markdown 通道同表；空数组 / 非数组返回空结果", () => {
    const h = harness();
    expect(h.channels()).toContain("local_md_register_dropped_files");
    expect(h.channels()).toContain("local_md_open_temp_files_dialog");
    expect(h.call("local_md_register_dropped_files", [])).toMatchObject({ added: [], state: { tempFiles: [] } });
    expect(h.call("local_md_register_dropped_files", "not-an-array")).toMatchObject({ added: [] });
  });

  it("复用 registerTempFiles：仅接受已存在 .md/.markdown 常规文件；非字符串/空/超长/不存在/非 md 跳过；去重且持久化", () => {
    const root = tempRoot();
    const a = path.join(root, "a.md");
    const b = path.join(root, "B.MARKDOWN");
    const txt = path.join(root, "c.txt");
    const dir = path.join(root, "folder.md");
    const missing = path.join(root, "missing.md");
    fs.writeFileSync(a, "# a\n");
    fs.writeFileSync(b, "# b\n");
    fs.writeFileSync(txt, "x");
    fs.mkdirSync(dir);
    const h = harness();
    const result = h.call("local_md_register_dropped_files", [a, b, txt, dir, missing, a, 42, "", "x".repeat(4097)]) as DroppedResult;
    expect(result.added.map((item) => item.name)).toEqual(["a.md", "B.MARKDOWN"]);
    // service 按登记顺序倒序 unshift：state.tempFiles 最新在前。
    expect(result.state.tempFiles.map((item) => item.name)).toEqual(["B.MARKDOWN", "a.md"]);
    expect(result.state.tempFiles[0].path).toBe(fs.realpathSync(b));
    expect(result.state.tempFiles[1].path).toBe(fs.realpathSync(a));
    // 已登记文件再次拖入：不新增记录，但 added 仍返回既有条目（与系统选择框通道同语义，供渲染层打开 / 去重标签）。
    const again = h.call("local_md_register_dropped_files", [a]) as DroppedResult;
    expect(again.state.tempFiles).toHaveLength(2);
    expect(again.added).toHaveLength(1);
    expect(again.added[0].id).toBe(result.added[0].id);
    // 持久化：用同一状态文件重新构造服务（模拟重启）读回登记。
    const persisted = JSON.parse(fs.readFileSync(h.stateFile, "utf8")) as { tempFiles: Array<{ name: string }> };
    expect(persisted.tempFiles.map((item) => item.name)).toEqual(["B.MARKDOWN", "a.md"]);
    const reloaded = harness(h.stateFile);
    const reloadedState = reloaded.call("local_md_get_state") as { tempFiles: Array<{ name: string }> };
    expect(reloadedState.tempFiles.map((item) => item.name)).toEqual(["B.MARKDOWN", "a.md"]);
  });

  it("数组上限 50：超过时只登记前 50 条；单条超长路径跳过", () => {
    const root = tempRoot();
    const paths: string[] = [];
    for (let i = 0; i < 52; i += 1) {
      const file = path.join(root, "f" + String(i).padStart(2, "0") + ".md");
      fs.writeFileSync(file, "# " + i + "\n");
      paths.push(file);
    }
    const h = harness();
    const result = h.call("local_md_register_dropped_files", ["x".repeat(4097), ...paths]) as DroppedResult;
    expect(result.added).toHaveLength(50);
    expect(result.state.tempFiles).toHaveLength(50);
  });
});
