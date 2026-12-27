// @vitest-environment jsdom
/** 移动端皮肤管理 Sheet：全部导出、剪贴板粘贴、批量导入与设计器对比度提示。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  showToast: vi.fn(),
  readClipboardText: vi.fn(async (): Promise<string> => ""),
}));
vi.mock("../ui/toastBus", () => ({ showToast: mocks.showToast }));
vi.mock("../native/clipboardText", () => ({ readClipboardText: mocks.readClipboardText }));

import MobileSkinPackSheet from "./MobileSkinPackSheet";
import { installSkinPackFromJson, listInstalledSkinPacks } from "../../lib/skinPackStore";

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

function stubClipboard() {
  const clipboard = { writeText: vi.fn(async (_text: string) => {}) };
  Object.defineProperty(navigator, "clipboard", { value: clipboard, configurable: true });
  return clipboard;
}
function buttonByText(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll<HTMLButtonElement>("button")].find((button) => (button.textContent ?? "").trim() === text);
  if (!found) throw new Error("找不到按钮：" + text);
  return found;
}
function renderSheet(currentTheme = "light") {
  const onSelect = vi.fn();
  const onClose = vi.fn();
  act(() => {
    root.render(<MobileSkinPackSheet open currentTheme={currentTheme} currentOled={false} onSelect={onSelect} onClose={onClose} />);
  });
  return { onSelect, onClose };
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

beforeEach(() => {
  localStorage.clear();
  mocks.showToast.mockReset();
  mocks.readClipboardText.mockReset();
  mocks.readClipboardText.mockResolvedValue("");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  if (originalClipboard) Object.defineProperty(navigator, "clipboard", originalClipboard);
  else Reflect.deleteProperty(navigator, "clipboard");
  vi.unstubAllGlobals();
});

describe("MobileSkinPackSheet 批量备份与对比度提示", () => {
  it("空态不显示「导出全部」，内置皮肤与自定义分区仍可用", () => {
    renderSheet();
    expect(host.textContent).toContain("内置皮肤（不可卸载）");
    expect(host.textContent).toContain("还没有自定义皮肤包");
    expect([...host.querySelectorAll("button")].some((button) => (button.textContent ?? "").trim() === "导出全部")).toBe(false);
  });

  it("全部导出：复制含全部已安装包的 bundle JSON 并提示", async () => {
    await installSkinPackFromJson(JSON.stringify(PACK));
    await installSkinPackFromJson(JSON.stringify({ ...PACK, id: "paper-mint", name: "纸白薄荷", base: "paper" }));
    const clipboard = stubClipboard();
    renderSheet();
    act(() => { buttonByText("导出全部").click(); });
    await flush();
    expect(clipboard.writeText).toHaveBeenCalledTimes(1);
    const bundle = JSON.parse(clipboard.writeText.mock.calls[0][0]);
    expect(bundle.format).toBe("lakex-skin-bundle");
    expect(bundle.version).toBe(1);
    expect(bundle.packs.map((pack: { id: string }) => pack.id).sort()).toEqual(["amber-dusk", "paper-mint"]);
    expect(mocks.showToast).toHaveBeenCalledWith(expect.stringContaining("已复制全部 2 套皮肤包"));
  });

  it("导入页：粘贴 bundle 并批量导入；显示对比度提示且不切换当前皮肤", async () => {
    const bundleText = JSON.stringify({
      format: "lakex-skin-bundle", version: 1,
      packs: [PACK, { ...PACK, id: "paper-mint", name: "纸白薄荷", base: "paper" }],
    });
    mocks.readClipboardText.mockResolvedValue(bundleText);
    const { onSelect } = renderSheet("light");
    act(() => { buttonByText("导入").click(); });
    act(() => { buttonByText("粘贴").click(); });
    await flush();
    expect(mocks.readClipboardText).toHaveBeenCalledTimes(1);
    const area = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="皮肤包 JSON 内容"]')!;
    expect(area.value).toBe(bundleText);
    expect(host.textContent).toContain("WCAG AA 对比度");
    expect(host.textContent).toContain("对比度提示");
    act(() => { buttonByText("批量导入").click(); });
    await flush();
    expect(listInstalledSkinPacks().map((pack) => pack.id).sort()).toEqual(["amber-dusk", "paper-mint"]);
    expect(onSelect).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith(expect.stringContaining("已批量导入 2 套皮肤包"));
    expect(host.textContent).toContain("纸白薄荷");
  });

  it("批量导入覆盖当前激活包时通知父级重新应用主题", async () => {
    await installSkinPackFromJson(JSON.stringify(PACK));
    mocks.readClipboardText.mockResolvedValue(JSON.stringify({
      format: "lakex-skin-bundle", version: 1, packs: [{ ...PACK, name: "琥珀暮色 新版" }],
    }));
    const { onSelect } = renderSheet("amber-dusk");
    act(() => { buttonByText("导入").click(); });
    act(() => { buttonByText("粘贴").click(); });
    await flush();
    act(() => { buttonByText("批量导入").click(); });
    await flush();
    expect(onSelect).toHaveBeenCalledWith("amber-dusk", false);
    expect(listInstalledSkinPacks()[0].name).toBe("琥珀暮色 新版");
  });

  it("批量导入非法合集：显示带序号的校验错误且不落盘", async () => {
    await installSkinPackFromJson(JSON.stringify(PACK));
    const before = localStorage.getItem(KEY);
    renderSheet("light");
    act(() => { buttonByText("导入").click(); });
    const area = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="皮肤包 JSON 内容"]')!;
    setTextarea(area, JSON.stringify({
      format: "lakex-skin-bundle", version: 1, packs: [PACK, { ...PACK, id: "light", name: "冲突" }],
    }));
    act(() => { buttonByText("批量导入").click(); });
    await flush();
    expect(host.querySelector('[role="alert"]')?.textContent).toContain("第 2 套");
    expect(localStorage.getItem(KEY)).toBe(before);
    expect(listInstalledSkinPacks().map((pack) => pack.id)).toEqual(["amber-dusk"]);
  });

  it("设计器显示对比度提示但不阻止保存", async () => {
    const { onSelect } = renderSheet("light");
    act(() => { buttonByText("设计").click(); });
    expect(host.textContent).toContain("WCAG AA 对比度");
    const textInput = host.querySelector<HTMLInputElement>('input[aria-label="文字色"]')!;
    setInput(textInput, "#f4f5f7");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("对比度提示");
    expect(host.querySelector('[role="status"]')?.textContent).toContain("文字/画布");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    act(() => { buttonByText("保存并应用").click(); });
    await flush();
    expect(onSelect).toHaveBeenCalledWith("my-skin", false);
    expect(listInstalledSkinPacks().map((pack) => pack.id)).toEqual(["my-skin"]);
  });
});
