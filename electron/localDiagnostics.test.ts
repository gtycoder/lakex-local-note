import { describe, expect, it } from "vitest";
import { buildLocalDiagnosticsReport, redactDiagnosticText, summarizeRecentLogs } from "./localDiagnostics.js";

const SECRET = "sk-live-ABCDEF1234567890abcdef";
const NOTE_BODY = "私密笔记正文：今天面试的完整内容不应出现在诊断里";

const LOG_TEXT = [
  "[2026-12-27 18:00:00.000] [info]  (boot) [perf] boot.ready 123ms reason=renderer-ready",
  `[2026-12-27 18:00:01.000] [info]  (renderer) ${NOTE_BODY}`,
  `[2026-12-27 18:00:02.000] [warn]  (app) [security] apiKey=${SECRET} token=abc123 Authorization: Bearer topsecret /Users/alice/notes/a.lake`,
  "[2026-12-27 18:00:03.000] [info]  (ipc) [perf] ipc.slow save_note 412ms bytes=100 args=2",
  "[2026-12-27 18:00:04.000] [error] (main) [crash] uncaughtException error=\"Error: boom\" stack=\"at x (/Users/alice/app.js:1:1)\"",
].join("\n");

describe("最近日志摘要：只计数 + 白名单诊断前缀 + 脱敏", () => {
  it("统计全量级别/作用域；renderer 自由文本不收录；密钥/token/用户目录脱敏", () => {
    const summary = summarizeRecentLogs(LOG_TEXT);
    expect(summary.totalLines).toBe(5);
    expect(summary.parsedLines).toBe(5);
    expect(summary.levels).toEqual({ info: 3, warn: 1, error: 1 });
    expect(summary.scopes).toMatchObject({ boot: 1, renderer: 1, app: 1, ipc: 1, main: 1 });
    expect(summary.omittedLines).toBe(1);
    const recent = summary.recent.map((entry) => entry.message).join("\n");
    expect(recent).not.toContain(NOTE_BODY);
    expect(recent).not.toContain("面试");
    expect(recent).not.toContain(SECRET);
    expect(recent).not.toContain("abc123");
    expect(recent).not.toContain("topsecret");
    expect(recent).not.toContain("alice");
    expect(recent).toContain("boot.ready 123ms");
    expect(recent).toContain("ipc.slow save_note 412ms bytes=100 args=2");
    expect(recent).toContain("apiKey=<redacted>");
    expect(recent).toContain("/Users/<user>/notes/a.lake");
    expect(summary.redacted).toBe(true);
  });

  it("maxRecent / maxMessageChars 封顶，新的在后", () => {
    const lines: string[] = [];
    for (let i = 0; i < 10; i += 1) lines.push(`[t${i}] [info] (boot) [perf] step.${i} ${'x'.repeat(100)}`);
    const summary = summarizeRecentLogs(lines.join("\n"), { maxRecent: 3, maxMessageChars: 40 });
    expect(summary.recent.map((entry) => entry.at)).toEqual(["t7", "t8", "t9"]);
    for (const entry of summary.recent) expect(entry.message.length).toBeLessThanOrEqual(41);
    expect(summary.recent[0].message.endsWith("…")).toBe(true);
  });

  it("不匹配日志格式/前缀的行只计数，不含任何文本", () => {
    const summary = summarizeRecentLogs([
      "plain line with private text",
      "[2026-12-27 18:00:00.000] [info]  (store) [store] 保存了《私人日记标题》",
      "[2026-12-27 18:00:00.000] [info]  (boot) [boot] splash shown",
    ].join("\n"));
    expect(summary.totalLines).toBe(3);
    expect(summary.parsedLines).toBe(2);
    expect(summary.omittedLines).toBe(2);
    expect(summary.recent).toHaveLength(1);
    expect(summary.recent[0].message).toBe("[boot] splash shown");
    expect(JSON.stringify(summary)).not.toContain("私人日记标题");
    expect(JSON.stringify(summary)).not.toContain("plain line");
  });
});

describe("redactDiagnosticText", () => {
  it("Bearer / sk- / LLN1 / 查询参数 / data URL / 长随机串 / 用户目录", () => {
    const raw = [
      "Bearer eyJhbGciOi.payload.sig",
      `key ${SECRET}`,
      "code LLN1.AAAA+/BBBB== end",
      "url https://example.test/a?token=qwerty123&X-Amz-Signature=deadbeef99",
      "img data:image/png;base64,AAAAbbbbCCCC1234==",
      "rand AbCdEfGhIjKlMnOpQrStUvWxYz0123456789==",
      "home /Users/alice/secret.txt and C:\\Users\\bob\\a.txt",
      "sha256 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    ].join(" \n ");
    const out = redactDiagnosticText(raw);
    for (const secret of ["eyJhbGciOi", "sk-live", "LLN1.AAAA", "qwerty123", "deadbeef99", "AAAAbbbbCCCC1234", "AbCdEfGhIjKl", "alice", "bob"]) {
      expect(out, secret).not.toContain(secret);
    }
    // 纯小写 sha256 摘要不属于凭据，保留用于对照（日志里可定位版本/hash）。
    expect(out).toContain("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");
    expect(out).toContain("/Users/<user>/secret.txt");
    expect(out).toContain("C:\\Users\\<user>\\a.txt");
  });
});

describe("buildLocalDiagnosticsReport：隐私安全 JSON", () => {
  it("含版本/平台/启动阶段/进程内存/日志摘要；绝不含正文、密钥、token、路径", () => {
    const report = buildLocalDiagnosticsReport({
      now: new Date("2026-12-27T10:00:00.000Z"),
      app: { name: "lakex-local-note-electron", version: "2.1.13", packaged: true },
      runtime: { electron: "45.7.0", chromium: "140.0.0", node: "24.0.0", platform: "darwin", arch: "arm64" },
      deps: { "better-sqlite3": "^13.2.0", "bad key": "x", long: "y".repeat(200) },
      startup: { phases: [{ name: "store-open", sinceStartMs: 50, deltaMs: 50 }], safeMode: { active: false } },
      metrics: [
        { pid: 1, type: "Browser", memory: { workingSetSize: 1024 * 100, peakWorkingSetSize: 1024 * 120 } },
        { pid: 2, type: "Tab", memory: { workingSetSize: 1024 * 200, peakWorkingSetSize: 1024 * 220 } },
      ],
      memory: { heapUsedBytes: 1000, heapTotalBytes: 2000, rssBytes: 3000, externalBytes: 4000, arrayBuffersBytes: 5000 },
      logText: LOG_TEXT,
      logFiles: { mainBytes: 1234, oldBytes: 5678 },
    });
    const json = JSON.stringify(report, null, 2);
    expect(report.schemaVersion).toBe(1);
    expect(report.kind).toBe("lakex-local-note-diagnostics");
    expect(report.generatedAt).toBe("2026-12-27T10:00:00.000Z");
    expect(report.app).toEqual({ name: "lakex-local-note-electron", version: "2.1.13", packaged: true });
    expect(report.runtime).toMatchObject({ platform: "darwin", arch: "arm64", electron: "45.7.0" });
    expect(report.deps).toEqual({ "better-sqlite3": "^13.2.0" });
    expect(report.startup.phases).toEqual([{ name: "store-open", sinceStartMs: 50, deltaMs: 50 }]);
    expect(report.memory.processSummary.processCount).toBe(2);
    expect(report.memory.processSummary.workingSetBytes).toBe(300 * 1024 * 1024);
    expect(report.memory.v8).toEqual({ heapUsedBytes: 1000, heapTotalBytes: 2000, rssBytes: 3000, externalBytes: 4000, arrayBuffersBytes: 5000 });
    expect(report.logs.files).toEqual({ mainBytes: 1234, oldBytes: 5678 });
    expect(report.logs.summary.omittedLines).toBe(1);
    expect(report.redaction.excludes).toContain("note-bodies");
    for (const secret of ["私密笔记正文", SECRET, "abc123", "topsecret", "alice", "面试"]) {
      expect(json, secret).not.toContain(secret);
    }
    // 不含 userData/日志路径等绝对路径字段
    expect(json).not.toContain("userData");
    expect(json).not.toContain("/logs/");
  });
});
