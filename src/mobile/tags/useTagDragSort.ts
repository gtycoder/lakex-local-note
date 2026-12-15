import { useMemo } from "react";
import { moveQuickNoteTagOrder, type QuickNoteTag } from "../../core/quickNoteTags";
import { bridge } from "../bridge";
import { toastActionError } from "../lib/actionError";
import { useOrderDrag } from "../hooks/useOrderDrag";

interface TagDragSortOptions {
  tags: readonly QuickNoteTag[];
  enabled: boolean;
  reloadAll: () => Promise<void>;
  setBusy: (busy: boolean) => void;
}

export function useTagDragSort({ tags, enabled, reloadAll, setBusy }: TagDragSortOptions) {
  const order = useMemo(() => tags.map((tag) => tag.id), [tags]);
  return useOrderDrag({
    enabled: enabled && order.length > 1,
    rowAttr: "data-tag-id",
    onReorder: (fromId, overId, position) => {
      const nextOrder = moveQuickNoteTagOrder(order, fromId, overId, position);
      if (nextOrder.join("\u0000") === order.join("\u0000")) return;
      setBusy(true);
      void bridge.reorderQuickNoteTags(nextOrder)
        .then(reloadAll)
        .catch((error: unknown) => toastActionError("排序", error))
        .finally(() => setBusy(false));
    },
  });
}
