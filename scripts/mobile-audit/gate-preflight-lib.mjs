/**
 * 移动端快照门禁的只读 preflight 纯函数（261227）。
 *
 * 背景：lake_gate 曾被真实个人库污染（78 文档 / 夹具 0），快照门禁因此假红。
 * 口径：只读检查「设备身份（专用 AVD）+ 固定夹具指纹/关键条数」，不匹配就拒绝运行；
 * 不执行 pm clear / am start / install / push / 任何写设备数据的命令，也不改 AVD 数据。
 */
import { createHash } from "node:crypto";

export const GATE_AVD = "lake_gate";
export const GATE_APP_ID = "com.lakexlocalnote.electron.android";
export const GATE_CDP_PORT = 9336;
export const GATE_DEFAULT_NOTEBOOK_ID = "notebook-personal";
export const GATE_TRASH_NOTEBOOK_ID = "notebook-trash";
export const GATE_WELCOME_QUICK_NOTE_ID = "welcome-quick-note";
export const GATE_DOC_TITLES = ["夹具文档 1", "夹具文档 2", "夹具文档 3", "夹具文档 4", "夹具文档 5"];
export const GATE_QUICK_TEXTS = ["夹具小记 1", "夹具小记 2", "夹具小记 3", "夹具小记 4"];

/** `adb devices` 文本 → [{serial,state}]。 */
export function parseAdbDevices(text) {
  const devices = [];
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || /^List of devices/i.test(line) || line.startsWith("*")) continue;
    const parts = line.split(/\s+/);
    if (parts.length >= 2) devices.push({ serial: parts[0], state: parts[1] });
  }
  return devices;
}

/** `adb emu avd name` 输出（首行名 + 可选 OK）→ AVD 名。 */
export function parseAvdName(text) {
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line === "OK") continue;
    return line;
  }
  return "";
}

/** 与 gate-fixture.mjs / libraryNotebooks.ts 同口径：书架普通笔记本（优先 notebook-personal）。 */
export function findGateNotebook(treeNodes) {
  const list = Array.isArray(treeNodes) ? treeNodes : [];
  const isShelfNotebook = (node) => !!node && node.nodeType === "notebook" && node.id !== GATE_TRASH_NOTEBOOK_ID && node.space !== "diary";
  return list.find((node) => node.id === GATE_DEFAULT_NOTEBOOK_ID && isShelfNotebook(node)) || list.find(isShelfNotebook) || null;
}

export function fixtureCanonical(payload) {
  const notes = Array.isArray(payload?.notes) ? payload.notes : [];
  const quickNotes = Array.isArray(payload?.quickNotes) ? payload.quickNotes : [];
  const docTitles = notes.map((note) => String(note?.title ?? ""));
  const quickTexts = quickNotes.map((quick) => String(quick?.previewText ?? ""));
  const unexpectedDocs = docTitles.filter((title) => !GATE_DOC_TITLES.includes(title)).sort();
  const unexpectedQuickNotes = quickTexts.filter((text) => !GATE_QUICK_TEXTS.some((fixture) => text.includes(fixture))).sort();
  return {
    docs: GATE_DOC_TITLES.map((title) => ({ title, count: docTitles.filter((candidate) => candidate === title).length })),
    docTotal: notes.length,
    quicks: GATE_QUICK_TEXTS.map((text) => ({ text, count: quickTexts.filter((candidate) => candidate.includes(text)).length })),
    quickTotal: quickNotes.length,
    welcomeQuickNotes: quickNotes.filter((quick) => quick?.id === GATE_WELCOME_QUICK_NOTE_ID).length,
    unexpectedDocs,
    unexpectedQuickNotes,
  };
}

export function fixtureFingerprint(canonical) {
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}

const EXPECTED_FIXTURE_CANONICAL = fixtureCanonical({ notes: GATE_DOC_TITLES.map((title) => ({ title })), quickNotes: GATE_QUICK_TEXTS.map((text) => ({ previewText: text })) });
/** 干净夹具（5 篇夹具文档 + 4 条夹具小记、无欢迎小记、无额外数据）的规范指纹。 */
export const EXPECTED_GATE_FIXTURE_FINGERPRINT = fixtureFingerprint(EXPECTED_FIXTURE_CANONICAL);
export { EXPECTED_FIXTURE_CANONICAL };

/** 评估首页/小记只读载荷：关键条数 + 规范化夹具指纹 + 文档归属。 */
export function evaluateFixtureSnapshot(payload) {
  const issues = [];
  const warnings = [];
  const notes = Array.isArray(payload?.notes) ? payload.notes : [];
  const quickNotes = Array.isArray(payload?.quickNotes) ? payload.quickNotes : [];
  const treeNodes = Array.isArray(payload?.treeNodes) ? payload.treeNodes : [];
  if (!Array.isArray(payload?.notes) || !Array.isArray(payload?.quickNotes) || !Array.isArray(payload?.treeNodes)) {
    issues.push({ kind: "invalid-payload", message: "读不到 treeNodes/notes/quickNotes（页面还没就绪或 window.lakeNative 不完整）" });
  }
  const canonical = fixtureCanonical(payload);
  const fingerprint = fixtureFingerprint(canonical);
  for (const entry of canonical.docs) {
    if (entry.count !== 1) issues.push({ kind: entry.count === 0 ? "missing-fixture-doc" : "duplicate-fixture-doc", message: "夹具文档 \"" + entry.title + "\" 应有 1 篇，实际 " + entry.count + " 篇" });
  }
  for (const entry of canonical.quicks) {
    if (entry.count !== 1) issues.push({ kind: entry.count === 0 ? "missing-fixture-quick-note" : "duplicate-fixture-quick-note", message: "夹具小记 \"" + entry.text + "\" 应有 1 条，实际 " + entry.count + " 条" });
  }
  if (canonical.welcomeQuickNotes !== 0) issues.push({ kind: "welcome-quick-note", message: "仍有欢迎小记 welcome-quick-note（夹具要求 4 条固定小记，应 purge）" });
  if (canonical.unexpectedDocs.length) issues.push({ kind: "extra-docs", message: "设备里还有夹具之外的文档 " + canonical.unexpectedDocs.length + " 篇（总数 " + canonical.docTotal + "；示例：" + canonical.unexpectedDocs.slice(0, 3).join("、") + "）" });
  if (canonical.unexpectedQuickNotes.length) issues.push({ kind: "extra-quick-notes", message: "设备里还有夹具之外的小记 " + canonical.unexpectedQuickNotes.length + " 条（总数 " + canonical.quickTotal + "）" });
  const notebook = findGateNotebook(treeNodes);
  if (!notebook) {
    issues.push({ kind: "missing-notebook", message: "找不到可用的普通笔记本（书架首卡无法定位，home-doc 会假红）" });
  } else {
    if (notebook.id !== GATE_DEFAULT_NOTEBOOK_ID) warnings.push({ kind: "fallback-notebook", message: "未找到种子笔记本 notebook-personal，按 gate-fixture 口径使用书架第一本普通笔记本：" + notebook.id });
    for (const title of GATE_DOC_TITLES) {
      for (const note of notes.filter((item) => item?.title === title)) {
        if (note.parentId !== undefined && note.parentId !== notebook.id) {
          issues.push({ kind: "doc-wrong-notebook", message: "夹具文档 \"" + title + "\" 不在默认笔记本 " + notebook.id + " 下（parentId=" + String(note.parentId) + "）" });
        }
      }
    }
  }
  if (fingerprint !== EXPECTED_GATE_FIXTURE_FINGERPRINT) {
    issues.push({ kind: "fixture-fingerprint", message: "夹具指纹不匹配：期望 " + EXPECTED_GATE_FIXTURE_FINGERPRINT.slice(0, 16) + "…，实际 " + fingerprint.slice(0, 16) + "…（设备数据不是干净固定夹具）" });
  }
  return {
    ok: issues.length === 0,
    fingerprint,
    expectedFingerprint: EXPECTED_GATE_FIXTURE_FINGERPRINT,
    counts: {
      docs: canonical.docTotal,
      quickNotes: canonical.quickTotal,
      fixtureDocs: canonical.docs.filter((entry) => entry.count === 1).length,
      fixtureQuickNotes: canonical.quicks.filter((entry) => entry.count === 1).length,
      welcomeQuickNotes: canonical.welcomeQuickNotes,
      unexpectedDocs: canonical.unexpectedDocs.length,
      unexpectedQuickNotes: canonical.unexpectedQuickNotes.length,
    },
    notebook: notebook ? { id: notebook.id, title: String(notebook.title ?? "") } : null,
    issues,
    warnings,
  };
}

/** 判断一个已确认身份的设备的阻断项（供 runner 与单测复用）。 */
export function evaluateDeviceIdentity({ avdName, expectedAvd, bootCompleted, appRunning }) {
  const blockers = [];
  if (!avdName) blockers.push({ kind: "unknown-avd", stage: "device", message: "无法确认设备 AVD 身份（只接受运行中的 Android 模拟器）" });
  else if (avdName !== expectedAvd) blockers.push({ kind: "wrong-avd", stage: "device", message: "当前设备 AVD=" + avdName + "，门禁要求专用 AVD=" + expectedAvd + "；拒绝在非专用实例取样/写基线" });
  if (String(bootCompleted ?? "").trim() !== "1") blockers.push({ kind: "device-not-booted", stage: "device", message: "设备尚未开机完成（sys.boot_completed=" + String(bootCompleted ?? "") + "）" });
  if (!appRunning) blockers.push({ kind: "app-not-running", stage: "device", message: "App " + GATE_APP_ID + " 未运行（请先手动启动并接好 CDP；preflight 不会替你启动/修改设备）" });
  return blockers;
}
