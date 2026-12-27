import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import {
  EXPECTED_GATE_FIXTURE_FINGERPRINT, GATE_APP_ID, GATE_AVD, GATE_DOC_TITLES, GATE_QUICK_TEXTS,
  evaluateDeviceIdentity, evaluateFixtureSnapshot, fixtureFingerprint, fixtureCanonical, findGateNotebook, parseAdbDevices, parseAvdName,
} from "./gate-preflight-lib.mjs";
import { formatGatePreflightHuman, parseGatePreflightArgs, runGatePreflight } from "./gate-preflight.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, "gate-preflight.mjs");
const fixtureSource = readFileSync(path.join(here, "gate-fixture.mjs"), "utf8");

function cleanPayload() {
  return {
    treeNodes: [{ id: "notebook-personal", nodeType: "notebook", title: "个人笔记", space: null }],
    notes: GATE_DOC_TITLES.map((title, index) => ({ id: "doc-" + index, title, parentId: "notebook-personal" })),
    quickNotes: GATE_QUICK_TEXTS.map((text, index) => ({ id: "quick-" + index, previewText: text })),
  };
}

describe("设备身份解析（只读）", () => {
  it("解析 adb devices / emu avd name 输出", () => {
    expect(parseAdbDevices("List of devices attached\nemulator-5556\tdevice\nemulator-5554\toffline\n\n"))
      .toEqual([{ serial: "emulator-5556", state: "device" }, { serial: "emulator-5554", state: "offline" }]);
    expect(parseAvdName("lake_gate\nOK\n")).toBe("lake_gate");
    expect(parseAvdName("OK\n")).toBe("");
    const blockers = evaluateDeviceIdentity({ avdName: "lake_mobile", expectedAvd: GATE_AVD, bootCompleted: "1", appRunning: true });
    expect(blockers.map((item: { kind: string }) => item.kind)).toEqual(["wrong-avd"]);
    expect(evaluateDeviceIdentity({ avdName: "", expectedAvd: GATE_AVD, bootCompleted: "0", appRunning: false }).map((item: { kind: string }) => item.kind))
      .toEqual(["unknown-avd", "device-not-booted", "app-not-running"]);
  });
});

describe("固定夹具指纹与关键条数", () => {
  it("干净夹具通过：5 文档 + 4 小记，指纹等于固化期望；与 gate-fixture.mjs 的标题清单对齐", () => {
    const payload = cleanPayload();
    const result = evaluateFixtureSnapshot(payload);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.counts).toMatchObject({ docs: 5, quickNotes: 4, fixtureDocs: 5, fixtureQuickNotes: 4, welcomeQuickNotes: 0, unexpectedDocs: 0, unexpectedQuickNotes: 0 });
    expect(result.fingerprint).toBe(EXPECTED_GATE_FIXTURE_FINGERPRINT);
    expect(result.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(result.notebook).toEqual({ id: "notebook-personal", title: "个人笔记" });
    // 指纹只由夹具相关规范状态决定：换 id 不改指纹，多/少一条就改。
    expect(fixtureFingerprint(fixtureCanonical({ ...payload, notes: payload.notes.map((note, i) => ({ ...note, id: "new-" + i })) }))).toBe(EXPECTED_GATE_FIXTURE_FINGERPRINT);
    expect(fixtureFingerprint(fixtureCanonical({ ...payload, notes: payload.notes.slice(0, 4) }))).not.toBe(EXPECTED_GATE_FIXTURE_FINGERPRINT);
    for (const title of GATE_DOC_TITLES) expect(fixtureSource).toContain(JSON.stringify(title));
    for (const text of GATE_QUICK_TEXTS) expect(fixtureSource).toContain(JSON.stringify(text));
    expect(fixtureSource).toContain("notebook-personal");
  });

  it("真实个人库污染/缺夹具/额外数据/欢迎小记/重复/挂错笔记本都拒绝", () => {
    const polluted = {
      treeNodes: [{ id: "notebook-personal", nodeType: "notebook", title: "个人笔记" }],
      notes: Array.from({ length: 78 }, (_, index) => ({ id: "real-" + index, title: "真实文档 " + index, parentId: "notebook-personal" })),
      quickNotes: [{ id: "welcome-quick-note", previewText: "欢迎使用" }, { id: "q-real", previewText: "用户随手记" }],
    };
    const pollutedResult = evaluateFixtureSnapshot(polluted);
    expect(pollutedResult.ok).toBe(false);
    const kinds = new Set(pollutedResult.issues.map((item: { kind: string }) => item.kind));
    for (const kind of ["missing-fixture-doc", "missing-fixture-quick-note", "extra-docs", "extra-quick-notes", "welcome-quick-note", "fixture-fingerprint"]) {
      expect(kinds.has(kind), kind).toBe(true);
    }
    expect(pollutedResult.counts.docs).toBe(78);
    expect(pollutedResult.fingerprint).not.toBe(EXPECTED_GATE_FIXTURE_FINGERPRINT);

    const extra = cleanPayload();
    extra.notes.push({ id: "extra", title: "用户新文档", parentId: "notebook-personal" });
    const extraResult = evaluateFixtureSnapshot(extra);
    expect(extraResult.ok).toBe(false);
    expect(extraResult.issues.some((item: { kind: string }) => item.kind === "extra-docs" || item.kind === "fixture-fingerprint")).toBe(true);

    const duplicate = cleanPayload();
    duplicate.notes.push({ ...duplicate.notes[0], id: "dup" });
    expect(evaluateFixtureSnapshot(duplicate).issues.some((item: { kind: string }) => item.kind === "duplicate-fixture-doc")).toBe(true);

    const wrongParent = cleanPayload();
    wrongParent.notes[0].parentId = "other-notebook";
    expect(evaluateFixtureSnapshot(wrongParent).issues.some((item: { kind: string }) => item.kind === "doc-wrong-notebook")).toBe(true);
  });

  it("无 notebook-personal 时按书架第一本普通笔记本回落并提示；找不到普通本则拒绝", () => {
    const fallback = cleanPayload();
    fallback.treeNodes = [
      { id: "notebook-trash", nodeType: "notebook", title: "回收站" },
      { id: "diary-nb", nodeType: "notebook", title: "日记", space: "diary" },
      { id: "nb-aaa", nodeType: "notebook", title: "真实本" },
    ];
    for (const note of fallback.notes) note.parentId = "nb-aaa";
    const fallbackResult = evaluateFixtureSnapshot(fallback);
    expect(fallbackResult.ok).toBe(true);
    expect(fallbackResult.warnings.map((item: { kind: string }) => item.kind)).toContain("fallback-notebook");
    expect(findGateNotebook(fallback.treeNodes)).toMatchObject({ id: "nb-aaa" });
    const noNotebook = cleanPayload();
    noNotebook.treeNodes = [{ id: "notebook-trash", nodeType: "notebook", title: "回收站" }];
    expect(evaluateFixtureSnapshot(noNotebook).issues.some((item: { kind: string }) => item.kind === "missing-notebook")).toBe(true);
  });
});

function makeAdb({ avdName = "lake_gate", boot = "1", appRunning = true } = {}) {
  const calls: string[][] = [];
  const runAdb = (args: string[]) => {
    calls.push(args);
    if (args.length === 1 && args[0] === "devices") return "List of devices attached\nemulator-5556\tdevice\n";
    if (args[2] === "emu" && args[3] === "avd" && args[4] === "name") return avdName + "\nOK\n";
    if (args[2] === "shell" && args[3] === "getprop") {
      if (args[4] === "sys.boot_completed") return boot + "\n";
      if (args[4] === "ro.product.model") return "sdk_gphone64_arm64\n";
      if (args[4] === "ro.build.version.release") return "16\n";
      return "\n";
    }
    if (args[2] === "shell" && args[3] === "pidof") return appRunning ? "12345\n" : "\n";
    throw new Error("unexpected adb call: " + args.join(" "));
  };
  return { calls, runAdb };
}

const isReadOnlyAdb = (args: string[]) => {
  if (args.length === 1 && args[0] === "devices") return true;
  if (args[0] === "-s" && args[2] === "emu" && args[3] === "avd" && args[4] === "name") return true;
  if (args[0] === "-s" && args[2] === "shell" && args[3] === "getprop" && args.length === 5) return true;
  if (args[0] === "-s" && args[2] === "shell" && args[3] === "pidof" && args[4] === GATE_APP_ID) return true;
  return false;
};

describe("只读 preflight 探测（注入 adb/CDP 假实现，不接触真实设备）", () => {
  it("干净 lake_gate + 干净夹具：通过，全部 adb 调用都是只读白名单", async () => {
    const adb = makeAdb();
    let fetchCount = 0;
    const result = await runGatePreflight({
      env: {}, runAdb: adb.runAdb, fetchState: async () => { fetchCount += 1; return cleanPayload(); },
    });
    expect(result.ok).toBe(true);
    expect(result.readOnly).toBe(true);
    expect(result.device).toMatchObject({ serial: "emulator-5556", avdName: "lake_gate", bootCompleted: "1", appRunning: true });
    expect(result.fixture?.fingerprint).toBe(EXPECTED_GATE_FIXTURE_FINGERPRINT);
    expect(fetchCount).toBe(1);
    expect(adb.calls.length).toBeGreaterThan(0);
    expect(adb.calls.every(isReadOnlyAdb), adb.calls.map((args) => args.join(" ")).join(" | ")).toBe(true);
    expect(formatGatePreflightHuman(result)).toContain("结论：身份与夹具均匹配");
  });

  it("错误 AVD（如 lake_mobile）、无设备、App 未运行、CDP 不可达都拒绝且不读夹具", async () => {
    const wrong = await runGatePreflight({ env: {}, runAdb: makeAdb({ avdName: "lake_mobile" }).runAdb, fetchState: async () => { throw new Error("不应调用"); } });
    expect(wrong.ok).toBe(false);
    expect(wrong.blockers.map((item: { kind: string }) => item.kind)).toContain("wrong-avd");
    expect(wrong.fixture).toBeNull();

    const noDevice = await runGatePreflight({
      env: {}, runAdb: (args: string[]) => { if (args[0] === "devices") return "List of devices attached\n"; throw new Error("不应再调用"); },
      fetchState: async () => { throw new Error("不应调用"); },
    });
    expect(noDevice.ok).toBe(false);
    expect(noDevice.blockers.map((item: { kind: string }) => item.kind)).toContain("no-device");

    const notRunning = await runGatePreflight({ env: {}, runAdb: makeAdb({ appRunning: false }).runAdb, fetchState: async () => { throw new Error("不应调用"); } });
    expect(notRunning.ok).toBe(false);
    expect(notRunning.blockers.map((item: { kind: string }) => item.kind)).toContain("app-not-running");
    expect(notRunning.fixture).toBeNull();

    const cdpDown = await runGatePreflight({ env: {}, runAdb: makeAdb().runAdb, fetchState: async () => { throw new Error("ECONNREFUSED"); } });
    expect(cdpDown.ok).toBe(false);
    expect(cdpDown.blockers.map((item: { kind: string }) => item.kind)).toContain("cdp-unavailable");
  });

  it("设备身份正确但夹具被真实数据污染：拒绝；--from 离线比对在 snap-gate 里不触发 preflight（见 snap-gate.test）", async () => {
    const polluted = {
      ...cleanPayload(),
      notes: [{ id: "real", title: "真实个人文档", parentId: "notebook-personal" }],
      quickNotes: [{ id: "welcome-quick-note", previewText: "欢迎使用" }],
    };
    const result = await runGatePreflight({ env: {}, runAdb: makeAdb().runAdb, fetchState: async () => polluted });
    expect(result.ok).toBe(false);
    expect(result.fixture.ok).toBe(false);
    expect(result.blockers.some((item: { kind: string }) => item.kind === "fixture-fingerprint")).toBe(true);
    const human = formatGatePreflightHuman(result);
    expect(human).toContain("拒绝运行");
    expect(human).toContain("不会自动清库或改基线");
  });
});

describe("CLI 参数与帮助", () => {
  it("解析参数；--help 不探测设备直接退出 0；非法参数报错", () => {
    expect(parseGatePreflightArgs(["--port", "9340", "--avd", "lake_tab", "--serial", "emulator-5580", "--json"]))
      .toEqual({ port: 9340, expectedAvd: "lake_tab", serial: "emulator-5580", json: true, help: false });
    expect(() => parseGatePreflightArgs(["--port", "0"])).toThrow(/--port/);
    expect(() => parseGatePreflightArgs(["--nope"])).toThrow(/未知参数/);
    const help = spawnSync(process.execPath, [script, "--help"], { encoding: "utf8" });
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("只读检查 AVD 身份");
  });
});
