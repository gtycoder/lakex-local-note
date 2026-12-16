import { Directory, Filesystem } from "@capacitor/filesystem";

export const AI_CONVERSATION_DIR = "ai/history";

/** Retire the old conversation-only files during the one-time history reset. */
export async function retireLegacyAiHistoryFiles(): Promise<void> {
  const directory = Directory.Data;
  const old = await Filesystem.readdir({ path: "ai", directory }).catch(() => null);
  const entries = new Set(old?.files.map(({ name }) => name) ?? []);
  if (entries.has("conversations")) await Filesystem.rmdir({ path: "ai/conversations", directory, recursive: true });
  if (entries.has("last-conversation.json")) await Filesystem.deleteFile({ path: "ai/last-conversation.json", directory });
}
