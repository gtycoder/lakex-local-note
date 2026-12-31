import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 浮动选区工具栏定位护栏（261004）。
 *
 * 最终方案：浮栏宿主挂进编辑区**滚动容器** .ne-editor-wrap（position:relative + overflow:auto），
 * 用**内容坐标**绝对定位 ⇒ 随正文一起滚（合成器同步，实测 selTop-toolbarTop 摆动 0px）+
 * 被滚动容器裁切（滚到顶界以上从固定工具栏下沿滑出）。几何由 selectionToolbarModel.test.ts 覆盖，这里锁接线。
 */
const SRC = readFileSync(new URL("./SelectionToolbar.tsx", import.meta.url), "utf8");
const MODEL = readFileSync(new URL("./selectionToolbarModel.ts", import.meta.url), "utf8");
const HOOK = readFileSync(new URL("./useSelectionToolbar.ts", import.meta.url), "utf8");
const MOUNT = readFileSync(new URL("./mountSelectionToolbar.ts", import.meta.url), "utf8");
const CSS = readFileSync(new URL("./selectionToolbar.css", import.meta.url), "utf8");
const AI_SEL = readFileSync(new URL("./aiModelSelection.ts", import.meta.url), "utf8");
// AI 结果落库的两个操作抽成共用模块（浮栏 + 块句柄菜单同源，261005）
const OPS = readFileSync(new URL("./aiResultOps.ts", import.meta.url), "utf8");

describe("浮动工具栏定位护栏（261004）", () => {
  it("顶界（内核固定工具栏）取**本编辑器自己的**容器，不全局猜可见实例", () => {
    expect(SRC).toContain("chromeToolbarOf(container)");
    expect(SRC).not.toContain("visibleChromeToolbar");
    // 261005：不得用几何（height>0）在全局 .ne-ui-toolbar 里挑「可见的那个」——
    // 隐藏方式一旦换成保留布局就会静默拿错（详见 features/editor/activeEditor.ts）。
    expect(SRC).not.toMatch(/document\.querySelectorAll[^\n]*ne-ui-toolbar/);
  });

  it("宿主要挂在编辑区滚动容器里（随正文滚、被滚出裁切）", () => {
    expect(MOUNT).toContain(".ne-editor-wrap");
    expect(SRC).toContain(".ne-editor-wrap");
  });

  it("用内容坐标定位（scrollTop/scrollLeft）；不再靠 clip-path 或 scroll 重定位", () => {
    expect(SRC).toContain("wrap.scrollTop");
    expect(SRC).toContain("wrap.scrollLeft");
    expect(SRC).not.toContain("clipPath");
    expect(SRC).not.toMatch(/addEventListener\("scroll", placeToolbarNow/);
  });

  it("定位命令式写 style（不经 React state，避免晚一帧）", () => {
    expect(SRC).toContain("placeToolbarNow");
    expect(SRC).not.toContain("setPos(");
    expect(HOOK).toContain("targetRef");
  });

  it("文字浮栏只在上方；媒体卡在正文顶部时贴卡顶显示，不翻到整张卡底部", () => {
    expect(MODEL).toContain("!allowBelow");
    expect(SRC).toContain("const mediaAnchor = t.kind === \"text\" ? rect :");
    expect(SRC).toContain("t.kind !== \"text\",");
    expect(MODEL).toContain("Math.max(topLimit, belowTop)");
  });

  it("图片和视频共用媒体卡命中入口；视频目标只在当前编辑器内生效", () => {
    expect(HOOK).toContain("ne-card[data-card-name='image'], ne-card[data-card-name='video']");
    expect(HOOK).toContain('kind: card.getAttribute("data-card-name") === "video" ? "video" : "image"');
    expect(HOOK).toContain("container.contains(card)");
    expect(SRC).toContain('classList.add("lake-media-selected")');
  });

  it("不做「选区不可见就收起」的显隐切换（避免闪烁）", () => {
    expect(HOOK).not.toContain("editorVisibleBand");
    expect(HOOK).not.toContain("rectInVisibleBand");
  });

  it("AI 原选区高亮：自绘层用内容坐标 + absolute，几何走单一来源 lineBoxRects()", () => {
    expect(CSS).toMatch(/\.selection-toolbar__aisel \{ position: absolute;/);
    expect(SRC).toContain("lineBoxRects(");
    expect(SRC).toContain("sameRects(");
    // 不用 CSS Custom Highlight API：::highlight() 只画字形盒，撑不到行盒高度（用户 261004 实测）
    expect(SRC).not.toContain("setAiHighlight");
    expect(CSS).not.toContain("::highlight(");
    // 内容坐标：随正文滚、不在 scroll 里重算（避免跳动）
    expect(SRC).toContain("wrap.scrollTop");
    expect(SRC).not.toMatch(/addEventListener\("scroll", measure/);
    // 逐文本节点取矩形：块盒（整块满宽）会让列表/标题变成一大条背景
    expect(SRC).toContain("createTreeWalker");
    // 列表标志内核不渲染 ⇒ 排除；行尾补空格宽与内核对齐
    expect(SRC).toContain("ne-oli-i, ne-uli-i, .ne-list-symbol");
    expect(SRC).toContain("spaceWidthOf");
  });
});

describe("AI 回写「插入到选区后」护栏（261005）", () => {
  it("只把 AI 结果用 insertAtPosition 插到选区末块之后，绝不重建原选区", () => {
    // 浮栏只负责把捕获的模型选区交给共用实现（块句柄菜单同源）
    expect(SRC).toContain("applyAiInsertAfter(editor, container, aiModelRangeRef.current, text)");
    expect(OPS).toContain("positionAfterModelRange(");
    expect(OPS).toContain('"insertAtPosition"');
    // 旧实现：原文(纯文本) + AI 整体 insertAtSelection 替换 ⇒ 列表/标题块结构被 markdown 重解析丢失
    expect(SRC).not.toContain('"insertAtSelection", "text/markdown", data');
    expect(SRC).not.toContain("const original = aiSelectionRef.current");
  });

  it("落点按模型父子关系算（内核 DOM「某元素之后」映射少 1，不能用）", () => {
    expect(AI_SEL).toContain("positionAfterModelRange");
    expect(AI_SEL).toContain("_parent");
    expect(AI_SEL).toContain("_children");
  });

  it("applyModelRange 走 kernel.execCommand（editor 层拿模型节点会抛且被静默吞掉）", () => {
    expect(AI_SEL).toMatch(/const target = kernel && typeof kernel\.execCommand === "function" \? kernel : ed/);
  });

  it("插入用「分隔线 + AI 生成提示」标记（不再用引用）；替换原样插入、不加标记", () => {
    expect(OPS).toContain("buildAiInsertMarkdown(text)");
    expect(SRC).not.toContain("toQuoteMarkdown");
    expect(OPS).toContain('"insertAtSelection", "text/markdown", text');
    // 插入后仍自动选中，且跳过前置的「AI 生成」提示段（用户 261005：AI 正文首次插入要保持选中）
    expect(OPS).toContain("selectNewBlocks(container, before, true)");
    // 浮栏的替换也走共用实现（含打开前的 DOM 选区兜底）
    expect(SRC).toContain("applyAiReplace(editor, container, aiModelRangeRef.current, text, aiRangeRef.current)");
  });

  it("多模态：选区含图自动带图；图片浮栏有「AI」入口；面板收到 attachments", () => {
    // 文字 AI 入口：开面板前收集选区里的图片（不用手动附图）
    expect(SRC).toContain("collectSelectionImageRefs(aiRangeRef.current, selectionHtml)");
    expect(SRC).toContain('getSelectionContent", "text/html"');
    // 图片浮栏入口：单张图片作为上下文
    expect(SRC).toContain("openAiForImage");
    expect(SRC).toContain("imageCardAssetRef");
    expect(SRC).toMatch(/tip="AI"[^\n]*openAiForImage/);
    // 面板拿到图片上下文
    expect(SRC).toContain("attachments: aiAttachmentsRef.current");
    // 关面板清上下文（下次顶栏/文字入口不带旧图）
    expect(SRC).toContain("aiAttachmentsRef.current = []");
    // 图片浮栏的 AI 入口放**最后**（与文字浮栏「分隔线 + AI 收尾」一致）：源码顺序上「另存为」在它前面
    expect(SRC.indexOf('tip="另存为"')).toBeLessThan(SRC.indexOf('tip="AI"'));
    // 图片弹层必须在 .ne-card-toolbar **外面**：内核给它设了 transform（实测 offsetParent=ne-card-toolbar），
    // position:fixed 会相对工具栏定位 ⇒ 坐标再加一次偏移（260930「弹窗歪到最左」的根因）。
    const toolbarStart = SRC.indexOf('className="ne-card-toolbar"');
    const firstPopover = SRC.indexOf("selection-toolbar__cardpop");
    expect(toolbarStart).toBeGreaterThanOrEqual(0);
    expect(SRC.slice(toolbarStart, firstPopover)).toContain("</div>");
    // 图片浮栏只留图标（261005）：文字标签与 -has-title 全部退掉，名称靠 hover tip
    for (const label of ["宽高", "描述", "样式", "边距"]) expect(SRC).not.toContain("<span>" + label + "</span>");
    expect(SRC).not.toContain("ne-card-toolbar-dropdown-item-has-title");
    expect(SRC).not.toContain("ne-card-toolbar-select-item-has-title");
    expect(SRC).not.toContain("ne-card-toolbar-item-has-title");
    // 图片选中时 Cmd/Ctrl+X = 剪切：copy 到剪贴板 + **单卡**删除
    // （绝不能用块级删除 —— 会把同一个块里的其它图片/文字一起删掉）
    expect(SRC).toContain("deleteCardNative(cardEl, cardId, editor)");
    // 覆盖所有卡片类型：任意 ne-card 都记「最近点过的卡」，图片 target 优先
    expect(SRC).toContain("el.closest(\"ne-card\")");
    expect(SRC).toContain("activeCardRef.current");
    expect(SRC).toContain('document.execCommand("copy")');
    expect(SRC).not.toMatch(/deleteBlockByRange\s*\(/);   // 注释里可以提到，但不能真的调用
    expect(SRC).not.toContain("topLevelBlockOf");
  });
});

describe("画板内文字选区不弹文档选区浮栏（261223）", () => {
  it("EXCLUDED_SELECTOR 加入 .lakex-drawnix-core（画板 Slate 文字选区 → 文档浮栏不出现）", () => {
    expect(HOOK).toMatch(/EXCLUDED_SELECTOR = [^\n]*\.lakex-drawnix-core/);
  });
});

describe("嵌套嵌入 Lake 的选区不归外层浮栏（261226）", () => {
  it("useSelectionToolbar 的外层容器判定必须放过内层 [data-embedded-lake] 选区/媒体卡", () => {
    expect(HOOK).toContain("isForeignEmbeddedNode(sel.anchorNode, container)");
    expect(HOOK).toContain("isForeignEmbeddedNode(media.cardEl, container)");
    expect(HOOK).toContain("data-embedded-lake");
  });
});

describe("浮栏结构：标题/列表分开 + 列表三合一 + 更多收低频项（261231 用户定稿）", () => {
  it("一级顺序：清除格式 → 正文/标题 → B/I/S/U → 颜色 → 列表▾ → 更多 → AI", () => {
    // 旧的「格式」合并父菜单与其专用常量整条退场（不再把标题和列表混在一起）。
    expect(SRC).not.toContain("blockformat");
    expect(SRC).not.toContain("TOOLBAR_BLOCK_TYPE_ITEMS");
    expect(SRC).toContain("PARAGRAPH_STYLES.map");
    expect(SRC).toContain("TOOLBAR_LIST_ITEMS.map");
    expect(SRC).not.toContain('name="fontsize"');
    expect(SRC).toContain('name="more"');
    expect(SRC).toContain('icon="more-horizontal"');
    expect(SRC).toContain('toggleMenu("style", e.currentTarget)');
    expect(SRC).toContain('toggleMenu("list", e.currentTarget)');
    expect(SRC).toContain('toggleMenu("more", e.currentTarget)');
    // 源码顺序：正文/标题 → 列表▾ → 更多 → AI（AI 仍收尾）。
    expect(SRC.indexOf('name="list"')).toBeGreaterThan(SRC.indexOf('name="format"'));
    expect(SRC.indexOf('name="more"')).toBeGreaterThan(SRC.indexOf('name="list"'));
    expect(SRC.indexOf('name="ai"')).toBeGreaterThan(SRC.indexOf('name="more"'));
  });

  it("正文/标题触发图标只跟段落样式走（列表有自己的下拉，不再污染入口图标）", () => {
    expect(SRC).toContain('const styleIcon = styleActive && activeStyle ? "editor-" + activeStyle.value : "editor-paragraph";');
    expect(SRC).not.toContain("activeBlockTypeItem");
    expect(SRC).toContain('checked={menu === "style" || styleActive}');
  });

  it("列表三合一：无序/有序/待办共用一个「列表▾」入口（无序第一位），菜单切换 + 图标跟当前列表类型", () => {
    expect(SRC).toContain('if (menu === "list")');
    expect(SRC).toContain('TOOLBAR_LIST_ITEMS.map((item) => (');
    expect(SRC).toContain('const activeListItem = TOOLBAR_LIST_ITEMS.find((item) => state.blocks[item.name]);');
    expect(SRC).toContain('const listIcon = activeListItem?.icon ?? "editor-unorderedList";');
    expect(SRC).toContain('checked={menu === "list" || listActive}');
    expect(SRC).toContain('selection-toolbar__menubtn');
    // 三项的 active / disabled 仍走内核固定栏同判据；点选后执行命令并收起菜单。
    expect(SRC).toContain('selected={Boolean(state.blocks[item.name])}');
    expect(SRC).toContain('disabled={Boolean(state.itemDisabled[item.name])}');
    expect(SRC).toContain('onClick={() => { run(item.name); setMenu(null); }}');
  });

  it("颜色按钮只在弹层打开时垫浅底：queryCommandValue('color') 的默认色不能当 active", () => {
    expect(SRC).toContain('label="文字颜色" variant="text" color={currentColor(editor, "text")} active={menu === "color"}');
    expect(SRC).toContain('label="背景色" variant="bg" color={currentColor(editor, "bg")} active={menu === "bgcolor"}');
    expect(SRC).not.toContain('active={menu === "color" || Boolean(state.color)}');
    expect(SRC).not.toContain('active={menu === "bgcolor" || Boolean(state.bgColor)}');
  });

  it("更多菜单：字号二级（显示当前值）+ 上标/下标/行内代码 + 引用/链接；入口 active 覆盖其中生效项", () => {
    expect(SRC).toContain('const fontOpen = subMenu === "fontsize"');
    expect(SRC).toContain('<KMenu menu="fontsize" sub');
    expect(SRC).toContain('FONT_SIZE_OPTIONS.map');
    expect(SRC).toContain('TOOLBAR_MORE_ITEMS.filter((item) => item.kind === "mark")');
    expect(SRC).toContain('TOOLBAR_MORE_ITEMS.filter((item) => item.kind !== "mark")');
    expect(SRC).toContain('const moreActive = Boolean(menu === "more" || state.blocks.quote || state.marks.code || state.marks.sup || state.marks.sub || state.linkActive);');
    expect(SRC).toContain('if (item.kind === "link") { openLinkEditor(menuTriggerRef.current); return; }');
    // 字号行当前值（菜单里仍可见，不因收起而丢反馈）。
    expect(SRC).toContain('<span className="selection-toolbar__mi-value">{sizeLabel}px</span>');
  });

  it("状态读取：上下标/行内代码走 queryCommandState（与内核 mixedTextStyle 同源），链接 active 接 link state", () => {
    expect(HOOK).toContain('for (const name of ["sup", "sub"] as const)');
    expect(HOOK).toContain('marks[name] = isCommandExecuted(v)');
    expect(HOOK).toContain('itemDisabled[name] = isCommandUnavailable(v)');
    expect(HOOK).toContain('linkActive: isCommandExecuted(st("link"))');
    expect(HOOK).not.toMatch(/sup[^\n]*isMarkActive|sub[^\n]*isMarkActive/);
  });
});
