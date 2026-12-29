// @vitest-environment jsdom
/**
 * 261221 顶栏左上「工作区菜单 + 云同步状态」行为护栏（DT-09）。
 *
 * 部署：八个空间共用 App 里构造的同一份 left 元素，各自用 DesktopWorkspaceSlotProvider 声明槽位；
 * 只有活动空间那一份可见并接管 syncBtnRef。左上组顺序 = 工作区菜单触发器 → 云/磁盘状态按钮。
 * 菜单一级平铺：资源 / 回收站 /分隔 / 设置；未配置 S3 或关闭云同步时云按钮必须是磁盘图标。
 */
import { readFileSync } from "node:fs";
import { act, type ReactNode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SyncPendingSummary, SyncStatus } from "../lib/types";
import { DesktopTopBarLeading, type DesktopTopBarLeadingProps } from "./DesktopTopBar";
import type { DesktopWorkspace } from "./desktopTypes";
import { DesktopWorkspaceSlotProvider, topBarLeadingSlotView } from "./desktopWorkspaceSlot";

const nativeMock = vi.hoisted(() => ({
  getSyncStatus: vi.fn(async () => ({ lastResult: null })),
}));
vi.mock("../lib/native", () => ({ native: nativeMock }));

const SLOTS: DesktopWorkspace[] = ["library", "quick-notes", "diary", "ai-writing", "tags", "trash", "resources", "local-files"];
const SYNC: SyncStatus = { phase: "idle", message: "", lastSyncedAt: null, pendingChanges: 0 };
const PENDING: SyncPendingSummary = {
  documents: 0, folders: 0, resources: 0, quickNotes: 0, tags: 0, total: 0, generatedAt: "2026-10-28T00:00:00.000Z",
};
const noop = () => undefined;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface LeadingRefs {
  sync: RefObject<HTMLButtonElement>;
}

/** 左上组的全部 props（与 App 传参同形）；共享 ref 始终传，由组件按槽位决定是否接管。 */
function topBarProps(active: DesktopWorkspace, refs: LeadingRefs, overrides: Partial<DesktopTopBarLeadingProps> = {}): DesktopTopBarLeadingProps {
  return {
    desktopWorkspace: active,
    syncBtnRef: refs.sync,
    sync: SYNC,
    pendingSummary: PENDING,
    cloudEnabled: false,
    cloudConfigured: false,
    conflictSnapshots: [] as Array<{ noteId: string; title: string }>,
    onSync: noop,
    onOpenSettings: noop,
    onOpenSyncSettings: noop,
    onOpenResources: noop,
    onOpenTrash: noop,
    onOpenHistory: noop,
    onOpenNote: noop,
    ...overrides,
  };
}

/** 与 App 同构：每个 keep-alive 视图的顶栏 leading 槽各自包一层 provider，复用同一个元素。 */
function Shell({ active, leading }: { active: DesktopWorkspace; leading: ReactNode }) {
  return (
    <div className="app-shell">
      {SLOTS.map((slot) => (
        <div key={slot} className={"workspace-view" + (slot === active ? "" : " workspace-view--hidden")} data-slot={slot}>
          <header className="tab-bar desktop-only" aria-label="顶栏">
            <div className="tabbar-leading">
              <DesktopWorkspaceSlotProvider workspace={slot}>{leading}</DesktopWorkspaceSlotProvider>
            </div>
            <div className="tab-items" />
            <div className="tabbar-trailing"><span className="test-topbar-search" aria-hidden="true" /></div>
          </header>
        </div>
      ))}
    </div>
  );
}

interface MountedShell {
  container: HTMLElement;
  refs: LeadingRefs;
  render: (active: DesktopWorkspace, overrides?: Partial<DesktopTopBarLeadingProps>) => Promise<void>;
  unmount: () => Promise<void>;
}

async function mountShell(): Promise<MountedShell> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const refs: LeadingRefs = { sync: { current: null } };
  const render = async (active: DesktopWorkspace, overrides: Partial<DesktopTopBarLeadingProps> = {}): Promise<void> => {
    const leading = <DesktopTopBarLeading {...topBarProps(active, refs, overrides)} />;
    await act(async () => {
      root.render(<Shell active={active} leading={leading} />);
    });
  };
  return {
    container,
    refs,
    render,
    unmount: async () => {
      await act(async () => { root.unmount(); });
      container.remove();
    },
  };
}

function slotOf(container: HTMLElement, workspace: DesktopWorkspace): HTMLElement | null {
  return container.querySelector<HTMLElement>('[data-slot="' + workspace + '"]');
}
function triggerOf(container: HTMLElement, workspace: DesktopWorkspace): HTMLButtonElement {
  return slotOf(container, workspace)!.querySelector<HTMLButtonElement>("[data-workspace-menu-trigger]")!;
}
function menuNow(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="menu"][aria-label="工作区菜单"]');
}
function syncButtonOf(container: HTMLElement, workspace: DesktopWorkspace): HTMLButtonElement {
  return slotOf(container, workspace)!.querySelector<HTMLButtonElement>("[data-sync-status-button]")!;
}
async function openMenu(host: MountedShell, active: DesktopWorkspace): Promise<HTMLElement> {
  const trigger = triggerOf(host.container, active);
  await act(async () => { trigger.click(); });
  const menu = menuNow();
  if (!menu) throw new Error("工作区菜单未打开");
  return menu;
}

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  if (typeof (globalThis as { ResizeObserver?: unknown }).ResizeObserver !== "function") {
    (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    };
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("桌面顶栏左上组（工作区菜单 + 云同步状态）", () => {
  it("槽位映射：只有活动空间那一份可见并接管共享 ref", () => {
    expect(topBarLeadingSlotView("library", null)).toEqual({ visible: true, sharedRefs: true });
    for (const active of SLOTS) {
      for (const slot of SLOTS) {
        expect(topBarLeadingSlotView(active, slot)).toEqual({ visible: slot === active, sharedRefs: slot === active });
      }
    }
  });

  it("八个空间各一份 leading：触发器 → 同步按钮；trailing 只剩搜索占位（没有云）", async () => {
    const host = await mountShell();
    try {
      for (const active of SLOTS) {
        await host.render(active);
        expect(host.container.querySelectorAll(".tabbar-leading").length, "leading 份数：" + active).toBe(SLOTS.length);
        expect(host.container.querySelectorAll(".tabbar-trailing").length).toBe(SLOTS.length);
        for (const slot of SLOTS) {
          const slotEl = slotOf(host.container, slot)!;
          const leading = slotEl.querySelector<HTMLElement>(".tabbar-leading")!;
          const trigger = leading.querySelector<HTMLButtonElement>("[data-workspace-menu-trigger]");
          const sync = leading.querySelector<HTMLButtonElement>("[data-sync-status-button]");
          expect(trigger, "触发器：" + slot).not.toBeNull();
          expect(sync, "同步按钮：" + slot).not.toBeNull();
          expect(trigger!.compareDocumentPosition(sync!) & Node.DOCUMENT_POSITION_FOLLOWING, "触发器在云按钮之前：" + slot).toBeTruthy();
          expect(leading.querySelectorAll("button").length, "左上组只有两枚按钮：" + slot).toBe(2);
          expect(slotEl.querySelector(".tabbar-trailing [data-sync-status-button]"), "trailing 不再放云：" + slot).toBeNull();
          expect(slotEl.querySelector(".toolbar__current-space")).toBeNull();
          expect(slotEl.querySelector(".toolbar__workspace")).toBeNull();
        }
      }
    } finally {
      await host.unmount();
    }
  });

  it("共享 ref 只挂到活动空间那一份（同步 toast 锚点）", async () => {
    const host = await mountShell();
    try {
      for (const active of SLOTS) {
        await host.render(active);
        expect(host.refs.sync.current, "活动槽位的同步按钮锚点：" + active).not.toBeNull();
        expect(slotOf(host.container, active)!.contains(host.refs.sync.current)).toBe(true);
        for (const other of SLOTS.filter((slot) => slot !== active)) {
          expect(slotOf(host.container, other)?.contains(host.refs.sync.current), "隐藏副本不得接管共享 ref：" + other).toBe(false);
        }
      }
    } finally {
      await host.unmount();
    }
  });

  it("工作区菜单：一级平铺 资源 → 回收站 → 分隔线 → 设置，选中后回调且收起", async () => {
    const onOpenResources = vi.fn();
    const onOpenTrash = vi.fn();
    const onOpenSettings = vi.fn();
    const host = await mountShell();
    try {
      await host.render("library", { onOpenResources, onOpenTrash, onOpenSettings });
      const trigger = triggerOf(host.container, "library");
      let menu = await openMenu(host, "library");
      let items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      expect(items.map((item) => item.querySelector(".ln-menu__label")?.textContent)).toEqual(["资源", "回收站", "设置"]);
      expect(menu.querySelectorAll(".ln-menu__sep").length).toBe(1);
      expect(menu.querySelector(".ln-menu__hint")?.textContent).toMatch(/^(⌘,|Ctrl\+,)$/);
      expect(trigger.getAttribute("aria-expanded")).toBe("true");
      expect(document.activeElement).toBe(items[0]);
      // 分隔线在回收站与设置之间。
      const sep = menu.querySelector(".ln-menu__sep")!;
      expect(items[1]!.compareDocumentPosition(sep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(sep.compareDocumentPosition(items[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

      await act(async () => { items[0]!.click(); });
      expect(onOpenResources).toHaveBeenCalledTimes(1);
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      await act(async () => { await sleep(180); });

      menu = await openMenu(host, "library");
      items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      await act(async () => { items[1]!.click(); });
      expect(onOpenTrash).toHaveBeenCalledTimes(1);
      await act(async () => { await sleep(180); });

      menu = await openMenu(host, "library");
      items = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')];
      await act(async () => { items[2]!.click(); });
      expect(onOpenSettings).toHaveBeenCalledTimes(1);
    } finally {
      await host.unmount();
    }
  });

  it("Esc 收起菜单并把焦点交还触发器", async () => {
    const host = await mountShell();
    try {
      await host.render("quick-notes");
      const trigger = triggerOf(host.container, "quick-notes");
      await openMenu(host, "quick-notes");
      expect(menuNow()).not.toBeNull();
      await act(async () => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
      expect(trigger.getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement).toBe(trigger);
      await act(async () => { await sleep(180); });
      expect(menuNow()).toBeNull();
    } finally {
      await host.unmount();
    }
  });

  it("切空间即收起旧副本的工作区菜单与同步浮窗", async () => {
    const host = await mountShell();
    try {
      await host.render("library");
      await openMenu(host, "library");
      expect(menuNow()).not.toBeNull();
      await act(async () => { host.refs.sync.current?.click(); });
      expect(document.body.textContent).toContain("数据仅保存在本机");
      await host.render("trash");
      await act(async () => { await sleep(220); });
      expect(menuNow()).toBeNull();
      expect(document.body.textContent).not.toContain("数据仅保存在本机");
    } finally {
      await host.unmount();
    }
  });

  it("未配置 S3 或没开启云同步 → 磁盘；已配置且开启 → 云状态图标", async () => {
    const host = await mountShell();
    try {
      await host.render("library");
      let btn = syncButtonOf(host.container, "library");
      expect(btn.classList.contains("workspace-local")).toBe(true);
      expect(btn.querySelector(".lucide-hard-drive")).not.toBeNull();
      expect(btn.getAttribute("aria-label")).toContain("本地空间");

      await host.render("library", { cloudConfigured: true, cloudEnabled: false });
      btn = syncButtonOf(host.container, "library");
      expect(btn.classList.contains("workspace-local")).toBe(true);
      expect(btn.querySelector(".lucide-hard-drive")).not.toBeNull();

      await host.render("library", { cloudConfigured: true, cloudEnabled: true });
      btn = syncButtonOf(host.container, "library");
      expect(btn.classList.contains("workspace-local")).toBe(false);
      expect(btn.querySelector(".lucide-hard-drive")).toBeNull();

      await host.render("library", { cloudConfigured: false, cloudEnabled: true });
      btn = syncButtonOf(host.container, "library");
      expect(btn.classList.contains("workspace-local")).toBe(true);
      expect(btn.querySelector(".lucide-hard-drive")).not.toBeNull();
    } finally {
      await host.unmount();
    }
  });

  it("同步浮层「去设置云同步」走 onOpenSyncSettings，而菜单「设置」走 onOpenSettings", async () => {
    const onOpenSettings = vi.fn();
    const onOpenSyncSettings = vi.fn();
    const host = await mountShell();
    try {
      await host.render("library", { onOpenSettings, onOpenSyncSettings });
      await act(async () => { host.refs.sync.current?.click(); });
      const go = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent?.includes("去设置云同步"));
      expect(go).toBeTruthy();
      await act(async () => { go!.click(); });
      expect(onOpenSyncSettings).toHaveBeenCalledTimes(1);
      expect(onOpenSettings).not.toHaveBeenCalled();
    } finally {
      await host.unmount();
    }
  });

  it("棘轮：App 只有一个 DesktopTopBarLeading 渲染点和一个槽位 provider 模板；八处 leading 接线", () => {
    const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
    const app = read("../App.tsx");
    expect(app.match(/<DesktopTopBarLeading\b/g)?.length ?? 0).toBe(1);
    expect(app.match(/<DesktopWorkspaceSlotProvider\b/g)?.length ?? 0).toBe(1);
    expect(app.match(/topbarLeading=\{topBarLeadingFor\("[a-z-]+"\)\}/g)?.length ?? 0).toBe(4);
    // 261227：日记标签条抽到 DesktopDiaryTabStrip，diary 的两个槽位改为 props 传入。
    expect(app).toContain('leading={topBarLeadingFor("diary")}');
    expect(app).toContain('trailing={topBarTrailingFor("diary")}');
    expect(app.match(/<div className="tabbar-leading">\{topBarLeadingFor\("[a-z-]+"\)\}<\/div>/g)?.length ?? 0).toBe(3);
    expect(read("./DesktopDiaryTabStrip.tsx")).toContain('<div className="tabbar-leading">{leading}</div>');
    expect(read("./DesktopDiaryTabStrip.tsx")).toContain('<div className="tabbar-trailing">{trailing}</div>');
    expect(app).toContain("onOpenSettings={() => { setSettingsCategory(\"general\"); setSettingsOpen(true); }}");
    expect(app).toContain("onOpenSyncSettings={() => { setSettingsCategory(\"sync\"); setSettingsOpen(true); }}");
    expect(read("./DesktopLibrary.tsx")).not.toContain("DesktopWorkspaceSlotProvider");
    expect(read("./DesktopQuickNotes.tsx")).not.toContain("DesktopWorkspaceSlotProvider");
    expect(read("../features/aiWriting/AiWritingWorkspace.tsx")).not.toContain("DesktopWorkspaceSlotProvider");
  });
});
