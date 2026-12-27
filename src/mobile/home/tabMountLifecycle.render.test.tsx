// @vitest-environment jsdom
/** 首页 tab keep-alive 生命周期：未访问的重型 tab 不挂载；访问后保留 DOM（滚动/状态不丢）。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  readQuickNote: vi.fn(async () => null),
  showToast: vi.fn(),
  listNoteTagLinks: vi.fn(async () => ({})),
  setQuickNoteTags: vi.fn(async () => undefined),
  setNoteTags: vi.fn(async () => undefined),
  batchNotes: vi.fn(async () => ({ ok: true, results: [], summary: { total: 0, done: 0, failed: 0 } })),
}));
vi.mock("../bridge", () => ({
  bridge: {
    readQuickNote: mocks.readQuickNote,
    listNoteTagLinks: mocks.listNoteTagLinks,
    setQuickNoteTags: mocks.setQuickNoteTags,
    setNoteTags: mocks.setNoteTags,
    batchNotes: mocks.batchNotes,
  },
}));
vi.mock("../ui/ConfirmDialog", () => ({ confirmMobile: vi.fn(async () => true) }));
vi.mock("../ui/toastBus", () => ({ showToast: mocks.showToast, hideToast: () => undefined }));
vi.mock("../diary/DiaryPage", async () => {
  const React = await import("react");
  return { DiaryPage: () => React.createElement("div", { "data-marker": "diary-page" }) };
});
vi.mock("../tags/TagsHomeTab", async () => {
  const React = await import("react");
  return { TagsHomeTab: () => React.createElement("div", { "data-marker": "tags-page" }) };
});
vi.mock("@tanstack/react-virtual", () => ({
  useVirtualizer: () => ({ getVirtualItems: () => [], getTotalSize: () => 0, measure: () => undefined, measureElement: () => undefined, scrollToIndex: () => undefined }),
}));

import { HomePage } from "./HomePage";

class ResizeObserverStub { observe(): void {} disconnect(): void {} unobserve(): void {} }
class IntersectionObserverStub { observe(): void {} disconnect(): void {} unobserve(): void {} takeRecords(): IntersectionObserverEntry[] { return []; } }

let host: HTMLDivElement;
let root: Root;

const T = "2026-11-01T00:00:00.000Z";

async function renderHome(tab: "quick" | "library" | "tags" | "ai" | "diary"): Promise<void> {
  await act(async () => {
    root.render(
      <HomePage
        tab={tab}
        notebooks={[]}
        notes={[]}
        quickNotes={[]}
        tagDirectory={[]}
        docCounts={{}}
        onTabChange={() => undefined}
        onOpenNotebook={() => undefined}
        onOpenNote={() => undefined}
        onOpenQuickNote={() => undefined}
        onTagsChanged={async () => undefined}
        onOpenDrawer={() => undefined}
        onOpenSearch={() => undefined}
        onCreateNotebook={() => undefined}
        onCreateNote={() => undefined}
        onTreeChanged={async () => undefined}
        onQuickNotesChanged={async () => undefined}
        onQuickNoteTagsChanged={async () => undefined}
      />,
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

const marker = (name: string) => host.querySelector<HTMLElement>(`[data-marker="${name}"]`);

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  vi.stubGlobal("IntersectionObserver", IntersectionObserverStub);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  expect(T).toBeTruthy();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe("首页 tab 挂载生命周期（261227）", () => {
  it("未访问的标签/日记不挂载；首次访问才挂载，切走后保留 DOM 且非活动页 inert", async () => {
    await renderHome("quick");
    expect(marker("tags-page")).toBeNull();
    expect(marker("diary-page")).toBeNull();

    await renderHome("diary");
    expect(marker("diary-page")).not.toBeNull();
    expect(marker("tags-page")).toBeNull();

    await renderHome("tags");
    expect(marker("tags-page")).not.toBeNull();
    expect(marker("diary-page")).not.toBeNull();

    await renderHome("quick");
    expect(marker("tags-page")).not.toBeNull();
    expect(marker("diary-page")).not.toBeNull();
    const panes = [...host.querySelectorAll<HTMLElement>(".mobile-tab-pane")];
    expect(panes).toHaveLength(5);
    expect(panes[0].hasAttribute("inert")).toBe(false);
    expect(panes[2].hasAttribute("inert")).toBe(true);
    expect(panes[4].hasAttribute("inert")).toBe(true);
  });
});
