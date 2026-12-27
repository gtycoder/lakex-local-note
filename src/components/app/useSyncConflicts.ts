import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import type { RestoreSyncConflictResult, SyncConflictRow, SyncConflictsSnapshot } from "../../lib/types";
import {
  ackAllSyncConflicts,
  loadSyncConflicts,
  restoreFailureText,
  restoreSyncConflictRow,
  syncConflictBridgeAvailable,
} from "./syncConflicts";

/**
 * 「同步记录」账本（P1 第 4 项）：**全应用单实例**状态源（useSyncExternalStore）。
 *
 * 顶栏 SyncStatusPopover（每个空间一份 keep-alive 副本，只有可见那份 enabled）与设置 → 同步诊断
 * 的 SyncSection 都经 useSyncConflicts 订阅这一份账本：任一方 ack / 恢复后所有消费方立刻看到同一条目、
 * 同一未读数、同一 busy/状态文案；同一轮挂载/刷新只发一次 list_sync_conflicts。
 *
 * - 首次启用或 `syncToken`（= lastSyncedAt）变化时拉取；已按该 token 拉过就复用内存快照，
 *   避免设置页后挂载 / 浮窗重开时重复 IPC。显式 reload()（面板按钮/ack/恢复后）强制重读。
 * - `panelOpen` 是各消费方自己的浮层开关，仍留在 hook 内；账本、busyId、statusText 共享。
 * - 恢复回调（onRestored / beforeRestore）属于发起恢复的那个消费方，语义不变。
 */
export interface SyncConflictsController {
  items: SyncConflictRow[];
  unacked: number;
  error: string | null;
  panelOpen: boolean;
  busyId: string | null;
  statusText: string | null;
  openPanel(): void;
  closePanel(): void;
  reload(): Promise<void>;
  ackAll(): Promise<void>;
  restore(row: SyncConflictRow): Promise<void>;
}

interface SyncConflictsStoreState {
  items: SyncConflictRow[];
  unacked: number;
  error: string | null;
  busyId: string | null;
  statusText: string | null;
  loaded: boolean;
  loadedToken: string | null;
}

type RestoreResult = { noteId: string; restoredFromHistory: boolean };
interface RestoreHandlers {
  onRestored?: (row: SyncConflictRow, result: RestoreResult) => void;
  beforeRestore?: (row: SyncConflictRow) => boolean | Promise<boolean>;
}

const INITIAL_STATE: SyncConflictsStoreState = {
  items: [], unacked: 0, error: null, busyId: null, statusText: null, loaded: false, loadedToken: null,
};

export function createSyncConflictsStore() {
  let state = INITIAL_STATE;
  let inFlight: Promise<void> | null = null;
  let ackInFlight: Promise<void> | null = null;
  const listeners = new Set<() => void>();

  const setState = (patch: Partial<SyncConflictsStoreState>): void => {
    state = { ...state, ...patch };
    for (const listener of listeners) listener();
  };

  const fetchFresh = async (token: string | null): Promise<void> => {
    const result: { snapshot: SyncConflictsSnapshot; error: string | null } = await loadSyncConflicts();
    setState({
      items: result.snapshot.items,
      unacked: result.snapshot.unacked,
      error: result.error,
      loaded: true,
      loadedToken: token,
    });
  };

  /** 强制读取最新账本；若已有在途请求，等它结束后再发一轮（ack/restore 后不能吃旧快照）。 */
  const refresh = async (token: string | null, force: boolean): Promise<void> => {
    if (inFlight) {
      if (!force) return inFlight;
      await inFlight.catch(() => undefined);
    }
    const run = fetchFresh(token).finally(() => {
      if (inFlight === run) inFlight = null;
    });
    inFlight = run;
    return run;
  };

  /** 消费方挂载/启用/同步完成：同一 token 只拉一次；并发调用合并为一个 IPC。 */
  const ensureLoaded = (token: string | null): Promise<void> => {
    if (inFlight) return inFlight;
    if (!state.loaded) return refresh(token, false);
    if (token !== null && token !== state.loadedToken) return refresh(token, false);
    return Promise.resolve();
  };

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  };

  const getSnapshot = (): SyncConflictsStoreState => state;

  const reload = (): Promise<void> => refresh(state.loadedToken, true);

  const clearStatus = (): void => {
    if (state.statusText !== null) setState({ statusText: null });
  };

  const setStatus = (statusText: string | null): void => {
    if (state.statusText !== statusText) setState({ statusText });
  };

  const ackAll = (): Promise<void> => {
    if (ackInFlight) return ackInFlight;
    const run = (async () => {
      try {
        const next = await ackAllSyncConflicts();
        const ackedAt = new Date().toISOString();
        setState({
          items: state.items.map((row) => (row.ackedAt ? row : { ...row, ackedAt })),
          unacked: next,
        });
        await reload();
      } catch (reason) {
        setStatus(getNativeErrorMessage(reason));
      } finally {
        ackInFlight = null;
      }
    })();
    ackInFlight = run;
    return run;
  };

  const restore = async (row: SyncConflictRow, handlers: RestoreHandlers = {}): Promise<void> => {
    setState({ busyId: row.id, statusText: null });
    try {
      if (handlers.beforeRestore && (await handlers.beforeRestore(row)) === false) {
        setStatus("当前小记的未保存修改保存失败，未执行恢复；请先处理保存失败。");
        return;
      }
      const result: RestoreSyncConflictResult = await restoreSyncConflictRow(row.id);
      if (result.ok) {
        setStatus("已恢复本地版本（" + (result.restoredFromHistory ? "历史快照" : "回收站副本") + "），下次同步会按本机版本上传。");
        await reload();
        handlers.onRestored?.(row, result);
      } else {
        // 失败必须明说（历史缺失/过期等），不静默。
        setStatus(restoreFailureText(result));
      }
    } catch (reason) {
      setStatus(getNativeErrorMessage(reason));
    } finally {
      setState({ busyId: null });
    }
  };

  /** 仅测试用：清空模块级账本与在途引用，保证用例隔离。 */
  const reset = (): void => {
    inFlight = null;
    ackInFlight = null;
    state = INITIAL_STATE;
    for (const listener of listeners) listener();
  };

  return { subscribe, getSnapshot, ensureLoaded, reload, clearStatus, ackAll, restore, reset };
}

/** 全应用唯一账本实例（顶栏浮窗 / 设置同步诊断共用）。 */
export const syncConflictsStore = createSyncConflictsStore();

export function useSyncConflicts(options: {
  enabled: boolean;
  syncToken?: string | null;
  /** 261224：恢复成功后通知宿主刷新对应空间（小记列表/编辑草稿）。 */
  onRestored?: (row: SyncConflictRow, result: { noteId: string; restoredFromHistory: boolean }) => void;
  /** 261224：恢复前宿主可先保存正在编辑的小记（false = 保存失败，中止恢复）。 */
  beforeRestore?: (row: SyncConflictRow) => boolean | Promise<boolean>;
}): SyncConflictsController {
  const snapshot = useSyncExternalStore(syncConflictsStore.subscribe, syncConflictsStore.getSnapshot, syncConflictsStore.getSnapshot);
  const [panelOpen, setPanelOpen] = useState(false);

  useEffect(() => {
    if (!options.enabled || !syncConflictBridgeAvailable()) return;
    void syncConflictsStore.ensureLoaded(options.syncToken ?? null);
  }, [options.enabled, options.syncToken]);

  const openPanel = useCallback(() => {
    syncConflictsStore.clearStatus();
    setPanelOpen(true);
  }, []);
  const closePanel = useCallback(() => setPanelOpen(false), []);
  const reload = useCallback(() => syncConflictsStore.reload(), []);
  const ackAll = useCallback(() => syncConflictsStore.ackAll(), []);
  const restore = useCallback((row: SyncConflictRow) => syncConflictsStore.restore(row, {
    onRestored: options.onRestored,
    beforeRestore: options.beforeRestore,
  }), [options.onRestored, options.beforeRestore]);

  return {
    items: snapshot.items,
    unacked: snapshot.unacked,
    error: snapshot.error,
    panelOpen,
    busyId: snapshot.busyId,
    statusText: snapshot.statusText,
    openPanel,
    closePanel,
    reload,
    ackAll,
    restore,
  };
}

/** 测试隔离入口（生产路径不调用）。 */
export function resetSyncConflictsStoreForTests(): void {
  syncConflictsStore.reset();
}
