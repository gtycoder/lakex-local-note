// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import { targetKeyOf } from "../../core/firstEncounter.js";
import { CLOUD_SYNC_ENABLE_NEED_UNCONFIGURED, CLOUD_SYNC_ENABLE_NEED_VERIFIED } from "../../core/cloudSyncGate";

const mocks = vi.hoisted(() => ({
  getS3Settings: vi.fn(),
  readSyncSettings: vi.fn(),
  writeSyncSettings: vi.fn(),
  confirmMobile: vi.fn(),
  showToast: vi.fn(),
  hideToast: vi.fn(),
  beginSyncBubble: vi.fn(),
  settleSyncBubble: vi.fn(),
  report: vi.fn(),
  isS3ConfigVerified: vi.fn(),
  syncNow: vi.fn(),
}));

vi.mock("../bridge", () => ({ bridge: { getS3Settings: mocks.getS3Settings, syncNow: mocks.syncNow } }));
vi.mock("../ui/ConfirmDialog", () => ({ confirmMobile: mocks.confirmMobile }));
vi.mock("../ui/toastBus", () => ({ showToast: mocks.showToast, hideToast: mocks.hideToast }));
vi.mock("./syncSettingsStore", () => ({ readSyncSettings: mocks.readSyncSettings, writeSyncSettings: mocks.writeSyncSettings }));
vi.mock("./syncBubble", () => ({ beginSyncBubble: mocks.beginSyncBubble, settleSyncBubble: mocks.settleSyncBubble, SYNC_BUBBLE_ID: "sync-bubble" }));
vi.mock("../lib/reportMobileActionError", () => ({ reportMobileActionError: mocks.report }));
vi.mock("../../lib/s3VerificationStore", () => ({ isS3ConfigVerified: mocks.isS3ConfigVerified }));
vi.mock("../../lib/nativeErrors", () => ({ getNativeErrorMessage: (error: unknown) => (error as Error).message }));
vi.mock("../bridge/context", () => ({ ensureDb: vi.fn(async () => null) }));
vi.mock("./syncResumeMarker", () => ({ clearSyncInterrupted: vi.fn(async () => undefined) }));

import { cancelEncounter, chooseEncounter, requestManualSync } from "./manualSync";
import { getPendingEncounterFacts, setPendingEncounterFacts } from "./encounterStore";
import { readPendingEncounter } from "./pendingEncounter";

const S3 = {
  endpoint: "https://s3.example.com", region: "r", bucket: "b", prefix: "p", accessKeyId: "ak", secretAccessKey: "sk", forcePathStyle: false,
};
const SYNC_OFF = { enabled: false, autoMode: "manual", autoIntervalMinutes: 15 };
const SYNC_ON = { enabled: true, autoMode: "manual", autoIntervalMinutes: 15 };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  cancelEncounter();
  mocks.getS3Settings.mockResolvedValue(S3);
  mocks.readSyncSettings.mockReturnValue(SYNC_ON);
  mocks.isS3ConfigVerified.mockReturnValue(true);
  mocks.confirmMobile.mockResolvedValue(true);
  mocks.syncNow.mockResolvedValue({ message: "同步完成" });
});

describe("右上角统一同步入口", () => {
  it("未配置 S3 ⇒ 只提示，不开启也不发请求", async () => {
    mocks.getS3Settings.mockResolvedValue(null);
    await requestManualSync();
    expect(mocks.showToast).toHaveBeenCalledWith(CLOUD_SYNC_ENABLE_NEED_UNCONFIGURED, { type: "error" });
    expect(mocks.syncNow).not.toHaveBeenCalled();
    expect(mocks.writeSyncSettings).not.toHaveBeenCalled();
  });

  it("已配置但未测试通过、云同步关闭 ⇒ 不弹开启确认，不联网", async () => {
    mocks.readSyncSettings.mockReturnValue(SYNC_OFF);
    mocks.isS3ConfigVerified.mockReturnValue(false);
    await requestManualSync();
    expect(mocks.confirmMobile).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith(CLOUD_SYNC_ENABLE_NEED_VERIFIED, { type: "error" });
    expect(mocks.writeSyncSettings).not.toHaveBeenCalled();
    expect(mocks.syncNow).not.toHaveBeenCalled();
  });

  it("已配置且测试通过、云同步关闭 ⇒ 弹窗确认后开启并立即同步", async () => {
    mocks.readSyncSettings.mockReturnValue(SYNC_OFF);
    await requestManualSync();
    expect(mocks.confirmMobile).toHaveBeenCalledWith(expect.objectContaining({ title: "开启 S3 云同步？" }));
    expect(mocks.writeSyncSettings).toHaveBeenCalledWith({ ...SYNC_OFF, enabled: true });
    expect(mocks.syncNow).toHaveBeenCalledTimes(1);
  });

  it("确认框取消 ⇒ 不开同步、不联网", async () => {
    mocks.readSyncSettings.mockReturnValue(SYNC_OFF);
    mocks.confirmMobile.mockResolvedValue(false);
    await requestManualSync();
    expect(mocks.writeSyncSettings).not.toHaveBeenCalled();
    expect(mocks.syncNow).not.toHaveBeenCalled();
  });

  it("首次相遇 ⇒ 即使配置已换，选择仍随原弹窗的云端目标提交", async () => {
    mocks.readSyncSettings.mockReturnValue(SYNC_ON);
    const facts = { localNotes: 0, cloudNotes: 114, overlapNotes: 0, targetKey: targetKeyOf(S3)! };
    mocks.syncNow.mockRejectedValueOnce(new Error(JSON.stringify(facts)));
    await requestManualSync();
    expect(getPendingEncounterFacts()).toEqual(facts);
    expect(mocks.settleSyncBubble).toHaveBeenCalledWith("首次同步：请选择合并方式", { preferFallback: true, type: "info" });
    expect(mocks.syncNow).toHaveBeenCalledTimes(1);

    mocks.getS3Settings.mockResolvedValue({ ...S3, prefix: "B" });
    await chooseEncounter({ mode: "smart", targetKey: facts.targetKey });
    expect(getPendingEncounterFacts()).toBeNull();
    expect(mocks.syncNow).toHaveBeenCalledTimes(2);
    expect(mocks.syncNow).toHaveBeenLastCalledWith({ mode: "smart", targetKey: facts.targetKey });
    expect(readPendingEncounter()).toBeUndefined();
  });
  it("一次手动执行仍在途时，拒绝的选择不会交给桥或流入下一次调用", async () => {
    const { promise, resolve } = Promise.withResolvers<{ message: string }>();
    mocks.syncNow.mockReturnValueOnce(promise);
    const running = requestManualSync();
    await vi.waitFor(() => expect(mocks.syncNow).toHaveBeenCalledTimes(1));
    const targetKey = targetKeyOf(S3)!;
    setPendingEncounterFacts({ localNotes: 1, cloudNotes: 2, overlapNotes: 0, targetKey });
    await chooseEncounter({ mode: "cloud-wins", targetKey });
    expect(mocks.syncNow).toHaveBeenCalledTimes(1);
    expect(readPendingEncounter()).toBeUndefined();

    resolve({ message: "同步完成" });
    await running;
    await requestManualSync();
    expect(mocks.syncNow).toHaveBeenLastCalledWith(undefined);
  });
});
