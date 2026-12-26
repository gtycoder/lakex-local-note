// @vitest-environment jsdom
/** 移动端页签卡只读（261226 用户定）：dock「＋」不再提供页签卡插入项，页签卡在移动端也不能编辑。 */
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

function mount(): void {
  const fake = {
    execCommand: () => true,
    queryCommandEnabled: () => true, queryCommandState: () => 0, queryCommandValue: () => null,
  } as unknown as LakeEditorInstance;
  act(() => { root.render(<EditorDock editor={fake} editing undoBackend="kernel" />); });
}

beforeEach(() => { mocks.showToast.mockClear(); host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); document.body.innerHTML = ""; });

describe("移动端 dock：页签卡只读，不提供插入", () => {
  it("「＋」面板没有「页签卡」项，其他插入项仍在", () => {
    mount();
    act(() => { document.querySelector<HTMLButtonElement>('button.med-toggle[aria-label="插入"]')!.click(); });
    expect(document.querySelector<HTMLButtonElement>('button.med-ins-item[aria-label="页签卡"]')).toBeNull();
    expect(document.querySelector<HTMLButtonElement>('button.med-ins-item[aria-label="数据表"]')).toBeTruthy();
  });

  it("DockPanels 源码不再有页签卡插入入口/命令", () => {
    const src = readFileSync("src/mobile/editor/DockPanels.tsx", "utf8");
    expect(src).not.toContain("insertTabsCard");
    expect(src).not.toContain('label: "页签卡"');
    expect(src).not.toContain("TABS_CARD_NAME");
    expect(src).not.toContain("tabsCardLimitReached");
  });
});
