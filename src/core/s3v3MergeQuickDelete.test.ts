/** A quick note restore must carry an explicit operation identity. */
import { describe, expect, it } from "vitest";
import type { QuickNoteEntry, QuickNotesIndex } from "./s3v3/protocol/s3v3Index.js";
import { planQuickNotesMerge } from "./s3v3Merge.js";

const quick = (id: string, updatedAt: string, contentHash = "h-" + id): QuickNoteEntry => ({
  id, createdAt: "2026-01-01T00:00:00.000Z", updatedAt, contentHash,
});
const qworld = (items: QuickNoteEntry[]): QuickNotesIndex => ({ v: 3, space: "quickNotes", items, tags: [] });

describe("小记的软删除与显式恢复", () => {
  it("远端显式恢复可覆盖旧删除，设备时钟更早也能恢复", () => {
    const base = qworld([quick("q1", "T1")]);
    const local = qworld([]);              // 本地已删（墓碑在 localDeletes 里）
    const remote = qworld([{ ...quick("q1", "T0"), restoreId: "r".repeat(64) }]);
    const plan = planQuickNotesMerge(base, local, remote, new Set(), new Set(), new Set(["q1"]));
    const item = plan.items.find((i) => i.id === "q1")!;
    expect(item.kind).toBe("download");
    expect(item.applyRemote).toBe(true);
    expect(item.uploadLocal).toBe(false);
  });

  it("普通改动即使更新时间更晚，也不能撤销删除", () => {
    const base = qworld([quick("q1", "T1")]);
    const local = qworld([]);
    const remote = qworld([quick("q1", "T9")]);
    const plan = planQuickNotesMerge(base, local, remote, new Set(), new Set(), new Set(["q1"]));
    expect(plan.items.find((i) => i.id === "q1")!.kind).toBe("local-delete");
  });
});
