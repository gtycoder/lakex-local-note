import type { ConfirmOptions } from "../../hooks/useConfirm";
import { native } from "../../lib/native";
import { loadPinnedIds, savePinnedIds } from "./aiWritingPins";

export type AiWritingHistoryAction = "import" | "export" | "clear";
const events = new EventTarget();

export const confirmClearAiWritingHistory: ConfirmOptions = {
  title: "清空全部对话？",
  body: "将永久删除本机 AI 写作的所有对话和随会话保存的图片。笔记、AI 配置和已导出的 ZIP 文件不受影响。",
  confirmText: "清空全部对话",
  danger: "solid",
};

export function subscribeAiWritingHistory(listener: (cleared: boolean) => void): () => void {
  const onImport = () => listener(false);
  const onClear = () => listener(true);
  events.addEventListener("import", onImport);
  events.addEventListener("clear", onClear);
  return () => {
    events.removeEventListener("import", onImport);
    events.removeEventListener("clear", onClear);
  };
}

export async function transferAiWritingHistory(action: AiWritingHistoryAction): Promise<string | undefined> {
  if (action === "export") {
    return await native.aiWritingExportArchive(loadPinnedIds()) ? "已导出对话历史" : undefined;
  }
  if (action === "clear") {
    const { deleted } = await native.aiWritingClear();
    savePinnedIds([]);
    events.dispatchEvent(new Event("clear"));
    return deleted ? "已清空 " + deleted + " 条对话" : "还没有对话可清空";
  }
  const result = await native.aiWritingImportArchive();
  if (!result) return;
  if (result.pinnedIds.length) savePinnedIds([...result.pinnedIds, ...loadPinnedIds()]);
  events.dispatchEvent(new Event("import"));
  return "导入 " + result.imported + " 条会话，跳过 " + result.skipped + " 条重复会话";
}
