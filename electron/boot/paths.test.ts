import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

/**
 * userData 路径护栏（261214）：
 *
 * 旧目录 `lakex-local-notes[-dev]` 的「首启一次性复制 + 失败回退旧目录」逻辑已按用户裁决删除
 * （迁移完成、只有一个用户 ⇒ 不为旧数据保留兼容，AGENTS §3#7）。现在的契约只有两条：
 *   ① userData 恒为 `<appData>/lakex-local-note-electron[-dev]`（不读旧目录、不复制、不回退）；
 *   ② `LAKE_USER_DATA` 覆盖优先。
 * 任何把兼容加回来的改动都必须在这里打红。
 */

const state = vi.hoisted(() => ({
  isPackaged: true,
  appData: "",
  setPath: [] as Array<{ name: string; value: string }>,
}));

vi.mock("electron", () => ({
  app: {
    get isPackaged() {
      return state.isPackaged;
    },
    getPath: (name: string) => (name === "appData" ? state.appData : state.appData + "/" + name),
    setPath: (name: string, value: string) => {
      state.setPath.push({ name, value });
    },
  },
}));

let root = "";

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "lakex-userdata-paths-"));
  state.appData = root;
  state.isPackaged = true;
  state.setPath = [];
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  vi.resetModules();
});

async function apply(env: Record<string, string> = {}): Promise<void> {
  // isDev 是模块级常量（= !app.isPackaged）⇒ 每个用例重置模块图，按当前形态重新求值。
  vi.resetModules();
  const mod = (await import("./paths.js")) as typeof import("./paths.js");
  mod.applyUserDataPath(env as unknown as NodeJS.ProcessEnv);
}

describe("applyUserDataPath", () => {
  it("打包版只指向新目录：不读旧目录、不复制、不建目录", async () => {
    const legacy = path.join(root, "lakex-local-notes");
    fs.mkdirSync(legacy, { recursive: true });
    fs.writeFileSync(path.join(legacy, "marker.txt"), "旧数据");

    await apply();

    expect(state.setPath).toEqual([{ name: "userData", value: path.join(root, "lakex-local-note-electron") }]);
    // 复制逻辑已删：新目录不会被这一行代码创建（由 Store 正常启动流程建）。
    expect(fs.existsSync(path.join(root, "lakex-local-note-electron"))).toBe(false);
    // 旧目录原样保留，不被移动/删除。
    expect(fs.readFileSync(path.join(legacy, "marker.txt"), "utf8")).toBe("旧数据");
  });

  it("dev 形态用 -dev 目录", async () => {
    state.isPackaged = false;
    await apply();
    expect(state.setPath).toEqual([{ name: "userData", value: path.join(root, "lakex-local-note-electron-dev") }]);
  });

  it("LAKE_USER_DATA 覆盖优先，且不再拼 appData", async () => {
    await apply({ LAKE_USER_DATA: "/tmp/lakex-isolated-userdata" });
    expect(state.setPath).toEqual([{ name: "userData", value: "/tmp/lakex-isolated-userdata" }]);
  });

  it("空白覆盖值视为未设置", async () => {
    await apply({ LAKE_USER_DATA: "   " });
    expect(state.setPath).toEqual([{ name: "userData", value: path.join(root, "lakex-local-note-electron") }]);
  });
});
