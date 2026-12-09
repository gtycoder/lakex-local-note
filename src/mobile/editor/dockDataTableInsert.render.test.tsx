// @vitest-environment jsdom
/**
 * 移动端「＋ → 数据表」插入入口（261209 P1；基线 f446646e 之前只能打开桌面建好的卡）。
 *
 * 钉四件事（render + 真实点击序列）：
 *  ① 编辑态「＋」面板里有「数据表」项；阅读态（editing=false）dock 整条不渲染 ⇒ 入口不出现；
 *  ② 点击 = 内核 `insertCard("customBlock", { $name: "lake-data-table", $htmlStr, ...initValue }, true)` **恰好一次**，
 *     卡值来自轻模块 initValues（不引卡 UI），随后收面板；
 *  ③ 失败（内核返回 false / 抛错）⇒ 可读提示（error toast）、面板保持打开可重试，不假装成功；
 *  ④ 插入动作过共享卡片保护区（与其它插入项同一判据；静态断言在 dockInsertGuard.test.ts）。
 */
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
    Doc: {
      FrameworkUiLib: {
        Input: (props: Record<string, unknown>) =>
          createElement("input", { value: props.value as string, onChange: props.onChange as never }),
        Button: (props: Record<string, unknown>) =>
          createElement("button", { onClick: props.onClick as never, disabled: props.disabled as boolean | undefined }, props.children as never),
      },
    },
  };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
let calls: { name: string; args: unknown[] }[];

type FakeEditor = LakeEditorInstance & Record<string, unknown>;

/** 挂 dock + 假内核实例；insertResult 控制 insertCard 的返回（默认成功返回卡 id）。 */
function mount(opts: { editing?: boolean; insertResult?: () => unknown } = {}): void {
  calls = [];
  const fake = {
    execCommand: (name: string, ...args: unknown[]) => {
      calls.push({ name, args });
      if (name === "insertCard") return opts.insertResult ? opts.insertResult() : "card-1";
      return true;
    },
    queryCommandEnabled: () => true,
    queryCommandState: () => 0,
    queryCommandValue: () => null,
  } as unknown as FakeEditor;
  act(() => { root.render(<EditorDock editor={fake} editing={opts.editing ?? true} undoBackend="kernel" />); });
}

const dock = (): HTMLElement | null => document.body.querySelector<HTMLElement>(".mobile-editor-dock");
const must = <T extends HTMLElement>(sel: string): T => {
  const el = document.body.querySelector<T>(sel);
  if (!el) throw new Error("找不到元素: " + sel);
  return el;
};
const insertCalls = () => calls.filter((c) => c.name === "insertCard");

/** 打开「＋」面板。 */
function openInsertPanel(): void {
  act(() => { must<HTMLButtonElement>('button.med-toggle[aria-label="插入"]').click(); });
}

beforeEach(() => {
  mocks.showToast.mockClear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

describe("移动端 dock：数据表插入入口", () => {
  it("编辑态「＋」面板出现「数据表」项", () => {
    mount();
    openInsertPanel();
    expect(must<HTMLButtonElement>('button.med-ins-item[aria-label="数据表"]')).toBeTruthy();
    // 与「表格」是两个不同入口（内核 table 命令 ≠ 数据表卡）
    expect(must<HTMLButtonElement>('button.med-ins-item[aria-label="表格"]')).toBeTruthy();
    expect(dock()?.getAttribute("data-panel")).toBe("insert");
  });

  it("点击 = 内核插入 customBlock 卡恰好一次，卡值是轻模块 initValue，随后收面板", () => {
    mount();
    openInsertPanel();
    act(() => { must<HTMLButtonElement>('button.med-ins-item[aria-label="数据表"]').click(); });
    const inserts = insertCalls();
    expect(inserts).toHaveLength(1);
    const [cardName, value, focusInside] = inserts[0].args as [string, Record<string, unknown>, boolean];
    expect(cardName).toBe("customBlock");
    expect(focusInside).toBe(true); // 第四参 true = 选区落到新卡内（插入即可编辑）
    expect(value.$name).toBe("lake-data-table");
    expect(value.$htmlStr).toBe("");
    expect(Array.isArray(value.fields)).toBe(true);
    expect(Array.isArray(value.records)).toBe(true);
    expect(Array.isArray(value.views)).toBe(true);
    // 成功后 hide 档收面板（不拉起输入法）
    expect(dock()?.getAttribute("data-panel")).toBe("none");
    expect(mocks.showToast).not.toHaveBeenCalled();
  });

  it("内核返回 false（不可插 / 多段选区）⇒ error 提示且面板保持打开，不假装成功", () => {
    mount({ insertResult: () => false });
    openInsertPanel();
    act(() => { must<HTMLButtonElement>('button.med-ins-item[aria-label="数据表"]').click(); });
    expect(insertCalls()).toHaveLength(1);
    expect(mocks.showToast).toHaveBeenCalledTimes(1);
    expect(mocks.showToast.mock.calls[0][0]).toContain("数据表插入失败");
    expect(mocks.showToast.mock.calls[0][1]).toMatchObject({ type: "error" });
    expect(dock()?.getAttribute("data-panel")).toBe("insert");
  });

  it("内核抛错 ⇒ 可读的失败提示（不静默），面板保持打开", () => {
    mount({ insertResult: () => { throw new Error("kernel boom"); } });
    openInsertPanel();
    act(() => { must<HTMLButtonElement>('button.med-ins-item[aria-label="数据表"]').click(); });
    expect(mocks.showToast).toHaveBeenCalledTimes(1);
    expect(String(mocks.showToast.mock.calls[0][0])).toContain("insertCard");
    expect(mocks.showToast.mock.calls[0][1]).toMatchObject({ type: "error" });
    expect(dock()?.getAttribute("data-panel")).toBe("insert");
  });

  it("阅读态 / 未编辑：dock 不渲染 ⇒ 入口不出现", () => {
    mount({ editing: false });
    expect(dock()).toBeNull();
    expect(document.body.querySelector('button.med-ins-item[aria-label="数据表"]')).toBeNull();
  });

  it("插入动作过共享卡片保护区（顺序：守卫 → 内核命令），不绕过 insertGuard", () => {
    const src = readFileSync("src/mobile/editor/DockPanels.tsx", "utf8");
    const guardIdx = src.indexOf("if (selectionTouchesCard()) { notifyInsertBlocked(); return; }");
    const cmdIdx = src.indexOf('execEditorCommandResult(editor, "insertCard"');
    expect(guardIdx).toBeGreaterThan(-1);
    expect(cmdIdx).toBeGreaterThan(guardIdx);
    // 卡值来自轻模块，不从卡 UI 模块取
    expect(src).toContain('from "../../features/editor/dataTableCard/initValues"');
    expect(src).not.toContain('from "../../features/editor/dataTableCard";');
  });
});
