import { describe, expect, it } from "vitest";
import {
  buildMobileDiagnosticsReport,
  MOBILE_DIAGNOSTICS_KIND,
  redactDiagnosticText,
  summarizeSyncWarningKinds,
} from "./diagnosticsReport";
import type { S3v3DiagnosticReport } from "../../core/s3v3Report";

const SECRET = "sk-live-ABCDEF1234567890abcdef";
const NOTE_BODY = "私密笔记正文：今天面试的完整内容不应出现";
const NOTE_TITLE = "私人日记标题";

const round = (at: string, extra: Partial<S3v3DiagnosticReport> = {}): S3v3DiagnosticReport => ({
  at,
  ok: true,
  durationMs: 1200,
  generation: 7,
  published: true,
  uploaded: 2,
  downloaded: 1,
  deleted: 0,
  conflicts: 1,
  warningCount: 3,
  warnings: ["同步告警原文 " + NOTE_TITLE + " " + SECRET],
  failed: [{ kind: "asset_missing", message: "附件缺失 /Users/alice/note " + NOTE_TITLE, id: "note-secret-id", title: NOTE_TITLE, filename: "secret-file.png" }],
  phases: [{ phase: "push.assets", ms: 300, objects: 2, totalObjects: 2, bytes: 1024, totalBytes: 1024 }],
  uploadedBytes: 1024,
  downloadedBytes: 512,
  requests: { total: 10, get: 4, put: 3, list: 2, del: 1, getToFile: 1 },
  retries: { publish: 1, lockBusy: 2, cloudRace: 0 },
  skipped: [{ reason: "asset_missing", count: 2 }, { reason: "bad reason /Users/alice", count: 1 }],
  error: { code: "network", errorClass: "retryable", message: "失败 " + NOTE_BODY + " " + SECRET + " /Users/alice/file" },
  ...extra,
});

describe("移动端诊断报告：隐私安全 JSON", () => {
  it("包含应用/环境/数据计数/崩溃/日记告警/同步摘要；不含正文、标题、ID、文件名、密钥、路径", () => {
    const report = buildMobileDiagnosticsReport({
      now: new Date("2026-12-27T10:00:00.000Z"),
      appInfo: { name: "LakexLocalNote", version: "2.1.13", build: "213", protocolVersion: "4", platform: "android" },
      diagnostics: {
        noteCount: 12, folderCount: 3, quickNoteCount: 5, resourceCount: 8,
        orphanCount: 2, gcPendingCount: 1, snapshotCount: 4, dbBytes: 4096,
      },
      environment: { userAgent: "Mozilla/5.0 Android token=abc123", language: "zh-CN", online: true },
      crashes: [
        {
          at: "2026-12-27T09:00:00.000Z",
          scope: "boundary:workspace",
          message: NOTE_BODY + " token=abc123 /Users/alice/notes/a.lake " + SECRET,
          stack: "Error: boom\n at /Users/alice/app.js:1:1",
        },
        { at: "2026-12-27T09:01:00.000Z", scope: "promise", message: "plain" },
      ],
      diaryWarnings: [
        { at: "2026-12-27T09:02:00.000Z", code: "multiple-notebooks", message: "fixed" },
        { at: "2026-12-27T09:03:00.000Z", code: "unknown" as never, message: "伪造自由文本" },
      ],
      syncStatus: {
        at: "2026-12-27T09:50:00.000Z",
        ok: false,
        message: "失败原因含 " + SECRET + " 与 " + NOTE_TITLE,
        lastSuccessAt: "2026-12-27T08:50:00.000Z",
        durationMs: 900,
        uploadedDocuments: 1, downloadedDocuments: 2, uploadedBytes: 100,
        warningSummary: { total: 2, needsAction: 1, retryable: 1 },
        warnings: [
          { kind: "remote_incomplete", message: NOTE_TITLE, noteId: "note-secret-id", title: NOTE_TITLE },
          { kind: "asset_invalid_name", message: SECRET, filename: "secret-file.png" },
          { kind: "future_kind" as never, message: "whatever" },
        ],
        supersededNotes: [{ id: "note-secret-id", title: NOTE_TITLE }],
      },
      syncReports: [round("2026-12-27T07:00:00.000Z"), round("2026-12-27T08:00:00.000Z"), round("2026-12-27T09:00:00.000Z"), round("2026-12-27T09:50:00.000Z", { ok: false })],
    });
    const json = JSON.stringify(report, null, 2);
    expect(report.schemaVersion).toBe(1);
    expect(report.kind).toBe(MOBILE_DIAGNOSTICS_KIND);
    expect(report.generatedAt).toBe("2026-12-27T10:00:00.000Z");
    expect(report.app).toEqual({ name: "LakexLocalNote", version: "2.1.13", build: "213", platform: "android", protocolVersion: "4" });
    expect(report.environment).toMatchObject({ language: "zh-CN", online: true });
    expect(report.environment.userAgent).not.toContain("abc123");
    expect(report.data).toMatchObject({ noteCount: 12, dbBytes: 4096 });
    expect(report.crashes).toHaveLength(2);
    expect(report.crashes[0].hasStack).toBe(true);
    expect(report.crashes[0].messageClass).toBe("unknown");
    expect(report.crashes[0].messageChars).toBeGreaterThan(0);
    expect(report.crashes[0]).not.toHaveProperty("message");
    expect(report.diaryWarnings).toHaveLength(1);
    expect(report.diaryWarnings[0].code).toBe("multiple-notebooks");
    expect(report.sync.lastStatus).toMatchObject({
      ok: false,
      durationMs: 900,
      uploadedDocuments: 1,
      downloadedDocuments: 2,
      uploadedBytes: 100,
      warningSummary: { total: 2, needsAction: 1, retryable: 1 },
      supersededCount: 1,
    });
    expect(report.sync.lastStatus?.skippedByKind).toEqual([
      { kind: "asset_invalid_name", count: 1 },
      { kind: "other", count: 1 },
      { kind: "remote_incomplete", count: 1 },
    ]);
    expect(report.sync.recentRounds).toHaveLength(3);
    const last = report.sync.recentRounds[2];
    expect(last.ok).toBe(false);
    expect(last.requests).toMatchObject({ total: 10, get: 4, put: 3, list: 2, del: 1, getToFile: 1 });
    expect(last.retries).toEqual({ publish: 1, lockBusy: 2, cloudRace: 0 });
    expect(last.skipped).toEqual([{ reason: "asset_missing", count: 2 }, { reason: "other", count: 1 }]);
    expect(last.phases?.[0]).toMatchObject({ phase: "push.assets", ms: 300, objects: 2, totalObjects: 2 });
    expect(last.error).toEqual({ code: "network", errorClass: "retryable" });
    for (const forbidden of [NOTE_BODY, NOTE_TITLE, SECRET, "abc123", "secret-file.png", "note-secret-id", "/Users/alice", "私密", "失败原因含"]) {
      expect(json, forbidden).not.toContain(forbidden);
    }
    expect(report.redaction.excludes).toContain("note-bodies");
    expect(report.redaction.freeTextRedacted).toBe(true);
  });

  it("空输入/坏字段也能生成合法报告", () => {
    const report = buildMobileDiagnosticsReport({
      appInfo: null,
      diagnostics: { noteCount: -1, folderCount: Number.NaN, quickNoteCount: 0, resourceCount: 0, orphanCount: 0, gcPendingCount: 0, snapshotCount: 0, dbBytes: 0 },
      syncStatus: null,
    });
    expect(report.app.name).toBe("LakexLocalNote");
    expect(report.app.version).toBe("unknown");
    expect(report.data.noteCount).toBe(0);
    expect(report.crashes).toEqual([]);
    expect(report.diaryWarnings).toEqual([]);
    expect(report.sync).toEqual({ lastStatus: null, recentRounds: [] });
    expect(() => JSON.parse(JSON.stringify(report))).not.toThrow();
  });
});

describe("redactDiagnosticText / warning kind 汇总", () => {
  it("Bearer / sk- / LLN1 / 查询参数 / data URL / 长随机串 / 用户目录 / 移动私有路径", () => {
    const raw = [
      "Bearer eyJhbGciOi.payload.sig",
      "key " + SECRET,
      "code LLN1.AAAA+/BBBB== end",
      "url https://example.test/a?token=qwerty123&X-Amz-Signature=deadbeef99",
      "img data:image/png;base64,AAAAbbbbCCCC1234==",
      "rand AbCdEfGhIjKlMnOpQrStUvWxYz0123456789==",
      "home /Users/alice/secret.txt and C:\\Users\\bob\\a.txt",
      "android /data/user/0/com.example.lake/files/x and /storage/emulated/0/Android/data/com.example.lake/files/y",
    ].join(" \n ");
    const out = redactDiagnosticText(raw, 2000);
    for (const secret of ["eyJhbGciOi", "sk-live", "LLN1.AAAA", "qwerty123", "deadbeef99", "AAAAbbbbCCCC1234", "AbCdEfGhIjKl", "alice", "bob", "com.example.lake"]) {
      expect(out, secret).not.toContain(secret);
    }
    expect(out).toContain("/Users/<user>/secret.txt");
    expect(out).toContain("/data/user/0/<pkg>/files/x");
    expect(out).toContain("/storage/emulated/0/Android/data/<pkg>/files/y");
  });

  it("warning 只按已知 kind 计数，未知归入 other", () => {
    expect(summarizeSyncWarningKinds([{ kind: "remote_incomplete" }, { kind: "remote_incomplete" }, { kind: "x" }]))
      .toEqual([{ kind: "remote_incomplete", count: 2 }, { kind: "other", count: 1 }]);
    expect(summarizeSyncWarningKinds(undefined)).toEqual([]);
  });
});
