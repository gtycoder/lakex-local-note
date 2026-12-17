// @vitest-environment jsdom
/**
 * 261208 D1：顶栏「文档操作」下拉从「{open && <Menu/>}」改成「常驻组件 + 传 open」。
 *
 * 261213：工作空间（空间合一）菜单随一级空间入口搬到左侧活动轨而删除 ⇒ 这里只剩「更多」一个下拉。
 * 锁的是**挂载时序**：关闭时表面还要留在 DOM 里播 150ms 退场（.is-leaving），
 * 而不是随 open 一起被条件渲染整块摘掉。同时锁「没打开过就一个 DOM 都不占」。
 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_SETTINGS } from "../lib/settings";
import { DesktopOverlays, type DesktopOverlaysProps } from "./DesktopOverlays";

const noop = () => undefined;

/** 与 App 传参同形的最小集合（只覆盖顶栏下拉；其它浮层保持关闭）。 */
function overlayProps(overrides: Partial<DesktopOverlaysProps> = {}): DesktopOverlaysProps {
  const ref = () => ({ current: null });
  return {
    confirmDelete: null,
    onConfirmDelete: noop,
    onCancelDelete: noop,
    moreMenuWrapRef: ref(),
    moreMenuRef: ref(),
    topMenuOpen: false,
    focusMode: false,
    onToggleFocusMode: noop,
    activeNoteId: null,
    activeKind: "doc",
    lockedNoteIds: new Set<string>(),
    onToggleNoteLock: noop,
    onOpenAiAssistant: noop,
    onExportAs: noop,
    onCopyMarkdown: noop,
    onCopyPaths: noop,
    onCloseTopMenu: noop,
    draftEntries: [],
    onRestoreDraft: noop,
    onDiscardDraft: noop,
    onCloseDrafts: noop,
    searchPanelOpen: false,
    searchPanelQuery: "",
    onOpenNoteFromSearch: noop,
    onOpenQuickNoteFromSearch: noop,
    onCloseSearch: noop,
    trashOpen: false,
    onCloseTrash: noop,
    onTrashChanged: noop,
    onTrashRestored: noop,
    historyOpen: false,
    historyNoteId: null,
    onCloseHistory: noop,
    onHistoryRestored: noop,
    syncToast: null,
    syncAnchorRect: null,
    onCloseSyncToast: noop,
    settingsOpen: false,
    settingsCategory: "general",
    settings: DEFAULT_SETTINGS,
    onCloseSettings: noop,
    onSettingsChange: noop,
    onS3SettingsChanged: noop,
    onSyncSettingsChanged: noop,
    cloudConfigured: false,
    cloudEnabled: false,
    ...overrides,
  };
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const render = (props: DesktopOverlaysProps) => act(() => { root.render(<DesktopOverlays {...props} />); });
const surface = (className: string) => document.querySelector<HTMLElement>("." + className);
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe("顶栏下拉常驻化：关闭留 150ms 退场", () => {
  it("没打开过的下拉不占 DOM（常驻挂载 ≠ 打开前可见）", () => {
    render(overlayProps());
    expect(surface("top-menu--more")).toBeNull();
  });

  it("文档操作菜单：open=false 后仍挂载并带 is-leaving，150ms 才卸载", () => {
    const props = overlayProps({ topMenuOpen: true });
    render(props);
    expect(surface("top-menu--more")).not.toBeNull();
    expect(surface("top-menu--more")!.classList.contains("is-leaving")).toBe(false);

    render({ ...props, topMenuOpen: false });
    expect(surface("top-menu--more"), "关闭后不能立刻卸载——退场动画要看得见").not.toBeNull();
    expect(surface("top-menu--more")!.classList.contains("is-leaving")).toBe(true);
    advance(149);
    expect(surface("top-menu--more")).not.toBeNull();
    advance(1);
    expect(surface("top-menu--more")).toBeNull();
  });

  it("退场途中重新打开：撤销退场，不闪也不丢", () => {
    const props = overlayProps({ topMenuOpen: true });
    render(props);
    render({ ...props, topMenuOpen: false });
    expect(surface("top-menu--more")!.classList.contains("is-leaving")).toBe(true);
    render({ ...props, topMenuOpen: true });
    expect(surface("top-menu--more")!.classList.contains("is-leaving")).toBe(false);
    advance(300);
    expect(surface("top-menu--more")).not.toBeNull();
  });
});

describe("桌面同步 toast 注入本轮进度（261215）", () => {
  it("busy toast 使用 sync.progress 显示本轮计数与百分比", () => {
    render(overlayProps({
      syncToast: { kind: "busy", title: "正在同步", message: "正在同步本地与云端…", progress: null },
      syncProgress: { phase: "download", message: "v3：下载附件 2/4", current: 2, total: 4 },
    }));
    const toast = surface("sync-toast");
    expect(toast).not.toBeNull();
    expect(toast!.textContent).toContain("下载附件 2/4");
    expect(toast!.textContent).toContain("50%");
  });
});
