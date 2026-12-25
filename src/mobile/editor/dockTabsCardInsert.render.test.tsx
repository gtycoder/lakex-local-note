// @vitest-environment jsdom
/** 移动端「＋ → 页签卡」插入入口（261226）：与桌面同一张 customBlock 卡（lake-tabs）走 dock 唯一输入面。 */
import { readFileSync } from "node:fs";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { EditorDock } from "./EditorDock";
import type { LakeEditorInstance } from "../../features/editor/lakeRuntime";

const mocks = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock("../ui/toastBus", () => ({ showToast: mocks.showToast }));
vi.mock("@dlient/lakex-doc-react", async () => {
  const { createElement } = await import("react");
  return {
    Doc: { FrameworkUiLib: {
      Input: (props: Record<string, unknown>) => createElement("input", { value: props.value as string, onChange: props.onChange as never }),
      Button: (props: Record<string, unknown>) => createElement("button", { onClick: props.onClick as never, disabled: props.disabled as boolean | undefined }, props.children as never),
    } },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
let calls: { name: string; args: unknown[] }[];

function mount(): void {
  calls = [];
  const fake = {
    execCommand: (name: string, ...args: unknown[]) => { calls.push({ name, args }); return name === "insertCard" ? "card-1" : true; },
    queryCommandEnabled: () => true, queryCommandState: () => 0, queryCommandValue: () => null,
  } as unknown as LakeEditorInstance;
  act(() => { root.render(<EditorDock editor={fake} editing undoBackend="kernel" />); });
}

beforeEach(() => { mocks.showToast.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });

describe("移动端 dock：页签卡插入入口", () => {
  it("编辑态「＋」面板出现「页签卡」项，与数据表并列", () => {
    mount();
    act(() => { document.querySelector<HTMLButtonElement>('button.med-toggle[aria-label="插入"]')!.click(); });
    expect(document.querySelector<HTMLButtonElement>('button.med-ins-item[aria-label="页签卡"]')).toBeTruthy();
    expect(document.querySelector<HTMLButtonElement>('button.med-ins-item[aria-label="数据表"]')).toBeTruthy();
  });

  it("点击 = insertCard(customBlock, lake-tabs, 默认两页, focus true) 恰好一次并收面板", () => {
    mount();
    act(() => { document.querySelector<HTMLButtonElement>('button.med-toggle[aria-label="插入"]')!.click(); });
    act(() => { document.querySelector<HTMLButtonElement>('button.med-ins-item[aria-label="页签卡"]')!.click(); });
    const inserts = calls.filter((c) => c.name === "insertCard");
    expect(inserts).toHaveLength(1);
    const [cardType, value, focusInside] = inserts[0].args as [string, Record<string, unknown>, boolean];
    expect(cardType).toBe("customBlock");
    expect(value.$name).toBe("lake-tabs");
    expect((value.tabs as unknown[]).length).toBe(2);
    expect(value.active).toBe(0);
    expect(focusInside).toBe(true);
    expect(document.body.querySelector<HTMLElement>(".mobile-editor-dock")?.getAttribute("data-panel")).toBe("none");
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it("插入前过共享卡片保护区；卡值来自 core 纯模块（不静态引卡 UI）", () => {
    const src = readFileSync("src/mobile/editor/DockPanels.tsx", "utf8");
    expect(src).toContain('from "../../core/tabsCard"');
    expect(src).not.toContain('from "../../features/editor/tabsCard"');
    expect(src).toContain('{ label: "页签卡", Icon: PanelsTopLeft, run: () => insertTabsCard() }');
    const guardIdx = src.indexOf("if (selectionTouchesCard()) { notifyInsertBlocked(); return; }");
    const cmdIdx = src.indexOf('execEditorCommandResult(editor, "insertCard", "customBlock", { $name: TABS_CARD_NAME');
    expect(guardIdx).toBeGreaterThan(-1);
    expect(cmdIdx).toBeGreaterThan(guardIdx);
  });
});
