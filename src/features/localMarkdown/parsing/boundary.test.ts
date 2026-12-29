/** 依赖边界护栏：解析库只在 parsing/ 适配层引用；本地编辑器不依赖笔记持久化 / S3 / 历史快照。 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PARSING_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(PARSING_DIR, "../../..");
const REPO_ROOT = path.resolve(SRC_DIR, "..");
const PARSER_IMPORT = /(?:from\s*|import\s*\(\s*|import\s+|require\s*\(\s*)["']@mnaoumov\/obsidian-markdown-parser(?:\/[^"']*)?["']/;
const RELATIVE_IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["'](\.[^"']+)["']/g;
const NOTE_CAPABILITY_SEGMENT = /^(?:s3|s3v3|sync|history|noteHistory|quickNoteHistory|quickNotes|noteStore|notesStore|noteRepository|cloudSyncGate|historyCurrent|historyPreview|historyFallbackPolicy)/i;
const LOCAL_EDITOR_EXTRA_FILES = [
  path.join(REPO_ROOT, "electron/localMarkdownService.ts"),
  path.join(REPO_ROOT, "electron/ipc/registerLocalMarkdown.ts"),
  path.join(SRC_DIR, "core/localMarkdown.ts"),
];

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("解析器与本地编辑器依赖边界", () => {
  it("只有 localMarkdown/parsing 下的适配层可以直接引用解析器包", () => {
    const offenders = sourceFiles(SRC_DIR)
      .filter((file) => !file.startsWith(PARSING_DIR + path.sep))
      .filter((file) => PARSER_IMPORT.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(SRC_DIR, file));
    expect(offenders).toEqual([]);
  });

  it("本地编辑器只读写本地文件，不依赖笔记存储 / S3 同步 / 历史快照模块", () => {
    const files = [
      ...sourceFiles(path.join(SRC_DIR, "features/localMarkdown")),
      ...LOCAL_EDITOR_EXTRA_FILES.filter((file) => existsSync(file)),
    ].filter((file) => !/\.test\.(ts|tsx)$/.test(file));
    const offenders: string[] = [];
    for (const file of files) {
      for (const match of readFileSync(file, "utf8").matchAll(RELATIVE_IMPORT)) {
        const segments = match[1].split("/").filter(Boolean).map((s) => s.replace(/\.[^.]+$/, ""));
        if (segments.some((segment) => NOTE_CAPABILITY_SEGMENT.test(segment))) {
          offenders.push(`${path.relative(REPO_ROOT, file)} -> ${match[1]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});
