#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const dist = path.resolve("dist/assets");
const files = fs.readdirSync(dist);
const pick = (pattern) => {
  const file = files.find((name) => pattern.test(name));
  if (!file) throw new Error(`未找到 bundle: ${pattern}`);
  return file;
};

// 入口 chunk 必须从 dist/index.html 取：assets 里的 `index-*.js` 还有一个 ~11KB 的辅助 chunk，
// 按文件名取第一个会挑错（旧实现即如此，等于在给错的文件设预算、真入口没被守）。
const html = fs.readFileSync(path.resolve("dist/index.html"), "utf8");
const entry = (re, label) => {
  const m = html.match(re);
  if (!m) throw new Error(`dist/index.html 未引用入口 ${label}`);
  return path.basename(m[1]);
};

const budgets = [
  // 261103 P12：桌面内核 lazy 后入口 app-js 从 1.91MB → ~150KB gz ⇒ 预算从 2.9MB 收紧到 300KB。
  { name: "app-js", file: entry(/assets\/(index-[\w.-]+\.js)/, "app-js"), gzip: 300 * 1024 },
  // 260923 起画板不再是手工 "drawnix" chunk（手拆会破坏 @plait vendor 绑定，见 vite.config.ts 注释），
  // 改由 BoardEditor/DrawnixBoardCore 动态 import 懒加载 ⇒ 目标分块名 = DrawnixBoardCore-<hash>.js。
  { name: "drawnix-js", file: pick(/^DrawnixBoardCore-.*\.js$/), gzip: 1_400_000 },
  { name: "app-css", file: entry(/assets\/(index-[\w.-]+\.css)/, "app-css"), gzip: 2_000_000 },
];

let failed = false;
for (const budget of budgets) {
  const bytes = fs.readFileSync(path.join(dist, budget.file));
  const gzip = zlib.gzipSync(bytes, { level: 9 }).length;
  console.log(`${budget.name}: ${budget.file} raw=${bytes.length} gzip=${gzip} budget=${budget.gzip}`);
  if (gzip > budget.gzip) { failed = true; console.error(`Budget exceeded: ${budget.name}`); }
}

// ── 移动端首屏预算（MOB-15）──────────────────────────────────────────────
// 目标值（拆包/减重后应达到）：入口 modulepreload ≤ 12 条、入口 JS gzip ≤ 80KB、入口 CSS gzip ≤ 120KB。
// 当前基线（261028 收盘实测）：23 条 / 69KB / 137KB。为了「现状不回归」先把 preload 与 CSS 预算
// 定在实测值；JS 已在目标值以内，直接用目标值。后续首屏瘦身完成后再把前两项收紧到目标值。
// 21 条那份实测早于后续轮次：reportMobileActionError / nativeErrors / toastBus（动作失败可观测 +
// 首屏 toast/错误文案，均在入口图里）和 core/textStats（bridge 读正文统计）后来进入入口预加载。
// 本批已把 SearchSheet 改按需加载（-1 条 report 依赖链），净额仍到 23 ⇒ 预算随实测更新为 23；
// 这是「把过期护栏对齐现状」，不是放宽目标：目标仍是 ≤12，首屏瘦身时再收紧。
//
// 261103 P9-1：bridge/sync 的 v3 重依赖改按需后，rolldown 把 entry 与懒 chunk **共享**的模块
// （historyRepository 33.3KB gz / s3Store / syncUtils / storeUtils / assetUrl / nativeAssetSync /
// colorPalette / syncDecisions）提升成共享入口 chunk ⇒ preload 条数 20 → 28，但**字节反而降了**
// （首屏 392,977 → 366,792B gz，-26.2KB；真正的字节预算在 check-arch）。故条数预算随实测更新为 30：
// 条数只防「又有一坨静态依赖回到入口」，字节由 check-arch 守；不要因这个数回退 P9-1 的懒加载。
// 只做护栏，不改构建；dist-mobile 不存在（没跑移动构建）时跳过并提示。
// 261107：本批改动前的 HEAD 实测已是 33 条 / 65,460B gz（不是本批引入；历史批次未跑 check:bundle）。
// 先按现状冻结为防回归护栏（目标仍是 ≤12 条），把「移动端入口瘦身」记入 HANDOFF 待办，下一次专门做时收紧。
//
// 261111 移动端首屏瘦身（专项，已完成）：入口静态图砍掉非首屏必需项（便携包编排 / Markdown 与 PDF 分享
// 导入 / 更新中心自动检查 / 粘贴拦截器 / 图标选择器表情数据表 / 原生调试契约），再用 vite.mobile.config.ts
// 的 codeSplitting groups 把「entry 与懒 chunk 共享」的碎片块收敛成 3 个域块（bridge-data / 图标 / 轻量 UI）。
// 实测：**preload 47 → 6 条**、**入口 JS 61,148 → 59,638B gz**、首屏 393,720 → 347,809B gz。
// ⇒ 三条预算按目标值收口（preload 目标 ≤12、入口 JS 目标 ≤60KB），并留出实测余量：
//    preload 6（预算 12，+6 条余量）/ JS 59,638B（预算 61,440B，+1,802B 余量）。
// 真入口字节的第一道护栏仍是 check-arch 首屏资源图（347,809 / 360,000B）。
// 261209：内联数据表卡进 lakeRuntime 后新增 1 条图标/共享 chunk 的 modulepreload（实测 13）。
// 显式承认到 13，并登记待办：卡 UI 改为按需加载（lazy）后收回 12（见 HANDOFF 261209 待办）。
// 261215 B5：普通文档与卡 UI 分离，首屏预加载实测 11 条，恢复 12 条上限。
const MOBILE_ENTRY_PRELOAD_BUDGET = 12;
// 261103 P10：设置抽屉改按需后入口 79,032 → 53,496B gz ⇒ 预算从 80KB 收紧到 60KB。
// 261111：达标后维持 60KB 目标值（实测 59,638B）。
// 261114（入口瘦身第二批）：把「点击才出现」的四个浮层（ImageLightbox / AttachmentPreview /
// CreateNotebookSheet / DefaultNotebookPickerSheet）+ 非首 tab 的标签页与知识库网格（TagsHomeTab /
// NotebookGrid）改成 lazy；实测入口 61,006 → **48,759B gz**（首屏 353,397 → 341,652）⇒ 按目标收口到
// 50KB，留 2,441B 余量（preload 10 / 预算 12；入口 CSS 139,210 / 138KB 上限不变）。
// 261119（用户批准登记上调）：50KB → 51,440B。本批用户点单功能的真实入口增量：QuickNotePreview 恒定槽位
// （F-B/C/H 防跳变，占位与富预览同槽）+ capture 返回判据（softKeyboardVisible 双通道）+ 首屏预热接线；
// 同批已做瘦身：拍照 takeCameraPhoto 改动态 import（-255B，HomePage/MobileAiPage 两处）。
// 实测 51,359B ⇒ 预算留 81B 余量。**再涨必须重新论证**，不得回退到「冻结现状值」口径。
// 261120 移动端入口瘦身（用户点单「先尝试推进瘦身」）：小记时间线的虚拟行窗口拆成懒组件
// （QuickNotesVirtualList，@tanstack/virtual-core+react-virtual 不再进入口）+ 启动期后台维护与崩溃诊断
// 改用时动态 import ⇒ **实测 42,603B（−8,727B）** ⇒ 预算按「实测 + ≈3.4KB」收紧 51,440 → 46,000B。
// 261227 v2.1.13：小记行内日期/表情/状态标签卡与渐变文字、页签卡富文本等进入入口共享代码；
// 实测 mobile-entry-js 46,836B（原预算 46,000，+836B）、mobile-entry-css 141,680B（原预算 141,312，+368B）。
// 首屏资源图实测 344,070B，仍低于 check-arch 的 345,000B 总预算（余 930B）；入口 JS 仍低于 50KB 目标。
// 按「实测 + 小余量」登记上调：JS 46,000 → 48,000、CSS 138KiB → 144,000；不动 check-arch 的首屏总预算。
// 261227 移动端入口瘦身：首页 4 个点开才出现的浮层（NameSheet / CreateSheet / BatchTagPickerSheet /
// MobileQuickNoteTagSheet）改 lazy 分包；实测入口 JS 45,839B、首屏 342,956B（preload 10 → 8 条）。
// 后续焦点圈闭接入共用 hook 后实测入口 JS 45,881B、首屏 343,609B ⇒ 预算随实测收紧 48,000 → 47,000，
// 留 1,119B 余量（check-arch 同步收紧到 345,000 目标值）。
// 261227 移动首屏继续结构性瘦身（只移动懒加载边界，不改功能）：ai/diary 外观随各自懒页；图片/附件预览外观与
// 编辑器 dock 外观随懒 chunk；编辑面内核几何收口随 DocumentEditor/QuickNoteComposer；崩溃记录改为出错时动态
// import，图片预览「保存到手机」动作随 Lightbox 懒 chunk 注册。实测入口 JS 44,907B（原 45,910）、入口 CSS
// 136,965B（原 141,510）、preload 仍 8 条；首屏资源图同步降到 339,070B（收紧见 check-arch）。
// 预算按实测 + 小余量向下收紧：JS 47,000 → 45,000（对齐 ≤45,000 目标，余 93B）、CSS 144,000 → 138,000（余 1,035B）。
const MOBILE_ENTRY_JS_GZIP_BUDGET = 45_000;
// 入口 CSS 原为 138KiB 冻结值（261103）；261227 因真实增量按「实测 + 2,320B 余量」登记为 144,000B，
// 首屏总预算仍由 check-arch 守（不随本项放宽）。
const MOBILE_ENTRY_CSS_GZIP_BUDGET = 138_000;

const mobileHtml = path.resolve("dist-mobile/index.html");
if (!fs.existsSync(mobileHtml)) {
  console.log("dist-mobile 不存在，跳过移动端首屏预算检查（先跑 npx vite build -c vite.mobile.config.ts）");
} else {
  const mobileDist = path.resolve("dist-mobile/assets");
  const html = fs.readFileSync(mobileHtml, "utf8");
  // 必须从 <script src> / <link rel=stylesheet href> 取真入口：assets 里还存在按模块名命名的
  // index-*.js 懒 chunk（261028 实测），按文件名猜会挑错文件、等于在给错的文件设预算。
  const mobileEntry = (re, label) => {
    const m = html.match(re);
    if (!m) throw new Error(`dist-mobile/index.html 未引用入口 ${label}`);
    return path.basename(m[1]);
  };
  const preloadCount = (html.match(/<link[^>]+rel="modulepreload"/g) ?? []).length;
  const mobileBudgets = [
    { name: "mobile-entry-js", file: mobileEntry(/<script\b[^>]*\bsrc="([^"]+\.js)"/, "mobile-entry-js"), gzip: MOBILE_ENTRY_JS_GZIP_BUDGET },
    { name: "mobile-entry-css", file: mobileEntry(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]+\.css)"/, "mobile-entry-css"), gzip: MOBILE_ENTRY_CSS_GZIP_BUDGET },
  ];
  console.log(`mobile-entry-preload: ${preloadCount} links budget=${MOBILE_ENTRY_PRELOAD_BUDGET}`);
  if (preloadCount > MOBILE_ENTRY_PRELOAD_BUDGET) {
    failed = true;
    console.error("Budget exceeded: mobile-entry-preload");
  }
  for (const budget of mobileBudgets) {
    const bytes = fs.readFileSync(path.join(mobileDist, budget.file));
    const gzip = zlib.gzipSync(bytes, { level: 9 }).length;
    console.log(`${budget.name}: ${budget.file} raw=${bytes.length} gzip=${gzip} budget=${budget.gzip}`);
    if (gzip > budget.gzip) { failed = true; console.error(`Budget exceeded: ${budget.name}`); }
  }
}

if (failed) process.exitCode = 1;
