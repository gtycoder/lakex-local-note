/**
 * 主进程启动静态链护栏（261227）：冷重库不得再出现在 electron/main.ts 的静态 import 可达图中。
 *
 * 背景：ipcWiring 静态 import 所有 registrar ⇒ registerAi→aiClient→openai、
 * registerMarkdownImport→documentImportScan→mammoth/read-excel-file 等在启动即求值；
 * 导出库（write-excel-file / unpdf / sharp / S3 SDK / fflate / perfect-freehand）同理。
 * 这些重库现在只在 handler/首次使用时动态 import（electron/lazyImport.ts 统一包装）。
 * 本测试只看**静态** import/export-from（动态 import() 不计），防止回退成静态依赖。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { stripComments } from "./testing/sourceText.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTRY = path.join(ROOT, "electron", "main.ts");

const STATIC_IMPORT_RE = /^\s*(?:import|export)\s+(?!type\b)(?:[^"']*?from\s*)?["']([^"']+)["']/gm;

function resolveRelative(fromFile: string, spec: string): string | null {
  let target = path.resolve(path.dirname(fromFile), spec);
  if (target.endsWith(".js")) target = target.slice(0, -3) + ".ts";
  if (fs.existsSync(target)) return target;
  const asIndex = path.join(target, "index.ts");
  if (fs.existsSync(asIndex)) return asIndex;
  return null;
}

/** 从入口沿静态 import 走一遍，返回可达的第三方包名（不含 node:* / electron）。 */
function reachableExternalPackages(entry: string): Set<string> {
  const externals = new Set<string>();
  const seen = new Set<string>();
  const stack = [entry];
  while (stack.length > 0) {
    const file = stack.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    let src: string;
    try { src = stripComments(fs.readFileSync(file, "utf8")); } catch { continue; }
    for (const match of src.matchAll(STATIC_IMPORT_RE)) {
      const spec = match[1];
      if (spec.startsWith(".")) {
        const resolved = resolveRelative(file, spec);
        if (resolved) stack.push(resolved);
      } else if (!spec.startsWith("node:") && spec !== "electron") {
        externals.add(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
      }
    }
  }
  return externals;
}

describe("主进程启动静态链：冷重库必须懒加载", () => {
  const reachable = reachableExternalPackages(ENTRY);

  it("可达图非空且仍含启动必需库（防止解析器失效造成假绿）", () => {
    expect(reachable.has("better-sqlite3"), "store 打开需要 better-sqlite3（热依赖）").toBe(true);
    expect(reachable.has("electron-log"), "logger 启动即用（热依赖）").toBe(true);
  });

  it("openai / mammoth / read-excel-file / unpdf / 导出库 / S3 SDK / fflate / sharp 不在启动静态链", () => {
    const cold = ["openai", "mammoth", "read-excel-file", "unpdf", "write-excel-file", "@aws-sdk/client-s3", "fflate", "perfect-freehand", "sharp"];
    const leaked = cold.filter((name) => reachable.has(name));
    expect(leaked, "这些冷重库又回到 electron/main.ts 的静态 import 链了：请在 handler/首次使用时动态 import（importColdModule）").toEqual([]);
  });

  it("冷调用侧不再静态 import 重库（动态 import 语法在位）", () => {
    const read = (rel: string) => stripComments(fs.readFileSync(path.join(ROOT, rel), "utf8"));
    expect(read("electron/ipc/registerAi.ts")).toContain("importColdModule(\"AI 客户端模块\", () => import(\"../ai/aiClient.js\"))");
    expect(read("electron/ipc/registerMarkdownImport.ts")).toContain("() => import(\"../documentImportScan.js\")");
    expect(read("electron/ai/localAttachments.ts")).toContain("() => import(\"./pdfText.js\")");
    expect(read("electron/ai/aiContentResolver.ts")).toContain("() => import(\"./pdfText.js\")");
    expect(read("electron/usheetXlsxExport.ts")).toContain("() => import(\"write-excel-file/node\")");
    expect(read("electron/s3v3/s3Sdk.ts")).toContain("() => import(\"@aws-sdk/client-s3\")");
    expect(read("electron/sharpModule.ts")).toContain("() => import(\"sharp\")");
    expect(read("electron/noteExport.ts")).toContain("() => import(\"./noteExportInk.js\")");
  });
});
