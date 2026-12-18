// @vitest-environment jsdom
/**
 * DT-09 行为护栏：桌面顶栏云同步图标 7 份 → **1 个渲染点**（261218 从 leading 移到 trailing 搜索右侧）。
 *
 * 261213 起空间入口搬到左侧常驻活动轨（DesktopActivityRail）；261218 云图标移到搜索之后、所有空间展示。
 * 本用例锁四件事：
 *  ① 每个空间渲染点复用**同一个**顶栏元素（App 里只构造一份）；DOM 份数 = 空间数，内容都跟活动空间走；
 *  ② 只有「活动空间那一份」接管 App 的共享 ref（`syncBtnRef` —— 同步 toast 锚点）；挂到隐藏副本会量到 0 尺寸；
 *  ③ 只有活动副本可见：切空间即收起旧副本的同步浮窗（等价于旧代码的 `visible={desktopWorkspace === x}`）。
 *  ④ 云在搜索之后（Shell 按 App 的 trailing 顺序：搜索占位 → 云槽位 provider）。
 *
 * 边界：只验证「谁可见 / 谁的 ref / 渲染了哪份内容 / 顺序」这些合并点；真机几何由 check-stylesnap 覆盖。
 */
import { readFileSync } from "node:fs";
import { act, type ReactNode, type RefObject } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { SyncPendingSummary, SyncStatus } from "../lib/types";
import { DesktopTopBarLeading } from "./DesktopTopBar";
import type { DesktopWorkspace } from "./desktopTypes";
import { DesktopWorkspaceSlotProvider, topBarLeadingSlotView } from "./desktopWorkspaceSlot";

const nativeMock = vi.hoisted(() => ({
  getSyncStatus: vi.fn(async () => ({ lastResult: null })),
}));
vi.mock("../lib/native", () => ({ native: nativeMock }));

// 261109：+「日记」与「AI 写作」的空间槽位；顶栏内容 = 同步段（空间说明见活动轨）。
const SLOTS: DesktopWorkspace[] = ["library", "quick-notes", "diary", "ai-writing", "tags", "trash", "resources"];
const SYNC: SyncStatus = { phase: "idle", message: "", lastSyncedAt: null, pendingChanges: 0 };
const PENDING: SyncPendingSummary = {
  documents: 0, folders: 0, resources: 0, quickNotes: 0, tags: 0, total: 0, generatedAt: "2026-10-28T00:00:00.000Z",
};
const noop = () => undefined;

interface LeadingRefs {
  sync: RefObject<HTMLButtonElement>;
}

/** 顶栏左侧的全部 props（与 App 传参同形）；共享 ref 两种状态下都传，由组件按槽位决定是否接管。 */
function topBarProps(active: DesktopWorkspace, refs: LeadingRefs) {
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
    onOpenHistory: noop,
    onOpenNote: noop,
  };
}

/** 与 App 同构：每个 keep-alive 工作空间视图，各自顶栏槽位包一层槽位 provider，复用同一个顶栏元素。 */
function Shell({ active, leading }: { active: DesktopWorkspace; leading: ReactNode }) {
  return (
    <div className="app-shell">
      {SLOTS.map((slot) => (
        <div key={slot} className={"workspace-view" + (slot === active ? "" : " workspace-view--hidden")} data-slot={slot}>
          <header className="tab-bar desktop-only" aria-label="顶栏">
            <div className="tabbar-trailing">
              <span className="test-topbar-search" aria-hidden="true" />
              <DesktopWorkspaceSlotProvider workspace={slot}>{leading}</DesktopWorkspaceSlotProvider>
            </div>
          </header>
        </div>
      ))}
    </div>
  );
}

interface MountedShell {
  container: HTMLElement;
  refs: LeadingRefs;
  render: (active: DesktopWorkspace) => Promise<void>;
  unmount: () => Promise<void>;
}

async function mountShell(): Promise<MountedShell> {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root: Root = createRoot(container);
  const refs: LeadingRefs = { sync: { current: null } };
  const render = async (active: DesktopWorkspace): Promise<void> => {
    const leading = <DesktopTopBarLeading {...topBarProps(active, refs)} />;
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

describe("桌面顶栏左侧 4→1（DT-09）", () => {
  it("槽位映射：只有活动空间那一份可见并接管共享 ref", () => {
    expect(topBarLeadingSlotView("library", null)).toEqual({ visible: true, sharedRefs: true });
    for (const active of SLOTS) {
      for (const slot of SLOTS) {
        expect(topBarLeadingSlotView(active, slot)).toEqual({ visible: slot === active, sharedRefs: slot === active });
      }
    }
  });

  it("单一渲染点复用：每个空间一份 trailing（搜索 + 云），leading 为空（空间说明已删除）", async () => {
    const host = await mountShell();
    try {
      for (const active of SLOTS) {
        await host.render(active);
        expect(host.container.querySelectorAll(".tabbar-trailing").length, "顶栏份数：" + active).toBe(SLOTS.length);
        expect(host.container.querySelectorAll(".tabbar-leading").length, "leading 不再放云").toBe(0);
        expect(host.container.querySelectorAll(".toolbar__current-space").length, "空间说明已删除").toBe(0);
        expect(host.container.querySelectorAll(".toolbar__workspace").length).toBe(0);
        expect(host.container.querySelectorAll(".toolbar__space-ico").length).toBe(0);
        expect(host.container.querySelectorAll(".toolbar__menu-wrap").length, "空间菜单触发器已删除").toBe(0);
        // 每个槽位仍是一份完整的顶栏副本（搜索占位之后只剩同步按钮）。
        expect(SLOTS.map((slot) => slotOf(host.container, slot)?.querySelectorAll("button").length)).toEqual(SLOTS.map(() => 1));
      }
    } finally {
      await host.unmount();
    }
  });

  it("云在搜索之后：七个空间 trailing 的 DOM 顺序都是 search → 云按钮", async () => {
    const host = await mountShell();
    try {
      for (const active of SLOTS) {
        await host.render(active);
        const trailing = slotOf(host.container, active)?.querySelector(".tabbar-trailing");
        expect(trailing, "trailing 槽：" + active).not.toBeNull();
        const search = trailing!.querySelector(".test-topbar-search");
        const cloud = trailing!.querySelector("[data-sync-status-button]");
        expect(search, "搜索占位：" + active).not.toBeNull();
        expect(cloud, "云按钮：" + active).not.toBeNull();
        expect(search!.compareDocumentPosition(cloud!) & Node.DOCUMENT_POSITION_FOLLOWING, "搜索在云之前：" + active).toBeTruthy();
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
        const activeSlot = slotOf(host.container, active);
        expect(activeSlot, "活动槽位必须存在：" + active).not.toBeNull();
        expect(host.refs.sync.current, "活动槽位的同步按钮锚点：" + active).not.toBeNull();
        expect(activeSlot!.contains(host.refs.sync.current)).toBe(true);
        for (const other of SLOTS.filter((slot) => slot !== active)) {
          expect(slotOf(host.container, other)?.contains(host.refs.sync.current), "隐藏副本不得接管共享 ref：" + other).toBe(false);
        }
      }
    } finally {
      await host.unmount();
    }
  });

  it("切空间即收起旧副本的同步浮窗（非活动副本 visible=false）", async () => {
    const host = await mountShell();
    try {
      await host.render("library");
      await act(async () => { host.refs.sync.current?.click(); });
      expect(document.body.textContent).toContain("数据仅保存在本机");
      await host.render("trash");
      await act(async () => { await new Promise((r) => setTimeout(r, 220)); });
      expect(document.body.textContent).not.toContain("数据仅保存在本机");
    } finally {
      await host.unmount();
    }
  });

  it("棘轮：App 只剩一个 DesktopTopBarLeading 渲染点；槽位 provider 只在 trailing helper 里模板化一次", () => {
    const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
    const app = read("../App.tsx");
    expect(app.match(/<DesktopTopBarLeading\b/g)?.length ?? 0).toBe(1);
    expect(app.match(/<DesktopWorkspaceSlotProvider\b/g)?.length ?? 0).toBe(1);
    expect(app).not.toMatch(/topbarLeading=/);
    expect(app).not.toContain('className="tabbar-leading"');
    expect(read("./DesktopLibrary.tsx")).not.toContain("DesktopWorkspaceSlotProvider");
    expect(read("./DesktopQuickNotes.tsx")).not.toContain("DesktopWorkspaceSlotProvider");
    expect(read("../features/aiWriting/AiWritingWorkspace.tsx")).not.toContain("DesktopWorkspaceSlotProvider");
    expect(read("../features/aiWriting/AiWritingWorkspace.tsx")).not.toContain("desktop/desktopWorkspaceSlot");
  });
});
