// 261112 R2-S7：设置页「about」分组（纯搬移自 SettingsPanel.tsx；只改文件位置，不改任何设置项/文案）。
import type { SettingsPanelContext } from "../useSettingsPanelScope";
import { Group, Block, Item } from "../../../ui/settingsPrimitives";
import { Image as Info, HardDrive, Search, Monitor } from "lucide-react";
import { formatBytes } from "../../../../lib/formatBytes";
import { S3V3_POINTER_VERSION } from "../../../../core/s3v3/protocol/s3v3Types";
import { UpdateSection } from "./UpdateSection";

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
                      <Block itemId="about-app" name={`LakexLocalNote ${sysInfo.app.version}${sysInfo.packaged ? "" : "（开发实例）"}`} desc="本地优先、离线可用；数据保存在本机，S3 仅用于多端同步。" />
                      <Block itemId="about-fonts" name="字体" desc="内置 MiSans（小米）与 JetBrains Mono，许可信息见 NOTICE。" />
                    </Group>

                    <Group title="数据与存储" icon={<HardDrive size={16} />}>
                      <Block itemId="about-storage-stats" name="内容统计" desc="本机内容与存储占用统计。">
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
                      <Item itemId="about-data-dir" name="数据目录" pathDesc desc={sysInfo.storage.root}>
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("data")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-workspace-dir" name="工作空间" pathDesc desc={sysInfo.paths.workspace}>
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("workspace")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-assets-dir" name="资源目录" desc="图片与附件存放位置。">
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("assets")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-history-dir" name="历史快照目录" desc="历史版本存放位置。">
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("history")}>在 Finder 中显示</button>
                      </Item>
                      <Item itemId="about-logs-dir" name="日志目录" pathDesc desc={sysInfo.paths.logs}>
                        <button className="ln-btn ln-btn--outlined" onClick={() => revealFolder("logs")}>在 Finder 中显示</button>
                      </Item>
                    </Group>



                    <Group title="诊断" icon={<Search size={16} />}>
                      {/* 261116 用户验收：单动作行统一「说明在左、操作在右」（原 descAfter + 左起按钮会留一条空带）。 */}
                      <Item itemId="about-diagnostics" name="复制诊断信息" desc="复制版本与运行环境信息，便于反馈问题。">
                        <button className="ln-btn ln-btn--outlined" onClick={() => void copyDiagnostics()} disabled={!sysInfo}>复制诊断信息</button>
                      </Item>
                      <Item itemId="about-diagnostics-export" name="导出诊断报告" desc="保存一份隐私安全的 JSON 诊断报告（版本、运行环境、启动与内存摘要和最近日志摘要；不含笔记正文与密钥）。">
                        <button className="ln-btn ln-btn--outlined" onClick={() => void exportDiagnostics()} disabled={!sysInfo}>导出诊断报告</button>
                      </Item>
                      <Block itemId="about-health-entry" name="一致性检查" desc="在「数据维护」页运行一致性检查。" />
                    </Group>
                    <Group title="版本与运行环境" icon={<Monitor size={16} />}>
                      <Item itemId="about-version" name="应用版本" desc={sysInfo.app.description || undefined}>
                        <span className="config-item__ctl"><code className="kv__v">v{sysInfo.app.version}</code></span>
                      </Item>
                      <Block itemId="about-tech-stack" name="技术身份" desc="当前使用的核心组件及其版本。">
                        <div className="kv">
                          <div className="kv__row"><span className="kv__k">桌面框架</span><span className="kv__v">Electron {sysInfo.runtime.electron} / React {depVersion(sysInfo.deps, "react")} / better-sqlite3 {depVersion(sysInfo.deps, "better-sqlite3")}</span></div>
                          <div className="kv__row"><span className="kv__k">编辑器内核</span><span className="kv__v">Lake v{LAKE_KERNEL_VERSION}（@dlient/lakex-doc-react {LAKE_WRAPPER_VERSION}）</span></div>
                          <div className="kv__row"><span className="kv__k">同步协议</span><span className="kv__v">S3 v{S3V3_POINTER_VERSION}</span></div>
                        </div>
                      </Block>
                      <Block itemId="about-runtime" name="运行时" desc="当前运行环境的版本信息。">
                        <div className="kv">
                          <div className="kv__row"><span className="kv__k">Electron</span><span className="kv__v">{sysInfo.runtime.electron}</span></div>
                          <div className="kv__row"><span className="kv__k">Chromium</span><span className="kv__v">{sysInfo.runtime.chromium}</span></div>
                          <div className="kv__row"><span className="kv__k">Node</span><span className="kv__v">{sysInfo.runtime.node}</span></div>
                          <div className="kv__row"><span className="kv__k">平台</span><span className="kv__v">{sysInfo.runtime.platform} / {sysInfo.runtime.arch}</span></div>
                        </div>
                      </Block>
                      <Block itemId="about-deps" name="内核与关键依赖" desc="当前编辑器内核与主要依赖版本。">
                        <div className="kv">
                          {Object.entries(sysInfo.deps).map(([name, ver]) => (
                            <div key={name} className="kv__row"><span className="kv__k">{name}</span><span className="kv__v">{ver}</span></div>
                          ))}
                        </div>
                      </Block>
                    </Group>

                    <Group title="第三方与许可" icon={<Info size={16} />}>
                      <Block itemId="about-siyuan-license" name="思源笔记 SiYuan" desc="界面版式与主题令牌参考 SiYuan（AGPL-3.0），详见 NOTICE。" />
                      <Block itemId="about-lakex-license" name="语雀 Lake 内核" desc="语雀闭源编辑器内核；与语雀、蚂蚁无关，未取得官方分发授权。详见 NOTICE。" />
                      <Block itemId="about-third-party" name="开源依赖" desc="主要开源依赖及其许可证：better-sqlite3（MIT）、sharp（Apache-2.0/MIT）、@aws-sdk/client-s3（Apache-2.0）、lucide-react（ISC）、react/react-dom（MIT）、electron-log（MIT）、TypeScript（Apache-2.0）、Vite（MIT）。" />
                    </Group>
                  </>
                )}
              </>
    </>
  );
}
