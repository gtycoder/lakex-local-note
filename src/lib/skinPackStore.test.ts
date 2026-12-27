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
function installedById(id: string) {
  return store.listInstalledSkinPacks().find((pack) => pack.id === id);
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

describe("皮肤包合集：全部导出 / 批量导入", () => {
  it("全部导出为合集 JSON；清空本机后可整批恢复", async () => {
    expect(await store.exportAllSkinPacksJson()).toBeNull();
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    await store.installSkinPackFromJson(JSON.stringify(validPack({ id: "paper-mint", name: "纸白薄荷", base: "paper" })));
    const exported = await store.exportAllSkinPacksJson();
    expect(exported).toBeTruthy();
    const parsed = schema.parseSkinPackBundleJson(exported || "");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.packs.map((pack) => pack.id).sort()).toEqual(["amber-dusk", "paper-mint"]);
    // 模拟换机：本机皮肤包存储为空，仅剩导出的文本。
    localStorage.removeItem(KEY);
    const restored = await store.installSkinPackBundleFromJson(exported || "");
    expect(restored).toMatchObject({ ok: true, added: 2, updated: 0, total: 2 });
    expect(installedById("amber-dusk")?.name).toBe("琥珀暮色");
    expect(installedById("amber-dusk")?.css).toContain("html[data-custom-skin=\"amber-dusk\"][data-theme]");
    expect(installedById("paper-mint")?.base).toBe("paper");
    expect(installedById("paper-mint")?.css).toContain("html[data-custom-skin=\"paper-mint\"][data-theme]");
  });

  it("批量导入：同 id 覆盖、合集内重复 id 后者胜出，只通知一次", async () => {
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    const listener = vi.fn();
    store.subscribeSkinPacks(listener);
    const bundle = schema.serializeSkinPackBundle([
      validPack({ name: "琥珀暮色 新版" }) as never,
      validPack({ id: "paper-mint", name: "纸白旧名", base: "paper" }) as never,
      validPack({ id: "paper-mint", name: "纸白新名", base: "paper" }) as never,
      validPack({ id: "night-ink", name: "夜墨", base: "night" }) as never,
    ]);
    const result = await store.installSkinPackBundleFromJson(bundle);
    expect(result).toMatchObject({ ok: true, added: 2, updated: 1, total: 3 });
    if (result.ok) expect(result.packs.map((pack) => pack.id)).toEqual(["amber-dusk", "paper-mint", "night-ink"]);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(installedById("amber-dusk")?.name).toBe("琥珀暮色 新版");
    expect(installedById("paper-mint")?.name).toBe("纸白新名");
    expect(installedById("night-ink")?.base).toBe("night");
    expect(store.listInstalledSkinPacks()).toHaveLength(3);
  });

  it("任意一包校验失败：整体拒绝、已有包不被覆盖、订阅不通知", async () => {
    await store.installSkinPackFromJson(JSON.stringify(validPack()));
    const before = localStorage.getItem(KEY);
    const listener = vi.fn();
    store.subscribeSkinPacks(listener);
    const bundle = schema.serializeSkinPackBundle([
      validPack({ name: "不应写入" }) as never,
      validPack({ id: "paper-mint", name: "纸白薄荷", base: "paper" }) as never,
      validPack({ id: "light", name: "冲突" }) as never,
    ]);
    const result = await store.installSkinPackBundleFromJson(bundle);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join("\n")).toContain("第 3 套");
      expect(result.errors.join("\n")).toContain("id 必须是");
    }
    expect(localStorage.getItem(KEY)).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(store.listInstalledSkinPacks().map((pack) => pack.name)).toEqual(["琥珀暮色"]);
  });

  it("总数超过 24：整批原子拒绝（已有包的覆盖也不生效）；恰好卡满允许", async () => {
    for (let i = 1; i < schema.SKIN_PACK_MAX_INSTALLED; i += 1) {
      const result = await store.installSkinPackObject(validPack({ id: `pack-${i}`, name: `皮肤 ${i}` }));
      expect(result.ok).toBe(true);
    }
    const before = localStorage.getItem(KEY);
    const overflow = schema.serializeSkinPackBundle([
      validPack({ id: "pack-1", name: "不应覆盖" }) as never,
      validPack({ id: "new-a", name: "新增 A" }) as never,
      validPack({ id: "new-b", name: "新增 B" }) as never,
    ]);
    const rejected = await store.installSkinPackBundleFromJson(overflow);
    expect(rejected.ok).toBe(false);
    if (!rejected.ok) expect(rejected.errors.join("")).toContain("最多安装");
    expect(localStorage.getItem(KEY)).toBe(before);
    expect(store.listInstalledSkinPacks()).toHaveLength(schema.SKIN_PACK_MAX_INSTALLED - 1);
    expect(installedById("pack-1")?.name).toBe("皮肤 1");
    expect(installedById("new-a")).toBeUndefined();

    const exact = schema.serializeSkinPackBundle([
      validPack({ id: "pack-1", name: "覆盖生效" }) as never,
      validPack({ id: "new-a", name: "新增可装" }) as never,
    ]);
    const accepted = await store.installSkinPackBundleFromJson(exact);
    expect(accepted).toMatchObject({ ok: true, added: 1, updated: 1, total: schema.SKIN_PACK_MAX_INSTALLED });
    expect(installedById("pack-1")?.name).toBe("覆盖生效");
    expect(installedById("new-a")?.name).toBe("新增可装");
  });

  it("批量写入 localStorage 失败时返回错误且列表没有幽灵包", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota"); });
    const bundle = schema.serializeSkinPackBundle([validPack() as never, validPack({ id: "paper-mint", name: "纸白" }) as never]);
    const result = await store.installSkinPackBundleFromJson(bundle);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join("")).toContain("写入本机存储失败");
    expect(store.listInstalledSkinPacks()).toEqual([]);
  });
});
