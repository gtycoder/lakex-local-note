// 261112 R2-S7：设置页「history」分组（纯搬移自 SettingsPanel.tsx；只改文件位置，不改任何设置项/文案）。
import type { SettingsPanelContext } from "../useSettingsPanelScope";
import { Group, Block, Item, NumField } from "../../../ui/settingsPrimitives";
import { History, Trash } from "lucide-react";
import { formatBytes } from "../../../../lib/formatBytes";
import { formatDateTime } from "../../../../core/dateFormat";

export function HistorySection({ c }: { c: SettingsPanelContext }) {
  const { hist, histCfg, histText, lastCleanup, runCleanup, saveHistCfg, stats, statsError, reloadStats } = c;
  return (
    <>
              <>
                <Group title="历史快照" icon={<History size={16} />}>
                  <Block itemId="history-stats">
                    <div className="config-stats">
                      <span>快照 <strong>{stats ? stats.snapshotCount : "—"}</strong> 份</span>
                      <span>{stats ? formatBytes(stats.totalBytes) : statsError ? "统计读取失败" : "统计中…"}</span>
                      {lastCleanup && <span>上次清理 {formatDateTime(new Date(lastCleanup.at))}，{lastCleanup.deletedSnapshots} 份，{formatBytes(lastCleanup.freedBytes)}</span>}
                    </div>
                    <div className="config-block__actions">
                      <button className="ln-btn ln-btn--outlined ln-btn--danger-text" onClick={() => void runCleanup()} disabled={hist.busy}><Trash size={14} /> {hist.busy ? "清理中…" : "立即清理"}</button>
                    </div>
                    {statsError && (
                      <div className="block__text" role="alert">
                        读取历史统计失败：{statsError}
                        <button type="button" className="ln-btn ln-btn--secondary ln-btn--compact" onClick={() => reloadStats()}>重试</button>
                      </div>
                    )}
                    {histText && <div className="block__text">{histText}</div>}
                  </Block>
                  {histCfg && (
                    <>
                      <Item itemId="history-max-snapshots"><NumField label="每文档上限" min={20} max={1000} value={histCfg.maxSnapshots} onSave={(v) => saveHistCfg({ maxSnapshots: v })}  floor={1} fallback={100} /></Item>
                      <Item itemId="history-retention-days"><NumField label="保留天数" min={1} max={365} value={histCfg.retentionDays} onSave={(v) => saveHistCfg({ retentionDays: v })}  floor={1} fallback={30} /></Item>
                      <Item itemId="history-cleanup-interval"><NumField label="定期清理（小时）" min={0} max={720} value={histCfg.cleanupIntervalHours} onSave={(v) => saveHistCfg({ cleanupIntervalHours: v })}  floor={0} fallback={24} /></Item>
                      <Item itemId="history-snapshot-interval"><NumField label="自动快照（分钟）" min={0} max={1440} value={histCfg.snapshotIntervalMinutes} onSave={(v) => saveHistCfg({ snapshotIntervalMinutes: v })}  floor={0} fallback={10} /></Item>
                    </>
                  )}
                </Group>
              </>
    </>
  );
}
