import { Suspense, lazy, useState } from "react";
import { Palette, Info, Archive, HardDrive } from "lucide-react";
import { Group, Item, NumField } from "../ui/settingsPrimitives";
import type { AppSettings } from "../../lib/settings";
import type { HistoryMobileSettings } from "../bridge";
import type { useSettingsSectionData } from "./useSettingsSectionData";
import { HISTORY_SETTINGS_DEFAULTS } from "../../core/settingsDefaults";
import { formatBytes } from "../../lib/formatBytes";
import { formatCrashEntries, readCrashLog } from "../lib/crashLog";
import { formatDiaryWarnings, readDiaryWarnings } from "../lib/diaryWarnLog";
import { readSyncStatus } from "../sync/syncStatusStore";
import { buildMobileDiagnosticsReport } from "../lib/diagnosticsReport";
import { bridge } from "../bridge";
import { showToast } from "../ui/toastBus";
import { UpdateCenterSection } from "./UpdateCenterSection";
import { themesForPlatform, themeShortLabel } from "../../lib/themes";

// 皮肤管理（导入/设计/卸载）懒加载：校验器与设计器不进 mobile entry 静态图。
const MobileSkinPackSheet = lazy(() => import("./MobileSkinPackSheet"));

export function AppearanceSettingsSection({ settings, update }: { settings: AppSettings; update(patch: Partial<AppSettings>): void }) {
  const themes = themesForPlatform("mobile");
  const [packsOpen, setPacksOpen] = useState(false);
  return (
            <>
            <Group>
              {/* 261227：外观入口升级为「皮肤」；经典四套与新三套共用同一选择器，OLED 保留为深色的纯黑档。 */}
              <Item itemId="appearance-theme" name="皮肤" icon={<Palette size={16} />} tone="#b9822f" stacked>
                <div className="mb-chip-row" role="radiogroup" aria-label="皮肤">
                  {themes.map((theme) => {
                    const active = settings.theme === theme.id && !(theme.id === "dark" && settings.oled);
                    return (
                      <button key={theme.id} type="button" role="radio" aria-checked={active}
                        className={"mb-chip" + (active ? " is-on" : "")}
                        onClick={() => update({ theme: theme.id, oled: false })}>{themeShortLabel(theme)}</button>
                    );
                  })}
                  <button type="button" role="radio" aria-checked={settings.theme === "dark" && settings.oled}
                    aria-label="纯黑（OLED）" className={"mb-chip" + (settings.theme === "dark" && settings.oled ? " is-on" : "")}
                    onClick={() => update({ theme: "dark", oled: true })}>纯黑</button>
                </div>
              </Item>
              <Item itemId="appearance-skin-packs" name="皮肤管理" desc="导入、设计或卸载自定义皮肤包；内置皮肤不可卸载。" icon={<Palette size={16} />} tone="#b9822f">
                <button type="button" className="mb-btn mb-btn--outlined" onClick={() => setPacksOpen(true)}>管理</button>
              </Item>
            </Group>
            {packsOpen && (
              <Suspense fallback={null}>
                <MobileSkinPackSheet open currentTheme={settings.theme} currentOled={settings.oled}
                  onSelect={(theme, oled) => update({ theme, oled })} onClose={() => setPacksOpen(false)} />
              </Suspense>
            )}
            </>
  );
}
export function HistorySettingsSection({ hist, updateHist }: { hist: HistoryMobileSettings; updateHist(patch: Partial<HistoryMobileSettings>): void }) {
  return (
            <Group>
              <Item itemId="history-max-snapshots" name="每文档快照上限" desc="超过上限时只保留最新快照。">
                <NumField label="每文档快照上限" value={hist.maxSnapshots} min={1} max={500} floor={1} fallback={100} onSave={(n) => updateHist({ maxSnapshots: n })} />
              </Item>
              <Item itemId="history-retention-days" name="保留天数" desc="超过天数的快照会自动清理。">
                <NumField label="保留天数" value={hist.retentionDays} min={1} max={365} floor={1} fallback={30} onSave={(n) => updateHist({ retentionDays: n })} />
              </Item>
              {/* 261113 用户点单：顺序对齐桌面 HistorySection（每文档上限 → 保留天数 → 定期清理 → 自动快照）。 */}
              <Item itemId="history-cleanup-interval" name="定期清理间隔（小时）" desc="0 = 不自动清理。">
                <NumField label="定期清理间隔" value={hist.cleanupIntervalHours} min={0} max={168} floor={0} fallback={24} onSave={(n) => updateHist({ cleanupIntervalHours: n })} />
              </Item>
              <Item itemId="history-snapshot-interval" name="自动快照间隔（分钟）" desc="0 = 关闭自动快照。">
                <NumField label="自动快照间隔" value={hist.snapshotIntervalMinutes} min={0} max={1440} floor={0} fallback={HISTORY_SETTINGS_DEFAULTS.snapshotIntervalMinutes} onSave={(n) => updateHist({ snapshotIntervalMinutes: n })} />
              </Item>
            </Group>
  );
}
export function AboutSettingsSection({ appInfo }: { appInfo: ReturnType<typeof useSettingsSectionData>["appInfo"] }) {
  return (
            <>
            <UpdateCenterSection appInfo={appInfo} />

            <Group title="关于" icon={<Info size={16} />}>
                <div className="mb-set-block">
                  <div className="mb-set-block__name">{appInfo?.name ?? "LakexLocalNote"}</div>
                  <div className="mb-set-item__desc">版本 {appInfo?.version ?? "…"}（构建 {appInfo?.build ?? "…"}）</div>
                  <div className="mb-set-item__desc">平台：{appInfo?.platform === "web" ? "Web 预览" : "Android"}</div>
                  <div className="mb-set-item__desc">本地优先：正文、附件等数据均保存在本机，S3 仅用于多端同步。</div>
                  <div className="mb-set-item__desc">Lake 为语雀闭源组件；本项目与语雀、蚂蚁无关，未取得官方分发授权。详见 NOTICE。</div>
                  <div className="mb-set-item__desc">字体：MiSans、JetBrains Mono；许可信息见 NOTICE。</div>
                </div>
            </Group>
            </>
  );
}

export function CacheCleanupSection({ cacheSummary, cacheMsg, clearCache }: { cacheSummary: ReturnType<typeof useSettingsSectionData>["cacheSummary"]; cacheMsg: ReturnType<typeof useSettingsSectionData>["cacheMsg"]; clearCache: ReturnType<typeof useSettingsSectionData>["clearCache"] }) {
  return (
            <Group title="清理缓存" icon={<HardDrive size={16} />}>
                <div className="mb-set-block">
                  <div className="mb-set-item__desc">清理搜索缓存与临时文件；不会删除正文、附件、历史、回收站或未同步修改。</div>
                  {cacheSummary && (
                    <div className="mb-set-stats">
                      <span>已下载资源（保留）：{cacheSummary.downloadableAssetBytes} 项</span>
                      <span>待上传（保留）：{cacheSummary.pendingUploadBytes} 项</span>
                    </div>
                  )}
                  <div className="mb-set-block__actions">
                    <button className="mb-btn mb-btn--outlined" onClick={() => void clearCache()}>清理缓存</button>
                  </div>
                  {cacheMsg && <div className="mb-set-item__desc">{cacheMsg}</div>}
                </div>
            </Group>
  );
}

export function DataDiagnosticsSection({ appInfo, diag }: { appInfo: ReturnType<typeof useSettingsSectionData>["appInfo"]; diag: ReturnType<typeof useSettingsSectionData>["diagnostics"] }) {
  if (!diag) return null;
  const copyDiagnosticReport = async (): Promise<void> => {
    try {
      // 最近 3 轮 v3 同步诊断（设备本地）：拉取失败仍导出其余诊断，不阻断复制。
      const syncReports = await bridge.getSyncDiagnostics().catch(() => []);
      const report = buildMobileDiagnosticsReport({
        appInfo,
        diagnostics: diag,
        environment: typeof navigator === "undefined" ? undefined : {
          userAgent: navigator.userAgent,
          language: navigator.language,
          online: navigator.onLine,
        },
        crashes: readCrashLog(10),
        diaryWarnings: readDiaryWarnings(10),
        syncStatus: readSyncStatus(),
        syncReports,
      });
      await navigator.clipboard.writeText(JSON.stringify(report, null, 2));
      showToast("诊断报告已复制");
    } catch {
      showToast("复制失败，请记录屏幕上的错误信息", { type: "error" });
    }
  };
  return (
            <Group title="数据诊断" icon={<Info size={16} />}>
                <div className="mb-set-block mb-set-block--actions-first">
                    <div className="mb-set-stats">
                      <span><strong>文档</strong> {diag.noteCount}</span>
                      <span><strong>分组</strong> {diag.folderCount}</span>
                      <span><strong>小记</strong> {diag.quickNoteCount}</span>
                      <span><strong>资源</strong> {diag.resourceCount}</span>
                      <span><strong>孤儿</strong> {diag.orphanCount}</span>
                      <span><strong>待回收</strong> {diag.gcPendingCount}</span>
                      <span><strong>快照</strong> {diag.snapshotCount}</span>
                      <span><strong>库大小</strong> {formatBytes(diag.dbBytes)}</span>
                    </div>
                    <div className="mb-set-block__actions">
                      <button
                        type="button"
                        className="mb-btn mb-btn--outlined"
                        onClick={() => void copyDiagnosticReport()}
                      >复制诊断报告</button>
                      <button
                        type="button"
                        className="mb-btn mb-btn--outlined"
                        onClick={() => {
                          const lines = [
                            "时间：" + new Date().toISOString(),
                            "应用：" + (appInfo?.name ?? "LakexLocalNote") + " " + (appInfo?.version ?? "?") + "（构建 " + (appInfo?.build ?? "?") + "）",
                            "平台：" + (appInfo?.platform ?? "unknown"),
                            "环境：" + (typeof navigator === "undefined" ? "unknown" : navigator.userAgent),
                            "数据：文档 " + diag.noteCount + " / 分组 " + diag.folderCount + " / 小记 " + diag.quickNoteCount
                              + " / 资源 " + diag.resourceCount + " / 孤儿 " + diag.orphanCount + " / 快照 " + diag.snapshotCount
                              + " / 库 " + diag.dbBytes + " B",
                          ];
                          const crashes = formatCrashEntries(readCrashLog(10));
                          lines.push("", "最近崩溃记录：", ...(crashes.length > 0 ? crashes : ["（无）"]));
                          const diaryWarnings = formatDiaryWarnings(readDiaryWarnings(10));
                          lines.push("", "最近日记告警：", ...(diaryWarnings.length > 0 ? diaryWarnings : ["（无）"]));
                          void navigator.clipboard.writeText(lines.join("\n"))
                            .then(() => showToast("诊断信息已复制"))
                            .catch(() => showToast("复制失败，请记录屏幕上的错误信息", { type: "error" }));
                        }}
                      >复制诊断信息</button>
                    </div>
                  </div>
            </Group>
  );
}

export function UninstallTransferSection({ onOpenBackup }: { onOpenBackup?: () => void }) {
  return (
            <Group title="卸载与换机" icon={<Archive size={16} />}>
                <div className="mb-set-block">
                  <div className="mb-set-block__name">卸载前请先备份</div>
                  <div className="mb-set-item__desc">
                    卸载会删除本机的笔记、附件等数据；未同步的修改也会丢失。换机或重装前，请先导出便携包或确保云同步已完成。
                  </div>
                  <div className="mb-set-item__desc">
                    可在系统卸载确认框中勾选「保留应用数据」；重新安装需使用同一应用来源。
                  </div>
                </div>
                <div className="mb-set-block">
                  <div className="mb-set-block__actions">
                    <button
                      type="button"
                      className="mb-btn mb-btn--outlined"
                      onClick={() => onOpenBackup?.()}
                    >去「迁入迁出」导出便携包</button>
                  </div>
                </div>
            </Group>
  );
}
