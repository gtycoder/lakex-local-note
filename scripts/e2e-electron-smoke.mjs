#!/usr/bin/env node
/**
 * Lightweight Electron smoke test. Start `npm run dev` first; this script only
 * talks to the existing CDP page and never mutates note content.
 */
import fs from "node:fs/promises";

const port = Number(process.env.LAKE_CDP_PORT || 9222);
const outputDir = process.env.LAKE_UI_EVIDENCE_DIR || "/tmp/lakex-local-notes-ui-smoke";
await fs.mkdir(outputDir, { recursive: true });
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
// 启动遮罩窗（boot.html）也是 type=page 的 target；/json/list 顺序会在启动过渡期翻转。
// 必须按 URL 选真正的主应用页，不能取第一个 page，否则会对着 boot.html 等到 60s 超时。
const devServerUrl = process.env.LAKE_DEV_SERVER_URL?.trim() || "http://127.0.0.1:1421";
const isAppPage = (target) => target.type === "page" && (
  String(target.url || "").startsWith("lakexlocalnote-electron://")
  || String(target.url || "").startsWith(devServerUrl)
);
const page = targets.find(isAppPage) ?? targets.find((target) => target.type === "page");
if (!page) throw new Error(`没有找到 CDP page（端口 ${port}）`);
const socket = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
let id = 0;
const pending = new Map();
socket.onmessage = (event) => {
  const message = JSON.parse(event.data);
  const waiter = message.id && pending.get(message.id);
  if (waiter) { pending.delete(message.id); clearTimeout(waiter.timer); waiter.resolve(message); }
};
socket.onclose = () => {
  for (const waiter of pending.values()) { clearTimeout(waiter.timer); waiter.reject(new Error("CDP socket closed")); }
  pending.clear();
};
function send(method, params = {}) {
  return new Promise((resolve, reject) => {
    const requestId = ++id;
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error(`CDP timeout: ${method}`)); }, 30000);
    pending.set(requestId, { resolve, reject, timer });
    socket.send(JSON.stringify({ id: requestId, method, params }));
  });
}
async function evaluate(expression) {
  const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.result?.exceptionDetails) throw new Error(result.result.exceptionDetails.text || "Runtime.evaluate failed");
  const value = result.result?.result?.value;
  if (value === undefined) throw new Error("Runtime.evaluate returned undefined");
  return value;
}
async function screenshot(name) { const result = await send("Page.captureScreenshot", { format: "png", fromSurface: true }); await fs.writeFile(`${outputDir}/${name}.png`, Buffer.from(result.result.data, "base64")); }
async function wait(ms) { await new Promise((resolve) => setTimeout(resolve, ms)); }

await send("Runtime.enable");
await send("Page.enable");
await send("Page.bringToFront");
// 261225：CDP 目标先于 React ready 出现（x64 CI 慢 boot / Rosetta 实测 16s fallback-timeout）。
// 原来固定 wait(1200) 就点 welcome → 上下文随后重建，pending evaluate 永不 resolve ⇒ Node
// 未决顶层 await 以 exit code 13 退出（v2.1.6/v2.1.7 macOS smoke 就是这样挂的）。
// 等 app shell 真正出现再继续；每步 evaluate 都有 30s 超时，socket 关闭会 reject 所有 pending。
let appReady = false;
let lastReady = null;
const readyDeadline = Date.now() + 60000; // 按**墙钟**限时：evaluate 自身 30s 超时后不能 240 次叠加成小时级。
while (!appReady && Date.now() < readyDeadline) {
  try {
    lastReady = JSON.parse(await evaluate(`JSON.stringify({ state: document.readyState, rail: Boolean(document.querySelector('.activity-rail')), href: location.href })`));
    // 261225：.activity-rail 已渲染就够，不再要求 readyState==='complete'（本地资源可能延迟）。
    // 261227：v2.1.13 的 lastReady={state:"complete",rail:false} 实为选中了 boot splash 页面；
    // 主页面 target 的选择见文件顶部 isAppPage。
    if (lastReady.rail) { appReady = true; break; }
  } catch { /* runtime context may be mid-navigation */ }
  await wait(250);
}
if (!appReady) throw new Error("app shell 未就绪（等待 60s；target=" + page.url + "；lastReady=" + JSON.stringify(lastReady) + "）");
await wait(200);
// 每次从一个普通文本文档开始，避免上一轮 Drawnix smoke 的临时文档
// 留在同一个 renderer 后污染“普通启动不加载 Drawnix JS”的资源断言。
await evaluate(`(()=>{ document.querySelector('[data-tree-node-id="welcome-note"]')?.click(); return true; })()`);
const statusDeadline = Date.now() + 30000;
while (Date.now() < statusDeadline) {
  try {
    if (await evaluate(`!!document.querySelector('.document-statusbar')?.innerText.includes('字数')`)) break;
  } catch { /* mid-navigation */ }
  await wait(100);
}
await wait(200);
await evaluate(`performance.clearResourceTimings(); true`);
const baseline = await evaluate(`JSON.stringify({
  title: document.title,
  theme: document.documentElement.dataset.theme,
  viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
  nodes: document.querySelectorAll('*').length,
  toolbarButtons: document.querySelectorAll('.ne-ui-toolbar button').length,
  drawnixJs: performance.getEntriesByType('resource').map(e => e.name).filter(n => /drawnix|plait/i.test(n) && (n.endsWith('.js') || n.includes('.js?'))),
  status: document.querySelector('.document-statusbar')?.innerText || '',
  activityRail: Boolean(document.querySelector('.activity-rail')),
  railWidth: Math.round(document.querySelector('.activity-rail')?.getBoundingClientRect().width ?? -1),
  railToken: parseInt(getComputedStyle(document.documentElement).getPropertyValue('--activity-rail-width'), 10),
  railButtons: [...document.querySelectorAll('.activity-rail button')].map((b) => b.getAttribute('aria-label')),
  currentSpaceLabel: Boolean(document.querySelector('.toolbar__current-space')),
  tabBarHeight: Math.round(document.querySelector('.tab-bar')?.getBoundingClientRect().height ?? -1),
  topbarToken: parseInt(getComputedStyle(document.documentElement).getPropertyValue('--topbar-height'), 10)
})`);
await screenshot("01-baseline");

await evaluate(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))`);
const searchDeadline = Date.now() + 3000;
while (Date.now() < searchDeadline) {
  if (await evaluate(`document.activeElement?.matches('.search-command-panel input')`)) break;
  await wait(80);
}
const search = await evaluate(`JSON.stringify({ open: Boolean(document.querySelector('.search-command-panel')), focused: document.activeElement?.matches('.search-command-panel input'), dialogLabel: document.querySelector('.search-command-panel')?.getAttribute('aria-label') || '', inputDescription: document.querySelector('.search-command-panel input')?.getAttribute('aria-describedby') || '' })`);
await screenshot("02-search");
await evaluate(`(()=>{document.querySelector('[aria-label="关闭搜索"]')?.click(); return true})()`);
await wait(150);

await evaluate(`(()=>{document.querySelector('.sync-status-button')?.click(); return true})()`);
await wait(200);
const sync = await evaluate(`JSON.stringify({ open: Boolean(document.querySelector('.sync-status-popover')), text: document.querySelector('.sync-status-popover')?.innerText || '' })`);
await screenshot("03-sync-popover");
await evaluate(`(()=>{document.querySelector('.sync-status-button')?.click(); return true})()`);

// 261221：一级空间入口 = 左侧活动轨（仅 5 个空间）；资源 / 回收站 / 设置 移入左上 Lakex 工作区菜单。
await evaluate(`(()=>{document.querySelector('.workspace-menu-trigger')?.click(); return true})()`);
await wait(250);
const workspaceMenu = await evaluate(`JSON.stringify({ open: Boolean(document.querySelector('.workspace-menu')), actions: [...document.querySelectorAll('[data-workspace-menu-action]')].map((x) => x.getAttribute('data-workspace-menu-action')) })`);
await evaluate(`(()=>{document.querySelector('[data-workspace-menu-action="settings"]')?.click(); return true})()`);
await wait(650);
const settingsDeadline = Date.now() + 3000;
while (Date.now() < settingsDeadline) {
  if (await evaluate(`document.activeElement?.matches('.settings-nav-search input')`)) break;
  await wait(80);
}
const settings = await evaluate(`JSON.stringify({ open: Boolean(document.querySelector('.settings-panel')), title: document.querySelector('.settings-header span')?.innerText || '', role: document.querySelector('.settings-panel')?.getAttribute('role') || '', dialogLabel: document.querySelector('.settings-panel')?.getAttribute('aria-label') || '', focused: document.activeElement?.matches('.settings-nav-search input') })`);
const appearance = await evaluate(`(()=>{ const item=[...document.querySelectorAll('.settings-nav-item')].find(x=>x.innerText.trim()==='外观'); item?.click(); return JSON.stringify({customUi:document.body.innerText.includes('自定义 UI'), codeSnippet:document.body.innerText.includes('代码片段'), themeButtons:document.querySelectorAll('.settings-choice').length}); })()`);
await evaluate(`(()=>{document.querySelector('.settings-close, .settings-panel [aria-label="关闭"]')?.click(); return true})()`);

const result = { baseline: JSON.parse(baseline), search: JSON.parse(search), sync: JSON.parse(sync), workspaceMenu: JSON.parse(workspaceMenu), settings: JSON.parse(settings), appearance: JSON.parse(appearance) };
// 261213：活动轨恢复为一级空间入口（261215 起 34px，见 --lake-rail-width）⇒ 恢复「轨存在 + 宽 = 令牌」断言；
// 顶栏不再显示当前空间说明（入口只在活动轨），顶栏实际高度必须等于 --topbar-height 令牌。
if (!result.baseline.activityRail) throw new Error("活动轨未渲染");
if (result.baseline.railWidth !== result.baseline.railToken) throw new Error("活动轨宽与 --activity-rail-width 令牌不一致：" + result.baseline.railWidth + " vs " + result.baseline.railToken);
if (!["知识库", "小记", "标签", "AI 写作", "日记"].every((name) => result.baseline.railButtons.includes(name))) throw new Error("活动轨缺少一级空间入口：" + JSON.stringify(result.baseline.railButtons));
if (result.baseline.railButtons.includes("偏好设置")) throw new Error("设置应已移入工作区菜单，不应留在活动轨：" + JSON.stringify(result.baseline.railButtons));
if (!result.workspaceMenu.open || !["resources", "trash", "settings"].every((a) => result.workspaceMenu.actions.includes(a))) throw new Error("工作区菜单缺少 资源/回收站/设置：" + JSON.stringify(result.workspaceMenu));
if (result.baseline.currentSpaceLabel) throw new Error("顶栏不应再显示当前空间说明（入口只在活动轨）");
if (result.baseline.tabBarHeight !== result.baseline.topbarToken) throw new Error("顶栏高度与 --topbar-height 令牌不一致：" + result.baseline.tabBarHeight + " vs " + result.baseline.topbarToken);
if (result.baseline.drawnixJs.length !== 0) throw new Error("普通文本启动不应加载 Drawnix JS");
if (!result.baseline.status.includes("字数") || !result.baseline.status.includes("图片")) throw new Error("底部文档状态条缺少统计");
if (!result.settings.open || result.settings.title !== "偏好设置") throw new Error("设置面板未能打开");
if (result.search.dialogLabel !== "搜索标题、正文和标签" || !result.search.inputDescription) throw new Error("搜索浮层无完整无障碍标记");
// 设置现已接Overlay：实际名称与首焦点都必须通过，不再保留旧浮层缺口。
if (result.settings.role !== "dialog" || result.settings.dialogLabel !== "偏好设置" || !result.settings.focused) throw new Error("设置面板无完整 dialog 标记");
if (result.appearance.customUi || result.appearance.codeSnippet) throw new Error("外观设置仍暴露自定义 UI 代码片段");
await fs.writeFile(`${outputDir}/result.json`, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
socket.close();
