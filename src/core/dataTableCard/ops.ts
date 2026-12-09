/**
 * 内联数据表卡（core/dataTableCard）：**不可变写操作**（行 / 列 / 视图 / 附件）。
 *
 * 约定：
 * - 全部纯函数，返回新卡值；**输入与结果相同（含无效 id / 未变化 / 触顶）时返回原引用**，
 *   这样调用方可以用 `next === prev` 判断要不要落一次卡值（= 一次撤销事务）。
 * - 行 / 字段上限在这里按 `DATA_TABLE_MAX_RECORDS` / `DATA_TABLE_MAX_FIELDS` 直接拦住；
 *   字节 / 非空单元上限交给 `checkDataTableCaps`（单一来源 = value.ts），
 *   避免一次文字输入被静默丢弃。
 * - 主字段 = fields[0]（文本），删除主字段是 no-op。
 * - 删除字段时同步清掉记录值和视图里所有指向它的配置（与多维表文档层同一口径）。
 */
import type {
  BitableField,
  BitableFillRule,
  BitableFilterGroup,
  BitableFilterNode,
  BitableRecord,
  BitableView,
  BitableViewType,
} from "../bitable/types.js";
import { nowIso } from "../bitable/types.js";
import {
  DATA_TABLE_MAX_FIELDS,
  DATA_TABLE_MAX_RECORDS,
  createDataTableRecord,
  createDataTableTextField,
  createDataTableView,
  isPlainObject,
  nextDataTableFieldName,
  type DataTableAttachmentRef,
  type DataTableCardValue,
} from "./value.js";

/** 单元格值语义相等（支持附件数组 / 普通对象；对象键顺序不影响结果）。 */
function cellValuesEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, index) => cellValuesEqual(item, b[index]));
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const aKeys = Object.keys(a);
    const bKeys = Object.keys(b);
    if (aKeys.length !== bKeys.length) return false;
    return aKeys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && cellValuesEqual(a[key], b[key]));
  }
  return false;
}

/** 写一个已知记录索引的单元格（内部用；调用方已做存在性检查）。 */
function writeCell(
  value: DataTableCardValue,
  recordIndex: number,
  fieldId: string,
  cellValue: unknown,
): DataTableCardValue {
  const record = value.records[recordIndex];
  const records = value.records.slice();
  records[recordIndex] = {
    ...record,
    values: { ...record.values, [fieldId]: cellValue },
    updatedAt: nowIso(),
  };
  return { ...value, records };
}

// ---------------------------------------------------------------------------
// 行
// ---------------------------------------------------------------------------

/** 追加一条空记录；到达 `DATA_TABLE_MAX_RECORDS` 上限返回原引用。 */
export function addRecord(value: DataTableCardValue): DataTableCardValue {
  if (value.records.length >= DATA_TABLE_MAX_RECORDS) return value;
  return { ...value, records: [...value.records, createDataTableRecord()] };
}

/** 删除一条记录；id 不存在返回原引用。 */
export function deleteRecord(value: DataTableCardValue, recordId: string): DataTableCardValue {
  const records = value.records.filter((record) => record.id !== recordId);
  if (records.length === value.records.length) return value;
  return { ...value, records };
}

/**
 * 写一个单元格；记录/字段不存在、或值语义未变化时返回原引用。
 * `undefined` = 清空该单元格（删 key，不写 `undefined`）。
 */
export function updateCell(
  value: DataTableCardValue,
  recordId: string,
  fieldId: string,
  cellValue: unknown,
): DataTableCardValue {
  const recordIndex = value.records.findIndex((record) => record.id === recordId);
  if (recordIndex < 0) return value;
  if (!value.fields.some((field) => field.id === fieldId)) return value;
  const record = value.records[recordIndex];
  const hasValue = Object.prototype.hasOwnProperty.call(record.values, fieldId);
  if (cellValue === undefined) {
    if (!hasValue) return value;
  } else if (hasValue && cellValuesEqual(record.values[fieldId], cellValue)) {
    return value;
  }
  const values = { ...record.values };
  if (cellValue === undefined) delete values[fieldId];
  else values[fieldId] = cellValue;
  const records = value.records.slice();
  records[recordIndex] = { ...record, values, updatedAt: nowIso() };
  return { ...value, records };
}

// ---------------------------------------------------------------------------
// 列
// ---------------------------------------------------------------------------

/** 追加一个文本字段（默认名「字段 N」自动避重）；到达 `DATA_TABLE_MAX_FIELDS` 上限返回原引用。 */
export function addTextField(value: DataTableCardValue, name?: string): DataTableCardValue {
  if (value.fields.length >= DATA_TABLE_MAX_FIELDS) return value;
  const clean = typeof name === "string" ? name.trim() : "";
  const field = createDataTableTextField(clean || nextDataTableFieldName(value.fields));
  return { ...value, fields: [...value.fields, field] };
}

/**
 * 删除一个字段：主字段（fields[0]）/ 不存在 / 只剩一个字段时返回原引用。
 * 同时清掉所有记录里的该列值，以及视图里指向它的配置。
 */
export function deleteField(value: DataTableCardValue, fieldId: string): DataTableCardValue {
  if (value.fields.length <= 1) return value;
  if (value.fields[0]?.id === fieldId) return value;
  const index = value.fields.findIndex((field) => field.id === fieldId);
  if (index < 0) return value;
  const fields = value.fields.filter((field) => field.id !== fieldId);

  let recordsChanged = false;
  const records = value.records.map((record) => {
    if (!Object.prototype.hasOwnProperty.call(record.values, fieldId)) return record;
    recordsChanged = true;
    const values = { ...record.values };
    delete values[fieldId];
    return { ...record, values };
  });

  let viewsChanged = false;
  const views = value.views.map((view) => {
    const stripped = stripFieldFromView(view, fieldId);
    if (stripped !== view) viewsChanged = true;
    return stripped;
  });

  return {
    ...value,
    fields,
    records: recordsChanged ? records : value.records,
    views: viewsChanged ? views : value.views,
  };
}

/** 重命名字段；空名 / 未变化 / 字段不存在返回原引用。 */
export function renameField(value: DataTableCardValue, fieldId: string, name: string): DataTableCardValue {
  const index = value.fields.findIndex((field) => field.id === fieldId);
  if (index < 0) return value;
  const clean = name.trim();
  if (!clean || clean === value.fields[index].name) return value;
  const fields = value.fields.slice();
  fields[index] = { ...value.fields[index], name: clean };
  return { ...value, fields };
}

// ---------------------------------------------------------------------------
// 视图
// ---------------------------------------------------------------------------

/** 追加一个视图并切到它（新建后立刻可见）；视图数没有硬上限。 */
export function addView(
  value: DataTableCardValue,
  type: BitableViewType,
  name?: string,
): DataTableCardValue {
  const view = createDataTableView(type, name);
  return { ...value, views: [...value.views, view], activeViewId: view.id };
}

/** 删除一个视图；只剩一个或 id 不存在时返回原引用（至少留一个视图）。 */
export function deleteView(value: DataTableCardValue, viewId: string): DataTableCardValue {
  if (value.views.length <= 1) return value;
  const index = value.views.findIndex((view) => view.id === viewId);
  if (index < 0) return value;
  const views = value.views.filter((view) => view.id !== viewId);
  const activeViewId = value.activeViewId === viewId
    ? (views[Math.min(index, views.length - 1)]?.id ?? views[0].id)
    : value.activeViewId;
  return { ...value, views, activeViewId };
}

/** 切换当前视图；id 不存在或已是当前视图时返回原引用。 */
export function setActiveView(value: DataTableCardValue, viewId: string): DataTableCardValue {
  if (value.activeViewId === viewId) return value;
  if (!value.views.some((view) => view.id === viewId)) return value;
  return { ...value, activeViewId: viewId };
}

/** 重命名视图；空名 / 未变化 / 视图不存在返回原引用。 */
export function renameView(value: DataTableCardValue, viewId: string, name: string): DataTableCardValue {
  const index = value.views.findIndex((view) => view.id === viewId);
  if (index < 0) return value;
  const clean = name.trim();
  if (!clean || clean === value.views[index].name) return value;
  const views = value.views.slice();
  views[index] = { ...value.views[index], name: clean };
  return { ...value, views };
}

// ---------------------------------------------------------------------------
// 附件 / 图片
// ---------------------------------------------------------------------------

function isAttachmentField(field: BitableField): boolean {
  return field.type === "attachment" || field.type === "image";
}

/** 宽容读取附件单元格：数组 / 单个对象 / 空值都归一成数组。 */
function attachmentItems(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw === undefined || raw === null) return [];
  return [raw];
}

/** 附件去重键：新形状用 filename，旧形状（file）也认。 */
function attachmentFilename(item: unknown): string {
  if (!isPlainObject(item)) return "";
  const raw = item.filename ?? item.file;
  return typeof raw === "string" ? raw : "";
}

/** 画册封面只接受可直接渲染的 url（没有 url 的历史附件不硬编成文件路径）。 */
function attachmentUrl(item: unknown): string | null {
  if (typeof item === "string") return item || null;
  if (!isPlainObject(item)) return null;
  return typeof item.url === "string" && item.url ? item.url : null;
}

function normalizeAttachmentRef(ref: DataTableAttachmentRef): DataTableAttachmentRef | null {
  if (!isPlainObject(ref)) return null;
  const filename = typeof ref.filename === "string" ? ref.filename.trim() : "";
  const url = typeof ref.url === "string" ? ref.url.trim() : "";
  if (!filename || !url) return null;
  const name = typeof ref.name === "string" && ref.name.trim() ? ref.name : filename;
  const size = typeof ref.size === "number" && Number.isFinite(ref.size) && ref.size >= 0 ? ref.size : 0;
  const normalized: DataTableAttachmentRef = { filename, url, name, size };
  if (typeof ref.mime === "string" && ref.mime.trim()) normalized.mime = ref.mime;
  return normalized;
}

/**
 * 往附件 / 图片字段追加一项；同一 filename 视为同一文件（替换而不是重复）。
 * 字段不存在 / 不是附件类 / 记录不存在 / ref 非法 / 内容未变化 → 原引用。
 */
export function addAttachment(
  value: DataTableCardValue,
  recordId: string,
  fieldId: string,
  ref: DataTableAttachmentRef,
): DataTableCardValue {
  if (!value.fields.some((field) => field.id === fieldId && isAttachmentField(field))) return value;
  const recordIndex = value.records.findIndex((record) => record.id === recordId);
  if (recordIndex < 0) return value;
  const normalized = normalizeAttachmentRef(ref);
  if (!normalized) return value;
  const record = value.records[recordIndex];
  const items = attachmentItems(record.values[fieldId]);
  const existingIndex = items.findIndex((item) => attachmentFilename(item) === normalized.filename);
  if (existingIndex >= 0 && cellValuesEqual(items[existingIndex], normalized)) return value;
  const nextItems = items.slice();
  if (existingIndex >= 0) nextItems[existingIndex] = normalized;
  else nextItems.push(normalized);
  return writeCell(value, recordIndex, fieldId, nextItems);
}

/** 按 filename 移除附件；字段/记录/filename 不存在或未命中返回原引用（最后一项移除后保留空数组）。 */
export function removeAttachment(
  value: DataTableCardValue,
  recordId: string,
  fieldId: string,
  filename: string,
): DataTableCardValue {
  if (!filename) return value;
  if (!value.fields.some((field) => field.id === fieldId && isAttachmentField(field))) return value;
  const recordIndex = value.records.findIndex((record) => record.id === recordId);
  if (recordIndex < 0) return value;
  const record = value.records[recordIndex];
  const items = attachmentItems(record.values[fieldId]);
  const nextItems = items.filter((item) => attachmentFilename(item) !== filename);
  if (nextItems.length === items.length) return value;
  return writeCell(value, recordIndex, fieldId, nextItems);
}

/**
 * 画册封面 url：
 * - 配置了 galleryCoverFieldId → 只认该字段（字段失效 / 类型不对 / 空 → null）；
 * - 未配置 → 按字段顺序取第一个有可用 url 的图片 / 附件字段。
 */
export function galleryCoverOf(
  view: BitableView | undefined,
  record: BitableRecord | undefined,
  fields: readonly BitableField[],
): string | null {
  if (!record) return null;
  const coverOf = (field: BitableField): string | null => {
    const items = attachmentItems(record.values[field.id]);
    return items.length > 0 ? attachmentUrl(items[0]) : null;
  };
  const configuredId = typeof view?.galleryCoverFieldId === "string" ? view.galleryCoverFieldId : "";
  if (configuredId) {
    const field = fields.find((candidate) => candidate.id === configuredId);
    if (!field || !isAttachmentField(field)) return null;
    return coverOf(field);
  }
  for (const field of fields) {
    if (!isAttachmentField(field)) continue;
    const url = coverOf(field);
    if (url) return url;
  }
  return null;
}

/** 看板分组字段 = 视图配置的单选字段；未配置 / 字段不存在 / 不是单选 → null（渲染层回退表格）。 */
export function kanbanGroupFieldOf(
  view: BitableView | undefined,
  fields: readonly BitableField[],
): BitableField | null {
  const fieldId = typeof view?.kanbanGroupFieldId === "string" ? view.kanbanGroupFieldId : "";
  if (!fieldId) return null;
  const field = fields.find((candidate) => candidate.id === fieldId);
  return field && field.type === "select" ? field : null;
}

// ---------------------------------------------------------------------------
// 删除字段时的视图清理（只依赖 bitable 类型；与多维表文档层同口径）
// ---------------------------------------------------------------------------

const VIEW_LIST_KEYS = [
  "hiddenFieldIds",
  "fieldOrder",
  "formFieldIds",
  "highlightDuplicateFieldIds",
  "kanbanFieldIds",
  "galleryFieldIds",
] as const;

const VIEW_MAP_KEYS = ["columnStats", "columnTextColors", "formDescriptions"] as const;

const VIEW_FIELD_ID_KEYS = [
  "kanbanGroupFieldId",
  "galleryCoverFieldId",
  "calendarStartFieldId",
  "calendarEndFieldId",
  "calendarTitleFieldId",
  "calendarColorFieldId",
] as const;

function stripStringId(list: unknown, fieldId: string): string[] | null {
  if (!Array.isArray(list) || !list.includes(fieldId)) return null;
  return list.filter((id): id is string => typeof id === "string" && id !== fieldId);
}

function isFilterGroup(node: BitableFilterNode): node is BitableFilterGroup {
  return isPlainObject(node) && Array.isArray(node.filters);
}

/** 递归清筛选树里指向该字段的规则；变空的分组一并移除。null = 无变化。 */
function stripFilterNodes(nodes: readonly BitableFilterNode[], fieldId: string): BitableFilterNode[] | null {
  let changed = false;
  const out: BitableFilterNode[] = [];
  for (const node of nodes) {
    if (isFilterGroup(node)) {
      const children = stripFilterNodes(node.filters, fieldId);
      if (children === null) {
        out.push(node);
        continue;
      }
      changed = true;
      if (children.length === 0) continue;
      out.push({ ...node, filters: children });
      continue;
    }
    if (isPlainObject(node) && node.fieldId === fieldId) {
      changed = true;
      continue;
    }
    out.push(node);
  }
  return changed ? out : null;
}

function fillRuleUsesField(rule: BitableFillRule, fieldId: string): boolean {
  if (!isPlainObject(rule)) return false;
  if (rule.mode === "column") return rule.fieldId === fieldId;
  return isPlainObject(rule.condition) && rule.condition.fieldId === fieldId;
}

/** 从单个视图里清掉指向 fieldId 的配置；未引用返回原引用。 */
function stripFieldFromView(view: BitableView, fieldId: string): BitableView {
  let changed = false;
  const next: BitableView = { ...view };
  const writable = next as Record<string, unknown>;

  for (const key of VIEW_LIST_KEYS) {
    const stripped = stripStringId(view[key], fieldId);
    if (stripped) {
      writable[key] = stripped;
      changed = true;
    }
  }

  for (const key of VIEW_MAP_KEYS) {
    const map = view[key];
    if (isPlainObject(map) && Object.prototype.hasOwnProperty.call(map, fieldId)) {
      const copy = { ...map };
      delete copy[fieldId];
      if (Object.keys(copy).length > 0) writable[key] = copy;
      else delete writable[key];
      changed = true;
    }
  }

  for (const key of VIEW_FIELD_ID_KEYS) {
    if (view[key] === fieldId) {
      delete writable[key];
      changed = true;
    }
  }

  const sorts = view.sorts;
  if (sorts?.some((rule) => isPlainObject(rule) && rule.fieldId === fieldId)) {
    next.sorts = sorts.filter((rule) => !(isPlainObject(rule) && rule.fieldId === fieldId));
    changed = true;
  }

  const groups = view.groups;
  if (groups?.some((rule) => isPlainObject(rule) && rule.fieldId === fieldId)) {
    next.groups = groups.filter((rule) => !(isPlainObject(rule) && rule.fieldId === fieldId));
    changed = true;
  }

  const fillRules = view.fillRules;
  if (fillRules?.length) {
    const kept = fillRules.filter((rule) => !fillRuleUsesField(rule, fieldId));
    if (kept.length !== fillRules.length) {
      if (kept.length > 0) next.fillRules = kept;
      else delete writable.fillRules;
      changed = true;
    }
  }

  const filters = view.filters;
  if (filters?.length) {
    const stripped = stripFilterNodes(filters, fieldId);
    if (stripped) {
      if (stripped.length > 0) next.filters = stripped;
      else delete writable.filters;
      changed = true;
    }
  }

  return changed ? next : view;
}
