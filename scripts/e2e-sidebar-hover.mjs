#!/usr/bin/env node
/**
 * 目录浮层召唤 —— 真实指针 e2e（261213 改为「整条左侧活动轨 = 召唤区」，删除左缘跟手把手）。
 * 前置：召唤只在文档空间（知识库）且**非固定态**（collapsed）生效 ⇒ 先 ⌘] 收起再测。
 * 断言序列（时序对齐 RAIL_REVEAL_DWELL_MS=240 / SIDEBAR_HOVER_HIDE_DELAY_MS=220）：
 *   ① 无 .edge-hotzone 残留（旧把手已删）
 *   ② 收起态指针在正文 ⇒ 不浮出
 *   ③ 指针进入活动轨（**轨中段**，不是某个边缘热区）⇒ 未到 240ms 仍不浮出
 *   ④ 驻留 ≥240ms ⇒ 浮出（.sidebar-floating，left = 轨宽 34px，见 --lake-rail-width）
 *   ⑤ 指针移入面板（走廊并集 = .activity-rail + .sidebar）⇒ 保持悬浮
 *   ⑥ 指针移到正文 ⇒ 经 220ms 后收起
 *   ⑦ 指针回轨上等待浮出后点面板内 pin 按钮 ⇒ 固定（.sidebar-docked）
 *   ⑧ ⌘] ⇒ 收起；再 ⌘] ⇒ 复原固定（可重复运行）
 * 用法：LAKE_CDP_PORT=9234 node scripts/e2e-sidebar-hover.mjs
 * ⚠️ 必须在**普通文档**上运行：board 文档的 drawnix 会插入全屏 `.laser-pointer`（fixed/inset:0，pointer-events:auto）。
 */
const port = Number(process.env.LAKE_CDP_PORT || 9222);
const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const target = list.find((t) => t.type === "page");
if (!target) throw new Error(`没有找到 CDP page（端口 ${port}）`);
const socket = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((res, rej) => { socket.onopen = res; socket.onerror = rej; });
let id = 0; const pending = new Map();
socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } };
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); socket.send(JSON.stringify({ id: i, method, params })); });
async function evaluate(expression) {
  const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.text || "eval failed");
  return r.result?.result?.value;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(expr, timeout = 12000) { const t0 = Date.now(); while (Date.now() - t0 < timeout) { if (await evaluate(expr)) return; await wait(60); } throw new Error("等待超时: " + expr); }
const mouse = (type, x, y, button = "none") => send("Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1 });
// 纯移动必须 button:"none"（否则 Chromium 给 pointer event 带 buttons=1，轨的召唤守卫会拒绝「拖动中」）。
const move = (x, y) => mouse("mouseMoved", x, y, "none");
const click = async (x, y) => { await move(x, y); await mouse("mousePressed", x, y, "left"); await mouse("mouseReleased", x, y, "left"); };
const cmdBracket = async () => {
  await send("Input.dispatchKeyEvent", { type: "rawKeyDown", modifiers: 4, key: "]", code: "BracketRight", windowsVirtualKeyCode: 221, nativeVirtualKeyCode: 221 });
  await wait(60);
  await send("Input.dispatchKeyEvent", { type: "keyUp", modifiers: 4, key: "]", code: "BracketRight", windowsVirtualKeyCode: 221, nativeVirtualKeyCode: 221 });
};
const mode = () => evaluate("(document.querySelector('.app-shell')?.className || '').match(/sidebar-(\\w+)/)?.[1] || ''");
const isMode = (m) => `(document.querySelector('.app-shell')?.className||'').includes('sidebar-${m}')`;
const railPoint = (y) => evaluate(`(() => { const r = document.querySelector('.activity-rail')?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width / 2), y: ${y} } : null; })()`);
const pinPoint = () => evaluate("(() => { const r = document.querySelector('.sidebar .pin-btn')?.getBoundingClientRect(); return r ? { x: Math.round(r.left + r.width/2), y: Math.round(r.top + r.height/2) } : null; })()");

await send("Runtime.enable"); await send("Page.enable"); await send("Page.bringToFront");
await waitFor("Boolean(document.querySelector('.activity-rail') && document.querySelector('.sidebar'))");
// 自愈到「固定」态（collapsed/floating ⇒ ⌘] 一次即 docked）
await move(700, 320); await wait(300);
if ((await mode()) !== "docked") { await cmdBracket(); await waitFor(isMode("docked")); }
// 收起（召唤只在非固定态生效）
await cmdBracket(); await waitFor(isMode("collapsed"));
const results = {};
// ① 旧把手已删除
results.legacyHandle = await evaluate("Boolean(document.querySelector('.edge-hotzone'))");
// ② 指针在正文 ⇒ 不浮出
await move(700, 320); await wait(320);
results.away = await mode();
// ③ 进入轨中段（y=520）：240ms 内不浮出
const railMid = await railPoint(520);
if (!railMid) throw new Error("没有活动轨");
await move(railMid.x, railMid.y);
await wait(120);
results.enteredEarly = await mode();
// ④ 驻留后浮出，面板 left 应等于轨宽
await waitFor(isMode("floating"), 2500);
results.afterDwell = {
  mode: await mode(),
  // 注意：.app-shell 也带 sidebar-floating 类 ⇒ 必须用 .sidebar.sidebar-floating 选面板本身。
  panelLeft: await evaluate("Math.round(document.querySelector('.sidebar.sidebar-floating')?.getBoundingClientRect().left ?? -1)"),
  railWidth: await evaluate("Math.round(document.querySelector('.activity-rail')?.getBoundingClientRect().width ?? -1)"),
};
// ⑤ 移入面板 ⇒ 保持悬浮
await move(60, 200); await wait(320);
results.insidePanel = await mode();
// ⑥ 移到正文 ⇒ 过 220ms 收起
await move(700, 320); await waitFor(isMode("collapsed"), 1500);
results.afterLeave = await mode();
// ⑦ 回轨上等浮出，点面板 pin ⇒ 固定（261231 二改：知识库恢复原按钮，不再走「更多」菜单）
await move(railMid.x, railMid.y); await waitFor(isMode("floating"), 2500);
const pin = await pinPoint();
if (pin) await click(pin.x, pin.y);
await waitFor(isMode("docked"), 1500);
results.afterPin = await mode();
// ⑧ 移出指针后 ⌘] 收起 ⇒ 再 ⌘] 复原固定
await move(700, 320); await wait(320);
await cmdBracket(); await waitFor(isMode("collapsed"));
results.cmdBracket1 = await mode();
await cmdBracket(); await waitFor(isMode("docked"));
results.cmdBracket2 = await mode();
await move(700, 320); await wait(320);

const fail = [];
if (results.legacyHandle) fail.push("① 旧的 .edge-hotzone 还在");
if (results.away !== "collapsed") fail.push("② 指针在正文却非收起态");
if (results.enteredEarly !== "collapsed") fail.push("③ 未到 240ms 就浮出");
if (!String(results.afterDwell.mode).includes("floating")) fail.push("④ 驻留后未浮出");
if (results.afterDwell.panelLeft !== results.afterDwell.railWidth) fail.push("④ 悬浮面板未贴轨右缘（left != 轨宽）");
if (results.insidePanel !== "floating") fail.push("⑤ 面板内却收起（走廊并集失效）");
if (results.afterLeave !== "collapsed") fail.push("⑥ 移到正文后未收起");
if (results.afterPin !== "docked") fail.push("⑦ 点 pin 未固定");
if (results.cmdBracket1 !== "collapsed") fail.push("⑧ ⌘] 未收起");
if (results.cmdBracket2 !== "docked") fail.push("⑧ 再 ⌘] 未复原固定");
console.log(JSON.stringify(results, null, 2));
if (fail.length) { console.error("FAIL:\n  " + fail.join("\n  ")); process.exit(1); }
console.log("PASS: 活动轨召唤目录序列（8 项）");
socket.close();
