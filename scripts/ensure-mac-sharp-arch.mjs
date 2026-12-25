#!/usr/bin/env node
/**
 * macOS 双架构打包前，补齐 sharp 原生可选依赖「另一架构」的那一份。
 *
 * 261225 实锤（v2.1.3）：npm ci 只安装宿主 os/cpu 的 @img/sharp-darwin-* 和
 * @img/sharp-libvips-darwin-*。release 在 macos-15-intel（x64）上用同一棵 node_modules
 * 出 --x64 --arm64 两个包，arm64 包里只有 sharp-darwin-x64 ⇒ 启动弹
 * 「Could not load the 'sharp' module using the darwin-arm64 runtime」。
 *
 * 不能改用 `npm install --os=darwin --cpu=arm64`：同一 optional 槽位会顶掉宿主那一份。
 * 这里按 package-lock.json 的 resolved + integrity 下载缺的那一份，校验后解包到
 * node_modules/@img。npm ci 之后、electron-builder 之前跑；幂等。
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const LOCKFILE = path.join(ROOT, "package-lock.json");
const NODE_MODULES = path.join(ROOT, "node_modules");
const TARGET_ARCHES = ["arm64", "x64"];
const SHARP_ARCH_KEY = /^node_modules\/(@img\/sharp(?:-libvips)?-darwin-(arm64|x64))$/;

export function sharpArchEntries(lock) {
  const entries = [];
  for (const [key, entry] of Object.entries(lock.packages ?? {})) {
    const match = SHARP_ARCH_KEY.exec(key);
    if (!match) continue;
    entries.push({ ...entry, name: match[1], arch: match[2] });
  }
  return entries;
}

function packageDir(name) {
  return path.join(NODE_MODULES, ...name.split("/"));
}

function installed(name, version) {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(packageDir(name), "package.json"), "utf8"));
    return pkg.name === name && pkg.version === version;
  } catch {
    return false;
  }
}

function verifyIntegrity(name, buf, integrity) {
  const actual = createHash("sha512").update(buf).digest("base64");
  if (!String(integrity).startsWith("sha512-") || `sha512-${actual}` !== integrity) {
    throw new Error(`${name}: 下载内容的 sha512 与 package-lock.json 不一致`);
  }
}

async function install(name, entry) {
  // 261225：v2.1.10 CI 上这个步骤偶发 exit 1（同一 lock/同一脚本 v2.1.5–2.1.9 都过）；
  // registry 单次 fetch 抖动会让整个发版白跑——加 3 次退避重试 + 60s 单次超时。
  let res;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      res = await fetch(entry.resolved, { signal: AbortSignal.timeout(60000) });
      if (res.ok) break;
      console.warn(`ensure-mac-sharp-arch: ${name} 第 ${attempt} 次下载 HTTP ${res.status}`);
    } catch (error) {
      console.warn(`ensure-mac-sharp-arch: ${name} 第 ${attempt} 次下载失败：${error.message}`);
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
  }
  if (!res?.ok) throw new Error(`${name}: 下载失败${res ? ' HTTP ' + res.status : ''}（${entry.resolved}）`);
  const buf = Buffer.from(await res.arrayBuffer());
  verifyIntegrity(name, buf, entry.integrity);

  const tarball = path.join(os.tmpdir(), `lakex-${name.replace(/[@/]/g, "_")}-${entry.version}.tgz`);
  const dest = packageDir(name);
  const staging = path.join(path.dirname(dest), `.${path.basename(dest)}-staging-${process.pid}`);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  try {
    fs.writeFileSync(tarball, buf);
    fs.rmSync(staging, { recursive: true, force: true });
    fs.mkdirSync(staging, { recursive: true });
    execFileSync("tar", ["-xzf", tarball, "-C", staging, "--strip-components=1"]);
    const pkg = JSON.parse(fs.readFileSync(path.join(staging, "package.json"), "utf8"));
    if (pkg.name !== name || pkg.version !== entry.version) {
      throw new Error(`${name}: 解包后的 package.json 不匹配（${pkg.name}@${pkg.version}）`);
    }
    fs.rmSync(dest, { recursive: true, force: true });
    fs.renameSync(staging, dest);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.rmSync(tarball, { force: true });
  }
}

async function main() {
  if (process.platform !== "darwin") {
    console.log("ensure-mac-sharp-arch: 非 macOS，跳过");
    return;
  }
  const entries = sharpArchEntries(JSON.parse(fs.readFileSync(LOCKFILE, "utf8")));
  const missingArches = TARGET_ARCHES.filter((arch) => !entries.some((entry) => entry.arch === arch));
  if (missingArches.length > 0) {
    throw new Error(`package-lock.json 缺少 sharp 的 macOS ${missingArches.join("/")} 平台包条目`);
  }
  let installedCount = 0;
  let presentCount = 0;
  for (const entry of entries) {
    if (installed(entry.name, entry.version)) {
      presentCount += 1;
      continue;
    }
    console.log(`ensure-mac-sharp-arch: 补装 ${entry.name}@${entry.version}`);
    await install(entry.name, entry);
    installedCount += 1;
  }
  const absent = entries.filter((entry) => !installed(entry.name, entry.version)).map((entry) => entry.name);
  if (absent.length > 0) throw new Error(`sharp 跨架构平台包仍缺失：${absent.join(", ")}`);
  console.log(`ensure-mac-sharp-arch: 两架构 sharp 平台包齐全（新装 ${installedCount}，已有 ${presentCount}）`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  main().catch((err) => {
    console.error(`ensure-mac-sharp-arch: ${err.message}`);
    process.exit(1);
  });
}
