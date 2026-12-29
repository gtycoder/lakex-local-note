import { setRecoveryReloadGuard } from "../lib/recoveryReload";
import { useCallback, useEffect, useRef } from "react";
import { writeLocalStorage } from "../lib/localStorageSafe";
import type { Dispatch, MutableRefObject, SetStateAction } from "react";
import { native } from "../lib/native";
import { reportNativeActionError } from "../lib/nativeErrors";
import { applyTheme } from "../lib/theme";
import { subscribeSettings, type AppSettings, type ThemeMode } from "../lib/settings";
import { OUTLINE_SIDEBAR_MAX_WIDTH, OUTLINE_SIDEBAR_MIN_WIDTH, SIDEBAR_MAX_WIDTH, SIDEBAR_MIN_WIDTH, type OpenTab } from "../desktop/desktopTypes";
import { getHiddenSpaces } from "../lib/hiddenSpacesStore";
import { DESKTOP_HIDEABLE_SPACES, DESKTOP_HIDDEN_SPACES_KEY, isDesktopHideableSpace } from "../desktop/spaceVisibility";
import { DESKTOP_SPACE_SHORTCUTS } from "../desktop/spaceNav";
import type { PersistOutcome } from "./useSavePipeline";
import { blockingDirtyTabs } from "../core/unloadGuard";

export interface UseDesktopLifecycleOptions {
  syncToast: unknown;
  syncBtnRef: MutableRefObject<HTMLButtonElement | null>;
  setSyncAnchorRect: Dispatch<SetStateAction<DOMRect | null>>;
  activeNoteId: string | null;
  conflictSnapshotCount: number;
  historyOpen: boolean;
  setActiveHistoryCount: Dispatch<SetStateAction<number>>;
  openTabs: OpenTab[];
  setPinnedNoteIds: Dispatch<SetStateAction<Set<string>>>;
  theme: ThemeMode;
  setSettings: Dispatch<SetStateAction<AppSettings>>;
  setSearchPanelQuery: Dispatch<SetStateAction<string>>;
  setSearchPanelOpen: Dispatch<SetStateAction<boolean>>;
  flushTimers: () => void;
  openTabsRef: MutableRefObject<OpenTab[]>;
  draftTimers: MutableRefObject<Map<string, number>>;
  saveTimers: MutableRefObject<Map<string, number>>;
  layoutWidthsRef: MutableRefObject<{ sidebar: number; outline: number }>;
  quickNotesDirty: boolean;
  persistTab: (noteId: string, title?: string, content?: string) => Promise<PersistOutcome>;
  /** 按需从当前编辑器捕获正文；文档 tab.content 只是“最后已提交版本”，不能拿来当退出草稿。 */
  captureContent: (noteId: string) => string | undefined;
  /** 该文档最近一次保存是否已被拒绝（saveStates = "error"）。为 true 时内容已经明确存不进去，
   *  退出闸允许丢弃（261114 用户裁决：保存被拒时也要能正常退出）。 */
  isSaveFailed?: (noteId: string) => boolean;
  /** ⌘1–4 切空间（S1+A；261109 收敛为一张表）；不传则不注册 */
  onSwitchDesktopWorkspace?: (workspace: "library" | "quick-notes" | "diary" | "ai-writing" | "tags") => void;
  /** 261228：本地 Markdown 编辑器打开时挂起空间快捷键/⌘⇧F（编辑器内 ⌘1–6 是标题快捷键）。 */
  shortcutsSuspended?: boolean;
  /** 退出闸：把小记的未保存草稿走同一份「离开前默认保存」（QuickNotesWorkspace.confirmLeave）。
   *  返回 false = 保存失败/被中止，本轮不续退出（用户能看到错误提示并处理）。 */
  saveQuickNotesBeforeQuit?: () => Promise<boolean>;
  /** 261229：本地 Markdown 空间是否有未保存内容（退出闸与 Lake 标签、小记同一口径）。 */
  localMarkdownDirty?: boolean;
  /** 退出前保存本地 Markdown 当前文件。返回 true = 已落盘或无脏内容；false = 冲突/失败，留在当前窗口。 */
  saveLocalMarkdownBeforeQuit?: () => Promise<boolean>;
}

/** 桌面全局/窗口生命周期：同步锚点、活动历史计数、草稿落盘、设置订阅、钉住清理、主题、快捷键、beforeunload。 */
export function useDesktopLifecycle({
  syncToast, syncBtnRef, setSyncAnchorRect, activeNoteId, conflictSnapshotCount, historyOpen,
  setActiveHistoryCount, openTabs, setPinnedNoteIds, theme, setSettings,
  setSearchPanelQuery, setSearchPanelOpen, flushTimers, openTabsRef, draftTimers, saveTimers,
  layoutWidthsRef, quickNotesDirty, persistTab, captureContent, isSaveFailed, onSwitchDesktopWorkspace,
  shortcutsSuspended, saveQuickNotesBeforeQuit, localMarkdownDirty = false, saveLocalMarkdownBeforeQuit,
}: UseDesktopLifecycleOptions) {
  const shortcutsSuspendedRef = useRef(shortcutsSuspended);
  shortcutsSuspendedRef.current = shortcutsSuspended;
  useEffect(() => {
    if (!syncToast) { setSyncAnchorRect(null); return; }
    setSyncAnchorRect(syncBtnRef.current?.getBoundingClientRect() ?? null);
  }, [syncToast, syncBtnRef, setSyncAnchorRect]);

  useEffect(() => {
    if (!activeNoteId) { setActiveHistoryCount(0); return; }
    let alive = true;
    void native.listNoteHistory(activeNoteId)
      .then((items) => { if (alive) setActiveHistoryCount(items.length); })
      .catch((error) => { reportNativeActionError("读取历史数量", error); if (alive) setActiveHistoryCount(0); });
    return () => { alive = false; };
  }, [activeNoteId, conflictSnapshotCount, historyOpen, setActiveHistoryCount]);

  const quickDirtyRef = useRef(quickNotesDirty);
  quickDirtyRef.current = quickNotesDirty;
  const localMarkdownDirtyRef = useRef(localMarkdownDirty);
  localMarkdownDirtyRef.current = localMarkdownDirty;
  const saveLocalMarkdownRef = useRef(saveLocalMarkdownBeforeQuit);
  saveLocalMarkdownRef.current = saveLocalMarkdownBeforeQuit;
  /** 261226：退出被 beforeunload 拦下（有还能保存的脏内容）后，存完盘要自动续一次退出。
   *  一次只跑一份；不续会停在「⌘Q 被静默取消」的半退出态（Electron 的 beforeunload 没有浏览器确认框）→
   *  窗口被判 unresponsive，只能强制退出。 */
  const quitFlushBusyRef = useRef(false);
  useEffect(() => {
    setRecoveryReloadGuard(async () => {
      if (quickDirtyRef.current || openTabsRef.current.some(tab => tab.dirty)) {
        throw new Error("请先保存打开的文档和小记，再重新加载窗口。");
      }
    });
    return () => {
      flushTimers();
      const draftWrites: Promise<unknown>[] = [];
      const quickDirty = quickDirtyRef.current;
      for (const tab of openTabsRef.current) {
        if (!tab.dirty) continue;
        const content = captureContent(tab.noteId) ?? tab.content;
        draftWrites.push(native.saveDraftJournal({ noteId: tab.noteId, title: tab.title, content, updatedAt: new Date().toISOString() }).catch((error) => { reportNativeActionError("保存退出草稿", error); throw error; }));
      }
      const saved = Promise.allSettled(draftWrites);
      setRecoveryReloadGuard(async () => {
        if (quickDirty || (await saved).some(write => write.status === "rejected")) {
          throw new Error("草稿尚未确认保存，请先重试以恢复工作区。");
        }
      });
      draftTimers.current.forEach((timer) => window.clearTimeout(timer));
      draftTimers.current.clear();
      // 拖动过程只更新视觉状态；卸载时补一次合法的最终布局提交。
      const widths = layoutWidthsRef.current;
      writeLocalStorage("lakex-local-notes-v3.sidebar-width", String(Math.round(Math.min(SIDEBAR_MAX_WIDTH, Math.max(SIDEBAR_MIN_WIDTH, widths.sidebar)))));
      writeLocalStorage("lakex-local-notes-v3.outline-sidebar-width", String(Math.round(Math.min(OUTLINE_SIDEBAR_MAX_WIDTH, Math.max(OUTLINE_SIDEBAR_MIN_WIDTH, widths.outline)))));
    };
  }, [flushTimers, openTabsRef, draftTimers, layoutWidthsRef, captureContent]);

  useEffect(() => {
    return subscribeSettings((next) => setSettings(next));
  }, [setSettings]);

  // 钉住状态由 App 持有：自动淘汰/关闭后可感知并清理残留，淘汰逻辑能保护钉住标签。
  useEffect(() => {
    const activeIds = new Set(openTabs.map((t) => t.noteId));
    setPinnedNoteIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (activeIds.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [openTabs, setPinnedNoteIds]);

  const handleTogglePin = useCallback((noteId: string) => {
    setPinnedNoteIds((prev) => {
      const next = new Set(prev);
      if (next.has(noteId)) next.delete(noteId);
      else next.add(noteId);
      return next;
    });
  }, [setPinnedNoteIds]);

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (shortcutsSuspendedRef.current) return;
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "f") {
        event.preventDefault();
        setSearchPanelQuery("");
        setSearchPanelOpen(true);
        return;
      }
      if (!onSwitchDesktopWorkspace) return;
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return;
      // 用户 261006：只有上半「空间」有快捷键；回收站/资源/偏好设置都不给。
      // 261114 用户点单：⌘1 知识库 / ⌘2 小记 / ⌘3 标签 / ⌘4 AI 写作 / ⌘5 日记（可关闭的两项排最后）。
      // 261213：映射单一来源 = spaceNav 的 DESKTOP_SPACE_SHORTCUTS（活动轨上的提示同源，别在这里再写一张表）。
      const next = DESKTOP_SPACE_SHORTCUTS[event.key];
      if (!next) return;
      // 261114：已关闭的空间不响应快捷键（提示也不在菜单里显示）。
      if (isDesktopHideableSpace(next) && getHiddenSpaces(DESKTOP_HIDDEN_SPACES_KEY, DESKTOP_HIDEABLE_SPACES).includes(next)) return;
      event.preventDefault();
      onSwitchDesktopWorkspace(next);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setSearchPanelQuery, setSearchPanelOpen, onSwitchDesktopWorkspace]);

  useEffect(() => {
    // 审计 #23：窗口/应用关闭时若有**还能保存**的未落盘内容，阻止关闭并尽量落盘；
    // 261114 用户裁决：回收站/已 purge、以及「保存已被拒绝（error）」的标签允许丢弃内容、**不得卡退出**
    // （否则一个永远存不进去的标签会把 ⌘Q/关窗/关机永久拦住）。判据单一来源 = core/unloadGuard。
    const isFailed = isSaveFailed ?? (() => false);
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      const dirtyTabs = openTabsRef.current.filter((tab) => tab.dirty);
      const blocking = blockingDirtyTabs(dirtyTabs, isFailed);
      // 本地 Markdown 只有「有保存器」时才计入退出闸；没有挂载/没有保存器时不拦退出。
      const localDirty = localMarkdownDirtyRef.current && typeof saveLocalMarkdownRef.current === "function";
      const hasDirty = blocking.length > 0 || quickDirtyRef.current || localDirty;
      if (dirtyTabs.length === 0 && !hasDirty) return;
      for (const tab of dirtyTabs) {
        // 草稿兜底：三类脏标签都写（保存失败/已删除也不例外，下次打开还能看到本机草稿）。
        const pendingTimer = saveTimers.current.get(tab.noteId);
        if (pendingTimer !== undefined) {
          window.clearTimeout(pendingTimer);
          saveTimers.current.delete(tab.noteId);
        }
        const draftTimer = draftTimers.current.get(tab.noteId);
        if (draftTimer !== undefined) {
          window.clearTimeout(draftTimer);
          draftTimers.current.delete(tab.noteId);
        }
        const content = captureContent(tab.noteId) ?? tab.content;
        void native.saveDraftJournal({ noteId: tab.noteId, title: tab.title, content, updatedAt: new Date().toISOString() }).catch((error) => reportNativeActionError("保存退出草稿", error));
      }
      // 只有「还能保存」的脏标签才触发保存并阻止退出；其余允许丢弃。
      if (!hasDirty) return;
      event.preventDefault();
      event.returnValue = "";
      // 261226：先落盘，成功后自动再请求一次退出（主进程 `quit-after-save` → app.quit）。
      // 不续这一次：save 完成后 dirty 已清，但 ⌘Q 早已被 Electron 静默取消，窗口半退出（unresponsive）。
      if (quitFlushBusyRef.current) return;
      quitFlushBusyRef.current = true;
      void (async () => {
        try {
          if (quickDirtyRef.current && saveQuickNotesBeforeQuit) {
            let quickSaved = false;
            try { quickSaved = await saveQuickNotesBeforeQuit(); } catch { quickSaved = false; }
            if (!quickSaved) return; // 小记保存失败：留在当前窗口（错误提示已由草稿域给出）
          }
          if (localDirty && saveLocalMarkdownRef.current) {
            let localSaved = false;
            try { localSaved = await saveLocalMarkdownRef.current(); } catch { localSaved = false; }
            if (!localSaved) return; // 本地文件冲突/保存失败：留在当前窗口，让用户在本地文件空间处理
          }
          const outcomes = await Promise.allSettled(blocking.map((tab) => persistTab(tab.noteId)));
          if (outcomes.some((item) => item.status === "rejected")) return;
          // 外部改动冲突（没写盘、等用户三选项）不续退出 —— 留给用户选择；失败（failedSavesRef）按 261114 裁决放行。
          if (outcomes.some((item) => item.status === "fulfilled" && !item.value.ok && item.value.externalChanged)) return;
          // React 状态（dirty / quickNotesDirty）落定后再续退，防止旧状态把第二次 beforeunload 再拦一次。
          const deadline = Date.now() + 2000;
          while (Date.now() < deadline) {
            const stillBlocking = blockingDirtyTabs(openTabsRef.current.filter((tab) => tab.dirty), isFailed);
            if (stillBlocking.length === 0 && !quickDirtyRef.current && !localMarkdownDirtyRef.current) break;
            await new Promise((resolve) => setTimeout(resolve, 30));
          }
          const stillBlocking = blockingDirtyTabs(openTabsRef.current.filter((tab) => tab.dirty), isFailed);
          if (stillBlocking.length > 0 || quickDirtyRef.current || localMarkdownDirtyRef.current) return;
          native.quitAfterSave?.();
        } finally {
          quitFlushBusyRef.current = false;
        }
      })();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => { window.removeEventListener("beforeunload", onBeforeUnload); };
  }, [persistTab, openTabsRef, saveTimers, draftTimers, isSaveFailed, captureContent, saveQuickNotesBeforeQuit]);

  return { handleTogglePin };
}
