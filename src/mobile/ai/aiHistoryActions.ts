import { pickLocalFile } from "../ui/pickFile";
import { ensureAiHistoryRestored, flushAiConversation, getSnapshot } from "./aiChatStore";

let transferring = false;

/** The settings and chat-history entries share the picker, flush, and import/export gate. */
export async function transferMobileAiHistory(action: "import" | "export"): Promise<string | undefined> {
  if (transferring) throw new Error("正在处理对话历史");
  if (getSnapshot().busy) throw new Error("请先结束当前回复");
  transferring = true;
  try {
    const file = action === "import" ? await pickLocalFile(".zip,application/zip") : undefined;
    if (action === "import" && !file) return;
    await ensureAiHistoryRestored();
    await flushAiConversation(true);
    const { importMobileChatHistory, exportMobileChatHistory } = await import("./aiChatArchive");
    if (file) {
      const { imported, skipped } = await importMobileChatHistory(file);
      return "导入 " + imported + " 条会话，跳过 " + skipped + " 条重复会话";
    }
    const name = await exportMobileChatHistory();
    return name ? "已保存 " + name : undefined;
  } finally {
    transferring = false;
  }
}
