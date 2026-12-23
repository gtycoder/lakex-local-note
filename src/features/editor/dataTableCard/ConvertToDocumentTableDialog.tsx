/** 「转为文档表格」确认框（数据表卡内动作）：把不可逆的替换范围/副作用说清楚。 */
import { NativeDialog } from "../../../components/ui/Overlay";
import type { DataTableDocumentTablePlan } from "./toDocumentTable.js";

export interface ConvertToDocumentTableDialogProps {
  plan: DataTableDocumentTablePlan;
  error: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConvertToDocumentTableDialog({ plan, error, onCancel, onConfirm }: ConvertToDocumentTableDialogProps) {
  return (
    <NativeDialog open onDismiss={onCancel} label="转为文档表格" className="lake-data-table__convert-dialog">
      <header className="ln-dialog__head">
        <h3 className="ln-dialog__title">转为文档表格</h3>
      </header>
      <div className="ln-dialog__body">
        <p>将当前数据表转为文档内的普通表格，原数据表卡会被替换（转换可用撤销恢复）。</p>
        <ul className="ln-list">
          <li>范围：当前视图「{plan.viewName}」可见的 <strong>{plan.rows}</strong> 行 × <strong>{plan.columns}</strong> 个字段（已应用筛选/排序）。</li>
          <li>图片 / 附件字段会原样转成文档表格里的图片卡 / 附件卡（共 {plan.mediaCount} 个）。</li>
          <li>数据表的多个视图、筛选/排序设置和多视图能力不会保留。</li>
        </ul>
        {error && <p role="alert"><span className="ln-tag ln-tag--error">{error}</span></p>}
      </div>
      <div className="ln-dialog__actions">
        <button type="button" className="ln-btn ln-btn--secondary" onClick={onCancel}>取消</button>
        <button type="button" className="ln-btn ln-btn--primary" onClick={onConfirm}>转换</button>
      </div>
    </NativeDialog>
  );
}
