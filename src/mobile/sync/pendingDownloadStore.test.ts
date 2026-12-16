// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { S3V3_POINTER_KEY, type S3v3Pointer } from "../../core/s3v3/protocol/index";
import { isDownloadPending, readPendingDownloads, settlePendingDownloads, subscribePendingDownloads } from "./pendingDownloadStore";

const mocks = vi.hoisted(() => ({ cloud: vi.fn(), get: vi.fn(), baseline: vi.fn() }));
vi.mock("../bridge/sync", () => ({ mobileCloudContext: mocks.cloud }));
vi.mock("../bridge/context", () => ({ ensureDb: async () => ({}) }));
vi.mock("../v3/s3v3Remote", () => ({ getMobileS3v3RemoteCached: () => ({ get: mocks.get }) }));
vi.mock("../data/v3BaselineFile", () => ({ readBaselineForPendingUploads: mocks.baseline }));

const settings = { endpoint: "https://example.test", bucket: "notes", prefix: "", region: "test" };
const before = { epoch: "49204912-e01b-4076-8122-bdd43af863a1", generation: 2, lakeCommit: "a".repeat(64), quickNotesCommit: "b".repeat(64) };
const pointer: S3v3Pointer = { v: 4, epoch: before.epoch, generation: 3, createdAt: "2026-12-16T00:00:00Z",
  lake: { commit: before.lakeCommit }, quickNotes: { commit: "c".repeat(64) } };
let unsubscribe: (() => void) | undefined;
afterEach(() => {
  unsubscribe?.();
  unsubscribe = undefined;
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("移动云端待下载", () => {
  it("比较同一血缘的两个索引，排除仅代数变化和异常回滚", () => {
    expect(isDownloadPending(pointer, before)).toBe(true);
    expect(isDownloadPending({ ...pointer, quickNotes: { commit: before.quickNotesCommit } }, before)).toBe(false);
    expect(isDownloadPending({ ...pointer, generation: 1 }, before)).toBe(false);
    expect(isDownloadPending({ ...pointer, epoch: "other" }, before)).toBe(false);
  });

  it("第 59 分钟回到前台立即查看，下一次定时查看从这次重新计时", async () => {
    vi.useFakeTimers();
    let visibility: DocumentVisibilityState = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    mocks.cloud.mockResolvedValue({ cfg: settings, state: "manual" });
    mocks.baseline.mockResolvedValue(before);
    mocks.get.mockResolvedValue(new TextEncoder().encode(JSON.stringify(pointer)));
    unsubscribe = subscribePendingDownloads(() => {});
    await vi.waitFor(() => expect(readPendingDownloads()).toBe(true));
    expect(mocks.get.mock.calls).toEqual([[S3V3_POINTER_KEY]]);

    await vi.advanceTimersByTimeAsync(59 * 60_000);
    visibility = "hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    visibility = "visible";
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(2));

    await vi.advanceTimersByTimeAsync(60_000);
    expect(mocks.get).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(59 * 60_000);
    await vi.waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(3));
    expect(mocks.get.mock.calls.every(([key]) => key === S3V3_POINTER_KEY)).toBe(true);
    settlePendingDownloads();
    expect(readPendingDownloads()).toBe(false);
  });

  it("关闭云同步时跳过远端检查", async () => {
    mocks.cloud.mockResolvedValue({ cfg: settings, state: "offline" });
    unsubscribe = subscribePendingDownloads(() => {});
    await vi.waitFor(() => expect(mocks.cloud).toHaveBeenCalledTimes(1));
    expect(mocks.get).not.toHaveBeenCalled();
    expect(readPendingDownloads()).toBe(false);
  });
});
