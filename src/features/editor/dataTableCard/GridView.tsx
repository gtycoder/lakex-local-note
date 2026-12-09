/**
 * 表格视图（grid）：行号 + 表头改名 / 加字段 / 删字段 + 单元格编辑（五种类型）+ 加行 / 删行。
 *
 * 只读态（viewer）走同一套表格结构，但不渲染任何 input / button / select（编辑控件只在 mode=edit 出现）。
 */
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { BitableField, BitableFieldType, BitableRecord } from "../../../core/bitable/types.js";
import type { DataTableCardValue } from "../../../core/dataTableCard/value.js";
import { EditableCell, ReadOnlyCell, type CellHandlers } from "./cells.js";
import { FieldMenu } from "./FieldMenu.js";
import { DATA_TABLE_FIELD_TYPES, DATA_TABLE_FIELD_TYPE_LABEL, type DataTableSelectOptionDraft } from "./model.js";

export interface GridViewProps {
  value: DataTableCardValue;
  mode: "edit" | "view";
  noteId?: string;
  /** 移动端只读：附件只展示，不调桌面 preview（默认 true = 桌面行为不变）。 */
  previewEnabled?: boolean;
  /** 筛选把记录全过滤掉时的空态文案（缺省 = 「还没有记录」）。 */
  emptyNote?: string;
  onCellChange?: (recordId: string, fieldId: string, cellValue: unknown) => void;
  onFlush?: () => void;
  onCompositionStart?: () => void;
  onCompositionEnd?: () => void;
  onAddRow?: () => void;
  onDeleteRow?: (recordId: string) => void;
  onAddField?: (type: BitableFieldType) => void;
  onDeleteField?: (fieldId: string) => void;
  onRenameField?: (fieldId: string, name: string) => void;
  onChangeFieldType?: (fieldId: string, type: BitableFieldType) => boolean;
  onSaveFieldOptions?: (fieldId: string, options: DataTableSelectOptionDraft[]) => boolean;
  onAddFiles?: (recordId: string, fieldId: string, files: File[]) => void;
  onPickFiles?: (recordId: string, fieldId: string) => void;
  onRemoveAttachment?: (recordId: string, fieldId: string, filename: string) => void;
}

function handlersFor(
  props: GridViewProps,
  record: BitableRecord,
  field: BitableField,
): CellHandlers {
  return {
    onCellChange: (value) => props.onCellChange?.(record.id, field.id, value),
    onFlush: props.onFlush,
    onCompositionStart: props.onCompositionStart,
    onCompositionEnd: props.onCompositionEnd,
    onAddFiles: (files) => props.onAddFiles?.(record.id, field.id, files),
    onPickFiles: () => props.onPickFiles?.(record.id, field.id),
    onRemoveAttachment: (filename) => props.onRemoveAttachment?.(record.id, field.id, filename),
  };
}

export function GridView(props: GridViewProps) {
  const { value, mode, noteId, previewEnabled = true } = props;
  const readOnly = mode === "view";
  const [addFieldOpen, setAddFieldOpen] = useState(false);
  const primaryId = value.fields[0]?.id;

  return (
    <div className="lake-data-table__gridblock">
      <div className="lake-data-table__tablewrap">
        <table className="lake-data-table__table">
          <thead>
            <tr>
              <th scope="col" className="lake-data-table__rownum-head" aria-label="行号">#</th>
              {value.fields.map((field) => (
                <th key={field.id} scope="col" className="lake-data-table__head" data-field-id={field.id}>
                  <div className="lake-data-table__head-inner">
                    {readOnly
                      ? <span className="lake-data-table__headname-text" title={field.name}>{field.name}</span>
                      : (
                        <input
                          key={field.name}
                          className="lake-data-table__headname"
                          defaultValue={field.name}
                          aria-label={"字段名：" + field.name}
                          title="点一下改字段名"
                          autoComplete="off"
                          spellCheck={false}
                          onBlur={(event) => props.onRenameField?.(field.id, event.target.value)}
                          onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur(); }}
                        />
                      )}
                    {readOnly || !props.onChangeFieldType
                      ? (
                        <span className="lake-data-table__headtype" title="字段类型">
                          {DATA_TABLE_FIELD_TYPE_LABEL[field.type as BitableFieldType] ?? field.type}
                        </span>
                      )
                      : (
                        <FieldMenu
                          value={value}
                          field={field}
                          isPrimary={field.id === primaryId}
                          onChangeType={(type) => props.onChangeFieldType?.(field.id, type) ?? false}
                          onSaveOptions={(options) => props.onSaveFieldOptions?.(field.id, options) ?? false}
                        />
                      )}
                    {!readOnly && field.id !== primaryId && props.onDeleteField && (
                      <button
                        type="button"
                        className="lake-data-table__head-del"
                        aria-label={"删除字段 " + field.name}
                        title={"删除字段 " + field.name}
                        onClick={() => props.onDeleteField?.(field.id)}
                      >
                        <Trash2 size={13} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {value.records.length === 0 && (
              <tr>
                <td className="lake-data-table__empty" colSpan={value.fields.length + 1}>{props.emptyNote ?? "还没有记录"}</td>
              </tr>
            )}
            {value.records.map((record, rowIndex) => (
              <tr key={record.id} data-record-id={record.id}>
                <th scope="row" className="lake-data-table__rownum">
                  <span className="lake-data-table__rownum-text">{rowIndex + 1}</span>
                  {!readOnly && props.onDeleteRow && (
                    <button
                      type="button"
                      className="lake-data-table__row-del"
                      aria-label={"删除第 " + (rowIndex + 1) + " 行"}
                      title={"删除第 " + (rowIndex + 1) + " 行"}
                      onClick={() => props.onDeleteRow?.(record.id)}
                    >
                      <Trash2 size={13} aria-hidden="true" />
                    </button>
                  )}
                </th>
                {value.fields.map((field) => (
                  <td key={field.id} className="lake-data-table__cell" data-record-id={record.id} data-field-id={field.id}>
                    {readOnly
                      ? <ReadOnlyCell field={field} record={record} noteId={noteId} previewEnabled={previewEnabled} />
                      : <EditableCell field={field} record={record} noteId={noteId} handlers={handlersFor(props, record, field)} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {!readOnly && (
        <div className="lake-data-table__actions">
          <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" onClick={props.onAddRow}>
            <Plus size={14} aria-hidden="true" /> 行
          </button>
          <button
            type="button"
            className="ln-btn ln-btn--ghost ln-btn--compact"
            aria-expanded={addFieldOpen}
            onClick={() => setAddFieldOpen((open) => !open)}
          >
            <Plus size={14} aria-hidden="true" /> 字段
          </button>
          {addFieldOpen && (
            <div className="lake-data-table__addfield" role="menu" aria-label="选择字段类型">
              {DATA_TABLE_FIELD_TYPES.map((type) => (
                <button
                  key={type}
                  type="button"
                  role="menuitem"
                  className="ln-btn ln-btn--secondary ln-btn--compact"
                  onClick={() => { setAddFieldOpen(false); props.onAddField?.(type); }}
                >
                  {DATA_TABLE_FIELD_TYPE_LABEL[type]}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
