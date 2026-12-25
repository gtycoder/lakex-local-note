#!/usr/bin/env node
/**
 * 打包出的 macOS .app 必须带上「与 app 同架构」的 sharp 平台包。
 *
 * 261225 实锤（v2.1.3）：macos-15-intel 上 npm ci 只有 @img/sharp-darwin-x64，
 * 但 electron-builder --x64 --arm64 的两个 app 共用同一棵 node_modules ⇒ arm64 包
 * 启动弹「Could not load the 'sharp' module using the darwin-arm64 runtime」。
 * 原有「@img 条目数 > 0」自检抓不到这个：x64 也算 @img 条目。这里按 app 可执行文件
 * 的 Mach-O 架构核对 app.asar.unpacked 里 sharp / libvips 的二进制架构。
 *
 * 用法：node scripts/check-packaged-sharp-arch.mjs [app ...]
 *   无参数 = 查 release/mac-arm64 与 release/mac 下存在的 LakexLocalNote.app。
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const CPU_TYPES = { 0x01000007: "x64", 0x0100000c: "arm64" };

/** 读取 Mach-O 的 CPU 架构（支持 thin 与 fat/universal）；返回去重后的 "arm64"/"x64"。 */
export function machoArchs(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 8) throw new Error(`${file}: 不是 Mach-O（文件太短）`);
  const leMagic = buf.readUInt32LE(0);
  if (leMagic === 0xfeedfacf) {
    const arch = CPU_TYPES[buf.readUInt32LE(4)];
    if (!arch) throw new Error(`${file}: 未知的 Mach-O CPU 类型 0x${buf.readUInt32LE(4).toString(16)}`);
    return [arch];
  }
  const beMagic = buf.readUInt32BE(0);
  if (beMagic === 0xcafebabe || beMagic === 0xcafebabf) {
    const count = buf.readUInt32BE(4);
    const step = beMagic === 0xcafebabf ? 32 : 20;
    const archs = [];
    for (let i = 0; i < count; i += 1) {
      const off = 8 + i * step;
      if (off + 4 > buf.length) break;
      const cpu = buf.readUInt32BE(off);
      archs.push(CPU_TYPES[cpu] ?? `cpu-0x${cpu.toString(16)}`);
    }
    return [...new Set(archs)];
  }
  throw new Error(`${file}: 不是 Mach-O（magic 0x${beMagic.toString(16)}）`);
}

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (entry.isFile()) out.push(full);
  }
  return out;
}

/** 校验一个 app 并返回它的架构；不符合预期时抛错。 */
export function checkPackagedSharpArch(app) {
  const exe = path.join(app, "Contents", "MacOS", "LakexLocalNote");
  const archs = machoArchs(exe);
  if (archs.length !== 1) throw new Error(`${app}: 期望单架构 app，实际 ${archs.join("+")}`);
  const arch = archs[0];
  const imgDir = path.join(app, "Contents", "Resources", "app.asar.unpacked", "node_modules", "@img");
  if (!fs.existsSync(imgDir)) throw new Error(`${app}: 缺少 app.asar.unpacked/node_modules/@img`);
  for (const [pkg, ext] of [[`sharp-darwin-${arch}`, ".node"], [`sharp-libvips-darwin-${arch}`, ".dylib"]]) {
    const dir = path.join(imgDir, pkg);
    if (!fs.existsSync(dir)) throw new Error(`${app} (${arch}): 缺少 @img/${pkg}（该架构的 sharp 加载不到）`);
    const binaries = walk(dir).filter((file) => file.endsWith(ext));
    if (binaries.length === 0) throw new Error(`${app} (${arch}): @img/${pkg} 里没有 ${ext} 二进制`);
    for (const file of binaries) {
      const got = machoArchs(file);
      if (!got.includes(arch)) throw new Error(`${app} (${arch}): ${path.relative(app, file)} 的二进制架构是 ${got.join("+")}`);
    }
  }
  return arch;
}

function defaultApps() {
  return ["mac-arm64", "mac"]
    .map((dir) => path.join(ROOT, "release", dir, "LakexLocalNote.app"))
    .filter((app) => fs.existsSync(app));
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename;
if (invokedDirectly) {
  const apps = process.argv.slice(2).map((arg) => path.resolve(arg));
  const targets = apps.length > 0 ? apps : defaultApps();
  if (targets.length === 0) {
    console.error("ERROR: 找不到已打包的 LakexLocalNote.app（先跑 electron-builder）");
    process.exit(1);
  }
  let failed = 0;
  for (const app of targets) {
    try {
      const arch = checkPackagedSharpArch(app);
      console.log(`OK: ${path.relative(ROOT, app)} → @img/sharp-darwin-${arch} 与 app 架构一致`);
    } catch (err) {
      failed += 1;
      console.error(`ERROR: ${err.message}`);
    }
  }
  if (failed > 0) process.exit(1);
}
