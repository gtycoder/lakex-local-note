/**
 * 表格只读态的写保护（桌面 `UniverSheetEditor` / 移动 `MobileUsheetViewer` 共用）。
 *
 * 目标：阅读态下不许改动行/列结构（移动、增删、隐藏、排序）和行高/列宽（含表头拖拽、菜单尺寸、自动行高）。
 * 两层保护：
 * 1. 权限层：行/列 resize 的拖拽手柄只认 WorksheetSetRowStyle/WorksheetSetColumnStyle 权限点；
 *    这两点不走"编辑锁"，必须单独置 false（直接更新 IPermissionService，不建工作表保护规则、不改正文）。
 * 2. 命令层：BeforeCommandExecute 取消结构/尺寸命令，作为权限初始化晚到或内核改动后的兜底。
 * 只读筛选（useSheetReadFilter）走 set-filter-range 等命令，不在拦截名单内，必须保持可用。
 */
import { IPermissionService, LifecycleStages } from "@univerjs/core";
import { WorksheetSetColumnStylePermission, WorksheetSetRowStylePermission } from "@univerjs/sheets";
import { USHEET_READ_ONLY_BLOCKED_COMMANDS } from "./usheetKernelContract";

/** 命令名单单一来源 = usheetKernelContract.ts（升级时由 univerContract.test 逐个核对）；这里只建查表 Set。 */
const READ_ONLY_BLOCKED_COMMANDS: ReadonlySet<string> = new Set(USHEET_READ_ONLY_BLOCKED_COMMANDS);

const SORT_RANGE_PREFIX = "sheet.command.sort-range";

/** 命令是否会在只读态改动行列结构/尺寸/顺序。 */
export function isUsheetReadOnlyBlockedCommand(commandId: string): boolean {
  if (!commandId) return false;
  return READ_ONLY_BLOCKED_COMMANDS.has(commandId)
    || commandId === SORT_RANGE_PREFIX
    || commandId.startsWith(SORT_RANGE_PREFIX + "-");
}

type DisposableLike = { dispose?: () => void };

type ReadOnlyApi = {
  getActiveWorkbook?: () => {
    setEditable?: (value: boolean) => unknown;
    getId?: () => string;
    getSheets?: () => Array<{ getSheetId?: () => string }>;
  } | null;
  addEvent?: (event: unknown, callback: (event: { id?: string; cancel?: boolean; stage?: number } | null) => void) => DisposableLike | null | undefined;
  Event?: { BeforeCommandExecute?: unknown; LifeCycleChanged?: unknown };
  getCurrentLifecycleStage?: () => number;
};

type UniverWithInjector = {
  __getInjector?: () => { get: (token: unknown) => unknown } | null | undefined;
};

type PermissionServiceLike = IPermissionService & {
  getPermissionPoint?: (id: string) => unknown;
};

const NOOP_DISPOSABLE = { dispose: () => undefined };

/** 把行/列 resize 权限点设为只读/可编辑（所有工作表；不创建保护规则）。 */
export function setUsheetDimensionPermissions(univer: unknown, univerAPI: unknown, readOnly: boolean): void {
  try {
    const api = univerAPI as ReadOnlyApi | null;
    const workbook = api?.getActiveWorkbook?.();
    const unitId = workbook?.getId?.();
    const sheets = workbook?.getSheets?.() ?? [];
    if (!unitId || sheets.length === 0) return;
    const injector = (univer as UniverWithInjector | null)?.__getInjector?.();
    const permissionService = injector?.get(IPermissionService) as PermissionServiceLike | null | undefined;
    if (!permissionService) return;
    for (const sheet of sheets) {
      const subUnitId = sheet.getSheetId?.();
      if (!subUnitId) continue;
      for (const permission of [
        new WorksheetSetRowStylePermission(unitId, subUnitId),
        new WorksheetSetColumnStylePermission(unitId, subUnitId),
      ]) {
        if (!permissionService.getPermissionPoint?.(permission.id)) {
          permissionService.addPermissionPoint(permission);
        }
        permissionService.updatePermissionPoint(permission.id, !readOnly);
      }
    }
  } catch {
    /* 测试/销毁瞬间没有内核；保护是增强项，不能让打开或切换失败。 */
  }
}

/** 只读态取消行列结构/尺寸命令；返回可随实例销毁的订阅。 */
export function installUsheetReadOnlyCommandGuard(univerAPI: unknown, isReadOnly: () => boolean): { dispose(): void } {
  try {
    const api = univerAPI as ReadOnlyApi | null;
    const eventName = api?.Event?.BeforeCommandExecute;
    if (!api?.addEvent || typeof eventName !== "string") return NOOP_DISPOSABLE;
    const subscription = api.addEvent(eventName, (event) => {
      if (!isReadOnly()) return;
      const id = typeof event?.id === "string" ? event.id : "";
      if (isUsheetReadOnlyBlockedCommand(id)) event!.cancel = true;
    });
    return subscription && typeof subscription.dispose === "function" ? { dispose: () => subscription.dispose?.() } : NOOP_DISPOSABLE;
  } catch {
    return NOOP_DISPOSABLE;
  }
}

/**
 * 初始权限初始化（WorkbookEdit）晚于 createWorkbook 时，会在首帧把只读 setEditable(false) 覆盖回 true。
 * 订阅生命周期，等首帧渲染完成（Rendered）再把当前只读状态重新落一遍；若创建时已经 Rendered 则无需订阅。
 */
export function subscribeUsheetReadOnlyAfterRender(univerAPI: unknown, apply: () => void): { dispose(): void } {
  try {
    const api = univerAPI as ReadOnlyApi | null;
    const eventName = api?.Event?.LifeCycleChanged;
    if (!api?.addEvent || typeof eventName !== "string") return NOOP_DISPOSABLE;
    const stage = api.getCurrentLifecycleStage?.();
    if (typeof stage === "number" && stage >= LifecycleStages.Rendered) return NOOP_DISPOSABLE;
    const subscription = api.addEvent(eventName, (event) => {
      if ((event?.stage ?? -1) < LifecycleStages.Rendered) return;
      try { apply(); } catch { /* 内核已销毁 */ }
    });
    return subscription && typeof subscription.dispose === "function" ? { dispose: () => subscription.dispose?.() } : NOOP_DISPOSABLE;
  } catch {
    return NOOP_DISPOSABLE;
  }
}
