/**
 * IPC 入参运行时边界：通道三方一致性护栏（ipcChannelParity）只保证「通道存在」，
 * 不能保证 renderer / Web 客户端真的传了正确形状。这里是主进程执行前的白名单校验。
 *
 * 约束：
 * - 只覆盖有明确标量/数组形状的高价值通道；未登记通道保持原行为，避免一次改动误伤 198 个面。
 * - 不在校验层改写业务值；trim/规范化仍由既有 handler 的 assert* 完成。
 * - 失败统一抛 IpcInputError（code=INVALID_INPUT），由 registrar 的 envelope 透到 preload。
 */
import { isFirstEncounterChoice } from "../../src/core/firstEncounter.js";
import { IpcInputError } from "../../src/core/ipcLimits.js";
import { MAX_DOC_BODY_BYTES } from "../../src/core/storeLimits.js";
import { QUICK_NOTE_BODY_SEARCH_MAX_QUERY } from "../../src/core/quickNoteSearch.js";

type Validator = (args: unknown[]) => void;

const MAX_ID_LENGTH = 256;
const MAX_QUERY_LENGTH = 10_000;

function fail(message: string): never {
  throw new IpcInputError(message);
}

function stringArg(args: unknown[], index: number, label: string, maxLength = MAX_ID_LENGTH): string {
  const value = args[index];
  if (typeof value !== "string" || !value.trim()) fail(label + "格式无效");
  if (value.length > maxLength) fail(label + "过长");
  return value;
}

function optionalStringArg(args: unknown[], index: number, label: string, maxLength = MAX_ID_LENGTH): void {
  const value = args[index];
  if (value !== undefined && value !== null && (typeof value !== "string" || value.length > maxLength)) fail(label + "格式无效");
}

/** 资产空间参数：缺省/null = 文档 note-assets；quickNotes = 小记资产；quickNotesStaging = 小记编辑暂存。 */
function optionalAssetSpaceArg(args: unknown[], index: number): void {
  const value = args[index];
  if (value === undefined || value === null) return;
  if (value !== "quickNotes" && value !== "quickNotesStaging") fail("空间格式无效");
}

function booleanArg(args: unknown[], index: number, label: string): void {
  if (typeof args[index] !== "boolean") fail(label + "格式无效");
}

function numberArg(args: unknown[], index: number, label: string): void {
  const value = args[index];
  if (typeof value !== "number" || !Number.isFinite(value)) fail(label + "格式无效");
}

/** 本地 Markdown 文件目标：{ kind:"directory", directoryId, relPath } | { kind:"temp", tempFileId }。 */
function localMarkdownTargetArg(args: unknown[], index: number): void {
  const target = recordArg(args, index, "文件目标");
  if (target.kind === "directory") {
    requiredStringField(target, "directoryId", "目录 id", 500);
    requiredStringField(target, "relPath", "相对路径", 20_000);
  } else if (target.kind === "temp") {
    requiredStringField(target, "tempFileId", "临时文件 id", 500);
  } else {
    fail("文件目标格式无效");
  }
}

function field(obj: Record<string, unknown>, key: string): unknown { return obj[key]; }

function optionalStringField(obj: Record<string, unknown>, key: string, label: string, maxLength = MAX_ID_LENGTH): void {
  const value = field(obj, key);
  if (value !== undefined && value !== null && (typeof value !== "string" || value.length > maxLength)) fail(label + "格式无效");
}

function requiredStringField(obj: Record<string, unknown>, key: string, label: string, maxLength = MAX_ID_LENGTH): void {
  const value = field(obj, key);
  if (typeof value !== "string" || !value.trim() || value.length > maxLength) fail(label + "格式无效");
}

function optionalStringArrayField(obj: Record<string, unknown>, key: string, label: string): void {
  const value = field(obj, key);
  if (value !== undefined && value !== null && (!Array.isArray(value) || value.some((item) => typeof item !== "string"))) fail(label + "格式无效");
}

function optionalBooleanField(obj: Record<string, unknown>, key: string, label: string): void {
  const value = field(obj, key);
  if (value !== undefined && typeof value !== "boolean") fail(label + "格式无效");
}

function optionalNumberField(obj: Record<string, unknown>, key: string, label: string): void {
  const value = field(obj, key);
  if (value !== undefined && (typeof value !== "number" || !Number.isFinite(value))) fail(label + "格式无效");
}

/** 261214 修复：创建类通道的 position 实参是 "top" | "bottom" 字符串（此前误按对象 recordArg 校验 ⇒ 新建文档/笔记本/分组报「位置格式无效」）。 */
function insertPositionArg(args: unknown[], index: number, label = "位置"): void {
  const value = args[index];
  if (value !== undefined && value !== null && value !== "top" && value !== "bottom") fail(label + "格式无效");
}

function recordArg(args: unknown[], index: number, label: string): Record<string, unknown> {
  const value = args[index];
  if (!value || typeof value !== "object" || Array.isArray(value)) fail(label + "格式无效");
  return value as Record<string, unknown>;
}

function stringArrayArg(args: unknown[], index: number, label: string): void {
  const value = args[index];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) fail(label + "格式无效");
}

function idArrayArg(args: unknown[], index: number, label: string, maxItems = 150_000): void {
  const value = args[index];
  if (!Array.isArray(value) || value.length === 0 || value.length > maxItems
    || value.some((item) => typeof item !== "string" || !item.trim() || item.length > MAX_ID_LENGTH)) {
    fail(label + "格式无效");
  }
}

function idOnly(label = "文档 id"): Validator {
  return (args) => { stringArg(args, 0, label); };
}

const RULES: Record<string, Validator> = {
  read_note: idOnly(),
  note_body_missing: idOnly(),
  purge_missing_body: idOnly(),
  get_note_digest: idOnly(),
  read_note_caches: idOnly(),
  get_note_paths: idOnly(),
  get_note_info: idOnly(),
  delete_note: idOnly(),
  empty_trash: (args) => {
    if (args[0] !== "docs" && args[0] !== "quick" && args[0] !== "diary") fail("无效的回收站分区");
    idArrayArg(args, 1, "回收站条目列表");
  },
  list_note_history: idOnly(),
  list_quick_note_history: idOnly("小记 id"),
  read_quick_note: idOnly("小记 id"),
  delete_quick_note: idOnly("小记 id"),
  read_quick_note_trash: idOnly("小记 id"),
  restore_quick_note: idOnly("小记 id"),
  purge_quick_note: idOnly("小记 id"),
  discard_quick_note_draft: idOnly("草稿 id"),
  restore_missing_quick_note_from_cloud: idOnly("小记 id"),
  restore_missing_quick_note_from_text: idOnly("小记 id"),
  purge_missing_quick_note: idOnly("小记 id"),
  sync_quick_note: idOnly("小记 id"),
  sync_now: (args) => {
    const choice = args[0];
    if (choice != null && !isFirstEncounterChoice(choice)) fail("首次同步合并方式或目标格式无效");
  },
  list_note_image_assets: idOnly(),
  create_note: (args) => { stringArg(args, 0, "标题", 500); insertPositionArg(args, 1); },
  save_note: (args) => {
    stringArg(args, 0, "文档 id");
    stringArg(args, 1, "标题", 500);
    if (typeof args[2] !== "string") fail("正文格式无效");
    if (args[3] !== undefined && args[3] !== null) {
      const caches = recordArg(args, 3, "缓存");
      optionalStringField(caches, "markdown", "Markdown 缓存", MAX_DOC_BODY_BYTES);
      optionalStringField(caches, "plain", "纯文本缓存", MAX_DOC_BODY_BYTES);
    }
    const baseHash = args[4];
    if (baseHash !== undefined && baseHash !== null && baseHash !== "" && (typeof baseHash !== "string" || !/^[a-f0-9]{64}$/i.test(baseHash))) fail("baseHash 格式无效");
  },
  update_note_caches: (args) => {
    stringArg(args, 0, "文档 id");
    optionalStringArg(args, 1, "Markdown 缓存", MAX_DOC_BODY_BYTES);
    optionalStringArg(args, 2, "纯文本缓存", MAX_DOC_BODY_BYTES);
  },
  set_note_locked: (args) => { stringArg(args, 0, "文档 id"); booleanArg(args, 1, "锁定状态"); },
  set_node_icon: (args) => {
    stringArg(args, 0, "节点 id");
    if (args[1] !== null && args[1] !== undefined && typeof args[1] !== "string") fail("图标格式无效");
  },
  rename_tree_node: (args) => { stringArg(args, 0, "节点 id"); stringArg(args, 1, "标题", 500); },
  move_tree_node: (args) => {
    stringArg(args, 0, "节点 id");
    if (args[1] !== null && typeof args[1] !== "string") fail("父节点格式无效");
    numberArg(args, 2, "排序值");
  },
  set_note_tags: (args) => { stringArg(args, 0, "文档 id"); stringArrayArg(args, 1, "标签列表"); },
  set_quick_note_tags: (args) => { stringArg(args, 0, "小记 id"); stringArrayArg(args, 1, "标签列表"); },
  create_quick_note_tag: (args) => { stringArg(args, 0, "标签名称", 200); },
  update_quick_note_tag: (args) => {
    stringArg(args, 0, "标签 id");
    const patch = recordArg(args, 1, "标签补丁");
    if (patch.name !== undefined && (typeof patch.name !== "string" || !patch.name.trim() || patch.name.length > 200)) fail("标签名称格式无效");
  },
  merge_quick_note_tags: (args) => { stringArg(args, 0, "源标签 id"); stringArg(args, 1, "目标标签 id"); },
  delete_quick_note_tag: idOnly("标签 id"),
  reorder_quick_note_tags: (args) => { stringArrayArg(args, 0, "标签列表"); },
  stage_quick_note_image: (args) => {
    stringArg(args, 0, "草稿 id");
    const input = recordArg(args, 1, "图片数据");
    if (typeof input.filename !== "string" || !input.filename) fail("文件名格式无效");
    if (!(input.bytes instanceof Uint8Array) && !Array.isArray(input.bytes)) fail("图片字节格式无效");
  },
  stage_quick_note_file: (args) => {
    stringArg(args, 0, "草稿 id");
    const input = recordArg(args, 1, "附件数据");
    if (typeof input.filename !== "string" || !input.filename) fail("文件名格式无效");
    if (!(input.bytes instanceof Uint8Array) && !Array.isArray(input.bytes)) fail("附件字节格式无效");
  },
  discard_staged_quick_note_image: (args) => { stringArg(args, 0, "草稿 id"); stringArg(args, 1, "图片 id"); },
  search_notes: (args) => {
    stringArg(args, 0, "搜索词", MAX_QUERY_LENGTH);
    if (args[1] !== undefined) numberArg(args, 1, "结果上限");
  },
  // Q6b：小记空间内正文搜索（整条查询按短语匹配；超长查询在渲染层已降级，这里兜底拒绝）。
  search_quick_notes: (args) => {
    stringArg(args, 0, "搜索词", QUICK_NOTE_BODY_SEARCH_MAX_QUERY);
    if (args[1] !== undefined) numberArg(args, 1, "结果上限");
  },
  diary_open_date: (args) => { stringArg(args, 0, "日期"); optionalStringArg(args, 1, "模式", 20); },
  ai_writing_export_archive: (args) => stringArrayArg(args, 0, "置顶会话列表"),
  ai_writing_search: (args) => {
    // 空查询是合法的（handler/repo 安全返回 []）；只挡非字符串与超长。
    if (typeof args[0] !== "string" || args[0].length > MAX_QUERY_LENGTH) fail("搜索词格式无效");
  },
  ai_writing_get: idOnly("会话 id"),
  ai_writing_rename: (args) => { stringArg(args, 0, "会话 id"); stringArg(args, 1, "标题", 500); },
  ai_writing_delete: idOnly("会话 id"),
  ai_writing_delete_last_assistant: idOnly("会话 id"),
  ai_chat: (args) => {
    stringArg(args, 0, "请求 id");
    if (!Array.isArray(args[1])) fail("消息列表格式无效");
    if (args[2] !== undefined && args[2] !== null) recordArg(args, 2, "AI 选项");
  },
  ai_writing_create: (args) => { recordArg(args, 0, "会话输入"); },
  ai_writing_composer: (args) => { stringArg(args, 0, "会话 id"); recordArg(args, 1, "会话补丁"); },
  ai_writing_append_message: (args) => { recordArg(args, 0, "消息输入"); },
  ai_writing_update_message: (args) => { stringArg(args, 0, "消息 id"); recordArg(args, 1, "消息补丁"); },
  ai_save_pasted_image: (args) => {
    if (!(args[0] instanceof Uint8Array) && !Array.isArray(args[0])) fail("图片字节格式无效");
    stringArg(args, 1, "MIME", 200);
    optionalStringArg(args, 2, "文件名", 500);
  },
  ai_save_settings: (args) => {
    const input = recordArg(args, 0, "AI 设置");
    optionalStringField(input, "activeProviderId", "当前供应商", 100);
    if (input.providers !== undefined) {
      if (!Array.isArray(input.providers) || input.providers.length === 0) fail("AI 供应商列表格式无效");
      for (const item of input.providers) {
        if (!item || typeof item !== "object" || Array.isArray(item)) fail("AI 供应商格式无效");
        const provider = item as Record<string, unknown>;
        requiredStringField(provider, "id", "供应商 id", 100);
        optionalStringField(provider, "baseUrl", "Base URL", 2_000);
        optionalStringField(provider, "model", "模型", 500);
        optionalNumberField(provider, "temperature", "温度");
        optionalStringField(provider, "reasoningEffort", "思考强度", 20);
        if (provider.reasoningEffort !== undefined && !["low", "high", "max"].includes(String(provider.reasoningEffort))) fail("思考强度无效");
        optionalStringField(provider, "thinking", "思考模式", 20);
        if (provider.thinking !== undefined && !["enabled", "disabled"].includes(String(provider.thinking))) fail("思考模式无效");
        optionalStringField(provider, "apiKey", "API Key", 20_000);
        optionalBooleanField(provider, "clearApiKey", "清除密钥");
      }
    }
  },
  ai_test_connection: (args) => {
    if (args[0] === undefined || args[0] === null) return;
    const input = recordArg(args, 0, "AI 草稿");
    optionalStringField(input, "id", "供应商 id", 100);
    optionalStringField(input, "baseUrl", "Base URL", 2_000);
    optionalStringField(input, "model", "模型", 500);
    optionalNumberField(input, "temperature", "温度");
    optionalStringField(input, "apiKey", "API Key", 20_000);
  },
  ai_list_models: (args) => {
    if (args[0] === undefined || args[0] === null) return;
    const input = recordArg(args, 0, "AI 草稿");
    optionalStringField(input, "id", "供应商 id", 100);
    optionalStringField(input, "baseUrl", "Base URL", 2_000);
    optionalStringField(input, "apiKey", "API Key", 20_000);
  },
  ai_cancel: (args) => { stringArg(args, 0, "请求 id"); },
  create_notebook: (args) => {
    stringArg(args, 0, "标题", 500);
    if (args[1] !== undefined && args[1] !== null && args[1] !== "diary") fail("空间格式无效");
    insertPositionArg(args, 2);
  },
  create_group: (args) => {
    stringArg(args, 0, "父节点 id");
    stringArg(args, 1, "标题", 500);
    insertPositionArg(args, 2);
    if (args[3] !== undefined && args[3] !== null) numberArg(args, 3, "排序值");
  },
  delete_tree_node: idOnly("节点 id"),
  move_tree_node_ordered: (args) => {
    stringArg(args, 0, "节点 id");
    if (args[1] !== null && typeof args[1] !== "string") fail("父节点格式无效");
    stringArrayArg(args, 2, "排序列表");
  },
  reorder_tree_nodes: (args) => {
    if (args[0] !== null && typeof args[0] !== "string") fail("父节点格式无效");
    stringArrayArg(args, 1, "排序列表");
  },
  create_history_snapshot: (args) => {
    stringArg(args, 0, "文档 id");
    optionalStringArg(args, 1, "快照正文", MAX_DOC_BODY_BYTES);
    if (args[2] !== undefined && typeof args[2] !== "boolean") fail("强制参数格式无效");
  },
  restore_history: (args) => { numberArg(args, 0, "历史 id"); },
  delete_history: (args) => { numberArg(args, 0, "历史 id"); },
  preview_history_snapshot: (args) => { numberArg(args, 0, "历史 id"); },
  preview_quick_note_history: (args) => { numberArg(args, 0, "历史 id"); },
  restore_quick_note_history: (args) => { numberArg(args, 0, "历史 id"); },
  delete_quick_note_history: (args) => { numberArg(args, 0, "历史 id"); },
  save_history_settings: (args) => {
    const input = recordArg(args, 0, "历史设置");
    optionalBooleanField(input, "enabled", "历史开关");
    optionalNumberField(input, "retentionDays", "保留天数");
    optionalNumberField(input, "maxSnapshots", "最大快照数");
  },
  save_s3_settings: (args) => {
    const input = recordArg(args, 0, "S3 设置");
    optionalStringField(input, "endpoint", "Endpoint", 2_000);
    optionalStringField(input, "region", "Region", 200);
    optionalStringField(input, "bucket", "Bucket", 500);
    optionalStringField(input, "accessKey", "AccessKey", 2_000);
    optionalStringField(input, "secretAccessKey", "SecretKey", 2_000);
    optionalBooleanField(input, "forcePathStyle", "PathStyle");
  },
  save_sync_settings: (args) => {
    const input = recordArg(args, 0, "同步设置");
    optionalBooleanField(input, "enabled", "同步开关");
    optionalStringField(input, "autoMode", "自动同步模式", 50);
    optionalNumberField(input, "autoIntervalMinutes", "自动同步间隔");
  },
  save_s3_gc_settings: (args) => {
    const input = recordArg(args, 0, "S3 GC 设置");
    optionalNumberField(input, "gcRetentionDays", "保留天数");
    optionalNumberField(input, "gcIntervalHours", "清理间隔");
    optionalNumberField(input, "trashAutoPurgeDays", "回收站保留天数");
  },
  save_backup_settings: (args) => {
    const input = recordArg(args, 0, "备份设置");
    optionalBooleanField(input, "enabled", "备份开关");
    optionalNumberField(input, "intervalDays", "备份间隔");
    optionalNumberField(input, "keepCount", "保留份数");
    optionalNumberField(input, "maxBytes", "大小上限");
  },
  update_set_settings: (args) => {
    const input = recordArg(args, 0, "更新设置");
    optionalBooleanField(input, "autoCheck", "自动检查");
    optionalBooleanField(input, "autoDownload", "自动下载");
  },
  update_ignore_version: (args) => { stringArg(args, 0, "版本号", 100); },
  import_s3_config: (args) => { stringArg(args, 0, "迁移码", 100_000); },
  run_s3_deep_cleanup: (args) => { booleanArg(args, 0, "dryRun"); if (args[1] !== undefined && typeof args[1] !== "boolean") fail("ignoreRetention 格式无效"); optionalStringArg(args, 2, "任务 id"); },
  batch_notes: (args) => {
    const input = recordArg(args, 0, "批量操作");
    requiredStringField(input, "action", "批量动作", 30);
    if (!["move", "trash", "tag-add", "tag-remove"].includes(String(input.action))) fail("批量动作无效");
    optionalStringArrayField(input, "ids", "文档 id 列表");
    if (!Array.isArray(input.ids) || input.ids.length === 0) fail("文档 id 列表不能为空");
    if (input.space !== undefined && input.space !== "lake" && input.space !== "quickNotes") fail("空间格式无效");
    if (input.parentId !== undefined && input.parentId !== null && typeof input.parentId !== "string") fail("目标父级格式无效");
    optionalStringArrayField(input, "tagIds", "标签列表");
  },
  duplicate_notes: (args) => {
    const input = recordArg(args, 0, "副本请求");
    if (!Array.isArray(input.ids) || input.ids.length === 0 || input.ids.some((id) => typeof id !== "string")) fail("副本 id 列表格式无效");
    optionalStringField(input, "requestId", "请求 id");
  },
  cancel_duplicate_notes: (args) => { stringArg(args, 0, "请求 id"); },
  copy_note_assets: (args) => { recordArg(args, 0, "资产请求"); },
  create_note_in: (args) => {
    if (args[0] !== null && typeof args[0] !== "string") fail("父节点格式无效");
    stringArg(args, 1, "标题", 500);
    insertPositionArg(args, 2);
    if (args[3] !== undefined && args[3] !== null) numberArg(args, 3, "排序值");
  },
  create_usheet_in: (args) => { if (args[0] !== null && typeof args[0] !== "string") fail("父节点格式无效"); stringArg(args, 1, "标题", 500); },
  create_bitable_in: (args) => { if (args[0] !== null && typeof args[0] !== "string") fail("父节点格式无效"); stringArg(args, 1, "标题", 500); },
  create_board_in: (args) => { if (args[0] !== null && typeof args[0] !== "string") fail("父节点格式无效"); stringArg(args, 1, "标题", 500); },
  create_ink_in: (args) => { if (args[0] !== null && typeof args[0] !== "string") fail("父节点格式无效"); stringArg(args, 1, "标题", 500); },
  create_quick_note: (args) => { recordArg(args, 0, "小记输入"); },
  update_quick_note: (args) => { stringArg(args, 0, "小记 id"); recordArg(args, 1, "小记输入"); },
  upload_resource: (args) => {
    const input = recordArg(args, 0, "资源输入");
    if (!(input.bytes instanceof Uint8Array) && !Array.isArray(input.bytes)) fail("资源字节格式无效");
    requiredStringField(input, "filename", "文件名", 500);
    stringArg(args, 1, "文档 id");
  },
  download_remote_resource: (args) => {
    stringArg(args, 0, "URL", 20_000);
    stringArg(args, 1, "文档 id");
    if (args[2] !== undefined && args[2] !== null) recordArg(args, 2, "下载限制");
  },
  read_asset_preview: (args) => { stringArg(args, 0, "文档 id"); stringArg(args, 1, "文件名", 500); },
  preview_note_orphan: (args) => { stringArg(args, 0, "文档 id"); stringArg(args, 1, "文件名", 500); },
  clean_note_orphans: (args) => {
    stringArg(args, 0, "文档 id");
    if (args[1] !== undefined) stringArrayArg(args, 1, "文件名列表");
  },
  open_attachment: (args) => { stringArg(args, 0, "文档 id"); stringArg(args, 1, "文件名", 500); optionalAssetSpaceArg(args, 2); },
  show_attachment_in_folder: (args) => { stringArg(args, 0, "文档 id"); stringArg(args, 1, "文件名", 500); optionalAssetSpaceArg(args, 2); },
  copy_asset_path: (args) => { stringArg(args, 0, "文档 id"); stringArg(args, 1, "文件名", 500); optionalAssetSpaceArg(args, 2); },
  copy_asset_image: (args) => { stringArg(args, 0, "文档 id"); stringArg(args, 1, "文件名", 500); optionalAssetSpaceArg(args, 2); },
  save_asset_as: (args) => { stringArg(args, 0, "文档 id"); stringArg(args, 1, "文件名", 500); optionalStringArg(args, 2, "展示名", 500); optionalAssetSpaceArg(args, 3); },
  open_note_assets: idOnly(),
  delete_orphan_asset: (args) => {
    const value = args[0];
    if (typeof value === "number") { if (!Number.isFinite(value)) fail("孤儿 id 格式无效"); return; }
    if (!value || typeof value !== "object") fail("孤儿 id 格式无效");
    // 261214：小记孤儿改传 { space, noteId, filename }（没有 orphan 行号）。
    const obj = value as Record<string, unknown>;
    if (obj.space !== "quickNotes") fail("空间格式无效");
    requiredStringField(obj, "noteId", "小记 id");
    requiredStringField(obj, "filename", "文件名", 500);
  },
  read_orphan_preview: (args) => { numberArg(args, 0, "孤儿 id"); },
  ack_sync_conflicts: (args) => { if (args[0] !== undefined) stringArrayArg(args, 0, "冲突 id 列表"); },
  restore_sync_conflict: idOnly("冲突 id"),
  restore_trash: idOnly(),
  purge_trash: idOnly(),
  ensure_trash_note_assets: idOnly(),
  convert_quick_note: (args) => { stringArg(args, 0, "小记 id"); stringArg(args, 1, "笔记本 id"); },
  diary_to_quick_note: idOnly(),
  restore_missing_body_from_cloud: idOnly(),
  export_note: (args) => {
    stringArg(args, 0, "文档 id");
    stringArg(args, 1, "格式", 50);
    optionalStringArg(args, 2, "导出目录", 10_000);
    if (args[3] !== undefined && args[3] !== null) recordArg(args, 3, "导出选项");
  },
  read_ink_page_svg: (args) => { stringArg(args, 0, "文档 id"); stringArrayArg(args, 1, "页面列表"); },
  export_ink_page_svg: (args) => { stringArg(args, 0, "文档 id"); stringArrayArg(args, 1, "页面列表"); optionalStringArg(args, 2, "导出目录", 10_000); },
  save_ink_page_png: (args) => {
    optionalStringArg(args, 0, "导出目录", 10_000);
    stringArg(args, 1, "标题", 500);
    if (!(args[2] instanceof Uint8Array) && !Array.isArray(args[2])) fail("PNG 字节格式无效");
  },
  save_draft_journal: (args) => {
    const draft = recordArg(args, 0, "草稿");
    requiredStringField(draft, "noteId", "文档 id");
    requiredStringField(draft, "updatedAt", "更新时间", 100);
    if (typeof field(draft, "content") !== "string") fail("草稿正文格式无效");
    if (typeof field(draft, "content") === "string" && (field(draft, "content") as string).length > MAX_DOC_BODY_BYTES) fail("草稿正文过长");
    optionalStringField(draft, "title", "草稿标题", 500);
  },
  read_app_log: (args) => {
    const input = recordArg(args, 0, "日志参数");
    optionalStringField(input, "keyword", "日志关键词", 200);
    optionalNumberField(input, "maxLines", "日志行数");
    optionalNumberField(input, "context", "上下文行数");
  },
  save_file_scan_settings: (args) => {
    const input = recordArg(args, 0, "扫描设置");
    optionalNumberField(input, "intervalHours", "扫描间隔");
  },
  set_web_enabled: (args) => { booleanArg(args, 0, "Web 开关"); },
  run_workspace_backup: (args) => { stringArg(args, 0, "备份目录", 10_000); },
  restore_workspace_from_backup: (args) => { stringArg(args, 0, "备份文件", 10_000); },
  restore_workspace_from_backup_dir: (args) => { stringArg(args, 0, "备份目录", 10_000); },
  export_notes_batch: (args) => {
    const input = recordArg(args, 0, "批量导出请求");
    if (!Array.isArray(input.ids) || input.ids.length === 0 || input.ids.some((id) => typeof id !== "string")) fail("导出 id 列表格式无效");
    optionalStringField(input, "dirPath", "导出目录", 10_000);
    if (input.boardImages !== undefined) {
      if (!input.boardImages || typeof input.boardImages !== "object" || Array.isArray(input.boardImages)) fail("画板图像格式无效");
      for (const item of Object.values(input.boardImages as Record<string, unknown>)) {
        if (!item || typeof item !== "object" || Array.isArray(item)) fail("画板图像条目格式无效");
        const entry = item as Record<string, unknown>;
        if (entry.format !== "png" && entry.format !== "svg") fail("画板图像格式无效");
        if (!(entry.bytes instanceof Uint8Array) && !Array.isArray(entry.bytes)) fail("画板图像字节格式无效");
      }
    }
  },
  write_batch_export_file: (args) => {
    const input = recordArg(args, 0, "批量写文件请求");
    requiredStringField(input, "dirPath", "导出目录", 10_000);
    requiredStringField(input, "fileName", "文件名", 500);
    requiredStringField(input, "ext", "扩展名", 10);
    if (input.ext !== "png" && input.ext !== "svg") fail("扩展名无效");
    if (!(input.bytes instanceof Uint8Array) && !Array.isArray(input.bytes)) fail("文件字节格式无效");
  },
  open_export_dir: (args) => { stringArg(args, 0, "导出目录", 10_000); },
  board_materials: (args) => {
    const input = recordArg(args, 0, "素材请求");
    requiredStringField(input, "op", "素材操作", 20);
    if (!["list", "save", "delete", "open"].includes(String(input.op))) fail("素材操作无效");
    if (input.op === "delete") requiredStringField(input, "file", "素材文件名", 500);
    if (input.op === "save") {
      requiredStringField(input, "name", "素材名称", 500);
      if (!Array.isArray(input.elements)) fail("素材内容格式无效");
      optionalNumberField(input, "width", "素材宽度");
      optionalNumberField(input, "height", "素材高度");
    }
  },
  rebuild_orphan_notes: (args) => { stringArrayArg(args, 0, "孤儿 id 列表"); },
  list_note_orphans: idOnly(),
  pick_import_files: (args) => { optionalStringArg(args, 0, "导入类型", 100); optionalStringArg(args, 1, "任务 id"); },
  cancel_task: (args) => { stringArg(args, 0, "任务 id"); },
  portable_export_run: (args) => { optionalStringArg(args, 0, "任务 id"); },
  run_backup_now: (args) => { optionalStringArg(args, 0, "任务 id"); },
  read_import_image: (args) => { stringArg(args, 0, "文件路径", 20_000); },
  ensure_note_caches: (args) => {
    stringArg(args, 0, "文档 id");
    optionalStringArg(args, 1, "正文", MAX_DOC_BODY_BYTES);
  },
  delete_draft_journal: idOnly("草稿 id"),
  rename_asset_display: (args) => {
    stringArg(args, 0, "文档 id");
    stringArg(args, 1, "文件名", 500);
    stringArg(args, 2, "展示名", 500);
  },
  export_bitable_csv: (args) => { stringArg(args, 0, "文档 id"); optionalStringArg(args, 1, "导出目录", 10_000); },
  export_table_csv: (args) => { stringArg(args, 0, "文档 id"); optionalStringArg(args, 1, "导出目录", 10_000); optionalStringArg(args, 2, "工作表 id", 500); },
  export_usheet_xlsx: (args) => { stringArg(args, 0, "文档 id"); optionalStringArg(args, 1, "导出目录", 10_000); },
  export_bitable_zip: (args) => { stringArg(args, 0, "文档 id"); optionalStringArg(args, 1, "导出目录", 10_000); },
  reveal_note_file: idOnly(),
  reveal_data_folder: (args) => { stringArg(args, 0, "目录类型", 100); },
  // 261228 本地 Markdown 编辑器（独立文件服务）。
  local_md_list_directory: (args) => { stringArg(args, 0, "目录 id", 500); },
  // 261231：拖入 .md 打开 —— 只校验容器形状与总量上限（≤50）；单条非字符串 / 空 / >4096 由 handler 跳过（不整批拒绝）。
  local_md_register_dropped_files: (args) => {
    const value = args[0];
    if (!Array.isArray(value)) fail("拖入文件列表格式无效");
    if (value.length > 50) fail("拖入文件数量超过上限");
  },
  local_md_close_directory: (args) => { stringArg(args, 0, "目录 id", 500); },
  local_md_create_file: (args) => {
    stringArg(args, 0, "目录 id", 500);
    optionalStringArg(args, 1, "父目录", 20_000);
    stringArg(args, 2, "文件名", 500);
  },
  local_md_remove_temp_file: (args) => { stringArg(args, 0, "临时文件 id", 500); },
  local_md_read_file: (args) => { localMarkdownTargetArg(args, 0); },
  local_md_write_file: (args) => {
    localMarkdownTargetArg(args, 0);
    if (typeof args[1] !== "string" || args[1].length > 60_000_000) fail("文件内容格式无效");
    optionalStringArg(args, 2, "文件哈希", 128);
  },
  local_md_read_asset: (args) => { localMarkdownTargetArg(args, 0); stringArg(args, 1, "图片地址", 20_000); },
  local_md_import_asset: (args) => {
    localMarkdownTargetArg(args, 0);
    stringArg(args, 1, "图片文件名", 500);
    const data = args[2];
    const bytes = data instanceof ArrayBuffer
      ? data.byteLength
      : ArrayBuffer.isView(data) ? (data as ArrayBufferView).byteLength : -1;
    if (bytes < 0) fail("图片字节格式无效");
    if (bytes === 0) fail("图片内容为空");
    // 与 localMarkdownService.LOCAL_MARKDOWN_MAX_ASSET_BYTES 同口径（20MB）。
    if (bytes > 20 * 1024 * 1024) fail("图片超过 20MB");
  },
  local_md_import_remote_asset: (args) => {
    localMarkdownTargetArg(args, 0);
    stringArg(args, 1, "图片地址", 20_000);
    optionalStringArg(args, 2, "图片文件名", 500);
  },
  local_md_rename_file: (args) => {
    localMarkdownTargetArg(args, 0);
    stringArg(args, 1, "文件名", 500);
  },
  local_md_move_file: (args) => {
    localMarkdownTargetArg(args, 0);
    stringArg(args, 1, "目标目录 id", 500);
    optionalStringArg(args, 2, "目标文件夹", 20_000);
  },
  local_md_delete_file: (args) => { localMarkdownTargetArg(args, 0); },
  local_md_open_external: (args) => { localMarkdownTargetArg(args, 0); },
  local_md_reveal_in_folder: (args) => { localMarkdownTargetArg(args, 0); },
};

/** 校验命中规则的通道；未登记通道不做额外限制。 */
export function validateIpcArgs(channel: string, args: unknown[]): void {
  const rule = RULES[channel];
  if (rule) rule(args);
}

/** 测试/诊断用：当前已登记运行时规则的通道。 */
export function validatedIpcChannels(): string[] {
  return Object.keys(RULES).sort();
}
