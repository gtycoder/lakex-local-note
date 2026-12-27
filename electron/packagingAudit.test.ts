/**
 * 打包内容审计（261227）：build.files 的依赖瘦身排除项不能误删运行必需文件/许可证。
 *
 * 用 package-lock 计算生产依赖闭包（与 electron-builder 一致：根 dependencies + 传递 dependencies/optional），
 * 然后按 electron-builder 的 files glob 语义验证：
 *  ① direct 生产依赖的入口（main/module/exports 的运行时 JS/CJS/JSON/node/wasm）存在且不被排除；
 *  ② 生产依赖树里的 LICENSE / NOTICE / COPYING 文件一律不被排除（保留许可证）；
 *  ③ native 运行文件（better-sqlite3 .node / sharp 平台包 .node）与 asarUnpack preload 不被排除；
 *  ④ 排除项确实命中 docs/tests/examples/README/CHANGELOG/*.ts/*.map；不命中 .js/.json/.node/LICENSE。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

interface LockEntry {
  dev?: boolean;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}
interface PackageJson {
  dependencies?: Record<string, string>;
  build?: { files?: string[]; asar?: boolean; asarUnpack?: string[] };
}

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8")) as PackageJson;
const lockPackages = (JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8")) as {
  packages: Record<string, LockEntry>;
}).packages;

const files = pkg.build?.files ?? [];
const exclusions = files.filter((entry) => entry.startsWith("!")).map((entry) => entry.slice(1));

function globToRegExp(pattern: string): RegExp {
  let out = "";
  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "*") {
      if (pattern[i + 1] === "*") {
        if (pattern[i + 2] === "/") { out += "(?:.*/)?"; i += 2; }
        else { out += ".*"; i += 1; }
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else if (".+^${}()|[]\\".includes(ch)) {
      out += "\\" + ch;
    } else {
      out += ch;
    }
  }
  return new RegExp("^" + out + "$");
}

const exclusionRegexes = exclusions.map((pattern) => ({ pattern, re: globToRegExp(pattern) }));
function excludingPattern(relPath: string): string | null {
  return exclusionRegexes.find(({ re }) => re.test(relPath))?.pattern ?? null;
}

/** 从根 package.json dependencies 出发，按 Node 解析顺序（嵌套 node_modules 优先）计算生产闭包。 */
function productionClosure(): string[] {
  const resolveFrom = (fromDir: string, name: string): string | null => {
    let base = fromDir;
    for (;;) {
      const candidate = (base ? base + "/node_modules/" : "node_modules/") + name;
      if (lockPackages[candidate]) return candidate;
      if (!base) return null;
      const idx = base.lastIndexOf("/node_modules/");
      if (idx >= 0) base = base.slice(0, idx);
      else if (base.startsWith("node_modules/")) base = "";
      else return null;
    }
  };
  const seen = new Set<string>();
  const queue: string[] = [];
  for (const name of Object.keys(pkg.dependencies ?? {})) {
    const resolved = resolveFrom("", name);
    if (resolved) queue.push(resolved);
  }
  while (queue.length > 0) {
    const dir = queue.shift()!;
    if (seen.has(dir)) continue;
    seen.add(dir);
    const entry = lockPackages[dir];
    const names = new Set([...Object.keys(entry?.dependencies ?? {}), ...Object.keys(entry?.optionalDependencies ?? {})]);
    for (const name of names) {
      const resolved = resolveFrom(dir, name);
      if (resolved) queue.push(resolved);
    }
  }
  return [...seen];
}

function runtimeTargets(relDir: string): string[] {
  const pjPath = path.join(ROOT, relDir, "package.json");
  if (!fs.existsSync(pjPath)) return [];
  const pj = JSON.parse(fs.readFileSync(pjPath, "utf8")) as Record<string, unknown>;
  const targets: string[] = [];
  const collect = (value: unknown): void => {
    if (typeof value === "string") {
      if (!value.includes("*") && !/\.d\.[cm]?ts$/.test(value)) targets.push(value);
    } else if (Array.isArray(value)) {
      for (const item of value) collect(item);
    } else if (value && typeof value === "object") {
      for (const nested of Object.values(value)) collect(nested);
    }
  };
  for (const key of ["main", "module", "browser", "exports"]) collect(pj[key]);
  return targets;
}

describe("打包内容审计：依赖瘦身排除项", () => {
  it("排除项语法全部为 ! 前缀，且登记了 docs/tests/examples/README/CHANGELOG/ts/map", () => {
    expect(files.filter((entry) => entry.includes("node_modules") && !entry.startsWith("!")), "node_modules 正条目只应来自页面产物/白名单").toEqual([]);
    for (const expected of [
      "!**/*.map",
      "!node_modules/**/README*",
      "!node_modules/**/CHANGELOG*",
      "!node_modules/**/docs/**",
      "!node_modules/**/examples/**",
      "!node_modules/**/test/**",
      "!node_modules/**/tests/**",
      "!node_modules/**/*.test.*",
      "!node_modules/**/*.spec.*",
      "!node_modules/**/*.ts",
      "!node_modules/**/*.tsx",
    ]) {
      expect(files, "缺打包瘦身排除项 " + expected).toContain(expected);
    }
  });

  it("glob 语义抽查：docs/tests/README/ts/map 被排除；LICENSE/js/json/node/src 不被排除", () => {
    for (const rel of [
      "node_modules/mammoth/test/index.js",
      "node_modules/write-excel-file/docs/README.md",
      "node_modules/openai/README.md",
      "node_modules/@aws-sdk/client-s3/CHANGELOG.md",
      "node_modules/@aws-sdk/client-s3/dist-types/index.d.ts",
      "node_modules/foo/bar.test.js",
      "node_modules/write-excel-file/types/SheetOptionsForObjects.ts",
      "node_modules/foo/dist/index.js.map",
    ]) {
      expect(excludingPattern(rel), rel + " 应被排除").not.toBeNull();
    }
    for (const rel of [
      "node_modules/openai/LICENSE",
      "node_modules/foo/LICENSE.md",
      "node_modules/foo/NOTICE",
      "node_modules/electron-log/src/index.js",
      "node_modules/better-sqlite3/build/Release/better_sqlite3.node",
      "node_modules/electron-log/package.json",
      "node_modules/sharp/dist/index.cjs",
      "electron/preload.cjs",
      "dist-electron/main.js",
    ]) {
      expect(excludingPattern(rel), rel + " 不得被排除").toBeNull();
    }
  });

  it("生产依赖闭包内：入口运行时文件存在且不被排除；许可证文件一律保留", () => {
    const closure = productionClosure();
    expect(closure.length, "生产依赖闭包异常小：解析器可能失效").toBeGreaterThan(20);
    const missing: string[] = [];
    const excluded: string[] = [];
    const licenses: string[] = [];
    for (const relDir of closure) {
      const absDir = path.join(ROOT, relDir);
      if (!fs.existsSync(absDir)) continue;
      for (const target of runtimeTargets(relDir)) {
        const relTarget = path.posix.normalize(path.posix.join(relDir, target.replace(/^\.\//, "")));
        const absTarget = path.join(ROOT, relTarget);
        if (/^\.[a-z]+$/.test(path.extname(relTarget))) continue; // 无扩展名条件值（如 "default"）
        if (fs.existsSync(absTarget) && fs.statSync(absTarget).isFile()) {
          const hit = excludingPattern(relTarget);
          if (hit) excluded.push(relTarget + " (" + hit + ")");
        } else if (/\.(?:[cm]?js|json|node|wasm)$/.test(target)) {
          missing.push(relTarget);
        }
      }
      const stack = [relDir];
      while (stack.length > 0) {
        const cur = stack.pop()!;
        let entries: fs.Dirent[];
        try { entries = fs.readdirSync(path.join(ROOT, cur), { withFileTypes: true }); } catch { continue; }
        for (const entry of entries) {
          const rel = cur + "/" + entry.name;
          if (entry.isDirectory()) { stack.push(rel); continue; }
          if (/^(?:licen[cs]e|notice|copying)/i.test(entry.name)) {
            // 例外：openai/src/** 是 261117 起就刻意排除的 TS 源码子树（运行时入口 index.js 不引用），
            // 它的根 LICENSE 仍保留（下面关键文件清单会验证）；该子树内的 vendored license 不随包分发。
            if (rel.startsWith("node_modules/openai/src/")) continue;
            const hit = excludingPattern(rel);
            if (hit) licenses.push(rel + " (" + hit + ")");
          }
        }
      }
    }
    expect(missing, "生产依赖的运行时入口文件不存在（依赖安装不完整？）").toEqual([]);
    expect(excluded, "打包排除项误伤依赖运行时入口").toEqual([]);
    expect(licenses, "打包排除项误删许可证/声明文件").toEqual([]);
    // 根 LICENSE 例外：openai 的源码子树排除不影响其许可证文件进包。
    expect(excludingPattern("node_modules/openai/LICENSE")).toBeNull();
    expect(fs.existsSync(path.join(ROOT, "node_modules/openai/LICENSE"))).toBe(true);
  });

  it("关键运行文件与 ASAR 配置：preload/boot/native 模块仍在，asar + asarUnpack 生效", () => {
    expect(pkg.build?.asar).toBe(true);
    expect(pkg.build?.asarUnpack).toContain("electron/preload.cjs");
    for (const rel of [
      "electron/preload.cjs",
      "electron/boot.html",
      "electron/boot-poster.png",
      "node_modules/better-sqlite3/package.json",
      "node_modules/better-sqlite3/lib/binding.js",
      "node_modules/better-sqlite3/prebuilds/darwin-arm64.node",
      "node_modules/electron-log/package.json",
      "node_modules/sharp/package.json",
      "node_modules/@aws-sdk/client-s3/package.json",
      "node_modules/openai/package.json",
      "node_modules/mammoth/package.json",
      "node_modules/read-excel-file/package.json",
      "node_modules/unpdf/package.json",
      "node_modules/write-excel-file/package.json",
    ]) {
      expect(fs.existsSync(path.join(ROOT, rel)), rel + " 缺失").toBe(true);
      expect(excludingPattern(rel), rel + " 不应被排除").toBeNull();
      if (rel.startsWith("node_modules/")) expect(files).not.toContain("!" + rel);
    }
    // 若本机/CI 另编译了 node-gyp 产物 build/Release/better_sqlite3.node，该路径也不得被排除。
    expect(excludingPattern("node_modules/better-sqlite3/build/Release/better_sqlite3.node")).toBeNull();
    // 所有当前安装的 better-sqlite3 预编译二进制都保留（跨平台 prebuilds 原样进包）。
    const prebuildDir = path.join(ROOT, "node_modules/better-sqlite3/prebuilds");
    if (fs.existsSync(prebuildDir)) {
      const nodes = fs.readdirSync(prebuildDir).filter((name) => name.endsWith(".node"));
      expect(nodes.length).toBeGreaterThan(0);
      for (const name of nodes) {
        const rel = "node_modules/better-sqlite3/prebuilds/" + name;
        expect(excludingPattern(rel), rel + " 不得被排除").toBeNull();
      }
    }
    // 已安装平台的 sharp 原生二进制：存在则确认不被排除。
    const imgDir = path.join(ROOT, "node_modules", "@img");
    if (fs.existsSync(imgDir)) {
      for (const dir of fs.readdirSync(imgDir)) {
        const libDir = path.join(imgDir, dir, "lib");
        if (!fs.existsSync(libDir)) continue;
        for (const file of fs.readdirSync(libDir)) {
          if (!file.endsWith(".node")) continue;
          const rel = "node_modules/@img/" + dir + "/lib/" + file;
          expect(excludingPattern(rel), rel + " 不得被排除").toBeNull();
        }
      }
    }
  });
});
