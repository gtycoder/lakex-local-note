import { describe, expect, it, vi } from "vitest";
import { IPermissionService } from "@univerjs/core";
import { WorksheetSetColumnStylePermission, WorksheetSetRowStylePermission } from "@univerjs/sheets";
import {
  installUsheetReadOnlyCommandGuard,
  isUsheetReadOnlyBlockedCommand,
  setUsheetDimensionPermissions,
  subscribeUsheetReadOnlyAfterRender,
} from "./usheetReadOnlyGuard";

describe("usheetReadOnlyGuard", () => {
  it("拦截行列结构/尺寸/移动/排序命令，放行只读筛选与选区/缩放", () => {
    for (const id of [
      "sheet.command.move-rows",
      "sheet.command.move-cols",
      "sheet.command.move-range",
      "sheet.command.move-range-confirm",
      "sheet.command.delta-row-height",
      "sheet.command.delta-column-width",
      "sheet.command.set-row-height",
      "sheet.command.set-worksheet-col-width",
      "sheet.command.set-row-is-auto-height",
      "sheet.command.set-col-auto-width",
      "sheet.command.insert-row-before",
      "sheet.command.append-row",
      "sheet.command.remove-col",
      "sheet.command.set-selected-rows-visible",
      "sheet.command.set-row-data",
      "sheet.command.set-col-data",
      "sheet.command.set-frozen",
      "sheet.command.cancel-frozen",
      "sheet.command.sort-range",
      "sheet.command.sort-range-desc-ext-ctx",
    ]) {
      expect(isUsheetReadOnlyBlockedCommand(id), id).toBe(true);
    }
    for (const id of [
      "",
      "sheet.command.set-filter-range",
      "sheet.operation.open-filter-panel",
      "sheet.command.set-selection",
      "sheet.command.zoom",
      "sheet.command.set-worksheet-active",
      "sheet.command.find-next",
    ]) {
      expect(isUsheetReadOnlyBlockedCommand(id), id).toBe(false);
    }
  });

  it("只读命令守卫只在阅读态取消目标命令，并可 dispose", () => {
    let readOnly = true;
    let handler: ((event: { id?: string; cancel?: boolean }) => void) | null = null;
    const dispose = vi.fn();
    const api = {
      Event: { BeforeCommandExecute: "before" },
      addEvent: (_name: string, cb: (event: { id?: string; cancel?: boolean }) => void) => { handler = cb; return { dispose }; },
    };
    const guard = installUsheetReadOnlyCommandGuard(api, () => readOnly);
    expect(handler).toBeTypeOf("function");

    const move = { id: "sheet.command.move-rows", cancel: false };
    handler!(move);
    expect(move.cancel).toBe(true);

    const selection = { id: "sheet.command.set-selection", cancel: false };
    handler!(selection);
    expect(selection.cancel).toBe(false);

    readOnly = false;
    const insert = { id: "sheet.command.insert-row", cancel: false };
    handler!(insert);
    expect(insert.cancel).toBe(false);

    guard.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it("缺少事件名或 addEvent 时守卫静默降级", () => {
    expect(() => installUsheetReadOnlyCommandGuard({}, () => true).dispose()).not.toThrow();
    expect(() => installUsheetReadOnlyCommandGuard({ Event: {}, addEvent: () => ({}) }, () => true).dispose()).not.toThrow();
  });

  it("row/column style 权限点直接按只读态更新（不经过工作表保护，也不改 WorkbookEdit）", () => {
    const points = new Map<string, boolean>();
    const permissionService = {
      getPermissionPoint: (id: string) => (points.has(id) ? { id, value: points.get(id) } : undefined),
      addPermissionPoint: (point: { id: string }) => { points.set(point.id, true); return true; },
      updatePermissionPoint: (id: string, value: boolean) => { points.set(id, value); },
    };
    const injector = { get: (token: unknown) => (token === IPermissionService ? permissionService : null) };
    const workbook = {
      setEditable: vi.fn(),
      getId: () => "book",
      getSheets: () => [{ getSheetId: () => "s1" }, { getSheetId: () => "s2" }],
    };
    const univerAPI = { getActiveWorkbook: () => workbook };

    setUsheetDimensionPermissions({ __getInjector: () => injector }, univerAPI, true);
    for (const sheetId of ["s1", "s2"]) {
      expect(points.get(new WorksheetSetRowStylePermission("book", sheetId).id)).toBe(false);
      expect(points.get(new WorksheetSetColumnStylePermission("book", sheetId).id)).toBe(false);
    }

    setUsheetDimensionPermissions({ __getInjector: () => injector }, univerAPI, false);
    for (const sheetId of ["s1", "s2"]) {
      expect(points.get(new WorksheetSetRowStylePermission("book", sheetId).id)).toBe(true);
      expect(points.get(new WorksheetSetColumnStylePermission("book", sheetId).id)).toBe(true);
    }
    expect(workbook.setEditable).not.toHaveBeenCalled();
  });

  it("权限服务缺失时不抛出", () => {
    expect(() => setUsheetDimensionPermissions(
      { __getInjector: () => ({ get: () => null }) },
      { getActiveWorkbook: () => ({ getId: () => "book", getSheets: () => [{ getSheetId: () => "s1" }] }) },
      true,
    )).not.toThrow();
  });

  it("首帧渲染完成后再重放一次只读权限", () => {
    const apply = vi.fn();
    let handler: ((event: { stage?: number }) => void) | null = null;
    let stage = 1;
    const dispose = vi.fn();
    const api = {
      Event: { LifeCycleChanged: "life" },
      getCurrentLifecycleStage: () => stage,
      addEvent: (_name: string, cb: (event: { stage?: number }) => void) => { handler = cb; return { dispose }; },
    };
    const sub = subscribeUsheetReadOnlyAfterRender(api, apply);
    handler!({ stage: 1 });
    expect(apply).not.toHaveBeenCalled();
    handler!({ stage: 2 });
    expect(apply).toHaveBeenCalledTimes(1);
    handler!({ stage: 3 });
    expect(apply).toHaveBeenCalledTimes(2);
    sub.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);

    // 创建时已经 Rendered：初始 setEditable 已在权限初始化之后执行，无需再等事件。
    stage = 2;
    const noSub = subscribeUsheetReadOnlyAfterRender({ ...api, getCurrentLifecycleStage: () => stage }, apply);
    noSub.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  });
});
