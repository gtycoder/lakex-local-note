/**
 * 移动端手动同步的唯一入口（261215 用户裁决）：
 *  - 设置页不再有「立即同步」；所有手动同步只从页面右上角云图标触发；
 *  - 未配置 / 未测试通过 ⇒ 只提示（不开启云同步，也不发请求）；
 *  - 已配置且测试通过、云同步关闭 ⇒ 弹窗确认「是否开启 S3 云同步」，确认后才开启并同步；
 *  - 首次同步命中「云端首次相遇」⇒ 全局弹窗选择合并方式，随本次请求交给同步桥；
 *    已受理的同目标轮次中断后沿用该选择。
 *  - 结果气泡统一走 syncBubble（首页/工作区两个入口不再各自建气泡）。
 * 数据刷新由 syncProgressStore 的 apply/收尾信号广播（不依赖触发入口）；同步本身仍由 bridge.syncNow 执行。
 */
import { bridge } from "../bridge";
import { confirmMobile } from "../ui/ConfirmDialog";
import { showToast, hideToast } from "../ui/toastBus";
import { writeSyncSettings, readSyncSettings } from "./syncSettingsStore";
import { cloudSyncEnableGate, CLOUD_SYNC_ENABLE_NEED_UNCONFIGURED } from "../../core/cloudSyncGate";
import { parseEncounterFacts, type FirstEncounterChoice } from "../../core/firstEncounter.js";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import { isS3ConfigVerified } from "../../lib/s3VerificationStore";
import { reportMobileActionError } from "../lib/reportMobileActionError";
import { beginSyncBubble, settleSyncBubble, SYNC_BUBBLE_ID } from "./syncBubble";
import { ensureDb } from "../bridge/context";
import { clearSyncInterrupted } from "./syncResumeMarker";
import { getPendingEncounterFacts, setPendingEncounterFacts } from "./encounterStore";

let manualInFlight = false;
let syncInFlight = false;

/** 真正跑一轮同步 + 气泡收尾 + 首次相遇弹窗（不含开启闸门）。 */
async function runSyncNow(choice?: FirstEncounterChoice): Promise<void> {
  if (syncInFlight) {
    if (choice) showToast("同步正在进行中，请等待本次同步完成");
    return;
  }
  syncInFlight = true;
  beginSyncBubble();
  try {
    const result = await bridge.syncNow(choice);
    settleSyncBubble(result.message || "已同步");
  } catch (error) {
    const message = getNativeErrorMessage(error);
    const facts = parseEncounterFacts(message);
    if (facts) {
      // 不是同步失败：等用户选合并方式。气泡明确换成提示，避免与「同步失败」混淆。
      settleSyncBubble("首次同步：请选择合并方式", { preferFallback: true, type: "info" });
      setPendingEncounterFacts(facts);
      return;
    }
    reportMobileActionError("同步", error);
    settleSyncBubble("同步失败：" + message);
  } finally {
    syncInFlight = false;
  }
}

/** 右上角云图标唯一入口：配置/测试闸门 → 必要时确认开启云同步 → 同步。 */
export async function requestManualSync(): Promise<void> {
  if (manualInFlight) {
    showToast("正在同步…", { id: SYNC_BUBBLE_ID, timeout: 0 });
    return;
  }
  manualInFlight = true;
  try {
    const s3 = await bridge.getS3Settings().catch(() => null);
    const cfg = readSyncSettings();
    if (!s3) {
      showToast(CLOUD_SYNC_ENABLE_NEED_UNCONFIGURED, { type: "error" });
      return;
    }
    if (!cfg.enabled) {
      // 261114 闸门：必须配置且连接测试通过；未通过只提示，不下发 enabled。
      const gate = cloudSyncEnableGate({ configured: true, verified: isS3ConfigVerified(s3) });
      if (!gate.allowed) {
        showToast(gate.message, { type: "error" });
        return;
      }
      const ok = await confirmMobile({
        title: "开启 S3 云同步？",
        body: "当前 S3 已配置且连接测试通过。是否开启云同步并立即同步？",
        confirmText: "开启并同步",
      });
      if (!ok) return;
      writeSyncSettings({ ...cfg, enabled: true });
    }
    await runSyncNow();
  } finally {
    manualInFlight = false;
  }
}

/** 将弹窗对应目标的合并方式交给本次同步。 */
export async function chooseEncounter(choice: FirstEncounterChoice): Promise<void> {
  if (getPendingEncounterFacts()?.targetKey !== choice.targetKey) return;
  setPendingEncounterFacts(null);
  await runSyncNow(choice);
}

export function cancelEncounter(): void {
  setPendingEncounterFacts(null);
  hideToast(SYNC_BUBBLE_ID);
  // 用户主动取消：清掉续传标记，避免下次进入自动续拉又弹同一个询问。
  void (async () => {
    try { await clearSyncInterrupted(await ensureDb()); } catch { /* 标记清理失败：下一轮还会问，不丢数据 */ }
  })();
}

/** 自动续拉/回前台命中首次相遇时，同样挂出全局合并弹窗（自动同步的后台路径不调用）。 */
export function presentEncounterFromError(error: unknown): boolean {
  const facts = parseEncounterFacts(getNativeErrorMessage(error));
  if (!facts) return false;
  setPendingEncounterFacts(facts);
  return true;
}
