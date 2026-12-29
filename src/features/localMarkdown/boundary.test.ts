/** 依赖边界护栏：本地 Markdown 只读写本地文件，不依赖笔记持久化 / S3 同步 / 历史快照；Milkdown 仅限本地 Markdown 功能引用。 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const FEATURE_DIR = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(FEATURE_DIR, "../..");
const REPO_ROOT = path.resolve(SRC_DIR, "..");
const RELATIVE_IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["'](\.[^"']+)["']/g;
const MILKDOWN_IMPORT = /(?:from\s*|import\s*\(\s*|import\s+)["']@milkdown\/[^"']+["']/;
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

describe("本地 Markdown 依赖边界", () => {
  it("本地编辑器只读写本地文件，不依赖笔记存储 / S3 同步 / 历史快照模块", () => {
    const files = [
      ...sourceFiles(FEATURE_DIR),
      ...LOCAL_EDITOR_EXTRA_FILES.filter((file) => existsSync(file)),
    ].filter((file) => !/\.test\.(ts|tsx)$/.test(file));
    const offenders: string[] = [];
    for (const file of files) {
      for (const match of readFileSync(file, "utf8").matchAll(RELATIVE_IMPORT)) {
        const segments = match[1].split("/").filter(Boolean).map((segment) => segment.replace(/\.[^.]+$/, ""));
        if (segments.some((segment) => NOTE_CAPABILITY_SEGMENT.test(segment))) {
          offenders.push(`${path.relative(REPO_ROOT, file)} -> ${match[1]}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("Milkdown / Crepe 依赖只在 localMarkdown 功能内引用，不扩散到其它渲染模块", () => {
    const outside = sourceFiles(SRC_DIR)
      .filter((file) => !file.startsWith(FEATURE_DIR + path.sep))
      .filter((file) => !/\.test\.(ts|tsx)$/.test(file))
      .filter((file) => MILKDOWN_IMPORT.test(readFileSync(file, "utf8")))
      .map((file) => path.relative(REPO_ROOT, file));
    expect(outside).toEqual([]);
    // 正向自证：功能内确实有 Milkdown 引用，避免正则写错导致假绿。
    const inside = sourceFiles(FEATURE_DIR)
      .filter((file) => !/\.test\.(ts|tsx)$/.test(file))
      .filter((file) => MILKDOWN_IMPORT.test(readFileSync(file, "utf8")));
    expect(inside.length).toBeGreaterThanOrEqual(4);
  });
});
