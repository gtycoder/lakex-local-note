// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { QuickNoteDocument } from "../../lib/types";

const api = vi.hoisted(() => ({
  listQuickNotes: vi.fn(),
  listQuickNoteTags: vi.fn(async () => []),
  readQuickNote: vi.fn(),
  onLibraryChanged: vi.fn((_handler: (detail: { channel: string }) => void) => () => undefined),
}));
vi.mock("../../lib/native", () => ({ native: api }));

import { listSummaryOf, useQuickNoteList } from "./useQuickNoteList";

it("目录删除后沿用已预热的正文并更新同一张卡上的标签", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  let list!: ReturnType<typeof useQuickNoteList>;
  const doc: QuickNoteDocument = {
    id: "q1", createdAt: "2026-12-16T10:00:00Z", updatedAt: "2026-12-16T10:00:00Z",
    previewText: "缓存正文", contentHash: "unchanged", imageCount: 0, syncState: "synced", isConflict: false,
    content: { version: 1, text: "缓存正文", body: "<p>缓存正文</p>", images: [],
      tagIds: ["keep", "removed"], tags: ["BUG", "已删标签"] },
  };
  const initial = listSummaryOf(doc);
  api.listQuickNotes.mockResolvedValue([initial]);
  api.readQuickNote.mockResolvedValue(doc);
  const ref = { current: null };
  function Harness() {
    list = useQuickNoteList({ setError: () => undefined, pendingDeleteIdRef: ref });
    return null;
  }
  try {
    await act(async () => { root.render(<Harness />); });
    expect(list.getCachedDetail("q1")?.content.tags).toEqual(["BUG", "已删标签"]);
    const readCount = api.readQuickNote.mock.calls.length;
    api.listQuickNotes.mockResolvedValue([{ ...initial, tagIds: ["keep"], tags: ["BUG"] }]);
    await act(async () => {
      api.onLibraryChanged.mock.lastCall?.[0]({ channel: "delete_quick_note_tag" });
    });
    expect(list.getCachedDetail("q1")?.content).toMatchObject({ body: "<p>缓存正文</p>", tagIds: ["keep"], tags: ["BUG"] });
    expect((await list.ensureDetail("q1"))?.content.tagIds).toEqual(["keep"]);
    expect(api.readQuickNote).toHaveBeenCalledTimes(readCount);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
