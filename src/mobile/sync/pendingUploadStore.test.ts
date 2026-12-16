import { afterEach, describe, expect, it, vi } from "vitest";

const fake = vi.hoisted(() => ({
  hasPendingUploads: vi.fn(),
  ensureDb: vi.fn(async () => ({})),
  mobileCloudContext: vi.fn(async () => ({
    cfg: { endpoint: "https://s3.example.test", bucket: "b", prefix: "p", region: "r" },
    state: "manual",
  })),
}));

vi.mock("../data/pendingUploadRepository", () => ({ hasPendingUploads: fake.hasPendingUploads }));
vi.mock("../bridge/context", () => ({ ensureDb: fake.ensureDb }));
vi.mock("../bridge/sync", () => ({ mobileCloudContext: fake.mobileCloudContext }));

import { invalidatePendingUploads, readPendingUploads, subscribePendingUploads } from "./pendingUploadStore";

const subscriptions: Array<() => void> = [];
const subscribe = (listener: () => void) => {
  const stop = subscribePendingUploads(listener);
  subscriptions.push(stop);
  return stop;
};
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

afterEach(() => {
  subscriptions.splice(0).forEach((stop) => stop());
  vi.clearAllMocks();
});

describe("移动云按钮待上传状态", () => {
  it("首页与工作区共用同一次读取，合并连续的本地提交", async () => {
    fake.hasPendingUploads.mockResolvedValue(false);
    const home = vi.fn();
    const workspace = vi.fn();
    subscribe(home);
    subscribe(workspace);
    await vi.waitFor(() => expect(fake.hasPendingUploads).toHaveBeenCalledTimes(1));

    fake.hasPendingUploads.mockResolvedValue(true);
    invalidatePendingUploads();
    invalidatePendingUploads();
    invalidatePendingUploads();
    await vi.waitFor(() => expect(readPendingUploads()).toBe(true));
    expect(fake.hasPendingUploads).toHaveBeenCalledTimes(2);
    expect(fake.mobileCloudContext).toHaveBeenCalledTimes(1);
    expect(home).toHaveBeenCalledTimes(1);
    expect(workspace).toHaveBeenCalledTimes(1);
  });

  it("小记全屏写作期间不读取，保存并同步结束回首页才取一次", async () => {
    fake.hasPendingUploads.mockResolvedValue(false);
    const stop = subscribe(() => undefined);
    await vi.waitFor(() => expect(fake.hasPendingUploads).toHaveBeenCalledTimes(1));
    stop();
    invalidatePendingUploads();
    await pause(120);
    invalidatePendingUploads();
    await pause(120);
    expect(fake.hasPendingUploads).toHaveBeenCalledTimes(1);
    subscribe(() => undefined);
    await vi.waitFor(() => expect(fake.hasPendingUploads).toHaveBeenCalledTimes(2));
    expect(readPendingUploads()).toBe(false);
  });
});
