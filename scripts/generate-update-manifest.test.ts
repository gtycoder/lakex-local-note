/**
 * 更新清单生成器的产物命名护栏（v1.8.5）。
 *
 * 背景：GitHub Release 会把资产名里的空格归一成点（「X Setup 1.8.4.exe」→「X.Setup.1.8.4.exe」），
 * 而清单 URL 按本地文件名拼 ⇒ %20 路径 404。v1.8.2–v1.8.4 的 Windows 站内更新真实踩中。
 * 这里用真实 CLI 跑两种产物目录，钉住：① 合法点分隔名可生成清单；② 带空格的产物名必须大声失败。
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "generate-update-manifest.mjs");
const VERSION = String(JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).version);
const TAG = `v${VERSION}`;

const tempDirs: string[] = [];
function makeDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "lln-manifest-test-"));
  tempDirs.push(dir);
  return dir;
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** 造一份「四平台齐全」的假 dist；exeName 用来分别测合法/非法命名。 */
function makeDist(exeName: string): string {
  const dist = makeDir();
  const files = [
    `LakexLocalNote-${VERSION}-arm64.dmg`,
    `LakexLocalNote-${VERSION}-x64.dmg`,
    `LakexLocalNote-${VERSION}-android-release.apk`,
    exeName,
  ];
  for (const name of files) writeFileSync(path.join(dist, name), `fake ${name}`);
  return dist;
}

function run(dist: string) {
  const outDir = makeDir();
  return {
    outDir,
    result: spawnSync(process.execPath, [SCRIPT, "--tag", TAG, "--dist", dist, "--out-dir", outDir], {
      cwd: ROOT,
      encoding: "utf8",
    }),
  };
}

describe("generate-update-manifest 产物命名", () => {
  it("点分隔的 Windows 安装包：清单 filename/url 与 GitHub 资产名一致（无 %20）", () => {
    const exe = `LakexLocalNote.Setup.${VERSION}.exe`;
    const { outDir, result } = run(makeDist(exe));
    expect(result.status, result.stderr || result.stdout).toBe(0);
    const manifest = JSON.parse(readFileSync(path.join(outDir, "latest.json"), "utf8"));
    const win = (manifest.assets as Array<{ os: string; filename: string; url: string }>).find(
      (asset) => asset.os === "windows",
    );
    expect(win).toBeDefined();
    expect(win!.filename).toBe(exe);
    expect(win!.url).toMatch(/\.Setup\./);
    expect(win!.url).not.toContain("%20");
    expect(win!.url.endsWith(exe)).toBe(true);
  });

  it("带空格的产物名：直接失败并指出原因（GitHub 会归一成点 ⇒ URL 404）", () => {
    const { result } = run(makeDist(`LakexLocalNote Setup ${VERSION}.exe`));
    expect(result.status).toBe(1);
    expect(`${result.stdout}${result.stderr}`).toContain("空白字符");
  });
});
