import { useCallback, useEffect, type MutableRefObject } from "react";
import { pushBackHandler } from "../ui/backStack";
import { SELF_REGISTERED_OVERLAY_KINDS, type WorkspaceOverlayKind } from "./useWorkspaceOverlays";
import type { NotebookTab } from "./useNotebookTabs";
import type { NotebookTreeItem } from "./useNotebookTreeData";
import { requestManualSync } from "../sync/requestManualSync";
import { readSyncProgress, subscribeSyncProgress } from "../sync/syncProgressStore";
import { installAssetErrorTracker, takeNotesWithMissingImages } from "../../lib/assetErrorTracker";

/**
 * 工作区「返回栈 + 同步」逻辑（261103 P11-②，原 NotebookWorkspace 内联代码逐字搬移，未改行为）：
 * 浮层返回键登记（MOB-01/MOB-02）、手动同步（runSync）、活动文档上报。
 * 两个 effect 的相对顺序与依赖数组逐字保留（浮层登记 → 同步 → 上报）。
 */
export interface UseWorkspaceSyncOptions {
  overlayKind: WorkspaceOverlayKind | null;
  closeOverlay: (kind: WorkspaceOverlayKind) => void;
  loadTree: () => Promise<NotebookTreeItem[]>;
  /** keep-alive 标签快照（同步后在阅读态重读当前文档）。 */
  tabsRef: MutableRefObject<NotebookTab[]>;
  activeId: string | null;
  loadTabBody: (id: string, force?: boolean) => Promise<void>;
  /** 261215：同步补齐本地图片后，重建有缺图的 clean 标签（编辑中标签不打断）。 */
  remountTabs: (ids: Iterable<string>) => void;
  /** 依赖数组与旧实现逐字一致（openTab 未在体内使用，但保留在原 deps 里）。 */
  openTab: (id: string, options?: { enterEditor?: boolean }) => Promise<void>;
  onActiveNoteChange?: (id: string | null) => void;
}

export function useWorkspaceSync(options: UseWorkspaceSyncOptions) {
  const { overlayKind, closeOverlay, loadTree, tabsRef, activeId, loadTabBody, remountTabs, onActiveNoteChange } = options;

  /**
   * 返回键（MOB-01）：工作区浮层必须自己消费返回，否则会落回父层「退出工作区」
   * （整轮 flushAllTabs + 出场转场回首页），用户以为只是关抽屉。
   * 浮层现在只有一个（MOB-02 的 overlay）⇒ 一次只可能关这一层。
   * 自带返回栈的种类（菜单 Sheet / 底部 Sheet 原语，见 SELF_REGISTERED_OVERLAY_KINDS）
   * 不在这里重复登记 —— 否则返回键会跳过子菜单下钻直接关面板。
   * 无浮层时不登记 ⇒ 返回键走原有「退工作区（含保存屏障）」。
   */
  useEffect(() => {
    // 单一 owner（MOB-02）之后只剩一条判据：overlay.kind。任一浮层打开就登记 ⇒ 返回键只关它。
    if (!overlayKind || SELF_REGISTERED_OVERLAY_KINDS.has(overlayKind)) return;
    return pushBackHandler(() => { closeOverlay(overlayKind); return true; });
  }, [overlayKind, closeOverlay]);

  // 右上角云图标 = 唯一手动同步入口（闸门/开启确认/首次相遇弹窗/气泡统一在 manualSync）。
  const runSync = useCallback(async () => { await requestManualSync(); }, []);

  /** 同步落地后的视图刷新（目录 + 阅读态当前文档；编辑态不打断）。 */
  const reloadFromSync = useCallback(async () => {
    try {
      await loadTree();
      const activeTab = tabsRef.current.find((t) => t.id === activeId);
      if (activeTab && !activeTab.editing) await loadTabBody(activeTab.id, true);
    } catch { /* 刷新失败不影响同步本身 */ }
  }, [loadTree, loadTabBody, activeId, tabsRef]);

  // 261215：打开文档后图片加载失败 ⇒ 同步收尾时强制重建这些文档（内核占位 → 真图）。
  useEffect(() => installAssetErrorTracker(document), []);

  // 首拉渐进落库（apply 阶段）节流刷新 + 同步收尾（progress 清空）再刷一次；不依赖谁触发同步。
  useEffect(() => {
    let lastRefreshAt = 0;
    let active = false;
    return subscribeSyncProgress(() => {
      const p = readSyncProgress();
      if (!p) {
        if (!active) return;
        active = false;
        const missingAssetNoteIds = takeNotesWithMissingImages();
        if (missingAssetNoteIds.size > 0) remountTabs(missingAssetNoteIds);
        void reloadFromSync();
        return;
      }
      active = true;
      if (p.phase !== "apply") return;
      const now = Date.now();
      if (now - lastRefreshAt < 2000) return;
      lastRefreshAt = now;
      void reloadFromSync();
    });
  }, [reloadFromSync, remountTabs]);

  // 活动文档上报（MobileApp 的定时自动快照按当前文档留档）
  useEffect(() => { onActiveNoteChange?.(activeId); }, [activeId, onActiveNoteChange]);

  return { runSync };
}
