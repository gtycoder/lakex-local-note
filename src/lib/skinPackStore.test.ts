// @vitest-environment jsdom
/** 皮肤包存储/安装/卸载/回退（261227）：localStorage 键 lakex-local-notes-v1.skin-packs，本机偏好不进同步。 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as StoreModule from "./skinPackStore";
import type * as SettingsModule from "./settings";
import type * as SchemaModule from "./skinPackSchema";
import type * as ThemeModule from "./theme";

const KEY = "lakex-local-notes-v1.skin-packs";
let store: typeof StoreModule;
let settings: typeof SettingsModule;
let schema: typeof SchemaModule;
let theme: typeof ThemeModule;

function validPack(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    format: "lakex-skin", version: 1, id: "amber-dusk", name: "琥珀暮色", base: "night",
    preview: { bg: "#1b1714", panel: "#26201b", accent: "#d99a4e", text: "#f3e9dc" },
    tokens: { "--lake-bg-canvas": "#1b1714", "--lake-accent": "#d99a4e", "--lake-ctl-rad": "10px" },
    css: ".ln-btn, .mb-btn { box-shadow: 0 0 0 1px var(--lake-accent-tint); }",
    ...overrides,
  };
}

beforeEach(async () => {
  localStorage.clear();
  document.getElementById("lakex-skin-custom")?.remove();
  document.getElementById("lake-skin-stylesheet")?.remove();
  document.documentElement.removeAttribute("data-theme");
  document.documentElement.removeAttribute("data-skin");
  document.documentElement.removeAttribute("data-custom-skin");
  document.body.className = "";
  vi.resetModules();
  store = await import("./skinPackStore");
  settings = await import("./settings");
  schema = await import("./skinPackSchema");
  theme = await import("./theme");
  // 模拟应用层订阅：settings 变更 → applyTheme（桌面 lifecycle / 移动 main 同口径）。
  settings.subscribeSettings((next) => theme.applyTheme(next.theme));
});
afterEach(() => { vi.restoreAllMocks(); });

describe("皮肤包 JSON 导入安装", () => {
  it("成功安装写入约定键，列表/导出可用", async () => {
    const text = JSON.stringify(validPack());
    const result = await store.installSkinPackFromJson(text);
    expect(result.ok).toBe(true);
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    expect(raw.version).toBe(1);
    const record = raw.packs["amber-dusk"];
    expect(record.base).toBe("night");
    expect(record.name).toBe("琥珀暮色");
    expect(record.css).toContain("html[data-custom-skin=\"amber-dusk\"][data-theme]");
    expect(record.pack.id).toBe("amber-dusk");
    expect(typeof record.installedAt).toBe("number");
    const list = store.listInstalledSkinPacks();
    expect(list).toHaveLength(1);
    expect(list[0].preview.accent).toBe("#d99a4e");
    expect(list[0].base).toBe("night");
    expect(JSON.parse(store.exportInstalledSkinPackJson("amber-dusk") || "null")).toEqual(validPack());
    expect(store.exportInstalledSkinPackJson("missing")).toBeNull();
  });

  it("校验失败不落盘、不覆盖已有包", async () => {
    expect((await store.installSkinPackFromJson("{")).ok).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
    expect((await store.installSkinPackFromJson(JSON.stringify(validPack({ id: "light" })))).ok).toBe(false);
    expect((await store.installSkinPackFromJson(JSON.stringify(validPack({ css: ".ln-btn { position: fixed; }" })))).ok).toBe(false);
    expect(localStorage.getItem(KEY)).toBeNull();
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    const before = localStorage.getItem(KEY);
    expect((await store.installSkinPackFromJson(JSON.stringify(validPack({ name: "", tokens: {} })))).ok).toBe(false);
    expect(localStorage.getItem(KEY)).toBe(before);
    expect(store.listInstalledSkinPacks()).toHaveLength(1);
  });

  it("同 id 重新导入 = 覆盖更新；皮肤管理订阅 applyTheme 后重挂载新 CSS", async () => {
    store.subscribeSkinPacks(() => theme.applyTheme(settings.loadSettings().theme));
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    settings.saveSettings({ theme: "amber-dusk" as never });
    await theme.applyTheme("amber-dusk" as never);
    expect(document.getElementById("lakex-skin-custom")?.textContent).toContain("--lake-accent: #d99a4e;");
    const v2 = validPack({ name: "琥珀暮色 2", tokens: { "--lake-accent": "#222222" } });
    const result = await store.installSkinPackFromJson(JSON.stringify(v2));
    await vi.waitFor(() => expect(document.getElementById("lakex-skin-custom")?.textContent).toContain("--lake-accent: #222222;"), { timeout: 1500, interval: 20 });
    expect(result.ok).toBe(true);
    expect(store.listInstalledSkinPacks()).toHaveLength(1);
    expect(store.listInstalledSkinPacks()[0].name).toBe("琥珀暮色 2");
    expect(document.getElementById("lakex-skin-custom")?.textContent).toContain("--lake-accent: #222222;");
    expect(settings.loadSettings().theme).toBe("amber-dusk");
  });

  it("最多安装 24 套（同 id 覆盖不占新名额）", async () => {
    for (let i = 1; i <= schema.SKIN_PACK_MAX_INSTALLED; i += 1) {
      const result = await store.installSkinPackObject(validPack({ id: `pack-${i}`, name: `皮肤 ${i}` }));
      expect(result.ok, String(i)).toBe(true);
    }
    const overflow = await store.installSkinPackObject(validPack({ id: "pack-overflow", name: "超出" }));
    expect(overflow.ok).toBe(false);
    if (!overflow.ok) expect(overflow.errors.join("")).toContain("最多安装");
    const overwrite = await store.installSkinPackObject(validPack({ id: "pack-1", name: "皮肤 1 改" }));
    expect(overwrite.ok).toBe(true);
  });

  it("本地存储写入失败时返回错误、列表不出现幽灵包", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    const result = await store.installSkinPackFromJson(JSON.stringify(validPack()));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join("")).toContain("写入本机存储失败");
    expect(store.listInstalledSkinPacks()).toEqual([]);
  });
});

describe("卸载与安全回退", () => {
  it("卸载当前激活自定义包：回退 base 内置皮肤并持久化 settings.theme", async () => {
    settings.saveSettings({ theme: "amber-dusk" as never });
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    await vi.waitFor(() => expect(document.documentElement.dataset.customSkin).toBe("amber-dusk"), { timeout: 1500, interval: 20 });
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.skin).toBe("night");
    const result = await store.uninstallSkinPack("amber-dusk");
    expect(result).toEqual({ ok: true, fallback: "night" });
    expect(store.listInstalledSkinPacks()).toEqual([]);
    expect(settings.loadSettings().theme).toBe("night");
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.dataset.skin).toBe("night");
    expect(document.documentElement.hasAttribute("data-custom-skin")).toBe(false);
    expect(document.getElementById("lakex-skin-custom")).toBeNull();
    expect(document.getElementById("lake-skin-stylesheet")?.getAttribute("href")).toBe("/skins/desktop/night.css");
  });

  it("卸载当前激活自定义包（经典 base）回退到该 base", async () => {
    settings.saveSettings({ theme: "amber-dusk" as never });
    await store.installSkinPackFromJson(JSON.stringify(validPack({ base: "warm" })));
    await vi.waitFor(() => expect(document.documentElement.dataset.customSkin).toBe("amber-dusk"), { timeout: 1500, interval: 20 });
    const result = await store.uninstallSkinPack("amber-dusk");
    expect(result).toEqual({ ok: true, fallback: "warm" });
    expect(settings.loadSettings().theme).toBe("warm");
    expect(document.documentElement.dataset.theme).toBe("warm");
    expect(document.documentElement.hasAttribute("data-skin")).toBe(false);
    expect(document.getElementById("lakex-skin-custom")).toBeNull();
  });

  it("卸载非当前包不影响 settings.theme；缺失包返回错误", async () => {
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    await store.installSkinPackFromJson(JSON.stringify(validPack({ id: "second-skin", name: "第二套" })));
    settings.saveSettings({ theme: "second-skin" as never });
    const result = await store.uninstallSkinPack("amber-dusk");
    expect(result).toEqual({ ok: true });
    expect(settings.loadSettings().theme).toBe("second-skin");
    expect(store.listInstalledSkinPacks().map((p) => p.id)).toEqual(["second-skin"]);
    expect((await store.uninstallSkinPack("amber-dusk")).ok).toBe(false);
  });

  it("订阅的通知在安装/卸载时触发，取消后不再收到", async () => {
    const listener = vi.fn();
    const off = store.subscribeSkinPacks(listener);
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    expect(listener).toHaveBeenCalledTimes(1);
    await store.uninstallSkinPack("amber-dusk");
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it("损坏的本地存储被忽略，不抛错且可重新安装", async () => {
    localStorage.setItem(KEY, "{broken");
    expect(store.listInstalledSkinPacks()).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify({ version: 99, packs: {} }));
    expect(store.listInstalledSkinPacks()).toEqual([]);
    localStorage.setItem(KEY, JSON.stringify({ version: 1, packs: { "amber-dusk": { base: "night", name: "x", css: "x", installedAt: 1 } } }));
    expect(store.listInstalledSkinPacks()).toEqual([]);
    expect((await store.installSkinPackFromJson(JSON.stringify(validPack()))).ok).toBe(true);
  });
});