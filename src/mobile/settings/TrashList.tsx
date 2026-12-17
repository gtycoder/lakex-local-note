import { useCallback, useEffect, useMemo, useState } from "react";
import { BookOpen, ChevronDown, ChevronRight, Feather, Folder, File, RotateCcw, Trash } from "lucide-react";
import { isInTrashTreeScope, trashTreeOf, type TrashBranch, type TrashRetentionView, type TrashScope } from "../../core/trashPolicy";
import { bridge } from "../bridge";
import type { MobileTrashTreeItem } from "../data/trashRepository";
import { Group, Item, NumField } from "../ui/settingsPrimitives";
import { confirmMobile } from "../ui/ConfirmDialog";
import { showToast } from "../ui/toastBus";
import { toastActionError } from "../lib/actionError";
import { dismissNoteTabs } from "../notebook/tabDismissal";
import { subscribeSyncStatus } from "../sync/syncStatusStore";

type TrashRow = Pick<MobileTrashTreeItem, "id" | "title" | "parentId" | "deletedAt" | "cloudDeleted" | "fromDiary" | "nodeType"> & {
  kind: "note" | "folder" | "quick";
};

const tabs: ReadonlyArray<{ id: TrashScope; label: string }> = [
  { id: "docs", label: "文档" },
  { id: "quick", label: "小记" },
  { id: "diary", label: "日记" },
];

export interface TrashListProps {
  title?: string;
  onChanged: () => Promise<void>;
  onPreview: (id: string, kind: "note" | "quick") => void;
}

type RowActions = { busy: boolean; onPreview: TrashListProps["onPreview"]; onRestore(row: TrashRow): void; onPurge(row: TrashRow): void };

function TrashTreeRow({ branch, root, actions }: { branch: TrashBranch<TrashRow>; root: boolean; actions: RowActions }) {
  const [expanded, setExpanded] = useState(true);
  const { row, children } = branch;
  const Icon = row.nodeType === "notebook" ? BookOpen : row.kind === "folder" ? Folder : row.kind === "quick" ? Feather : File;
  const preview = row.kind !== "folder" ? row.kind : null;
  return (
    <li className="mobile-trash-node">
      <div className="mobile-doc-row">
        {children.length > 0 && (
          <button type="button" className="mobile-trash-action" aria-expanded={expanded}
            aria-label={expanded ? "折叠" : "展开"} onClick={() => setExpanded(!expanded)}>
            {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
          </button>
        )}
        <Icon size={18} aria-hidden="true" />
        <span className="mobile-trash-text">
          {preview ? <button type="button" className="mobile-trash-title mobile-trash-preview mb-ellipsis"
            onClick={() => actions.onPreview(row.id, preview)}>{row.title}</button>
            : <span className="mobile-trash-title mb-ellipsis">{row.title}</span>}
          {row.cloudDeleted && <span className="mb-tag mobile-trash-cloud">云端已删除（仅本地）</span>}
        </span>
        {row.deletedAt && <time dateTime={row.deletedAt} className="mobile-trash-date">{row.deletedAt.slice(0, 10)}</time>}
        {root && <button type="button" className="mobile-trash-action" aria-label="恢复" title="恢复"
          disabled={actions.busy} onClick={() => actions.onRestore(row)}><RotateCcw size={16} /></button>}
        <button type="button" className="mobile-trash-action mobile-trash-danger" aria-label="彻底删除" title="彻底删除"
          disabled={actions.busy} onClick={() => actions.onPurge(row)}><Trash size={15} /></button>
      </div>
      {expanded && children.length > 0 && (
        <ul className="mobile-trash-tree mobile-trash-children">
          {children.map((child) => <TrashTreeRow key={child.row.id} branch={child} root={false} actions={actions} />)}
        </ul>
      )}
    </li>
  );
}

export function TrashList({ title = "回收站", onChanged, onPreview }: TrashListProps) {
  const [tab, setTab] = useState<TrashScope>("docs");
  const [rows, setRows] = useState<TrashRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [retention, setRetention] = useState<TrashRetentionView | null>(null);
  const load = useCallback(async () => {
    const [tree, quick] = await Promise.all([bridge.listTrashTree(), bridge.listQuickNoteTrash()]);
    setRows([
      ...tree,
      ...quick.map((row) => ({ id: row.id, kind: "quick" as const, title: row.previewText || "（空白小记）",
        parentId: null, deletedAt: row.deletedAt, cloudDeleted: row.cloudDeleted })),
    ]);
  }, []);

  useEffect(() => {
    let version = 0;
    const refresh = () => {
      const request = ++version;
      void load().catch((error) => toastActionError("读取回收站", error));
      void bridge.getTrashRetention().then((value) => {
        if (request === version) setRetention(value);
      }).catch((error) => toastActionError("读取保留天数", error));
    };
    refresh();
    const unsubscribe = subscribeSyncStatus(refresh);
    return () => { version += 1; unsubscribe(); };
  }, [load]);

  const saveRetention = async (days: number) => {
    try { setRetention(await bridge.saveTrashRetention(Math.round(days))); }
    catch (error) { toastActionError("保存回收站设置", error); }
  };

  const label = tabs.find((entry) => entry.id === tab)!.label;
  const tabRows = useMemo(() => rows.filter((row) => tab === "quick" ? row.kind === "quick"
    : row.kind !== "quick" && isInTrashTreeScope(row, tab)), [rows, tab]);
  const tree = useMemo(() => trashTreeOf(tabRows), [tabRows]);

  const restore = async (row: TrashRow) => {
    setBusy(true);
    try {
      if (row.kind === "quick") {
        await bridge.restoreQuickNote(row.id);
        showToast("已恢复");
      } else {
        const landing = await bridge.restoreTreeItem(row.id, row.kind);
        showToast(landing.fellBack
          ? `已恢复到「${landing.parentTitle || "默认笔记本"}」，原位置不可用。`
          : `已恢复${landing.parentTitle ? `到「${landing.parentTitle}」` : ""}`);
      }
      await load();
      await onChanged();
    } catch (error) {
      toastActionError("恢复", error);
    } finally { setBusy(false); }
  };

  const remove = async (targets: TrashRow[], clear: boolean) => {
    const ok = await confirmMobile({
      title: clear ? `清空「${label}」回收站？` : "彻底删除？",
      body: clear ? `将彻底删除「${label}」回收站里的条目及其子项。操作不可撤销。`
        : `将彻底删除「${targets[0].title}」及其子项。操作不可撤销。`,
      confirmText: clear ? "清空" : "彻底删除",
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      if (clear) {
        const result = await bridge.emptyTrash(tab, targets.map((row) => row.id));
        dismissNoteTabs(result.noteIds);
        showToast(result.failed || result.skipped
          ? `已删除 ${result.purged} 项，跳过 ${result.skipped} 项，失败 ${result.failed} 项`
          : `已清空「${label}」`);
      } else {
        const row = targets[0];
        if (row.kind === "quick") {
          await bridge.purgeQuickNote(row.id);
          showToast("已彻底删除");
        } else {
          const result = await bridge.purgeTreeItem(row.id, row.kind);
          dismissNoteTabs(result.noteIds);
          showToast(result.purged ? "已彻底删除" : "条目已变更，请刷新后重试");
        }
      }
    } catch (error) {
      toastActionError(clear ? `清空「${label}」` : "删除", error);
    } finally {
      try { await Promise.all([load(), onChanged()]); }
      catch (error) { toastActionError("刷新回收站", error); }
      setBusy(false);
    }
  };

  const actions: RowActions = { busy, onPreview, onRestore: (row) => void restore(row), onPurge: (row) => void remove([row], false) };
  return (
    <div className="mobile-trash-list">
      <div className="mobile-trash-controls">
        <div className="mb-segment" role="tablist" aria-label={title}>
          {tabs.map((entry) => (
            <button key={entry.id} type="button" role="tab" aria-selected={tab === entry.id}
              className={"mb-segment__item" + (tab === entry.id ? " is-active" : "")}
              onClick={() => setTab(entry.id)}>{entry.label}</button>
          ))}
        </div>
        <button type="button" className="mb-btn mb-btn--danger" disabled={busy || !tree.length}
          onClick={() => void remove(tabRows, true)}>清空</button>
      </div>
      {retention && tab !== "quick" && (
        <Group>
          <Item itemId="trash-retention-days" name="保留天数"
            desc={retention.pending ? "等待下一次同步确认。0 天关闭自动过期。"
              : retention.shared ? "文档和日记在同步时按共享保留天数清理。0 天关闭。"
              : "文档和日记到期后自动清理本机副本。0 天关闭。"}>
            <NumField label="回收站保留天数" value={retention.days} min={0} max={3650} floor={0} fallback={0}
              onSave={(days) => void saveRetention(days)} />
          </Item>
        </Group>
      )}
      <div role="tabpanel" aria-label={label}>
        {tree.length === 0 ? <div className="mobile-trash-empty">{label}回收站为空</div>
          : <ul className="mobile-trash-tree">
            {tree.map((branch) => <TrashTreeRow key={branch.row.id} branch={branch} root actions={actions} />)}
          </ul>}
      </div>
    </div>
  );
}
