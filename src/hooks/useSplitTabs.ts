import { useCallback, useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import type { OpenTab } from "../desktop/desktopTypes";

/**
 * 分屏（261008 定稿）：左右两栏、最多两个、不同文档、临时不持久化。
 * 从 App.tsx 抽出的边界：分屏对状态机 + 自愈 + 焦点记忆 + 关闭标签先退分屏。
 * 进入入口仍在标签栏/顶栏（openTabs 由 App 传给 DesktopSplitButton）；状态仍由 useWorkspaceState 持有。
 */
export interface SplitPair { left: string; right: string }

export interface UseSplitTabsOptions {
  splitPair: SplitPair | null;
  setSplitPair: Dispatch<SetStateAction<SplitPair | null>>;
  activeNoteId: string | null;
  setActiveNoteId: Dispatch<SetStateAction<string | null>>;
  openTabs: readonly Pick<OpenTab, "noteId">[];
  closeMenus: () => void;
  closeTabBase: (noteId: string) => Promise<boolean> | boolean | void;
}

export function useSplitTabs({
  splitPair, setSplitPair, activeNoteId, setActiveNoteId, openTabs, closeMenus, closeTabBase,
}: UseSplitTabsOptions) {
  /** 分屏开关：把另一个已打开标签放到右栏（焦点留在原栏）。 */
  const enterSplit = useCallback((noteId: string) => {
    if (!activeNoteId || noteId === activeNoteId) return;
    // 261012 修：分屏会隐藏两栏面包屑右端的「更多」触发钮 ⇒ 若顶栏菜单正开着，它的锚点元素被卸载，
    // 浮层停在旧坐标且再无按钮可对齐（DesktopOverlays 取 moreMenuWrapRef 的 rect，取不到就没有锚点）。
    closeMenus();
    setSplitPair({ left: activeNoteId, right: noteId });
  }, [activeNoteId, setSplitPair, closeMenus]);
  const exitSplit = useCallback(() => setSplitPair(null), [setSplitPair]);
  const swapSplit = useCallback(() => setSplitPair((p) => (p ? { left: p.right, right: p.left } : p)), [setSplitPair]);
  // 标签关掉/被淘汰后自愈：任一侧不在已开标签里就退出分屏（不做嵌套、不留悬空）。
  useEffect(() => {
    if (!splitPair) return;
    const ids = new Set(openTabs.map((t) => t.noteId));
    if (splitPair.left === splitPair.right || !ids.has(splitPair.left) || !ids.has(splitPair.right)) setSplitPair(null);
  }, [openTabs, splitPair, setSplitPair]);
  /** 分屏组（261008 定稿，Edge 式）：标签栏里两页是**一个合并标签**，点它才回到分屏区域；
   *  点其它标签 = 普通切换（**不再有"点第三个标签替换分屏栏"**）。组内记住最后焦点，供再次点开时恢复。 */
  const splitFocusRef = useRef<string | null>(null);
  useEffect(() => {
    if (splitPair && activeNoteId && (activeNoteId === splitPair.left || activeNoteId === splitPair.right)) {
      splitFocusRef.current = activeNoteId;
    }
  }, [splitPair, activeNoteId]);
  /** 点合并标签：回到分屏（焦点恢复到最后看的那一栏）。 */
  const activateSplit = useCallback(() => {
    if (!splitPair) return;
    setActiveNoteId(splitFocusRef.current ?? splitPair.left);
  }, [splitPair, setActiveNoteId]);
  /** 合并标签上的 ×：**取消分屏、两个标签都保留**（不做任何分屏替换/连带关闭）。 */
  const closeSplit = useCallback(() => setSplitPair(null), [setSplitPair]);
  /** 关闭分屏中的标签：先退出分屏（标签本身照常关闭/淘汰）。 */
  /** 返回值：true = 真的关掉了；false = 保存闸拦下 / 未找到（K2 据此决定是否记入「重开」栈）。
   *  注意：closeTabBase 同步调用（不先 await），保持既有调用方「点关闭立即退分屏/起关」的时序。 */
  const closeTab = useCallback((noteId: string): Promise<boolean> => {
    if (splitPair && (noteId === splitPair.left || noteId === splitPair.right)) setSplitPair(null);
    const result = closeTabBase(noteId);
    return Promise.resolve(result).then((closed) => closed !== false);
  }, [splitPair, setSplitPair, closeTabBase]);

  return { enterSplit, exitSplit, swapSplit, activateSplit, closeSplit, closeTab };
}
