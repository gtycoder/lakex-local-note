// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { targetKeyOf } from "../../core/firstEncounter";
import { clearPendingEncounter, readPendingEncounter, writePendingEncounter } from "./pendingEncounter";

const targetKey = targetKeyOf({ endpoint: "https://s3.example.test", region: "r", bucket: "b", prefix: "p" })!;

describe("首次相遇选择持久化（断点续传）", () => {
  beforeEach(() => localStorage.clear());

  it("读回已受理选择，完成时可清除", () => {
    const choice = { mode: "cloud-wins", targetKey } as const;
    writePendingEncounter(choice);
    expect(readPendingEncounter()).toEqual(choice);
    clearPendingEncounter();
    expect(readPendingEncounter()).toBeUndefined();
  });

  it("旧键可能写自未受理任务，不用于续传", () => {
    localStorage.setItem("lakex-local-notes-mobile.pending-first-encounter", JSON.stringify({ mode: "smart", targetKey }));
    expect(readPendingEncounter()).toBeUndefined();
  });
});
