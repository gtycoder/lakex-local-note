// 261112 R2-S7：设置页「backup」分组（纯搬移自 SettingsPanel.tsx；只改文件位置，不改任何设置项/文案）。
import type { SettingsPanelContext } from "../useSettingsPanelScope";
import { Group, Block, Switch, Item, NumField } from "../../../ui/settingsPrimitives";
import { Archive, RotateCcw, Download } from "lucide-react";
import { AdaptiveSelect } from "../../../ui/AdaptiveSelect";
import { hostCapabilities } from "../../../../lib/hostCapabilities";
import { HistorySection } from "./HistorySection";

export function BackupSection({ c }: { c: SettingsPanelContext }) {
  const { backup, backupCfg, backupResult, backupText, backupUsageBusy, backupUsageInfo, backupCancelRequested, backupProgressText, cancelBackupNow, cloudOffline, loadBackupUsage, loadPortableStatus, portable, portableCancelRequested, portableProgress, portableProgressText, portableStatusText, cancelPortableExport, revealFolder, runBackup, runBackupNow, runCloudRestore, runPortableExport, runPortableImport, runRestoreFromBackup, runRestoreFromBackupDir, saveBackupCfg } = c;
  return (
    <>
              <>
                <Group title="备份" icon={<Archive size={16} />}>
                  {/* 261116 用户验收：单动作行统一「说明在左、操作在右」（原 descAfter + 左起按钮会留一条空带）。 */}
                  <Item itemId="backup-export" name="整库备份（完整目录）" desc="完整备份工作区（含历史快照与 AI 会话，不限大小）。用于本机留档；跨端迁移请使用便携包。">
                    <button className="ln-btn ln-btn--outlined" onClick={() => void runBackup()} disabled={backup.busy}><Archive size={14} /> {backup.busy ? "备份中…" : "整库备份到…"}</button>
                  </Item>
                  <Block itemId="auto-backup" name="自动备份（仅数据库）" desc="按计划自动备份数据库，不含正文、附件与历史；可通过数据库快照恢复。">
                    {backupCfg ? (
                      <>
                        <Switch itemId="auto-backup-enabled" name="启用自动备份" desc="按备份间隔自动执行；关闭后仍可手动备份。" checked={backupCfg.enabled} onChange={(checked) => saveBackupCfg({ enabled: checked })} />
                        <Item itemId="auto-backup-interval" name="备份间隔" desc="按上次成功备份时间计算。">
                          {/* A13（261115 试点 / 261116 推广）：逐档写盘无害的 2 选项；支持 base-select 用原生，否则同位置退回自研 Select。
                              ⚠️ 原生下拉在闭态按 ↑/↓ 会直接改值并派发 change（这里是「每天/每周」两档，最安全）。 */}
                          <AdaptiveSelect label="备份间隔" value={String(backupCfg.intervalDays)} onChange={(v) => saveBackupCfg({ intervalDays: Number(v) })} options={[
                            { value: "1", label: "每天" }, { value: "7", label: "每周" },
                          ]} />
                        </Item>
                        <Item itemId="auto-backup-keep" name="保留份数" desc="保留最近 N 份，超出删除最旧；总大小上限 300 MB。"><NumField label="保留份数" min={1} max={50} value={backupCfg.keepCount} onSave={(value) => saveBackupCfg({ keepCount: value })} floor={1} fallback={7} /></Item>
                        <div className="config-block__actions">
                          <button className="ln-btn ln-btn--outlined" onClick={() => void runBackupNow()} disabled={backup.busy}>{backup.busy ? "备份中…" : "立即备份数据库"}</button>
                          {backup.busy && (
                            <button className="ln-btn ln-btn--ghost" onClick={() => void cancelBackupNow()} disabled={backupCancelRequested}>{backupCancelRequested ? "正在取消…" : "取消备份"}</button>
                          )}
                        </div>
                        {backup.busy && backupProgressText && <div className="block__text" role="status" aria-live="polite">{backupProgressText}</div>}
                      </>
                    ) : (
                      <div className="config-stats"><span>读取自动备份配置…</span></div>
                    )}
                  </Block>
                  <Block itemId="backup-usage" name="数据库快照占用" desc="查看数据库快照的份数与占用；不提供手动删除。">
                    <div className="config-block__actions">
                      <button className="ln-btn ln-btn--outlined" onClick={() => void loadBackupUsage()} disabled={backupUsageBusy}>{backupUsageBusy ? "统计中…" : "刷新统计"}</button>
                      <button className="ln-btn ln-btn--outlined" onClick={() => void revealFolder("backups")}>打开备份目录</button>
                    </div>
                    <div className="config-stats">
                      <span>{backupUsageInfo.countText}</span>
                      {backupUsageInfo.sizeText && <span>{backupUsageInfo.sizeText}</span>}
                      {backupUsageInfo.limitText && <span>{backupUsageInfo.limitText}</span>}
                      {backupUsageInfo.newestText && <span>{backupUsageInfo.newestText}</span>}
                    </div>
                    {backupUsageInfo.note && (
                      <div className="checks">
                        <div className={"checks__row checks__row--" + (backupUsageInfo.tone === "warn" ? "warn" : "ok")}>{backupUsageInfo.note}</div>
                      </div>
                    )}
                  </Block>
                  <Block itemId="backup-last-result" name="上次数据库备份结果" desc="最近一次备份的结果与失败原因；部分成功表示有部分数据未通过校验。" descAfter>
                    {backupResult ? (
                      <div className="checks">
                        <div className={"checks__row checks__row--" + backupResult.tone}>{backupResult.headline}</div>
                        {backupResult.message && <div className="checks__row">{backupResult.message}</div>}
                        {backupResult.guidance && <div className={"checks__row checks__row--" + backupResult.tone}>{backupResult.guidance}</div>}
                        {backupResult.retry && (
                          <div className="config-block__actions">
                            <button className="ln-btn ln-btn--outlined" onClick={() => void runBackupNow()} disabled={backup.busy}>{backup.busy ? "备份中…" : "立即备份数据库"}</button>
                            {backup.busy && (
                              <button className="ln-btn ln-btn--ghost" onClick={() => void cancelBackupNow()} disabled={backupCancelRequested}>{backupCancelRequested ? "正在取消…" : "取消备份"}</button>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="block__text">还没有备份记录。</div>
                    )}
                  </Block>
                </Group>

                <Group title="恢复" icon={<RotateCcw size={16} />}>
                  <Item itemId="backup-restore-dir" name="从整库备份恢复（完整目录）" desc="用整库备份覆盖当前工作区；原有数据会保留，重启后生效。">
                    <button className="ln-btn ln-btn--outlined" onClick={() => void runRestoreFromBackupDir()} disabled={backup.busy}>选择备份目录…</button>
                  </Item>
                  <Item itemId="backup-import" name="从数据库快照恢复" desc="用数据库快照恢复当前库；原有数据会保留，重启后生效。正文、附件与历史需使用整库备份。">
                    <button className="ln-btn ln-btn--outlined" onClick={() => void runRestoreFromBackup()} disabled={backup.busy}>从备份恢复…</button>
                  </Item>
                  <Item itemId="backup-restore" name="从云端恢复" desc="从云端重新拉取数据，用于换机或修复损坏数据；不会上传本机内容。">
                    <button className="ln-btn ln-btn--outlined ln-btn--danger" onClick={() => void runCloudRestore()} disabled={backup.busy || cloudOffline} title={cloudOffline ? "云同步未启用：不会联网" : undefined}>从云端恢复（换机或数据损坏）…</button>
                  </Item>
                </Group>

                <HistorySection c={c} />

                <Group title="迁入迁出（便携包）" icon={<Download size={16} />}>
                  {/* 261116 用户验收：说明回位到标题下（descAfter 会把说明甩到最后，中间留空带）。 */}
                  <Block itemId="backup-portable-export" name="迁出：导出便携包（.zip.lln）" desc="用于手机与其他电脑之间的迁移。上限 4 GiB；不含历史快照、AI 会话与 S3 密钥；包内笔记未加密，请妥善保管。">
                    <div className="config-block__actions">
                      <button
                        className="ln-btn ln-btn--outlined"
                        onClick={() => void runPortableExport()}
                        disabled={portable.busy || !hostCapabilities().localFileSystem}
                      >
                        {portable.busy ? "导出中…" : "选择目录并导出…"}
                      </button>
                      {portable.busy && (
                        <button className="ln-btn ln-btn--ghost" onClick={() => void cancelPortableExport()} disabled={portableCancelRequested}>{portableCancelRequested ? "正在取消…" : "取消导出"}</button>
                      )}
                      <button className="ln-btn ln-btn--outlined" onClick={() => void loadPortableStatus()} disabled={portable.busy}>刷新状态</button>
                    </div>
                    <div className="config-stats">
                      <span>{portableStatusText}</span>
                    </div>
                    {portableProgress && <div className="block__text">{portableProgressText}</div>}
                    {portable.message && <div className="block__text">{portable.message}</div>}
                  </Block>
                  <Item itemId="backup-portable-import" name="迁入：从便携包导入（覆盖本机）" desc="用便携包覆盖当前工作区；原有数据会保留，重启后生效。历史快照与 S3 密钥不包含在包内。">
                    <button className="ln-btn ln-btn--outlined" onClick={() => void runPortableImport()} disabled={portable.busy || !hostCapabilities().localFileSystem}>选择便携包导入…</button>
                  </Item>
                </Group>

                {backupText && <Block name={backupText} />}
              </>
    </>
  );
}