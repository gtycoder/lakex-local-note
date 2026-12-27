#!/usr/bin/env node
/**
 * 移动端门禁只读 preflight（261227）：检查专用 AVD 身份 + 固定夹具指纹/关键条数，不匹配就拒绝。
 *
 * 只读保证：adb 只使用 devices / -s <serial> emu avd name / shell getprop / shell pidof；
 * CDP 只调用产品只读 API getHomeSnapshot / getQuickNotePage。绝不 pm clear / am start / install / push。
 *
 * 用法：
 *   node scripts/mobile-audit/gate-preflight.mjs [--port 9336] [--avd lake_gate] [--serial <serial>] [--json]
 *   npm run check:mobilesnap 会在现场采样前自动调用本 preflight（--from 离线比对除外）。
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  GATE_APP_ID, GATE_AVD, GATE_CDP_PORT, evaluateDeviceIdentity, evaluateFixtureSnapshot, parseAdbDevices, parseAvdName,
} from "./gate-preflight-lib.mjs";

function adbBin() {
  return process.env.ADB || (process.env.ANDROID_SDK_ROOT ? path.join(process.env.ANDROID_SDK_ROOT, "platform-tools/adb") : "adb");
}

function realRunAdb(args) {
  const result = spawnSync(adbBin(), args, { encoding: "utf8", timeout: 15_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(String(result.stderr || result.stdout || ("exit " + result.status)).trim().slice(0, 300));
  return result.stdout || "";
}

/** 只读取夹具载荷（不 tap、不启动、不等待/改写页面状态）。 */
export async function fetchGateState(port = GATE_CDP_PORT) {
  const listRes = await fetch("http://127.0.0.1:" + port + "/json/list", { signal: AbortSignal.timeout(3000) });
  if (!listRes.ok) throw new Error("http " + listRes.status);
  const targets = await listRes.json();
  const page = targets.find((target) => target.type === "page" && !String(target.url || "").startsWith("devtools://"));
  if (!page?.webSocketDebuggerUrl) throw new Error("没有 page target（App 是否已启动？CDP 转发是否指向当前 WebView？）");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("CDP WebSocket 连接超时")), 5000);
    ws.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    ws.addEventListener("error", () => { clearTimeout(timer); reject(new Error("CDP WebSocket 连接失败")); }, { once: true });
  });
  try {
    const expression = [
      "(async () => {",
      "  const L = window.lakeNative;",
      "  if (!L) return { error: \"window.lakeNative 不存在（页面还没起来？）\" };",
      "  const home = await L.getHomeSnapshot();",
      "  const page = await L.getQuickNotePage();",
      "  return { treeNodes: home.treeNodes, notes: home.notes, quickNotes: page.items };",
      "})()",
    ].join("\n");
    const response = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("CDP Runtime.evaluate 超时")), 15_000);
      ws.addEventListener("message", (event) => {
        const message = JSON.parse(String(event.data));
        if (message.id !== 1) return;
        clearTimeout(timer);
        if (message.error) reject(new Error(JSON.stringify(message.error)));
        else resolve(message.result);
      });
      ws.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true } }));
    });
    if (response.exceptionDetails) throw new Error("Runtime.evaluate 异常：" + String(response.exceptionDetails.text || "").slice(0, 200));
    const value = response.result?.value;
    if (value?.error) throw new Error(value.error);
    if (!value || typeof value !== "object") throw new Error("CDP 读取夹具失败：空返回");
    return value;
  } finally {
    try { ws.close(); } catch { /* ignore */ }
  }
}

/**
 * 核心探测（可注入 runAdb / fetchState 以便无设备单测）。
 * @param {object} options
 */
export async function runGatePreflight({
  port = GATE_CDP_PORT, expectedAvd = GATE_AVD, serial = null, env = process.env, runAdb = realRunAdb, fetchState = fetchGateState,
} = {}) {
  const commands = [];
  const blockers = [];
  const warnings = [];
  const call = async (args) => { commands.push(["adb", ...args].join(" ")); return await runAdb(args); };
  const base = () => ({ ok: false, readOnly: true, port, expectedAvd, blockers, warnings, device: null, fixture: null, commands });
  let devices;
  try {
    devices = parseAdbDevices(await call(["devices"]));
  } catch (error) {
    blockers.push({ kind: "adb-unavailable", stage: "device", message: "adb devices 失败：" + (error?.message ?? error) });
    return base();
  }
  const online = devices.filter((device) => device.state === "device");
  if (!online.length) {
    blockers.push({ kind: "no-device", stage: "device", message: "没有在线 Android 模拟器；门禁要求专用 AVD " + expectedAvd + "（只读 preflight 不会启动/修改设备）" });
    return base();
  }

  const explicitSerial = serial || env.ANDROID_SERIAL || "";
  const queryAvd = async (deviceSerial) => {
    try { const name = parseAvdName(await call(["-s", deviceSerial, "emu", "avd", "name"])); if (name) return name; } catch { /* fallback below */ }
    for (const prop of ["ro.boot.qemu.avd_name", "ro.kernel.qemu.avd_name"]) {
      try { const name = String(await call(["-s", deviceSerial, "shell", "getprop", prop])).trim(); if (name) return name; } catch { /* try next */ }
    }
    return "";
  };

  let selected = null;
  let avdName = "";
  if (explicitSerial) {
    selected = online.find((device) => device.serial === explicitSerial) || null;
    if (!selected) {
      blockers.push({ kind: "device-not-online", stage: "device", message: "指定 serial 不在线：" + explicitSerial + "（在线：" + online.map((device) => device.serial).join(", ") + "）" });
      return base();
    }
    avdName = await queryAvd(selected.serial);
  } else {
    const probed = [];
    for (const device of online) {
      const name = await queryAvd(device.serial);
      probed.push({ serial: device.serial, avdName: name });
      if (name === expectedAvd) { selected = device; avdName = name; break; }
    }
    if (!selected && online.length === 1) { selected = online[0]; avdName = probed[0]?.avdName || ""; }
    if (!selected) {
      blockers.push({ kind: "no-matching-avd", stage: "device", message: "在线设备里找不到专用 AVD " + expectedAvd + "（探测到：" + probed.map((item) => item.serial + "=" + (item.avdName || "unknown")).join(", ") + "）；拒绝猜测" });
      return base();
    }
  }

  const prop = async (name) => { try { return String(await call(["-s", selected.serial, "shell", "getprop", name])).trim(); } catch { return ""; } };
  const bootCompleted = await prop("sys.boot_completed");
  const model = await prop("ro.product.model");
  const release = await prop("ro.build.version.release");
  let appRunning = false;
  try { appRunning = String(await call(["-s", selected.serial, "shell", "pidof", GATE_APP_ID])).trim().length > 0; } catch { appRunning = false; }
  const device = { serial: selected.serial, avdName, expectedAvd, bootCompleted, model, release, appRunning };
  const identityBlockers = evaluateDeviceIdentity({ avdName, expectedAvd, bootCompleted, appRunning });
  blockers.push(...identityBlockers);

  let fixture = null;
  if (!identityBlockers.length) {
    try {
      const state = await fetchState(port);
      fixture = evaluateFixtureSnapshot(state);
      blockers.push(...fixture.issues);
      warnings.push(...fixture.warnings);
    } catch (error) {
      blockers.push({ kind: "cdp-unavailable", stage: "device", message: "CDP :" + port + " 读不到夹具状态：" + (error?.message ?? error) + "（先确认 App 已启动并执行 bash scripts/emu-cdp.sh " + port + "）" });
    }
  }
  return { ok: blockers.length === 0, readOnly: true, port, expectedAvd, blockers, warnings, device, fixture, commands };
}

export function parseGatePreflightArgs(argv) {
  const options = { port: GATE_CDP_PORT, expectedAvd: GATE_AVD, serial: null, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--port") { const value = Number(argv[++i]); if (!Number.isInteger(value) || value <= 0) throw new Error("--port 需要正整数"); options.port = value; }
    else if (arg === "--avd") { const value = argv[++i]; if (!value) throw new Error("--avd 需要 AVD 名"); options.expectedAvd = value; }
    else if (arg === "--serial") { const value = argv[++i]; if (!value) throw new Error("--serial 需要值"); options.serial = value; }
    else throw new Error("未知参数：" + arg);
  }
  return options;
}

export function formatGatePreflightHuman(result) {
  const lines = ["移动端门禁只读 preflight（" + (result.ok ? "通过" : "拒绝运行") + "；未改动任何设备/夹具数据）"];
  if (result.device) {
    const device = result.device;
    lines.push("设备：serial=" + device.serial + " / AVD=" + (device.avdName || "unknown") + "（要求 " + result.expectedAvd + "） / " + (device.model || "?") + " Android " + (device.release || "?") + " / boot=" + (device.bootCompleted || "?") + " / app=" + (device.appRunning ? "running" : "not-running"));
  }
  if (result.fixture) {
    const fixture = result.fixture;
    lines.push("夹具：指纹 " + fixture.fingerprint.slice(0, 16) + "…（期望 " + fixture.expectedFingerprint.slice(0, 16) + "…） / 文档 " + fixture.counts.docs + "（夹具 " + fixture.counts.fixtureDocs + "/5） / 小记 " + fixture.counts.quickNotes + "（夹具 " + fixture.counts.fixtureQuickNotes + "/4） / 笔记本 " + (fixture.notebook?.id ?? "无"));
  }
  for (const warning of result.warnings) lines.push("[提示] " + warning.message);
  for (const blocker of result.blockers) lines.push("[阻断] " + blocker.message);
  lines.push(result.ok ? "结论：身份与夹具均匹配，可继续快照门禁。" : "结论：preflight 拒绝；请先修复专用 AVD / 夹具（不会自动清库或改基线）。");
  return lines.join("\n");
}

function isMain() {
  try { return path.resolve(fileURLToPath(import.meta.url)) === path.resolve(fs.realpathSync(process.argv[1])); }
  catch { return false; }
}

async function main(argv) {
  const options = parseGatePreflightArgs(argv);
  if (options.help) {
    console.log("用法：node scripts/mobile-audit/gate-preflight.mjs [--port 9336] [--avd lake_gate] [--serial <serial>] [--json]");
    console.log("只读检查 AVD 身份 + 固定夹具指纹/关键条数（5 文档 / 4 小记）。通过 exit 0，拒绝 exit 2。");
    return;
  }
  const result = await runGatePreflight({ port: options.port, expectedAvd: options.expectedAvd, serial: options.serial, env: process.env });
  console.log(options.json ? JSON.stringify(result, null, 2) : formatGatePreflightHuman(result));
  if (!result.ok) process.exitCode = 2;
}

if (isMain()) {
  main(process.argv.slice(2)).catch((error) => { console.error("[gate-preflight] " + (error?.message ?? error)); process.exitCode = 2; });
}
