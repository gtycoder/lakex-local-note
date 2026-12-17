import { describe, expect, it } from "vitest";
import { localTrashRetention, trashRetentionView } from "./trashPolicy";

describe("shared trash retention: empty cloud policy falls back to the local default", () => {
  it("an S3 target with no confirmed/pending policy shows 90, not 0", () => {
    expect(trashRetentionView(90, {})).toEqual({ days: 90, shared: true, pending: false });
    expect(localTrashRetention(90, true, {})).toEqual({ days: 90, cloudDeletedOnly: true });
  });

  it("a confirmed policy (including an explicit 0) still wins", () => {
    expect(trashRetentionView(90, { confirmed: { days: 0, revision: "a".repeat(64) } }).days).toBe(0);
    expect(localTrashRetention(90, true, { confirmed: { days: 0, revision: "a".repeat(64) } }).days).toBe(0);
    expect(trashRetentionView(90, { confirmed: { days: 30, revision: "b".repeat(64) } }).days).toBe(30);
  });

  it("a pending proposal keeps the local timer off but the view shows the proposed days", () => {
    const pending = { policy: { days: 45, revision: "c".repeat(64) }, expectedRevision: null };
    expect(trashRetentionView(90, { pending })).toEqual({ days: 45, shared: true, pending: true });
    expect(localTrashRetention(90, true, { pending }).days).toBe(0);
  });
});
