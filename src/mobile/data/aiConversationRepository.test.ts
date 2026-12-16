import path from "node:path";
import { expect, it, vi } from "vitest";
import { listAiConversations, upsertAiConversation } from "./aiConversationRepository";
import { applyMobileSchema } from "./schema";
import { SqlJsAsyncDb, SqlJsDb } from "./sqliteDbWeb";

vi.mock("sql.js/dist/sql-wasm.wasm?url", () => ({
  default: path.join(process.cwd(), "node_modules/sql.js/dist/sql-wasm.wasm"),
}));

it("keeps searchable history beyond the old 50-session and 30-day limits", async () => {
  const db = new SqlJsAsyncDb(await SqlJsDb.open());
  try {
    await applyMobileSchema(db);
    for (let index = 0; index < 52; index += 1) {
      const at = new Date(Date.UTC(2020, 0, index + 1)).toISOString();
      await upsertAiConversation(db, {
        id: String(index), title: "原始会话 " + index, preview: index === 0 ? "早期对话" : "",
        createdAt: at, updatedAt: at, messageCount: 1, bytes: 1, docs: [],
      });
    }
    expect(await listAiConversations(db)).toHaveLength(52);
    expect(await listAiConversations(db, "早期")).toMatchObject([{ id: "0" }]);
  } finally {
    await db.close();
  }
});
