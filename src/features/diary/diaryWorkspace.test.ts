import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 日记空间（桌面片B）的**接线护栏**：数据/判据在 core+主进程（其他片），这里钉渲染层六件事：
 * ① 空间注册：DesktopWorkspace 联合类型 + 活动轨导航（日记 ⌘5）；
 * ② App：lazy 挂载 DiaryWorkspace、keep-alive 分区、shell class；
 * ③ 文档空间目录树过滤：Sidebar 收到的是 `documentTreeWithoutDiary(treeNodes)`，不是原始树；
 * ④ 左栏分组**只来自 core**：组件调 `groupDiaryEntries`，不得自己算年/月；
 * ⑤ 主区复用现有 EditorTab（且只能 lazy 进来，不破 P12 内核边界）；
 * ⑥ 打开某天只经 IPC 端口 `diary_open_date`（渲染层不自己建文档）。
 */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const APP = read("../../App.tsx");
// 261227：日记标签条从 App 抽到 desktop/DesktopDiaryTabStrip（纯搬家）⇒ 源码断言按两处聚合。
const DIARY_TABS = read("../../desktop/DesktopDiaryTabStrip.tsx");
const APP_AND_DIARY_TABS = APP + "\n" + DIARY_TABS;
// 261125 D-05：8 个 handleDiary* 搬到 hooks/useDiarySpaceHandlers（纯搬家）⇒ 「移动 + 改名」注入面
// 与执行序引用的断言跟着搬到新家（护栏不因搬家变假红）。
const DIARY_HANDLERS = read("../../hooks/useDiarySpaceHandlers.ts");
const TYPES = read("../../desktop/desktopTypes.ts");
const SPACE_NAV = read("../../desktop/spaceNav.ts");
const WORKSPACE = read("./DiaryWorkspace.tsx");
const OPEN = read("./diaryOpen.ts");
const TREE = read("./diaryTree.ts");
const CHROME = read("../../styles/chrome.css");

describe("日记空间接线", () => {
  it("① 空间注册：类型联合 + 活动轨导航（日记 / ⌘5 / NotebookPen）", () => {
    expect(TYPES).toContain('"diary"');
    // 261213：一级空间导航单一来源 = spaceNav（活动轨渲染它；顶栏不再有空间菜单）。
    expect(SPACE_NAV).toContain('{ id: "diary", label: "日记", glyph: "diary", hint: "⌘5" }');
    expect(SPACE_NAV).toContain('glyph: "diary"');
  });

  it("② App：lazy 挂载 + keep-alive 分区 + shell class；⌘1–5 快捷键收敛在 hook 一张表", () => {
    expect(APP).toContain('lazy(() => import("./features/diary/DiaryWorkspace")');
    // 必须是模板插值（少了 `$` 会变成 className 里的字面量文本，类名永远不生效）
    const shellLine = APP.split("\n").find((line) => line.includes('diary-space-active" : ""')) ?? "";
    expect(shellLine).toContain('${desktopWorkspace === "diary" ? "diary-space-active" : ""}');
    expect(APP).toContain('(desktopWorkspace === "diary" ? "" : " workspace-view--hidden")');
    // 261218：云同步移到 trailing 搜索右侧 → 槽位 provider 收进 topBarTrailingFor(workspace)，按空间参数传入。
    expect(APP).toContain('topBarTrailingFor("diary")');
    expect(APP).toContain("<DiaryWorkspace");
    // 快捷键**单一来源** = spaceNav 的 DESKTOP_SPACE_SHORTCUTS（261213 从 lifecycle 提为模块级单源；
    // lifecycle 只 import 它注册 keydown、轨只显示提示；App 里不得再自注册 keydown）。
    const LIFECYCLE = read("../../hooks/useDesktopLifecycle.ts");
    expect(SPACE_NAV).toContain('"5": "diary"');
    expect(SPACE_NAV).toContain('"4": "ai-writing"');
    expect(SPACE_NAV).toContain('"3": "tags"');
    expect(LIFECYCLE).toContain("DESKTOP_SPACE_SHORTCUTS[event.key]");
    expect(APP, "App 不应再自注册 ⌘4/⌘5 监听").not.toMatch(/event\.key !== "[45]"/);
  });

  it("②j tab 空间分流回归护栏：搜索命中日记切空间、空空间清 active、重启回日记空间、旧 tab 补 space", () => {
    // 搜索命中日记文档 ⇒ 切日记空间 + 按 diary space 打开（否则 tab 被分流隐藏、编辑区空白）
    expect(APP).toContain("if (diaryNoteIds.has(id))");
    expect(APP).toContain('switchDesktopWorkspace("diary")');
    expect(APP).toContain('openNote(id, query, false, "diary")');
    // 目标空间没有任何 tab ⇒ active 必须清空（不是留着旧值）
    expect(APP).toContain("setActiveNoteId(next)");
    // 重启后上次活动是日记 tab ⇒ 自动回日记空间
    expect(APP).toContain("initialSpaceRestoredRef");
    // 已存在的 tab 缺 space 时按入参补上（旧会话/从文档空间搜索打开）
    const LIFECYCLE = read("../../hooks/useTabLifecycle.ts");
    expect(LIFECYCLE).toContain("existing.space !== space");
  });
  it("②h 日记标签右键复用 TabContextMenu（钉住/关闭族），钉住项排在最前且不参与批量关闭", () => {
    expect(APP_AND_DIARY_TABS).toContain("TabContextMenu");
    expect(APP_AND_DIARY_TABS).toContain("diaryTabsOrdered");
    expect(DIARY_TABS).toContain("pinnedNoteIds.has(tab.noteId)");
    expect(DIARY_TABS).toContain("onCloseLeft");
    expect(DIARY_TABS).toContain("onCloseRight");
  });

  it("②i 两个空间的分栏最小宽：日记 / AI 写作 都是 200", () => {
    expect(WORKSPACE).toContain("minWidth={200}");
    const AIW = read("../aiWriting/AiWritingWorkspace.tsx");
    expect(AIW).toContain("minWidth={200}");
  });
  it("②e 「今天」必须跨天刷新：今日卡用同一 todayKey 状态 + 定时/回前台同步（debug 版过夜不能拿到昨天）", () => {
    expect(WORKSPACE).toContain("onWriteToday(todayKey)");
    expect(WORKSPACE).toContain("onCreateEntry(todayKey)");
    expect(WORKSPACE).toContain("setInterval(sync, 60_000)");
    expect(WORKSPACE).toContain('window.addEventListener("focus", sync)');
    expect(WORKSPACE).not.toContain("onWriteToday(formatDiaryDateKey())");
    expect(WORKSPACE).not.toContain("onCreateEntry(formatDiaryDateKey())");
  });

  it("②f 日记头按钮顺序：搜索 → 日历 → 日记本设置；写今天/再写一篇由今日卡承载（不再在头部）", () => {
    const head = WORKSPACE.slice(WORKSPACE.indexOf("diary-dir__head"), WORKSPACE.indexOf("diary-today"));
    const order = ["搜索日记", "选择日期", "日记本设置"].map((key) => head.indexOf(key));
    expect(order.every((index) => index >= 0), "三个入口都要在头部").toBe(true);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
    expect(head).not.toContain("新建今天的日记");
    expect(WORKSPACE).toContain('className="diary-today"');
  });

  it("②g 右键菜单项带图标（转文档 / 转小记）", () => {
    expect(WORKSPACE).toContain("<FileText size={15} aria-hidden=\"true\" />");
    expect(WORKSPACE).toContain("<Feather size={15} aria-hidden=\"true\" />");
  });
  it("②d 空间回落的 effect 必须在 `if (!workspace) return` 之前（放到之后 = hooks 顺序变化 ⇒ 白屏）", () => {
    const effectAt = APP.indexOf("空间切换：活动标签必须属于当前空间");
    const earlyReturnAt = APP.indexOf('if (!workspace) return <main className="loading-screen">');
    expect(effectAt).toBeGreaterThan(-1);
    expect(earlyReturnAt).toBeGreaterThan(-1);
    expect(effectAt, "effect 必须在早期 return 之前").toBeLessThan(earlyReturnAt);
  });
  it("②c 独立 tab：日记/文档各看各的（按 OpenTab.space 分流）；日记条目标题不可改名", () => {
    // 分流判据：优先 tab.space；缺字段（加 space 之前打开的老 tab）回落到「当前树里是不是日记条目」。
    expect(APP).toContain("const ownsDiary");
    expect(APP).toContain("diaryNoteIds.has(tab.noteId)");
    expect(APP).toContain("tabInfos.filter((tab) => !ownsDiary(tab))");
    expect(APP).toContain("tabInfos.filter((tab) => ownsDiary(tab))");
    expect(DIARY_TABS).toContain('aria-label="打开的日记"');
    expect(APP).toContain('openNote(noteId, "", false, "diary")');
    const TREE_ACTIONS = read("../../hooks/useTreeActions.ts");
    expect(TREE_ACTIONS).toContain("isDiaryEntryNode");
    expect(TREE_ACTIONS).toContain("日记标题就是日期，不能改");
  });

  it("②b shell：进入日记空间隐藏左侧目录栏与状态栏（与标签/回收站同口径）", () => {
    expect(CHROME).toContain(".app-shell.diary-space-active .sidebar { display: none; }");
    expect(CHROME).toContain(".app-shell.diary-space-active .statusbar { display: none; }");
    expect(CHROME).toMatch(/\.app-shell\.diary-space-active \{[\s\S]{0,180}grid-template-columns: var\(--activity-rail-width\) 0 minmax\(0, 1fr\);/);
  });

  it("③ 文档空间目录树过滤：Sidebar/小记转正选择器收到过滤后的树（不显示日记本）", () => {
    expect(APP).toContain("documentTreeWithoutDiary(treeNodes)");
    expect(APP).toContain("<Sidebar nodes={sidebarTreeNodes}");
    expect(APP).toContain("notebooks={sidebarTreeNodes}");
    // 过滤只在渲染层：组件适配层调 core 的 withoutDiaryNotebook，不碰存储
    expect(TREE).toContain("withoutDiaryNotebook");
    expect(TREE).toContain("diaryEntries");
    expect(TREE).toContain("diaryNotebooks");
  });

  it("③b 搜索收窄判据已备好（纯函数，未来 SearchPanel 接 scope 时直接用）", () => {
    const SEARCH = read("./diarySearch.ts");
    // 目标集合来自 core 的日记条目（文档 id），不在搜索侧另算
    expect(SEARCH).toContain("diaryDocumentIds");
    expect(APP).toContain("diaryEntryIds(treeNodes)");
    // 判据是"拿集合做成员判断"，不是再解析日期/标题
    expect(SEARCH).toContain("diaryDocumentIds.has(hit.id)");
    expect(SEARCH).not.toContain("parseDiaryDateKey");
  });

  it("④ 左栏分组只来自 core：调 groupDiaryEntries，组件里不得重算年/月", () => {
    expect(WORKSPACE).toContain("groupDiaryEntries(entries)");
    expect(WORKSPACE).toContain("diaryEntryViews(treeNodes)");
    // 反例：组件里出现任何日期换算/分桶 ⇒ 分组判据就有第二套来源
    expect(WORKSPACE).not.toContain("getFullYear");
    expect(WORKSPACE).not.toContain("getMonth");
    expect(WORKSPACE).not.toContain("diaryGroupTitles");
    expect(WORKSPACE).not.toContain("MONTH_TITLE_PATTERN");
  });

  it("⑤ 主区复用现有 EditorTab，且只能 lazy 进入（P12 内核边界）", () => {
    expect(WORKSPACE).toContain('lazy(() => import("../editor/EditorTab")');
    expect(WORKSPACE).not.toContain('import { EditorTab } from');
    expect(WORKSPACE).toContain("<EditorTab");
    // 不新写编辑器：组件里没有 contenteditable / createLakeDocument
    expect(WORKSPACE).not.toContain("contentEditable");
    expect(WORKSPACE).not.toContain("createLakeDocument");
  });

  it("⑥ 打开某天只经 `diary_open_date` 端口；渲染层不自己建文档/建笔记本", () => {
    expect(OPEN).toContain("diaryOpenDate");
    expect(OPEN).toContain("diary_open_date");
    expect(OPEN).toContain("parseDiaryDateKey");
    expect(DIARY_HANDLERS).toContain("requestDiaryOpenDate(todayKey)");
    expect(DIARY_HANDLERS).toContain("planDiaryOpen(treeNodes, todayKey)");
    // 渲染层不得直接调建树 IPC 来"顺便"建日记（ensure 在主进程单事务里）
    expect(DIARY_HANDLERS).not.toMatch(/requestDiaryOpenDate[\s\S]{0,200}createNoteIn/);
    expect(WORKSPACE).not.toContain("native.");
  });

  it("样式只用令牌：无颜色/字号字面量、无 !important、无内联 style", () => {
    // 与 scripts/ui-metrics.mjs 同口径：先剥块注释（注释里提到 !important / #hex 不算声明）。
    const css = read("./diary.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/);
    expect(css).not.toMatch(/font-size\s*:\s*[0-9.]+px/);
    expect(css).not.toContain("!important");
    expect(WORKSPACE).not.toContain("style={{");
  });

  it("⑦ 「转为文档」改用 AI 写作同款共享弹窗：不用目录树；候选 = moveTargetCandidates 只留笔记本；侧栏「移动到…」不动", () => {
    expect(WORKSPACE).toContain("PublishDocDialog");
    expect(WORKSPACE).not.toContain("MoveTargetTreeDialog");
    expect(WORKSPACE).not.toContain("diaryConvertTargets");
    // 候选判据来自 core.moveTargetCandidates（261112 §3#25 日记本不作移动目标）+ 只留 notebook
    expect(WORKSPACE).toContain("moveTargetCandidates(treeNodes)");
    expect(WORKSPACE).toContain('nodeType === "notebook"');
    // 共享实现只在 components/app：AI 写作与日记都从那里引，不再各留一份
    expect(WORKSPACE).toContain('from "../../components/app/PublishDocDialog"');
    expect(read("../aiWriting/AiWritingWorkspace.tsx")).toContain('from "../../components/app/PublishDocDialog"');
    // 目录树弹窗仍是侧栏「移动到…」的实现（本次改动不许连带改掉）
    expect(read("../../components/app/Sidebar.tsx")).toContain("MoveTargetTreeDialog");
    // 执行序收口在 features/diary/diaryConvert（先 move 再 rename —— 日记条目不接受改名）
    expect(DIARY_HANDLERS).toContain("convertDiaryEntryToDocument");
    // App 注入的两个动作就是「移动 + 改名」本身（不是再走一遍侧栏的乐观移动/静默失败）
    expect(DIARY_HANDLERS).toContain("await native.moveTreeNode(id, targetId, nextOrder)");
    expect(DIARY_HANDLERS).toContain("await native.renameTreeNode(id, nextTitle)");
    expect(DIARY_HANDLERS).toContain("previousTitle: plan.entry.title");
  });

  it("261221：active 标签悬空（如关闭后选到别空间）用 layout effect 立即回落，不留全隐空白", () => {
    expect(APP).toContain("[desktopWorkspace, activeNoteId, openTabs, diaryNoteIds]");
    expect(APP).toContain('const inSpace = openTabs.filter((tab) => space === "diary" ? isDiaryTab(tab) : !isDiaryTab(tab));');
    expect(APP).toMatch(/useLayoutEffect\(\(\) => \{[\s\S]*?setActiveNoteId\(next\);/);
  });

  it("D1（261231 选 A）：写今天 = open 幂等；新建今天 = 再写一篇 / 0 篇新建（mode:new 独立入口）", () => {
    // 主按钮 = onWriteToday（open），不是 onCreateEntry（new）；次级入口才走 new。
    expect(WORKSPACE).toContain("onWriteToday(todayKey)");
    expect(WORKSPACE).toContain("onCreateEntry(todayKey)");
    expect(WORKSPACE).toContain("继续写今天");
    expect(WORKSPACE).toContain("再写一篇");
    expect(WORKSPACE).toContain('aria-label={todaySummary.wroteToday ? "继续写今天的日记" : "写今天的日记"}');
    expect(WORKSPACE).toContain('aria-label="再写一篇今天的日记"');
    expect(WORKSPACE).not.toContain("diary-new");
    expect(WORKSPACE).not.toContain("新建今天的日记");
    // 渲染层不自己建：open 走 requestDiaryOpenDate（默认 open），new 走 diaryOpenDate(dateKey, "new")
    expect(DIARY_HANDLERS).toContain("planDiaryOpen(treeNodes, todayKey)");
    expect(DIARY_HANDLERS).toContain("requestDiaryOpenDate(todayKey)");
    expect(DIARY_HANDLERS).toContain('native.diaryOpenDate(dateKey, "new")');
    // 两条打开路径都显式按日记空间打开（tab 归日记页签条）
    expect(DIARY_HANDLERS).toContain('await openNote(existingDocumentId, "", false, "diary")');
    expect(DIARY_HANDLERS).toContain('await openNote(outcome.result.noteId, "", false, "diary")');
  });

  it("D2：空态去技术化（不解释存储/标题机制）；写作提示静态离线、不自动进正文、无中点", () => {
    expect(WORKSPACE).toContain("记录今天的一件小事、一个念头，或一句总结。");
    expect(WORKSPACE).toContain("今日一问：");
    expect(WORKSPACE).toContain("diaryPromptForDate(todayKey)");
    expect(WORKSPACE).not.toContain("日记按天一篇，标题就是日期");
    expect(WORKSPACE).not.toContain("与文档同一套存储");
    // 今日卡已承担主 CTA：空态里不再放第二个同义「写今天」按钮（渲染用例另钉）。
    const emptyBlock = WORKSPACE.slice(WORKSPACE.indexOf('className="diary-empty"'), WORKSPACE.indexOf("从日历选一天"));
    expect(emptyBlock).not.toContain("onWriteToday");
    const PROMPTS = read("./diaryPrompts.ts");
    expect(PROMPTS).not.toContain("fetch(");
    expect(PROMPTS).not.toContain("native.");
    expect(PROMPTS).not.toContain("·");
  });

  it("D4/D6：条目行降噪 + 行尾 ⋯ 菜单（复用右键动作）；往年今日只用 core 判据、不读正文", () => {
    expect(WORKSPACE).toContain("diary-entry__more");
    expect(WORKSPACE).toContain("今天再写一篇");
    expect(WORKSPACE).toContain("onContextMenu");
    expect(WORKSPACE).toContain("diaryWeekdayLabel(entry.dateKey)");
    expect(WORKSPACE).toContain("diaryOnThisDay(entries, todayKey)");
    expect(WORKSPACE).toContain("往年今日");
    expect(WORKSPACE).not.toContain("readNote");
    expect(WORKSPACE).not.toContain("getNoteContent");
  });

  it("D5/D9：日历先识别已有条目（复用共享 CalendarPanel hasDot），不造第二套月历", () => {
    expect(WORKSPACE).toContain("hasDot={(dateKey) => entryDateKeys.has(dateKey)}");
    expect(WORKSPACE).toContain("diary-day-panel");
    expect(WORKSPACE).toContain("打开最新一篇");
    expect(WORKSPACE).toContain("setDateStage(entries.some((entry) => entry.dateKey === dateKey) ? \"day\" : \"confirm\")");
    const CALENDAR = read("../../components/ui/CalendarPanel.tsx");
    expect(CALENDAR).toContain("hasDot?: (dateKey: string) => boolean");
    expect(CALENDAR).toContain("ln-calendar__day-dot");
    // 月历原语仍是唯一实现：只加可选 hasDot，不复制一份月历
    expect(WORKSPACE).toContain('<CalendarPanel');
    expect(WORKSPACE).not.toContain("MonthCalendar");
    // 共享原语保持向后兼容：多维表调用不传 hasDot 仍可用
    expect(read("../../styles/kit.css")).toContain(".ln-calendar__day-dot");
  });

  it("D7：搜日记文案纠偏；App 仍按当前空间给搜索默认筛选（diary → 日记）与日记集合", () => {
    expect(WORKSPACE).toContain('aria-label="搜索日记"');
    expect(WORKSPACE).toContain('title="搜索日记"');
    expect(WORKSPACE).not.toContain("全库范围");
    expect(APP).toContain("searchInitialSpace={searchSpaceForWorkspace(desktopWorkspace)}");
    expect(APP).toContain("searchDiaryNoteIds={diaryNoteIds}");
    expect(read("../search/searchSpace.ts")).toContain('case "diary": return "diary";');
    expect(read("./diarySearch.ts")).toContain("diaryDocumentIds.has(hit.id)");
  });

  it("D8：阅读排版只在 .diary-main 作用域（人话日期 + 阅读列宽/行高），EditorTab 仍收 YYYY-MM-DD 只读标题", () => {
    expect(WORKSPACE).toContain("formatDiaryHumanDate(activeTab.title)");
    expect(WORKSPACE).toContain("title={activeTab.title}");
    expect(WORKSPACE).toContain("titleReadOnly");
    expect(WORKSPACE).not.toContain("onRenameTitle");
    const CSS = read("./diary.css");
    expect(CSS).toContain(".diary-readhead");
    expect(CSS).toContain(".diary-main .doc-title-row");
    expect(CSS).toContain(".diary-main .lake-editor-mount .ne-editor-wrap-content");
    expect(CSS).toContain("max-width: 760px");
    expect(CSS).toContain("line-height: var(--lake-line-height-reading)");
    // 不把阅读样式写到文档主区/编辑器共享文件（EditorTab.tsx 不动）。
    const EDITOR_CSS = read("../../styles/app/editor.css");
    expect(EDITOR_CSS).not.toContain(".diary-main");
    expect(EDITOR_CSS).not.toContain("diary-readhead");
  });
});
