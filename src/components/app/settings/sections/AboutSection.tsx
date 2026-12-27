// 261112 R2-S7：设置页「about」分组（纯搬移自 SettingsPanel.tsx；只改文件位置，不改任何设置项/文案）。
import type { SettingsPanelContext } from "../useSettingsPanelScope";
import { Group, Block, Item } from "../../../ui/settingsPrimitives";
import { Image as Info, HardDrive, Search, Monitor } from "lucide-react";
import { formatBytes } from "../../../../lib/formatBytes";
import { S3V3_POINTER_VERSION } from "../../../../core/s3v3/protocol/s3v3Types";
import { UpdateSection } from "./UpdateSection";
import { settingText } from "../../../model/settingsCatalog";

export function AboutSection({ c }: { c: SettingsPanelContext }) {
  const { LAKE_KERNEL_VERSION, LAKE_WRAPPER_VERSION, copyDiagnostics, exportDiagnostics, depVersion, revealFolder, sysInfo } = c;
  return (
    <>
              {/* 更新中心并入关于页顶部：Group title="更新" 由 UpdateCenter 提供，这里保留懒加载边界。 */}
              <UpdateSection />
              <>
                {!sysInfo && (
                  <Group title="关于" icon={<Info size={16} />}>
                    <Block><div className="config-empty">读取中…</div></Block>
                  </Group>
                )}
                {sysInfo && (
                  <>
                    <Group title="关于" icon={<Info size={16} />}>
                      <Block itemId="about-app" name={settingText.aboutAppTitle(sysInfo.app.version, sysInfo.packaged)} />
                      <Block itemId="about-fonts" />
                    </Group>

                    <Group title="数据与存储" icon={<HardDrive size={16} />}>
                      <Block itemId="about-storage-stats">
                        <div className="config-stats">
                          <span>笔记 <strong>{sysInfo.storage.notes}</strong></span>
                          <span>笔记本 <strong>{sysInfo.storage.notebooks}</strong></span>
                          <span>分组 {sysInfo.storage.groups}</span>
                          <span>小记 <strong>{sysInfo.quickNotes}</strong></span>
                        </div>
                        <div className="config-stats">
                          <span>资源 <strong>{sysInfo.storage.assetFiles}</strong> 个，{formatBytes(sysInfo.storage.assetBytes)}</span>
                          <span>历史快照 <strong>{sysInfo.storage.historySnapshots}</strong> 份，{formatBytes(sysInfo.storage.historyBytes)}</span>
                          <span>库文件 {formatBytes(sysInfo.storage.dbBytes)}</span>
                        </div>
                        <div className="config-stats">
                          <span>回收站节点 {sysInfo.storage.trashedNodes}</span>
                          <span>删除标记 {sysInfo.storage.tombstones}</span>
                          <span>未归属记录 {sysInfo.storage.orphanRows}</span>
                        </div>
                      </Block>
                      <Item itemId="about-data-dir" pathDesc desc={settingText.aboutDataDirDesc(sysInfo.storage.root)}>
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("data")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-workspace-dir" pathDesc desc={settingText.aboutWorkspaceDirDesc(sysInfo.paths.workspace)}>
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("workspace")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-assets-dir">
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("assets")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-history-dir">
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("history")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-logs-dir" pathDesc desc={settingText.aboutLogsDirDesc(sysInfo.paths.logs)}>
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("logs")}>在 Finder 中显示</button>
                      </Item>
                    </Group>



                    <Group title="诊断" icon={<Search size={16} />}>
                      {/* 261116 用户验收：单动作行统一「说明在左、操作在右」（原 descAfter + 左起按钮会留一条空带）。 */}
                      <Item itemId="about-diagnostics">
                        <button className="ln-btn ln-btn--outlined" onClick={() => void copyDiagnostics()} disabled={!sysInfo}>复制诊断信息</button>
                      </Item>
                      <Item itemId="about-diagnostics-export">
                        <button className="ln-btn ln-btn--outlined" onClick={() => void exportDiagnostics()} disabled={!sysInfo}>导出诊断报告</button>
                      </Item>
                      <Block itemId="about-health-entry" />
                    </Group>
                    <Group title="版本与运行环境" icon={<Monitor size={16} />}>
                      <Item itemId="about-version" desc={settingText.aboutVersionDesc(sysInfo.app.description)}>
                        <span className="config-item__ctl"><code className="kv__v">v{sysInfo.app.version}</code></span>
                      </Item>
                      <Block itemId="about-tech-stack">
                        <div className="kv">
                          <div className="kv__row"><span className="kv__k">桌面框架</span><span className="kv__v">Electron {sysInfo.runtime.electron} / React {depVersion(sysInfo.deps, "react")} / better-sqlite3 {depVersion(sysInfo.deps, "better-sqlite3")}</span></div>
                          <div className="kv__row"><span className="kv__k">编辑器内核</span><span className="kv__v">Lake v{LAKE_KERNEL_VERSION}（@dlient/lakex-doc-react {LAKE_WRAPPER_VERSION}）</span></div>
                          <div className="kv__row"><span className="kv__k">同步协议</span><span className="kv__v">S3 v{S3V3_POINTER_VERSION}</span></div>
                        </div>
                      </Block>
                      <Block itemId="about-runtime">
                        <div className="kv">
                          <div className="kv__row"><span className="kv__k">Electron</span><span className="kv__v">{sysInfo.runtime.electron}</span></div>
                          <div className="kv__row"><span className="kv__k">Chromium</span><span className="kv__v">{sysInfo.runtime.chromium}</span></div>
                          <div className="kv__row"><span className="kv__k">Node</span><span className="kv__v">{sysInfo.runtime.node}</span></div>
                          <div className="kv__row"><span className="kv__k">平台</span><span className="kv__v">{sysInfo.runtime.platform} / {sysInfo.runtime.arch}</span></div>
                        </div>
                      </Block>
                      <Block itemId="about-deps">
                        <div className="kv">
                          {Object.entries(sysInfo.deps).map(([name, ver]) => (
                            <div key={name} className="kv__row"><span className="kv__k">{name}</span><span className="kv__v">{ver}</span></div>
                          ))}
                        </div>
                      </Block>
                    </Group>

                    <Group title="第三方与许可" icon={<Info size={16} />}>
                      <Block itemId="about-siyuan-license" />
                      <Block itemId="about-lakex-license" />
                      <Block itemId="about-third-party" />
                    </Group>
                  </>
                )}
              </>
    </>
  );
}
