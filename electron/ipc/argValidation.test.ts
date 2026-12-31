import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { IpcInputError } from "../../src/core/ipcLimits.js";
import { validateIpcArgs, validatedIpcChannels } from "./argValidation.js";

const here = path.dirname(fileURLToPath(import.meta.url));

function registeredChannels(): Set<string> {
  const out = new Set<string>();
  for (const file of fs.readdirSync(here).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))) {
    const source = fs.readFileSync(path.join(here, file), "utf8");
    for (const match of source.matchAll(/\.(handle|handleEvent)\(\s*"([a-z0-9_]+)"/g)) out.add(match[2]);
  }
  return out;
}

describe("IPC 入参运行时校验", () => {
  it("高价值通道覆盖 id/标题/正文/标签/搜索", () => {
    for (const channel of ["read_note", "save_note", "search_notes", "set_note_tags", "stage_quick_note_image"]) {
      expect(validatedIpcChannels()).toContain(channel);
    }
  });

  it("规则里的通道必须真的被注册（防拼写错误成为死规则）", () => {
    const registered = registeredChannels();
    expect([...validatedIpcChannels()].filter((channel) => !registered.has(channel))).toEqual([]);
  });

  it("read_note：非空字符串通过，空/数字拒绝", () => {
    expect(() => validateIpcArgs("read_note", ["note-1"])).not.toThrow();
    for (const bad of ["", "   ", 42, null]) {
      expect(() => validateIpcArgs("read_note", [bad])).toThrow(IpcInputError);
    }
  });

  it("save_note：正文必须是字符串，baseHash 只接受 64 位十六进制", () => {
    expect(() => validateIpcArgs("save_note", ["id", "标题", "<p>x</p>", undefined, undefined])).not.toThrow();
    expect(() => validateIpcArgs("save_note", ["id", "标题", 123, undefined, undefined])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("save_note", ["id", "标题", "<p>x</p>", undefined, "not-a-hash"])).toThrow(IpcInputError);
  });

  it("search_notes：搜索词必填，limit 只接受有限数字", () => {
    expect(() => validateIpcArgs("search_notes", ["lakex", 30])).not.toThrow();
    expect(() => validateIpcArgs("search_notes", ["lakex"])).not.toThrow();
    expect(() => validateIpcArgs("search_notes", ["", 30])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("search_notes", ["lakex", Number.NaN])).toThrow(IpcInputError);
  });

  it("sync_now：选择必须同时携带合法的目标键", () => {
    const targetKey = ["https://s3.example.test", "r", "b", "prefix"].join("\u0000");
    expect(() => validateIpcArgs("sync_now", [])).not.toThrow();
    expect(() => validateIpcArgs("sync_now", [null])).not.toThrow();
    expect(() => validateIpcArgs("sync_now", [{ mode: "cloud-wins", targetKey }])).not.toThrow();
    for (const bad of ["smart", { mode: "smart" }, { mode: "smart", targetKey: "b" }, { mode: "unknown", targetKey }]) {
      expect(() => validateIpcArgs("sync_now", [bad])).toThrow(IpcInputError);
    }
  });

  it("资产空间参数只接受 quickNotes / quickNotesStaging（261218）", () => {
    expect(() => validateIpcArgs("copy_asset_image", ["id", "a.png"])).not.toThrow();
    expect(() => validateIpcArgs("copy_asset_image", ["id", "a.png", null])).not.toThrow();
    expect(() => validateIpcArgs("copy_asset_image", ["id", "a.png", "quickNotes"])).not.toThrow();
    expect(() => validateIpcArgs("copy_asset_image", ["id", "a.png", "quickNotesStaging"])).not.toThrow();
    expect(() => validateIpcArgs("copy_asset_image", ["id", "a.png", "bogus"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("copy_asset_path", ["id", "a.png", "bogus"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("show_attachment_in_folder", ["id", "a.png", "bogus"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("open_attachment", ["id", "a.png", "quickNotesStaging"])).not.toThrow();
    expect(() => validateIpcArgs("save_asset_as", ["id", "a.png", "展示名", "quickNotesStaging"])).not.toThrow();
    expect(() => validateIpcArgs("save_asset_as", ["id", "a.png", "展示名", "bogus"])).toThrow(IpcInputError);
  });

  it("标签数组必须全是字符串", () => {
    expect(() => validateIpcArgs("set_note_tags", ["note", ["t1", "t2"]])).not.toThrow();
    expect(() => validateIpcArgs("set_note_tags", ["note", ["t1", 2]])).toThrow(IpcInputError);
  });

  it("对象 payload 做字段级深层校验", () => {
    expect(() => validateIpcArgs("save_note", ["n1", "标题", "<p>x</p>", { markdown: "# x", plain: "x" }])).not.toThrow();
    expect(() => validateIpcArgs("save_note", ["n1", "标题", "<p>x</p>", { markdown: 42 }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("batch_notes", [{ action: "trash", ids: ["n1"] }])).not.toThrow();
    expect(() => validateIpcArgs("batch_notes", [{ action: "trash", ids: "n1" }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("batch_notes", [{ action: "unknown", ids: ["n1"] }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("empty_trash", ["docs", ["n1", "n2"]])).not.toThrow();
    expect(() => validateIpcArgs("empty_trash", ["diary", ["d1"]])).not.toThrow();
    expect(() => validateIpcArgs("empty_trash", ["quick", ["q1"]])).not.toThrow();
    expect(() => validateIpcArgs("empty_trash", ["docs", []])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("empty_trash", ["docs", ["n1", ""]])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("empty_trash", ["docs"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("empty_trash", ["other", ["n1"]])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("board_materials", [{ op: "save", name: "素材", elements: [] }])).not.toThrow();
    expect(() => validateIpcArgs("board_materials", [{ op: "save", name: "素材", elements: {}, width: "1" }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("save_sync_settings", [{ enabled: true, autoMode: "interval", autoIntervalMinutes: 15 }])).not.toThrow();
    expect(() => validateIpcArgs("save_sync_settings", [{ enabled: "yes" }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("save_draft_journal", [{ noteId: "n1", updatedAt: "2026-01-01", content: "x" }])).not.toThrow();
    expect(() => validateIpcArgs("save_draft_journal", [{ noteId: "n1", updatedAt: "2026-01-01", content: 1 }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("export_notes_batch", [{ ids: ["n1"], boardImages: { n1: { format: "png", bytes: [1, 2] } } }])).not.toThrow();
    expect(() => validateIpcArgs("export_notes_batch", [{ ids: ["n1"], boardImages: { n1: { format: "gif", bytes: [1] } } }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("export_notes_batch", [{ ids: ["n1"], boardImages: { n1: { format: "png", bytes: "x" } } }])).toThrow(IpcInputError);
  });

  it("树/历史/AI 设置通道也执行形状校验", () => {
    expect(() => validateIpcArgs("create_notebook", ["笔记本", null, "bottom"])).not.toThrow();
    // 261214 回归：position 是字符串（renderer 一直传 "top"/"bottom"），对象/非法枚举必须拒绝。
    expect(() => validateIpcArgs("create_notebook", ["笔记本", null, { position: "bottom" }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("create_notebook", ["笔记本", null, "middle"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("create_notebook", [42])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("create_note", ["无标题文档", "top"])).not.toThrow();
    expect(() => validateIpcArgs("create_note_in", ["nb-1", "无标题文档", "bottom"])).not.toThrow();
    expect(() => validateIpcArgs("create_group", ["nb-1", "分组", "top"])).not.toThrow();
    expect(() => validateIpcArgs("restore_history", [123])).not.toThrow();
    expect(() => validateIpcArgs("restore_history", ["123"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("ai_save_settings", [{ activeProviderId: "deepseek", providers: [{ id: "deepseek", reasoningEffort: "high", thinking: "enabled" }] }])).not.toThrow();
    expect(() => validateIpcArgs("ai_save_settings", [{ providers: [{ baseUrl: "x" }] }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("ai_save_settings", [{ providers: [{ id: "deepseek", reasoningEffort: "ultra" }] }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("ai_save_settings", [])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("ai_writing_export_archive", [["c1"]])).not.toThrow();
    expect(() => validateIpcArgs("ai_writing_export_archive", [[42]])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("run_s3_deep_cleanup", [true, false])).not.toThrow();
    expect(() => validateIpcArgs("run_s3_deep_cleanup", [true, false, "task-1"])).not.toThrow();
    expect(() => validateIpcArgs("run_s3_deep_cleanup", [true, false, 42])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("run_s3_deep_cleanup", ["yes"])).toThrow(IpcInputError);
    // 261227：长任务统一取消 taskId（四个可取消入口 + cancel_task）
    expect(() => validateIpcArgs("cancel_task", ["task-1"])).not.toThrow();
    expect(() => validateIpcArgs("cancel_task", [""])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("cancel_task", [42])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("portable_export_run", [])).not.toThrow();
    expect(() => validateIpcArgs("portable_export_run", ["task-1"])).not.toThrow();
    expect(() => validateIpcArgs("portable_export_run", [42])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("run_backup_now", [])).not.toThrow();
    expect(() => validateIpcArgs("run_backup_now", ["task-1"])).not.toThrow();
    expect(() => validateIpcArgs("pick_import_files", ["docx", "task-1"])).not.toThrow();
    expect(() => validateIpcArgs("pick_import_files", ["docx", 42])).toThrow(IpcInputError);
  });

  it("所有带业务参数的已注册通道都必须有运行时规则", () => {
    const rules = new Set(validatedIpcChannels());
    const offenders: string[] = [];
    for (const file of fs.readdirSync(here).filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))) {
      const source = fs.readFileSync(path.join(here, file), "utf8");
      for (const match of source.matchAll(/ipc\.(handle|handleEvent)\(\s*"([a-z0-9_]+)"\s*,\s*(?:async\s*)?\(([^)]*)\)/g)) {
        const params = match[3].trim();
        if (!params) continue;
        const businessParams = params.split(",").map((x) => x.trim()).filter((x) => !x.startsWith("event") && x !== "");
        if (businessParams.length > 0 && !rules.has(match[2])) offenders.push(match[2]);
      }
    }
    expect([...new Set(offenders)]).toEqual([]);
  });

  it("未登记通道保持原行为（不在这一层误伤）", () => {
    expect(() => validateIpcArgs("bootstrap_workspace", [])).not.toThrow();
    expect(() => validateIpcArgs("unknown_channel", [123])).not.toThrow();
  });

  it("本地 Markdown 图片导入：校验目标/文件名/字节类型与大小（261229）", () => {
    const target = { kind: "directory", directoryId: "dir1", relPath: "a.md" };
    expect(() => validateIpcArgs("local_md_list_directory", ["dir1"])).not.toThrow();
    expect(() => validateIpcArgs("local_md_list_directory", [42])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_list_directory", [])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_close_directory", ["dir1"])).not.toThrow();
    expect(() => validateIpcArgs("local_md_close_directory", [""])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_asset", [target, "a.png", new Uint8Array([1, 2, 3])])).not.toThrow();
    expect(() => validateIpcArgs("local_md_import_asset", [target, "a.png", new ArrayBuffer(4)])).not.toThrow();
    expect(() => validateIpcArgs("local_md_import_asset", [target, "a.png", "base64"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_asset", [target, "a.png", new Uint8Array(0)])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_asset", [target, "", new Uint8Array([1])])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_asset", [{ kind: "bogus" }, "a.png", new Uint8Array([1])])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_asset", [target, "a.png", new ArrayBuffer(20 * 1024 * 1024 + 1)])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_remote_asset", [target, "https://example.com/a.png"])).not.toThrow();
    expect(() => validateIpcArgs("local_md_import_remote_asset", [target, "https://example.com/a.png", "示意图"])).not.toThrow();
    expect(() => validateIpcArgs("local_md_import_remote_asset", [target, ""])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_remote_asset", [target, "https://example.com/a.png", 42])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_import_remote_asset", [{ kind: "bogus" }, "https://example.com/a.png"])).toThrow(IpcInputError);
  });

  it("本地 Markdown 文件操作：重命名 / 移动 / 删除 / 系统打开 / 在文件夹中显示（261230）", () => {
    const target = { kind: "directory", directoryId: "dir1", relPath: "a.md" };
    expect(() => validateIpcArgs("local_md_rename_file", [target, "新名字.md"])).not.toThrow();
    expect(() => validateIpcArgs("local_md_rename_file", [target, ""])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_rename_file", [target])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_rename_file", [{ kind: "bogus" }, "a.md"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_move_file", [target, "dir2", "sub"])).not.toThrow();
    expect(() => validateIpcArgs("local_md_move_file", [target, "dir2"])).not.toThrow();
    expect(() => validateIpcArgs("local_md_move_file", [target, "dir2", 42])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_move_file", [target, ""])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_delete_file", [target])).not.toThrow();
    expect(() => validateIpcArgs("local_md_delete_file", [{ kind: "bogus" }])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_open_external", [target])).not.toThrow();
    expect(() => validateIpcArgs("local_md_open_external", [])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_reveal_in_folder", [target])).not.toThrow();
    expect(() => validateIpcArgs("local_md_reveal_in_folder", ["bad"])).toThrow(IpcInputError);
  });

  it("本地 Markdown 拖入文件：容器必须是数组且最多 50 条；单条非法交给 handler 跳过（261231 第四轮）", () => {
    expect(() => validateIpcArgs("local_md_register_dropped_files", [[]])).not.toThrow();
    expect(() => validateIpcArgs("local_md_register_dropped_files", [["/tmp/a.md", "/tmp/b.markdown"]])).not.toThrow();
    // 单条非字符串 / 空 / 超长在 handler 里跳过（不整批拒绝）；校验层只卡容器与总量。
    expect(() => validateIpcArgs("local_md_register_dropped_files", [["/tmp/a.md", 42, "", "x".repeat(4097)]])).not.toThrow();
    expect(() => validateIpcArgs("local_md_register_dropped_files", ["not-an-array"])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_register_dropped_files", [])).toThrow(IpcInputError);
    expect(() => validateIpcArgs("local_md_register_dropped_files", [Array.from({ length: 50 }, (_, i) => "/tmp/f" + i + ".md")])).not.toThrow();
    expect(() => validateIpcArgs("local_md_register_dropped_files", [Array.from({ length: 51 }, (_, i) => "/tmp/f" + i + ".md")])).toThrow(IpcInputError);
  });
});
