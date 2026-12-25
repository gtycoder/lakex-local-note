/**
 * 打包版 sharp 平台包架构护栏（261225）。
 * 实锤：v2.1.3 在 macos-15-intel 上出 --x64 --arm64，arm64 app 的 unpacked 里却是
 * @img/sharp-darwin-x64 → 启动即崩。这里钉住：app 的 Mach-O 架构必须能找到同架构的
 * sharp / libvips 二进制，只有 x64 不算过关。
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { checkPackagedSharpArch, machoArchs } from "./check-packaged-sharp-arch.mjs";
import { sharpArchEntries } from "./ensure-mac-sharp-arch.mjs";

const CPU = { x64: 0x01000007, arm64: 0x0100000c };
const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function thinMachO(cpu: number): Buffer {
  const buf = Buffer.alloc(32);
  buf.writeUInt32LE(0xfeedfacf, 0);
  buf.writeUInt32LE(cpu, 4);
  return buf;
}

function writeFile(file: string, data: Buffer | string) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, data);
}

/** 造一个最小 app：可执行文件是 appArch，@img 只放 binaryArch 的 sharp 平台包。 */
function makeApp(appArch: "arm64" | "x64", binaryArch: "arm64" | "x64"): string {
  const root = mkdtempSync(path.join(tmpdir(), "lln-sharp-arch-"));
  tempDirs.push(root);
  const app = path.join(root, "LakexLocalNote.app");
  writeFile(path.join(app, "Contents/MacOS/LakexLocalNote"), thinMachO(CPU[appArch]));
  const img = path.join(app, "Contents/Resources/app.asar.unpacked/node_modules/@img");
  writeFile(path.join(img, `sharp-darwin-${binaryArch}/lib/sharp-darwin-${binaryArch}-0.35.6.node`), thinMachO(CPU[binaryArch]));
  writeFile(path.join(img, `sharp-libvips-darwin-${binaryArch}/lib/libvips-cpp.8.18.8.dylib`), thinMachO(CPU[binaryArch]));
  return app;
}

describe("packaged sharp 架构自检", () => {
  it("app 与 sharp / libvips 二进制同架构时通过", () => {
    expect(checkPackagedSharpArch(makeApp("arm64", "arm64"))).toBe("arm64");
    expect(checkPackagedSharpArch(makeApp("x64", "x64"))).toBe("x64");
  });

  it("arm64 app 只有 x64 sharp 平台包（v2.1.3 现场）必须红", () => {
    const app = makeApp("arm64", "x64");
    expect(() => checkPackagedSharpArch(app)).toThrow(/sharp-darwin-arm64/);
  });

  it("目录名对但二进制架构不对也要红", () => {
    const app = makeApp("arm64", "arm64");
    writeFile(
      path.join(app, "Contents/Resources/app.asar.unpacked/node_modules/@img/sharp-darwin-arm64/lib/sharp-darwin-arm64-0.35.6.node"),
      thinMachO(CPU.x64),
    );
    expect(() => checkPackagedSharpArch(app)).toThrow(/二进制架构是 x64/);
  });

  it("machoArchs 读 thin 与 fat（universal）Mach-O", () => {
    const root = mkdtempSync(path.join(tmpdir(), "lln-macho-"));
    tempDirs.push(root);
    const thin = path.join(root, "thin");
    writeFileSync(thin, thinMachO(CPU.arm64));
    expect(machoArchs(thin)).toEqual(["arm64"]);
    const fat = Buffer.alloc(8 + 20 * 2);
    fat.writeUInt32BE(0xcafebabe, 0);
    fat.writeUInt32BE(2, 4);
    fat.writeUInt32BE(CPU.x64, 8);
    fat.writeUInt32BE(CPU.arm64, 8 + 20);
    const fatFile = path.join(root, "fat");
    writeFileSync(fatFile, fat);
    expect(machoArchs(fatFile)).toEqual(["x64", "arm64"]);
  });
});

describe("sharp 跨架构平台包条目选择", () => {
  it("只挑 macOS 的 sharp / sharp-libvips 两架构条目", () => {
    const entries = sharpArchEntries({
      packages: {
        "node_modules/@img/sharp-darwin-arm64": { version: "0.35.6" },
        "node_modules/@img/sharp-darwin-x64": { version: "0.35.6" },
        "node_modules/@img/sharp-libvips-darwin-arm64": { version: "1.3.5" },
        "node_modules/@img/sharp-libvips-darwin-x64": { version: "1.3.5" },
        "node_modules/@img/sharp-linux-x64": { version: "0.35.6" },
        "node_modules/sharp": { version: "0.35.6" },
      },
    });
    expect(entries.map((entry: { name: string }) => entry.name).sort()).toEqual([
      "@img/sharp-darwin-arm64",
      "@img/sharp-darwin-x64",
      "@img/sharp-libvips-darwin-arm64",
      "@img/sharp-libvips-darwin-x64",
    ]);
    expect(new Set(entries.map((entry: { arch: string }) => entry.arch))).toEqual(new Set(["arm64", "x64"]));
  });
});
