// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const exportFns = vi.hoisted(() => ({ saveAsPng: vi.fn(), saveAsSvg: vi.fn() }));
vi.mock("lakex-drawnix", () => exportFns);

const LakexExportMenu = (await import(
  "../../../vendor/lakex-doc-react/src/cards/DrawingBoard/LakexExportMenu"
)).default;

let root: Root;

afterEach(() => {
  act(() => root?.unmount());
  document.body.replaceChildren();
});

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top, toJSON: () => ({}) } as DOMRect;
}

function setup() {
  document.body.innerHTML = `
    <div class="lakex-drawnix-core">
      <div class="draw-toolbar"><div class="stack stack_horizontal"></div></div>
    </div>`;
  const core = document.querySelector(".lakex-drawnix-core") as HTMLElement;
  const host = document.querySelector(".draw-toolbar .stack_horizontal") as HTMLElement;
  core.getBoundingClientRect = () => rect(10, 20, 400, 300);
  const board = { children: [] } as any;
  const mount = document.createElement("div");
  document.body.appendChild(mount);
  root = createRoot(mount);
  act(() => root.render(createElement(LakexExportMenu, { board, locale: "zh-CN", toolbarHost: host })));
  return { core, host, board };
}

describe("261223 画板导出菜单不再被 draw-toolbar 的 overflow 裁掉", () => {
  it("菜单 open 后 portal 到 .lakex-drawnix-core（不在 draw-toolbar 内），按 trigger rect 定位", () => {
    const { core, host } = setup();
    const trigger = host.querySelector<HTMLButtonElement>(".lakex-drawnix-export__trigger")!;
    expect(trigger).not.toBeNull();
    trigger.getBoundingClientRect = () => rect(100, 50, 36, 36);
    expect(document.querySelector(".lakex-drawnix-export__menu")).toBeNull();
    act(() => trigger.click());
    const menu = document.querySelector(".lakex-drawnix-export__menu") as HTMLElement;
    expect(menu).not.toBeNull();
    expect(menu.parentElement).toBe(core);
    expect(!!menu.closest(".draw-toolbar")).toBe(false);
    // trigger.right(136)-core.left(10)+8 = 134; trigger.top(50)-core.top(20) = 30
    expect(menu.style.left).toBe("134px");
    expect(menu.style.top).toBe("30px");
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(2);
  });

  it("点 SVG / PNG 菜单项走原 saveAsSvg / saveAsPng 并关闭；Esc / 外点也关闭", () => {
    const { host, board } = setup();
    const trigger = host.querySelector<HTMLButtonElement>(".lakex-drawnix-export__trigger")!;
    trigger.getBoundingClientRect = () => rect(100, 50, 36, 36);
    act(() => trigger.click());
    act(() => document.querySelector<HTMLButtonElement>('.lakex-drawnix-export__menu [role="menuitem"]')!.click());
    expect(exportFns.saveAsSvg).toHaveBeenCalledWith(board);
    expect(document.querySelector(".lakex-drawnix-export__menu")).toBeNull();

    act(() => trigger.click());
    act(() => document.querySelectorAll<HTMLButtonElement>('.lakex-drawnix-export__menu [role="menuitem"]')[1].click());
    expect(exportFns.saveAsPng).toHaveBeenCalledWith(board);

    act(() => trigger.click());
    act(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.querySelector(".lakex-drawnix-export__menu")).toBeNull();

    act(() => trigger.click());
    act(() => document.body.dispatchEvent(new Event("pointerdown", { bubbles: true })));
    expect(document.querySelector(".lakex-drawnix-export__menu")).toBeNull();
  });
});
