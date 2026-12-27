/**
 * 桌面设置元数据目录（**单一来源**）。
 *
 * - 每一行设置（普通行 / 动态行 / 快捷键 / 更新中心）只在这里声明 id、标题、说明、搜索同义词、分类与平台；
 * - `src/components/ui/settingsPrimitives.tsx` 的 Item/Field/Switch/Block/Shortcut 按 itemId 自动读取静态标题/说明，
 *   页面 JSX 不再手抄第二份文案；动态标题/说明只能调用本文件的 `settingText` 函数/模板；
 * - `src/components/model/settingsSearch.ts` 的 SETTING_ITEMS 与 MOBILE_ONLY_SETTING_IDS 全部由本目录派生；
 * - 快捷键的 id/标题/键位/关键词仍以 `src/lib/shortcuts/registry.ts` 为单一来源，本目录只并入成设置条目；
 * - 移动端专属 S3 字段声明在 `settingsMobileCatalog.ts`（同一声明并入本目录，避免移动端打包整份桌面文案）。
 *
 * 防漂移：settingsSearch.test（覆盖/唯一/平台派生/渲染文本）与 settingsGroups.test（分类归属扫描）。
 */
import { SYNC_OPEN_CLOSE_NOTE } from "../../core/syncModes";
import type { UpdateState } from "../../core/update/updateTypes";
import { DISPLAY_ONLY_SHORTCUTS, SHELL_COMMANDS } from "../../lib/shortcuts/registry";
import { MOBILE_ONLY_SETTING_ENTRIES } from "../../lib/settingsMobileCatalog";

export type SettingsCategory = "general" | "sync" | "backup" | "maintenance" | "ai" | "browser" | "about";
export type SettingPlatform = "desktop" | "mobile";

export interface SettingDefinition {
  id: string;
  category: SettingsCategory;
  /** 该设置行/锚点归属的设置界面（桌面搜索索引只收 desktop；mobile-only 由本字段派生）。 */
  platforms: readonly SettingPlatform[];
  /** 页面标题（静态行直接显示；动态行以此为固定前缀/搜索标题）。 */
  label: string;
  /** 页面说明（静态行直接显示；动态行由下方 settingText 生成）。 */
  desc?: string;
  /** 搜索同义词/旧叫法（界面不显示）。 */
  keywords?: string;
}

/** 桌面设置行（顺序 = 搜索命中顺序；新增/改名/改文案只改这里）。 */
const DESKTOP_SETTINGS: readonly SettingDefinition[] = [
  // 通用 → 外观 / 编辑器 / 标签页 / 附件 / 空间 / 启动
  { id: "editor-font-size", category: "general", platforms: ["desktop"], label: "正文字号", desc: "调整正文显示字号，不改变文档内容。", keywords: "字体 字号 font size" },
  { id: "editor-outline-enhance", category: "general", platforms: ["desktop"], label: "大纲增强", desc: "启用增强大纲，支持筛选与折叠；关闭后使用普通大纲。", keywords: "大纲 增强 原生 目录 TOC 侧栏" },
  { id: "editor-toolbar", category: "general", platforms: ["desktop"], label: "显示固定工具栏", desc: "在编辑器顶部显示固定工具栏；关闭后格式操作改用浮动工具栏。", keywords: "工具栏 固定 顶部 隐藏 显示 toolbar" },
  { id: "editor-new-note-position", category: "general", platforms: ["desktop"], label: "新建文档位置", desc: "新建内容时，添加在同级顶部或末尾。", keywords: "新建 文档 位置 顶部 新增 末尾 追加 顺序 子文档 分组 目录 top bottom" },
  { id: "editor-floating-toolbar", category: "general", platforms: ["desktop"], label: "浮动工具栏", desc: "选中文字或图片时，在选区旁显示格式工具条。", keywords: "浮动 工具栏 选区 气泡 浮框 文字 图片 toolbar" },
  { id: "editor-max-open-tabs", category: "general", platforms: ["desktop"], label: "最大同时打开标签数", desc: "超出时关闭最久未使用的标签；当前编辑与置顶标签不受影响，内容会自动保存。", keywords: "标签 页签 tab 上限 空间 独立 日记 文档" },
  { id: "editor-clear-tabs-on-exit", category: "general", platforms: ["desktop"], label: "退出时关闭全部标签", desc: "下次启动不恢复打开的标签。", keywords: "标签 恢复 退出 关闭 清空 tab session 重启 下次启动" },
  { id: "editor-max-attachment", category: "general", platforms: ["desktop"], label: "附件大小上限", desc: "图片、视频、PDF 等单个附件的大小上限；云同步上限为 100 MB。", keywords: "附件 上传 大小 上限 MiB" },
  { id: "space-diary", category: "general", platforms: ["desktop"], label: "日记空间", desc: "关闭后从侧栏和快捷键中隐藏；日记保留，仅本机生效。", keywords: "空间 关闭 隐藏 日记 入口 Dock 菜单 ⌘5 diary space" },
  { id: "space-ai-writing", category: "general", platforms: ["desktop"], label: "AI 写作空间", desc: "关闭后从侧栏和快捷键中隐藏；会话保留，仅本机生效。", keywords: "空间 关闭 隐藏 AI 写作 入口 Dock 菜单 ⌘4 ai writing space" },
  { id: "editor-default-space", category: "general", platforms: ["desktop"], label: "默认空间", desc: "打开应用时默认进入的空间，仅在本机生效。", keywords: "默认空间 启动 首屏 进入 打开 空间 知识库 文档 小记 日记 AI 写作 标签 startup default workspace space 本机" },
  { id: "appearance-theme", category: "general", platforms: ["desktop"], label: "皮肤", keywords: "皮肤 主题 深色 浅色 暖色 清爽 纸白 墨夜 校样 纸质 护眼 换肤 dark light warm chat paper night proof notion obsidian oil 冷调 夜间 亮蓝 亮橙 暗紫" },
  { id: "appearance-skin-packs", category: "general", platforms: ["desktop"], label: "皮肤管理", desc: "导入、设计或卸载自定义皮肤包；7 套内置皮肤不可卸载。", keywords: "皮肤包 自定义皮肤 换肤 导入 批量 安装 卸载 设计 重命名 分享 导出 全部 备份 迁移 粘贴 对比度 JSON 皮肤管理 skin pack theme import uninstall" },
  // AI 助手
  { id: "ai-provider", category: "ai", platforms: ["desktop"], label: "供应商", desc: "选择 AI 服务商；切换后会恢复该服务商的默认接口与模型。", keywords: "AI 供应商 AI 模型 供应商 openai deepseek 大模型" },
  { id: "ai-model", category: "ai", platforms: ["desktop"], label: "模型", desc: "可手动填写，也可从服务商获取（需先填写 API Key）。", keywords: "AI 模型 AI model gpt 模型名" },
  { id: "ai-base-url", category: "ai", platforms: ["desktop"], label: "Base URL", desc: "留空使用服务商默认地址；也可填写兼容接口地址。", keywords: "AI Base URL AI 接口 地址 endpoint base url" },
  { id: "ai-api-key", category: "ai", platforms: ["desktop"], label: "API Key", desc: "仅保存在本机，不参与同步；留空沿用已保存密钥。", keywords: "AI API Key AI 密钥 key token sk 加密" },
  { id: "ai-temperature", category: "ai", platforms: ["desktop"], label: "温度", desc: "越低越稳定，越高越发散。", keywords: "AI 温度 AI temperature 随机 发散" },
  { id: "ai-reasoning", category: "ai", platforms: ["desktop"], label: "思考强度", desc: "越高思考越深入，耗时越长。", keywords: "AI 思考强度 AI reasoning_effort 思考强度 effort low high max deepseek 推理" },
  { id: "ai-thinking", category: "ai", platforms: ["desktop"], label: "思考模式", desc: "开启后温度不生效；关闭可减少等待与用量。", keywords: "AI 思考模式 AI thinking 思考模式 开关 推理 deepseek" },
  { id: "ai-test", category: "ai", platforms: ["desktop"], label: "测试并保存", desc: "保存前会验证连接；密钥或模型错误会阻止保存，网络异常时可选择仍要保存。", keywords: "AI 连通性测试 AI 测试 连接 连通性 test 可用" },
  { id: "ai-history", category: "ai", platforms: ["desktop"], label: "管理对话历史", desc: "支持导入 DeepSeek 导出的会话。使用 V3 ZIP 在设备之间迁移对话历史。", keywords: "AI 对话历史 AI 聊天 会话 ZIP 导入 导出 历史 deepseek 迁移 清空全部 对话删除" },
  { id: "ai-enabled", category: "ai", platforms: ["desktop"], label: "AI 助手", desc: "关闭后不联网；配置与 API Key 保留。", keywords: "AI 助手开关 AI 开关 启用 关闭 不出网 enable disable" },
  // 清理与维护
  { id: "search-rebuild", category: "maintenance", platforms: ["desktop"], label: "重建全文搜索索引", desc: "重建标题与正文的搜索索引；平时自动维护，搜索异常时可手动重建。", keywords: "搜索 索引 fts 重建 修复 分词" },
  // 备份与恢复 → 历史快照
  { id: "history-stats", category: "backup", platforms: ["desktop"], label: "快照占用", desc: "历史快照仅保存在本机，不参与同步；恢复前会自动保留当前版本。", keywords: "快照 占用 大小 清理" },
  { id: "history-max-snapshots", category: "backup", platforms: ["desktop"], label: "每文档上限", desc: "单篇文档最多保留的快照数量。", keywords: "快照 上限 份数" },
  { id: "history-retention-days", category: "backup", platforms: ["desktop"], label: "保留天数", desc: "超过天数的自动快照会定期清理；手动快照与冲突留档另计。", keywords: "保留 天数 过期" },
  { id: "history-cleanup-interval", category: "backup", platforms: ["desktop"], label: "定期清理（小时）", desc: "0 = 不自动清理。", keywords: "定期 清理 间隔 小时" },
  { id: "history-snapshot-interval", category: "backup", platforms: ["desktop"], label: "自动快照（分钟）", desc: "为有正文修改的文档自动留存快照；间隔越短占用增长越快，0 = 关闭。", keywords: "自动 快照 间隔 分钟" },
  { id: "history-data-health", category: "maintenance", platforms: ["desktop"], label: "一致性检查", desc: "检查正文、历史、附件与目录是否一致；不会自动修复。", keywords: "体检 诊断 一致性 缺失 校验" },
  // 同步与云端 / 备份与恢复 / 清理与维护（沿用既有搜索命中顺序）
  { id: "sync-enabled", category: "sync", platforms: ["desktop"], label: "启用云同步", desc: "关闭后只使用本地数据；开启后自动同步并补齐云端内容。配置仅保存在本机。", keywords: "同步 开关 启用 云同步 隐私 隐私数据 加密 不加密 私有" },
  { id: "sync-auto-mode", category: "sync", platforms: ["desktop"], label: "自动同步模式", desc: SYNC_OPEN_CLOSE_NOTE, keywords: "自动同步 模式 手动 间隔 开启关闭" },
  { id: "sync-auto-interval", category: "sync", platforms: ["desktop"], label: "自动同步间隔（分钟）", desc: "按设定间隔自动同步；应用未运行时不会后台执行，下次启动时补一次。", keywords: "自动同步 间隔 分钟" },
  { id: "backup-export", category: "backup", platforms: ["desktop"], label: "整库备份（完整目录）", desc: "完整备份工作区（含历史快照与 AI 会话，不限大小）。用于本机留档；跨端迁移请使用便携包。", keywords: "整库备份 备份 整库 导出 目录" },
  { id: "backup-restore", category: "backup", platforms: ["desktop"], label: "从云端恢复", desc: "从云端重新拉取数据，用于换机或修复损坏数据；不会上传本机内容。", keywords: "恢复 换机 坏库 云端恢复 隔离" },
  { id: "backup-restore-dir", category: "backup", platforms: ["desktop"], label: "从整库备份恢复（完整目录）", desc: "用整库备份覆盖当前工作区；原有数据会保留，重启后生效。", keywords: "从整库备份恢复 备份 整库 导入 恢复 目录 覆盖 隔离 回滚 全量 换机" },
  { id: "backup-import", category: "backup", platforms: ["desktop"], label: "从数据库快照恢复", desc: "用数据库快照恢复当前库；原有数据会保留，重启后生效。正文、附件与历史需使用整库备份。", keywords: "备份 导入 恢复 隔离 metadata sqlite 快照 回滚 数据库" },
  { id: "auto-backup", category: "backup", platforms: ["desktop"], label: "自动备份（仅数据库）", desc: "按计划自动备份数据库，不含正文、附件与历史；可通过数据库快照恢复。", keywords: "自动备份 自动 备份 每日 每周 轮转 保留 快照 立即备份 目录" },
  { id: "auto-backup-enabled", category: "backup", platforms: ["desktop"], label: "启用自动备份", desc: "按备份间隔自动执行；关闭后仍可手动备份。", keywords: "自动备份 开关 启用 每天 每周" },
  { id: "auto-backup-interval", category: "backup", platforms: ["desktop"], label: "备份间隔", desc: "按上次成功备份时间计算。", keywords: "备份 间隔 每天 每周 7 天" },
  { id: "auto-backup-keep", category: "backup", platforms: ["desktop"], label: "保留份数", desc: "保留最近 N 份，超出删除最旧；总大小上限 300 MB。", keywords: "备份 保留 份数 轮转 清理 大小" },
  { id: "backup-usage", category: "backup", platforms: ["desktop"], label: "数据库快照占用", desc: "查看数据库快照的份数与占用；不提供手动删除。", keywords: "备份占用 备份 占用 大小 份数 目录 多少 磁盘 空间 上限 轮转" },
  { id: "backup-portable-export", category: "backup", platforms: ["desktop"], label: "迁出：导出便携包（.zip.lln）", desc: "用于手机与其他电脑之间的迁移。上限 4 GiB；不含历史快照、AI 会话与 S3 密钥；包内笔记未加密，请妥善保管。", keywords: "导出便携包（迁出） 便携包 迁移包 迁入迁出 迁出 导出 zip 手机 桌面 互导 搬运 迁移 全量 换机 打包" },
  { id: "backup-portable-import", category: "backup", platforms: ["desktop"], label: "迁入：从便携包导入（覆盖本机）", desc: "用便携包覆盖当前工作区；原有数据会保留，重启后生效。历史快照与 S3 密钥不包含在包内。", keywords: "从便携包导入（迁入） 便携包 迁移包 迁入迁出 迁入 导入 zip 覆盖 手机 桌面 互导 恢复 换机 全量" },
  { id: "backup-last-result", category: "backup", platforms: ["desktop"], label: "上次数据库备份结果", desc: "最近一次备份的结果与失败原因；部分成功表示有部分数据未通过校验。", keywords: "上次备份结果 上次 备份 结果 失败 原因 部分成功 错误 重试 message" },
  { id: "data-scan-interval", category: "maintenance", platforms: ["desktop"], label: "后台扫描间隔（小时）", desc: "后台定期检查文件与记录是否对应，只报告、不改动；0 = 关闭，仍可手动扫描。", keywords: "扫描 文件 元数据 对账 重建 间隔 小时 低频 只报告" },
  { id: "data-rebuild", category: "maintenance", platforms: ["desktop"], label: "重建数据", desc: "正文仍在但笔记记录丢失时，可根据正文恢复；不会修改正文文件。", keywords: "重建 恢复 文件 路丢 元数据 正文 恢复的笔记 扫描 候选" },
  { id: "s3-config", category: "sync", platforms: ["desktop"], label: "同步服务配置", keywords: "s3 endpoint 接入点 ak access key sk secret key bucket 存储空间 桶 region 区域 前缀 prefix path style 路径风格 minio 七牛 qiniu 连接 测试连接 保存 导入 导出 迁移 迁移码 配置文件 服务 配置 密钥 弹窗" },
  { id: "sync-diagnostics", category: "sync", platforms: ["desktop"], label: "最近 3 轮同步", desc: "最近 3 次同步的结果与耗时，仅保存在本机；反馈问题时可复制。", keywords: "同步 诊断 报告 阶段 耗时 对象 字节 失败 warnings 复制 同步记录 冲突 冲突记录 覆盖 未读" },
  { id: "gc-status", category: "sync", platforms: ["desktop"], label: "回收状态", desc: "清理云端不再使用的文件；受保护的内容不会被删除。", keywords: "GC 回收 对账 深度清理 待回收 未引用" },
  { id: "gc-retention-days", category: "sync", platforms: ["desktop"], label: "回收窗口（天）", desc: "文件被替换或移除后的保留天数；0 = 立即清理。", keywords: "回收窗口 保护期 天数 retention" },
  { id: "gc-interval-hours", category: "sync", platforms: ["desktop"], label: "自动对账周期（小时）", desc: "自动清理周期；0 = 仅手动。", keywords: "自动对账 周期 小时 清理频率" },
  { id: "gc-mirror", category: "sync", platforms: ["desktop"], label: "云端只是镜像", desc: "清理云端冗余不会影响本地数据；「彻底删除」和「清空回收站」除外。", keywords: "镜像 云端 不影响本地" },
  { id: "gc-log", category: "sync", platforms: ["desktop"], label: "删除记录", keywords: "删除记录 审计 日志 GC" },
  { id: "trash-auto-purge-days", category: "maintenance", platforms: ["desktop"], label: "回收站自动过期（天）", keywords: "回收站 自动过期 天数 彻底删除" },
  // 浏览器端
  { id: "browser-enabled", category: "browser", platforms: ["desktop"], label: "启用浏览器端", desc: "在本机浏览器中使用；开启后立即生效，重启应用后自动关闭。", keywords: "浏览器端 浏览器 网页 web 附属窗口 端口 局域网 伺服 127.0.0.1" },
  { id: "browser-open", category: "browser", platforms: ["desktop"], label: "在本机浏览器打开", keywords: "打开浏览器 打开 浏览器 chrome 网页 访问 地址" },
  { id: "logs-main", category: "maintenance", platforms: ["desktop"], label: "运行日志", desc: "同步、回收站与历史清理的运行日志，可按关键字筛选。", keywords: "日志 主进程 log 过滤 关键字" },
  // 关于与更新
  { id: "about-app", category: "about", platforms: ["desktop"], label: "LakexLocalNote", desc: "本地优先、离线可用；数据保存在本机，S3 仅用于多端同步。", keywords: "版本 简介" },
  { id: "about-fonts", category: "about", platforms: ["desktop"], label: "字体", desc: "内置 MiSans（小米）与 JetBrains Mono，许可信息见 NOTICE。", keywords: "字体 MiSans JetBrains Mono 内置 字体授权" },
  { id: "about-version", category: "about", platforms: ["desktop"], label: "应用版本", keywords: "版本号 version" },
  { id: "about-tech-stack", category: "about", platforms: ["desktop"], label: "技术身份", desc: "当前使用的核心组件及其版本。", keywords: "Electron React better-sqlite3 Lake 内核 技术栈 框架版本 lakex" },
  { id: "about-runtime", category: "about", platforms: ["desktop"], label: "运行时", desc: "当前运行环境的版本信息。", keywords: "Electron Chromium Node 运行时 内核版本" },
  { id: "about-deps", category: "about", platforms: ["desktop"], label: "内核与关键依赖", desc: "当前编辑器内核与主要依赖版本。", keywords: "依赖 lakex 内核 better-sqlite3 sharp 版本" },
  { id: "about-storage-stats", category: "about", platforms: ["desktop"], label: "内容统计", desc: "本机内容与存储占用统计。", keywords: "占用 空间 大小 笔记数 资源数 快照数 库大小" },
  { id: "about-data-dir", category: "about", platforms: ["desktop"], label: "数据目录", keywords: "数据目录 路径 位置 在哪" },
  { id: "about-workspace-dir", category: "about", platforms: ["desktop"], label: "工作空间", keywords: "工作空间 路径 目录" },
  { id: "about-assets-dir", category: "about", platforms: ["desktop"], label: "资源目录", desc: "图片与附件存放位置。", keywords: "资源目录 图片 附件 路径" },
  { id: "about-history-dir", category: "about", platforms: ["desktop"], label: "历史快照目录", desc: "历史版本存放位置。", keywords: "历史快照 目录 路径" },
  { id: "about-logs-dir", category: "about", platforms: ["desktop"], label: "日志目录", keywords: "日志目录 路径 log" },
  { id: "about-diagnostics", category: "about", platforms: ["desktop"], label: "复制诊断信息", desc: "复制版本与运行环境信息，便于反馈问题。", keywords: "诊断 复制 信息 反馈 报错" },
  { id: "about-diagnostics-export", category: "about", platforms: ["desktop"], label: "导出诊断报告", desc: "保存一份隐私安全的 JSON 诊断报告（版本、运行环境、启动与内存摘要和最近日志摘要；不含笔记正文与密钥）。", keywords: "诊断 导出 报告 JSON 日志 内存 启动 性能 排查 反馈 支持" },
  { id: "about-health-entry", category: "about", platforms: ["desktop"], label: "一致性检查", desc: "在「数据维护」页运行一致性检查。", keywords: "体检 在哪 一致性" },
  { id: "about-siyuan-license", category: "about", platforms: ["desktop"], label: "思源笔记 SiYuan", desc: "界面版式与主题令牌参考 SiYuan（AGPL-3.0），详见 NOTICE。", keywords: "思源 SiYuan AGPL 许可 移植 署名" },
  { id: "about-lakex-license", category: "about", platforms: ["desktop"], label: "语雀 Lake 内核", desc: "语雀闭源编辑器内核；与语雀、蚂蚁无关，未取得官方分发授权。详见 NOTICE。", keywords: "lakex 语雀 闭源 内核" },
  { id: "about-third-party", category: "about", platforms: ["desktop"], label: "开源依赖", desc: "主要开源依赖及其许可证：better-sqlite3（MIT）、sharp（Apache-2.0/MIT）、@aws-sdk/client-s3（Apache-2.0）、lucide-react（ISC）、react/react-dom（MIT）、electron-log（MIT）、TypeScript（Apache-2.0）、Vite（MIT）。", keywords: "第三方 开源 依赖 许可 license" },
  { id: "update-check", category: "about", platforms: ["desktop"], label: "当前版本", keywords: "更新 检查 升级 版本 检查更新 update check" },
  { id: "update-status", category: "about", platforms: ["desktop"], label: "状态", keywords: "更新 状态 检查结果 最新版本 可用更新" },
  { id: "update-available", category: "about", platforms: ["desktop"], label: "新版本", keywords: "可用更新 更新 下载 安装包 新版本 升级 update available" },
  { id: "update-actions", category: "about", platforms: ["desktop"], label: "其它操作", desc: "前往发布页手动下载；或忽略此版本，下次更新时恢复提示。", keywords: "更新 发布页 忽略此版本 重新提示 操作" },
  { id: "update-auto-check", category: "about", platforms: ["desktop"], label: "自动检查", desc: "启动时检查一次，之后按下方频率检查。", keywords: "更新 自动检查 检查更新 开关" },
  { id: "update-check-interval", category: "about", platforms: ["desktop"], label: "检查频率", desc: "按此频率自动检查；关闭后仍可手动检查。", keywords: "更新 检查 频率 间隔 24 小时 每周 每月" },
  { id: "update-auto-download", category: "about", platforms: ["desktop"], label: "自动下载", desc: "发现新版本后在后台下载；不会自动安装，手动检查不会下载。", keywords: "更新 自动下载 下载 安装包 开关" },
  { id: "update-release-notes", category: "about", platforms: ["desktop"], label: "更新日志（当前版本及历史）", desc: "当前版本与历史版本的更新内容。", keywords: "更新日志 更新 日志 版本 历史 发布说明 release notes" },
];

/** 快捷键条目：id/标题/键位/搜索词全部来自 shortcuts/registry.ts（改注册表即同步设置页与搜索）。 */
const SHORTCUT_SETTINGS: readonly SettingDefinition[] = [
  ...SHELL_COMMANDS.map((command) => ({ id: command.settingId, category: "general" as const, platforms: ["desktop"] as const, label: command.label, keywords: command.keywords })),
  ...DISPLAY_ONLY_SHORTCUTS.map((row) => ({ id: row.settingId, category: "general" as const, platforms: ["desktop"] as const, label: row.label, keywords: row.keywords })),
];

/** 全量目录（桌面行 + 快捷键 + 移动端专属锚点）；搜索索引与平台派生都只看这一份。 */
export const SETTINGS_CATALOG: readonly SettingDefinition[] = [
  ...DESKTOP_SETTINGS,
  ...SHORTCUT_SETTINGS,
  ...MOBILE_ONLY_SETTING_ENTRIES,
];

/** 平台判据（搜索索引 / 移动端专属锚点都从这里派生，避免各处自己理解 platforms）。 */
export function isDesktopSetting(entry: SettingDefinition): boolean {
  return entry.platforms.includes("desktop");
}

export function isMobileOnlySetting(entry: SettingDefinition): boolean {
  return entry.platforms.length === 1 && entry.platforms[0] === "mobile";
}

const SETTINGS_BY_ID = new Map(SETTINGS_CATALOG.map((entry) => [entry.id, entry]));

export function findSetting(id: string | undefined): SettingDefinition | undefined {
  return id ? SETTINGS_BY_ID.get(id) : undefined;
}

export function requireSetting(id: string): SettingDefinition {
  const entry = SETTINGS_BY_ID.get(id);
  if (!entry) throw new Error(`设置目录缺少条目：${id}`);
  return entry;
}

export function settingLabel(id: string): string {
  return requireSetting(id).label;
}

/** 动态标题/说明的唯一入口（固定前缀仍取目录里的 label，不在 section 复制静态文案）。 */
export const settingText = {
  /** 关于页「LakexLocalNote 版本（开发实例）」 */
  aboutAppTitle(version: string, packaged: boolean): string {
    return `${requireSetting("about-app").label} ${version}${packaged ? "" : "（开发实例）"}`;
  },
  aboutDataDirDesc(path: string): string { return path; },
  aboutWorkspaceDirDesc(path: string): string { return path; },
  aboutLogsDirDesc(path: string): string { return path; },
  aboutVersionDesc(description: string | undefined): string | undefined { return description || undefined; },
  browserOpenDesc(url: string): string { return url; },
  /** 云端回收删除记录标题（最多显示 30 条） */
  deleteLogTitle(count: number): string {
    return `${requireSetting("gc-log").label}（最近 ${Math.min(Math.max(count, 0), 30)} 条，只读）`;
  },
  /** S3 配置行：探测提示优先，其次「endpoint · bucket」，未配置给指路文案 */
  s3ConfigDesc(params: { probeHint?: string | null; configured: boolean; endpoint?: string; bucket?: string }): string {
    if (params.probeHint) return params.probeHint;
    if (!params.configured) return "未配置。点「设置」填写连接信息。";
    return [params.endpoint, params.bucket].filter(Boolean).join(" · ") || "已保存 S3 配置";
  },
  /** 回收站自动过期说明（按共享保留策略状态切换） */
  trashAutoPurgeDesc(params: { pending?: boolean; shared?: boolean }): string {
    if (params.pending) return "等待下一次同步确认。0 天关闭自动过期。";
    if (params.shared) return "文档和日记在同步时按共享保留天数清理。0 天关闭。";
    return "文档和日记到期后自动清理本机副本。0 天关闭。";
  },
  /** 更新中心：当前版本 + 上次检查时间 */
  updateCheckDesc(params: { version: string | null; lastCheckAtText: string | null }): string {
    return `v${params.version ?? "—"}；上次检查：${params.lastCheckAtText ?? "从未"}`;
  },
  /** 更新中心：状态行文案（读取中/检查中/最新/可用/下载/失败/尚未检查） */
  updateStatusDesc(state: UpdateState | null): string {
    if (!state) return "读取中…";
    switch (state.status) {
      case "checking": return "正在检查更新…";
      case "up-to-date": return "已是最新版本";
      case "available": return state.ignored ? "发现新版本（已忽略，下版本恢复提示）" : "发现新版本";
      case "downloading": return "正在下载安装包…";
      case "downloaded": return "安装包已下载，可以打开安装";
      case "error": return state.lastError ?? "检查更新失败";
      default: return "尚未检查（可点「检查更新」）";
    }
  },
  updateAvailableTitle(version: string): string {
    return `${requireSetting("update-available").label} v${version}`;
  },
  updateAvailableDesc(params: { publishedText: string; sizeText: string; ignored: boolean }): string {
    return `发布于 ${params.publishedText}；安装包 ${params.sizeText}${params.ignored ? "；已忽略此版本" : ""}`;
  },
} as const;
