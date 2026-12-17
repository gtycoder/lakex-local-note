import { useEffect, useState } from "react";
import type { TrashRetentionView } from "../../core/trashPolicy";
import { bridge } from "../bridge";
import { toastActionError } from "../lib/actionError";
import { subscribeSyncStatus } from "../sync/syncStatusStore";
import { Item, NumField } from "../ui/settingsPrimitives";

/** 回收站自动过期（共享保留天数）设置项：从回收站列表页移出，归入「云端与同步 → 回收站」。 */
export function TrashRetentionItem() {
  const [retention, setRetention] = useState<TrashRetentionView | null>(null);

  useEffect(() => {
    let version = 0;
    const refresh = () => {
      const request = ++version;
      void bridge.getTrashRetention().then((value) => {
        if (request === version) setRetention(value);
      }).catch((error) => toastActionError("读取保留天数", error));
    };
    refresh();
    const unsubscribe = subscribeSyncStatus(refresh);
    return () => { version += 1; unsubscribe(); };
  }, []);

  const saveRetention = async (days: number) => {
    try { setRetention(await bridge.saveTrashRetention(Math.round(days))); }
    catch (error) { toastActionError("保存回收站设置", error); }
  };

  if (!retention) return null;
  return (
    <Item itemId="trash-retention-days" name="保留天数"
      desc={retention.pending ? "等待下一次同步确认。0 天关闭自动过期。"
        : retention.shared ? "文档和日记在同步时按共享保留天数清理。0 天关闭。"
        : "文档和日记到期后自动清理本机副本。0 天关闭。"}>
      <NumField label="回收站保留天数" value={retention.days} min={0} max={3650} floor={0} fallback={0}
        onSave={(days) => void saveRetention(days)} />
    </Item>
  );
}
