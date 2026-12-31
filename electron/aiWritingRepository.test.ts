import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { AiWritingRepository } from "./aiWritingRepository.js";
import type { DbLike } from "./dbLike.js";

const SCHEMA = `
CREATE TABLE ai_writing_conversations (
  id TEXT PRIMARY KEY, mode TEXT NOT NULL DEFAULT 'chat', title TEXT NOT NULL,
  prompt_text TEXT, doc_refs TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archive_source TEXT
);
CREATE TABLE ai_writing_messages (
  id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL,
  content TEXT NOT NULL DEFAULT '', attach_refs TEXT, reasoning TEXT, thinking_mode TEXT, duration_ms INTEGER,
  stopped INTEGER NOT NULL DEFAULT 0, error TEXT, sort_order INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX ai_writing_messages_conversation ON ai_writing_messages(conversation_id, sort_order);
`;

function makeRepo() {
  const raw = new Database(":memory:");
  raw.exec(SCHEMA);
  return { raw, repo: new AiWritingRepository(raw as unknown as DbLike) };
}

describe("AiWritingRepository", () => {
  it("建会话 + 追加消息：排序自增、updated_at 推新", () => {
    const { repo } = makeRepo();
    const conversation = repo.createConversation({ mode: "chat", title: "周报" });
    expect(conversation.mode).toBe("chat");
    expect(repo.listConversations().map((item) => item.id)).toEqual([conversation.id]);

    const first = repo.appendMessage({ conversationId: conversation.id, role: "user", content: "写周报" });
    const second = repo.appendMessage({ conversationId: conversation.id, role: "assistant", content: "好的" });
    expect([first.sortOrder, second.sortOrder]).toEqual([0, 1]);

    const reloaded = repo.getConversation(conversation.id)!;
    expect(reloaded.updatedAt >= conversation.updatedAt).toBe(true);
    expect(repo.listMessages(conversation.id).map((message) => message.content)).toEqual(["写周报", "好的"]);
  });

  it("回填思考/耗时/停止/错误", () => {
    const { repo } = makeRepo();
    const conversation = repo.createConversation({ mode: "docs", title: "总结" });
    const message = repo.appendMessage({ conversationId: conversation.id, role: "assistant", content: "" });
    const updated = repo.updateMessage(message.id, { content: "片段", reasoning: "思考中", durationMs: 1200, stopped: true })!;
    expect(updated.content).toBe("片段");
    expect(updated.reasoning).toBe("思考中");
    expect(updated.durationMs).toBe(1200);
    expect(updated.stopped).toBe(true);
    expect(repo.updateMessage("missing", { content: "x" })).toBeNull();
  });

  it("编辑分支复制问题前的消息并保留时间，原会话及后续回复仍可读", () => {
    const { repo } = makeRepo();
    const source = repo.createConversation({ mode: "chat", title: "原对话" });
    repo.appendMessage({ conversationId: source.id, role: "user", content: "第一问" });
    const answer = repo.appendMessage({ conversationId: source.id, role: "assistant", content: "第一答", createdAt: "2026-12-01T09:00:00.000Z" });
    const anchor = repo.appendMessage({ conversationId: source.id, role: "user", content: "第二问" });
    repo.appendMessage({ conversationId: source.id, role: "assistant", content: "第二答" });
    const branch = repo.createConversation({ mode: "chat", title: "新分支", forkFrom: { conversationId: source.id, beforeMessageId: anchor.id } });
    const history = repo.listMessages(branch.id);
    expect(history.map((message) => message.content)).toEqual(["第一问", "第一答"]);
    expect(history[1].id).not.toBe(answer.id);
    expect(history[1].createdAt).toBe(answer.createdAt);
    expect(repo.listMessages(source.id).map((message) => message.content)).toEqual(["第一问", "第一答", "第二问", "第二答"]);
    expect(() => repo.createConversation({ mode: "chat", title: "无效分支", forkFrom: { conversationId: source.id, beforeMessageId: answer.id } })).toThrow();
    expect(repo.listConversations()).toHaveLength(2);
  });

  it("输入卡状态（提示词/文档 chip）可保存并恢复", () => {
    const { repo } = makeRepo();
    const conversation = repo.createConversation({
      mode: "docs", title: "t", promptText: "分三点",
      docRefs: [{ kind: "note", id: "n1", title: "资料" }],
    });
    expect(conversation.docRefs).toEqual([{ kind: "note", id: "n1", title: "资料" }]);
    const patched = repo.updateConversationComposer(conversation.id, { docRefs: [{ kind: "quick-note", id: "q1", title: "小记" }], promptText: null })!;
    expect(patched.promptText).toBeNull();
    expect(patched.docRefs[0].kind).toBe("quick-note");
  });

  it("重命名 / 删除级联 / 删最后一条助手消息（重新生成）", () => {
    const { raw, repo } = makeRepo();
    const conversation = repo.createConversation({ mode: "chat", title: "旧名" });
    repo.appendMessage({ conversationId: conversation.id, role: "user", content: "问" });
    repo.appendMessage({ conversationId: conversation.id, role: "assistant", content: "答" });
    expect(repo.renameConversation(conversation.id, "新名")!.title).toBe("新名");

    repo.deleteLastAssistantMessage(conversation.id);
    expect(repo.listMessages(conversation.id).map((message) => message.role)).toEqual(["user"]);

    repo.deleteConversation(conversation.id);
    expect(repo.getConversation(conversation.id)).toBeNull();
    const left = raw.prepare("SELECT COUNT(*) AS n FROM ai_writing_messages").get() as { n: number };
    expect(left.n).toBe(0);
  });

  it("图片附件引用随 user 消息往返（JSON）；assistant 消息不接受附件", () => {
    const { repo } = makeRepo();
    const conversation = repo.createConversation({ mode: "chat", title: "带图" });
    const refs = [{ noteId: "n1", filename: "a.png", name: "封面" }, { noteId: "n2", filename: "b.jpg" }];
    const user = repo.appendMessage({ conversationId: conversation.id, role: "user", content: "看这两张", attachRefs: refs });
    expect(user.attachRefs).toEqual(refs);
    expect(repo.listMessages(conversation.id)[0].attachRefs).toEqual(refs);

    const assistant = repo.appendMessage({ conversationId: conversation.id, role: "assistant", content: "好", attachRefs: refs });
    expect(assistant.attachRefs).toBeUndefined();
    // 没有附件的消息不写 JSON（NULL，不产生空数组噪音）
    expect(repo.listMessages(conversation.id)[1].attachRefs).toBeUndefined();
  });

  it("attach_refs 的 pages 走 DB 往返（PDF 页数不丢，review 缺口）", () => {
    const { repo } = makeRepo();
    const conversation = repo.createConversation({ mode: "chat", title: "PDF" });
    const refs = [
      { kind: "local" as const, token: "loc-pdf", name: "报告.pdf", size: 1234, mimeType: "application/pdf", pages: 7 },
      { noteId: "n1", filename: "a.png" },
    ];
    repo.appendMessage({ conversationId: conversation.id, role: "user", content: "看 PDF", attachRefs: refs });
    expect(repo.listMessages(conversation.id)[0].attachRefs).toEqual(refs);
    expect(repo.listMessages(conversation.id)[0].attachRefs?.[0]).toMatchObject({ pages: 7 });
  });

  it("启动清理用：只收集历史里的 paste- token（资产图/普通本机文件不算）", () => {
    const { repo } = makeRepo();
    const conversation = repo.createConversation({ mode: "chat", title: "粘贴" });
    repo.appendMessage({
      conversationId: conversation.id,
      role: "user",
      content: "看图",
      attachRefs: [
        { kind: "local", token: "paste-abc", name: "a.png", size: 10, mimeType: "image/png" },
        { kind: "local", token: "loc-keep", name: "b.txt", size: 10, mimeType: "text/plain" },
        { noteId: "n1", filename: "c.png" },
      ],
    });
    expect([...repo.listPastedAttachmentTokens()]).toEqual(["paste-abc"]);
  });

  it("清空全部对话时同时删除消息，保留其它本地表的数据", () => {
    const { raw, repo } = makeRepo();
    raw.exec("CREATE TABLE notes (id TEXT PRIMARY KEY); INSERT INTO notes VALUES ('keep');");
    const first = repo.createConversation({ mode: "chat", title: "对话" });
    const second = repo.createConversation({ mode: "docs", title: "资料" });
    for (const { id } of [first, second]) repo.appendMessage({ conversationId: id, role: "user", content: "消息" });

    expect(repo.clearConversations()).toBe(2);
    expect(repo.clearConversations()).toBe(0);
    expect(repo.listConversations()).toEqual([]);
    expect(raw.prepare("SELECT id FROM ai_writing_messages").all()).toEqual([]);
    expect(raw.prepare("SELECT id FROM notes").all()).toEqual([{ id: "keep" }]);
    raw.close();
  });

  it("向不存在的会话追加消息 ⇒ 直接报错（不落孤儿消息）", () => {
    const { raw, repo } = makeRepo();
    expect(() => repo.appendMessage({ conversationId: "missing", role: "user", content: "x" })).toThrow(/会话不存在/);
    const count = raw.prepare("SELECT COUNT(*) AS n FROM ai_writing_messages").get() as { n: number };
    expect(count.n).toBe(0);
  });

  it("历史列表按最近更新倒序", () => {
    const { repo } = makeRepo();
    const older = repo.createConversation({ mode: "chat", title: "旧" });
    const newer = repo.createConversation({ mode: "chat", title: "新" });
    repo.appendMessage({ conversationId: older.id, role: "user", content: "更新它" });
    expect(repo.listConversations()[0].id).toBe(older.id);
    expect(repo.listConversations().map((item) => item.title)).toContain(newer.title);
  });
});

describe("A9 首条提问检索（searchFirstQuestion，261231）", () => {
  it("只匹配完整首条 user 提问：后续 user 消息、assistant 内容、标题都不参与", () => {
    const { repo } = makeRepo();
    const target = repo.createConversation({ mode: "chat", title: "周报整理" });
    repo.appendMessage({ conversationId: target.id, role: "user", content: "帮我把本周的产品进展整理成一份周报，重点写清风险和下周计划。" });
    repo.appendMessage({ conversationId: target.id, role: "assistant", content: "风险和下周计划都在这里" });
    const titleOnly = repo.createConversation({ mode: "chat", title: "风险和下周计划" });
    repo.appendMessage({ conversationId: titleOnly.id, role: "user", content: "随便聊聊" });
    const later = repo.createConversation({ mode: "chat", title: "后续" });
    repo.appendMessage({ conversationId: later.id, role: "user", content: "第一问" });
    repo.appendMessage({ conversationId: later.id, role: "assistant", content: "第一答" });
    repo.appendMessage({ conversationId: later.id, role: "user", content: "再问风险和下周计划" });

    const hits = repo.searchFirstQuestion("风险和下周计划");
    expect(hits.map((hit) => hit.conversationId)).toEqual([target.id]);
    expect(hits[0].snippet).toContain("风险和下周计划");
    // 整条查询按单个字符串匹配（不拆词）：拆开后的两个词都命中也不算
    expect(repo.searchFirstQuestion("周报 风险")).toEqual([]);
    expect(repo.searchFirstQuestion("帮我把本周")).toHaveLength(1);
  });

  it("LIKE 转义：% / _ / 反斜杠按字面量匹配，不当通配符", () => {
    const { repo } = makeRepo();
    const percent = repo.createConversation({ mode: "chat", title: "百分号" });
    repo.appendMessage({ conversationId: percent.id, role: "user", content: "完成度 100% 了吗" });
    const notPercent = repo.createConversation({ mode: "chat", title: "非百分号" });
    repo.appendMessage({ conversationId: notPercent.id, role: "user", content: "完成度 1000 了吗" });
    const underscore = repo.createConversation({ mode: "chat", title: "下划线" });
    repo.appendMessage({ conversationId: underscore.id, role: "user", content: "字段 user_name 怎么改" });
    const notUnderscore = repo.createConversation({ mode: "chat", title: "非下划线" });
    repo.appendMessage({ conversationId: notUnderscore.id, role: "user", content: "字段 userXname 怎么改" });
    const slash = repo.createConversation({ mode: "chat", title: "反斜杠" });
    repo.appendMessage({ conversationId: slash.id, role: "user", content: "路径 C:\\temp\\a 在哪" });

    expect(repo.searchFirstQuestion("100%").map((hit) => hit.conversationId)).toEqual([percent.id]);
    expect(repo.searchFirstQuestion("user_name").map((hit) => hit.conversationId)).toEqual([underscore.id]);
    expect(repo.searchFirstQuestion("C:\\temp").map((hit) => hit.conversationId)).toEqual([slash.id]);
    // 只查通配符字符：必须按字面量命中（否则 100% 会同时命中 1000）
    expect(repo.searchFirstQuestion("%").map((hit) => hit.conversationId)).toEqual([percent.id]);
    expect(repo.searchFirstQuestion("_").map((hit) => hit.conversationId)).toEqual([underscore.id]);
    expect(repo.searchFirstQuestion("\\").map((hit) => hit.conversationId)).toEqual([slash.id]);
  });

  it("ASCII 大小写不敏感；空查询 / 无首条提问会话安全", () => {
    const { repo } = makeRepo();
    const upper = repo.createConversation({ mode: "chat", title: "English" });
    repo.appendMessage({ conversationId: upper.id, role: "user", content: "Deploy the Lakex app" });
    const noQuestion = repo.createConversation({ mode: "chat", title: "还没提问" });
    repo.appendMessage({ conversationId: noQuestion.id, role: "assistant", content: "Deploy deploy" });

    expect(repo.searchFirstQuestion("deploy").map((hit) => hit.conversationId)).toEqual([upper.id]);
    expect(repo.searchFirstQuestion("DEPLOY").map((hit) => hit.conversationId)).toEqual([upper.id]);
    expect(repo.searchFirstQuestion("")).toEqual([]);
    expect(repo.searchFirstQuestion("   ")).toEqual([]);
  });

  it("片段：折叠换行/空白、围绕命中位置、首尾省略号，不回整条正文", () => {
    const { repo } = makeRepo();
    const conversation = repo.createConversation({ mode: "chat", title: "长提问" });
    const long = "前言".repeat(30) + "\n\n中间有   关键词和后续内容" + "尾巴".repeat(30);
    repo.appendMessage({ conversationId: conversation.id, role: "user", content: long });
    const [hit] = repo.searchFirstQuestion("关键词");
    expect(hit.conversationId).toBe(conversation.id);
    expect(hit.snippet).toContain("关键词");
    expect(hit.snippet).not.toContain("\n");
    expect(hit.snippet.startsWith("…")).toBe(true);
    expect(hit.snippet.endsWith("…")).toBe(true);
    expect(hit.snippet.length).toBeLessThan(long.length);
  });
});
