// @vitest-environment jsdom
/** 桌面皮肤管理弹窗：内置列表不可卸载、JSON 校验错误、导入/设计成功后安装并选中、激活包卸载回退。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SkinPackDialog from "./SkinPackDialog";
import { installSkinPackFromJson, listInstalledSkinPacks } from "../../../../lib/skinPackStore";
import { loadSettings, saveSettings } from "../../../../lib/settings";
import type { ThemeMode } from "../../../../lib/settings";

const KEY = "lakex-local-notes-v1.skin-packs";
const PACK = {
  format: "lakex-skin", version: 1, id: "amber-dusk", name: "琥珀暮色", base: "night",
  preview: { bg: "#1b1714", panel: "#26201b", accent: "#d99a4e", text: "#f3e9dc" },
  tokens: { "--lake-accent": "#d99a4e", "--lake-ctl-rad": "10px" },
};

let host: HTMLDivElement;
let root: Root;
let originalClipboard: PropertyDescriptor | undefined;
const flush = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); }); };

beforeEach(() => {
  localStorage.clear();
  saveSettings({ theme: "light" });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.querySelectorAll("dialog").forEach((dialog) => dialog.remove());
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
});

function stubClipboard(handlers: { readText?: () => Promise<string>; writeText?: (text: string) => Promise<void> } = {}) {
  const clipboard = {
    readText: vi.fn(handlers.readText ?? (async () => "")),
    writeText: vi.fn(handlers.writeText ?? (async () => {})),
  };
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  return clipboard;
}

function dialog(): HTMLElement {
  const found = document.querySelector<HTMLElement>("dialog.skin-pack-dialog");
  if (!found) throw new Error("皮肤管理弹窗未渲染");
  return found;
}
function buttonByText(scope: ParentNode, text: string): HTMLButtonElement {
  const found = [...scope.querySelectorAll<HTMLButtonElement>("button")].find((btn) => (btn.textContent ?? "").trim() === text);
  if (!found) throw new Error("找不到按钮：" + text);
  return found;
}
function renderDialog(currentTheme: string) {
  const onSelectTheme = vi.fn<(theme: ThemeMode) => void>();
  const onClose = vi.fn();
  act(() => root.render(<SkinPackDialog currentTheme={currentTheme} onSelectTheme={onSelectTheme} onClose={onClose} />));
  return { onSelectTheme, onClose };
}
function setTextarea(area: HTMLTextAreaElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
}
function setInput(input: HTMLInputElement, value: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

describe("SkinPackDialog", () => {
  it("列出 7 套内置皮肤并标注不可卸载；没有自定义包时显示空态", () => {
    renderDialog("light");
    const dlg = dialog();
    const rows = [...dlg.querySelectorAll("li.skin-pack-row")];
    expect(rows).toHaveLength(7);
    for (const row of rows) {
      expect(row.textContent).toContain("内置");
      expect(row.textContent).not.toContain("卸载");
    }
    expect(dlg.textContent).toContain("还没有自定义皮肤包");
    expect(dlg.querySelector('button[aria-label="关闭"]')).toBeTruthy();
  });

  it("导入页：非法 JSON 显示校验错误；合法皮肤包安装并自动选中", async () => {
    const { onSelectTheme } = renderDialog("light");
    act(() => { buttonByText(dialog(), "导入").click(); });
    const area = dialog().querySelector<HTMLTextAreaElement>('textarea[aria-label="皮肤包 JSON 内容"]')!;
    setTextarea(area, "{not json");
    act(() => { buttonByText(dialog(), "导入并安装").click(); });
    await flush();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain("不是合法的 JSON");
    expect(onSelectTheme).not.toHaveBeenCalled();
    expect(listInstalledSkinPacks()).toEqual([]);

    setTextarea(area, JSON.stringify(PACK));
    act(() => { buttonByText(dialog(), "导入并安装").click(); });
    await flush();
    expect(onSelectTheme).toHaveBeenCalledWith("amber-dusk");
    expect(listInstalledSkinPacks().map((pack) => pack.id)).toEqual(["amber-dusk"]);
    expect(dialog().textContent).toContain("琥珀暮色");
  });

  it("设计页：默认表单可保存安装为 my-skin 并选中，出现在已安装列表", async () => {
    const { onSelectTheme } = renderDialog("light");
    act(() => { buttonByText(dialog(), "设计").click(); });
    expect(dialog().querySelector('input[aria-label="主色"]')).toBeTruthy();
    expect(dialog().querySelector('input[aria-label="画布色"]')).toBeTruthy();
    expect(dialog().querySelector('input[aria-label="表面色"]')).toBeTruthy();
    expect(dialog().querySelector('input[aria-label="文字色"]')).toBeTruthy();
    act(() => { buttonByText(dialog(), "保存并应用").click(); });
    await flush();
    expect(onSelectTheme).toHaveBeenCalledWith("my-skin");
    expect(listInstalledSkinPacks().map((pack) => pack.name)).toEqual(["我的皮肤"]);
    expect(dialog().textContent).toContain("我的皮肤");
  });

  it("激活包卸载：先确认再卸载，回退到 base 并通过 onSelectTheme 同步父级", async () => {
    await installSkinPackFromJson(JSON.stringify(PACK));
    saveSettings({ theme: "amber-dusk" as ThemeMode });
    const { onSelectTheme } = renderDialog("amber-dusk");
    act(() => { buttonByText(dialog(), "卸载").click(); });
    expect(buttonByText(dialog(), "确认卸载")).toBeTruthy();
    act(() => { buttonByText(dialog(), "确认卸载").click(); });
    await flush();
    expect(onSelectTheme).toHaveBeenCalledWith("night");
    expect(listInstalledSkinPacks()).toEqual([]);
    expect(loadSettings().theme).toBe("night");
    expect(dialog().textContent).toContain("已卸载");
  });

  it("全部导出：把已安装的多个皮肤包复制成可恢复的 bundle JSON", async () => {
    await installSkinPackFromJson(JSON.stringify(PACK));
    await installSkinPackFromJson(JSON.stringify({ ...PACK, id: "paper-mint", name: "纸白薄荷", base: "paper" }));
    const clipboard = stubClipboard();
    renderDialog("light");
    act(() => { buttonByText(dialog(), "导出全部").click(); });
    await flush();
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    const text = clipboard.writeText.mock.calls[0][0];
    const bundle = JSON.parse(text);
    expect(bundle.format).toBe("lakex-skin-bundle");
    expect(bundle.version).toBe(1);
    expect(bundle.packs.map((pack: { id: string }) => pack.id).sort()).toEqual(["amber-dusk", "paper-mint"]);
    expect(dialog().textContent).toContain("已复制全部 2 套皮肤包");
  });

  it("导入页：从剪贴板粘贴 bundle 并批量导入；显示对比度提示且不切换当前皮肤", async () => {
    const bundleText = JSON.stringify({
      format: "lakex-skin-bundle", version: 1,
      packs: [PACK, { ...PACK, id: "paper-mint", name: "纸白薄荷", base: "paper" }],
    });
    const clipboard = stubClipboard({ readText: async () => bundleText });
    const { onSelectTheme } = renderDialog("light");
    act(() => { buttonByText(dialog(), "导入").click(); });
    act(() => { buttonByText(dialog(), "粘贴").click(); });
    await flush();
    expect(clipboard.readText).toHaveBeenCalledTimes(1);
    const area = dialog().querySelector<HTMLTextAreaElement>('textarea[aria-label="皮肤包 JSON 内容"]')!;
    expect(area.value).toBe(bundleText);
    expect(dialog().textContent).toContain("WCAG AA 对比度");
    expect(dialog().textContent).toContain("对比度提示");
    act(() => { buttonByText(dialog(), "批量导入").click(); });
    await flush();
    expect(listInstalledSkinPacks().map((pack) => pack.id).sort()).toEqual(["amber-dusk", "paper-mint"]);
    expect(onSelectTheme).not.toHaveBeenCalled();
    expect(dialog().textContent).toContain("已批量导入 2 套皮肤包");
    expect(dialog().textContent).toContain("纸白薄荷");
  });

  it("批量导入非法合集：显示带序号的校验错误，已有包原样保留", async () => {
    await installSkinPackFromJson(JSON.stringify(PACK));
    const before = localStorage.getItem(KEY);
    renderDialog("light");
    act(() => { buttonByText(dialog(), "导入").click(); });
    const badBundle = JSON.stringify({
      format: "lakex-skin-bundle", version: 1,
      packs: [PACK, { ...PACK, id: "light", name: "冲突" }],
    });
    setTextarea(dialog().querySelector<HTMLTextAreaElement>('textarea[aria-label="皮肤包 JSON 内容"]')!, badBundle);
    act(() => { buttonByText(dialog(), "批量导入").click(); });
    await flush();
    expect(dialog().querySelector('[role="alert"]')?.textContent).toContain("第 2 套");
    expect(localStorage.getItem(KEY)).toBe(before);
    expect(listInstalledSkinPacks().map((pack) => pack.id)).toEqual(["amber-dusk"]);
  });

  it("设计器实时显示同一对比度提示，低对比度仍可保存", async () => {
    const { onSelectTheme } = renderDialog("light");
    act(() => { buttonByText(dialog(), "设计").click(); });
    expect(dialog().textContent).toContain("WCAG AA 对比度");
    const textInput = dialog().querySelector<HTMLInputElement>('input[aria-label="文字色"]')!;
    setInput(textInput, "#f4f5f7");
    expect(dialog().querySelector('[role="status"]')?.textContent).toContain("对比度提示");
    expect(dialog().querySelector('[role="status"]')?.textContent).toContain("文字/画布");
    expect(dialog().querySelector('[role="alert"]')).toBeNull();
    act(() => { buttonByText(dialog(), "保存并应用").click(); });
    await flush();
    expect(onSelectTheme).toHaveBeenCalledWith("my-skin");
    expect(listInstalledSkinPacks().map((pack) => pack.id)).toEqual(["my-skin"]);
  });
});
