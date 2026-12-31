/**
 * 本地 Markdown 块编辑句柄（261229）：替换 Crepe 默认的双按钮 Vue 句柄。
 *
 * 交互借鉴 quiet-md（点击句柄开菜单、转化为网格、在下方添加、空行 +、删除后光标落点）
 * 与 Lakex 宿主 BlockHoverHandle（左侧拖柄、点击/右键开菜单、可点击和拖拽）；
 * 拖拽仍由 Milkdown 的 BlockProvider / plugin-block 完成，不重写拖放。
 *
 * 结构：ProseMirror view 建一个绝对定位的句柄（拖点 / 空行 +），点击后挂 React 菜单
 * （Overlay kind=menu + usePopoverPosition）；菜单动作走 blockHandleOps 的单事务实现。
 */
import { useEffect, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import type { Ctx } from "@milkdown/kit/ctx";
import { BlockProvider, block as blockPlugin, blockConfig, type ActiveNode, type FilterNodes } from "@milkdown/kit/plugin/block";
import type { ResolvedPos, Node as ProseNode } from "@milkdown/kit/prose/model";
import { NodeSelection, TextSelection, type PluginView } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { Overlay } from "../../components/ui/Overlay";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { CALLOUT_TYPES } from "./calloutBlock";
import { LakexIcon } from "./LakexIcon";
import { INSERT_GROUPS, QUICK_INSERT_ITEMS } from "./insertMenuData";
import {
  BLOCK_TURN_ITEMS,
  blockStillAt,
  blockTurnTargetOf,
  blockTurnTargets,
  deleteBlock,
  duplicateBlock,
  fillEmptyBlockByKey,
  insertMenuKeyBelow,
  isEmptyParagraph,
  turnBlockTo,
  type BlockTurnTarget,
} from "./blockHandleOps";
import { ensureLocalMdLakexIconSprite, LOCAL_MD_LAKEX_ICON_META, type LocalMdLakexIconKey } from "./lakexToolbarIcons";
import type { LocalMdImageInsertTarget } from "./localImageInsert";

/** 261231 第四轮：块菜单「图片」优先弹系统文件选择器直选；未提供时保留旧空图片块占位。 */
export interface LocalMdBlockHandleOptions {
  readonly pickImages?: (target: LocalMdImageInsertTarget) => void;
}

/* -------------------------------------------------------------------------- */
/* 菜单                                                                       */
/* -------------------------------------------------------------------------- */

export type BlockMenuCloseReason = "action" | "dismiss";

export interface LocalMarkdownBlockMenuProps {
  ctx: Ctx;
  blockPos: number;
  blockNode: ProseNode;
  anchor: HTMLElement | null;
  /** block = 非空块操作菜单；insert = 空行「+」直接打开插入面板。 */
  initialView: "block" | "insert";
  /** 261231 第四轮：图片直选（空块 + 替换 / 「在下方添加」插到后面）。 */
  onPickImages?: (target: LocalMdImageInsertTarget) => void;
  ignoreOutside?: (target: Node) => boolean;
  onClose: (reason: BlockMenuCloseReason) => void;
}

type BlockMenuView = "root" | "insert" | "callout";

const BLOCK_INSERT_QUICK = QUICK_INSERT_ITEMS.filter((item) => item.key !== "link" && item.key !== "inlineCode");

export function LocalMarkdownBlockMenu({
  ctx,
  blockPos,
  blockNode,
  anchor,
  initialView,
  onPickImages,
  ignoreOutside,
  onClose,
}: LocalMarkdownBlockMenuProps) {
  const [view, setView] = useState<BlockMenuView>(initialView === "insert" ? "insert" : "root");
  const contentRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const { surfaceRef, style } = usePopoverPosition({ open: true, anchor, align: "start", gap: 6 });
  const insertTarget = initialView === "insert" ? "replace" : "below";
  const turnTargets = blockTurnTargets(blockNode);
  const activeTurn = blockTurnTargetOf(blockNode);
  const turnTargetSet = new Set<BlockTurnTarget>(turnTargets);

  useEffect(() => { ensureLocalMdLakexIconSprite(); }, []);

  // 打开/切换视图后把焦点放到首个菜单项，Overlay 的菜单方向键才生效；延后两帧避开句柄 mouseup 的 view.focus()。
  useEffect(() => {
    const focusFirst = () => {
      const root = contentRef.current;
      if (!root) return;
      const first = root.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])');
      (first ?? root).focus({ preventScroll: true });
    };
    if (typeof window.requestAnimationFrame !== "function") { focusFirst(); return; }
    const first = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(focusFirst);
    });
    return () => window.cancelAnimationFrame(first);
  }, [view]);

  // 滚动/缩放会移动锚点：关闭菜单，避免浮层留在旧位置。菜单内部滚动（高亮块类型）不关闭。
  useEffect(() => {
    const dismiss = (event: Event) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".mdstudio-block-menu")) return;
      onCloseRef.current("dismiss");
    };
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, []);

  const dismiss = () => onClose("dismiss");

  const runTurn = (target: BlockTurnTarget) => {
    const ok = turnBlockTo(ctx, blockPos, blockNode, target);
    onClose(ok ? "action" : "dismiss");
  };
  const runDuplicate = () => {
    const ok = duplicateBlock(ctx, blockPos, blockNode);
    onClose(ok ? "action" : "dismiss");
  };
  const runDelete = () => {
    const ok = deleteBlock(ctx, blockPos, blockNode);
    onClose(ok ? "action" : "dismiss");
  };
  const runInsert = (key: string, calloutType?: string) => {
    if (key === "image" && onPickImages) {
      // 图片直接弹系统选择器（不再先插空图片占位）；取消/失败不改文档。
      onPickImages({ mode: insertTarget === "replace" ? "replace" : "below", pos: blockPos });
      onClose("action");
      return;
    }
    const ok = insertTarget === "replace"
      ? fillEmptyBlockByKey(ctx, blockPos, blockNode, key, calloutType)
      : insertMenuKeyBelow(ctx, blockPos, blockNode, key, calloutType);
    onClose(ok ? "action" : "dismiss");
  };

  const label = view === "insert" ? "插入块" : view === "callout" ? "选择高亮块类型" : "块操作";

  return (
    <Overlay
      open
      kind="menu"
      onDismiss={dismiss}
      label={label}
      surfaceRef={surfaceRef}
      style={style ?? undefined}
      surfaceClassName={"mdstudio-toolbar-popover lakex-default-theme mdstudio-block-menu" + (view === "insert" || view === "callout" ? " mdstudio-block-menu--insert" : "")}
      ignoreOutside={ignoreOutside}
    >
      <div ref={contentRef} className="mdstudio-block-menu__inner" tabIndex={-1}>
        {view === "root" ? (
          <>
            {turnTargets.length > 0 ? (
              <div className="mdstudio-block-menu__section" role="group" aria-label="转换为">
                <div className="mdstudio-block-menu__heading">转换为</div>
                <div className="mdstudio-block-turn">
                  {BLOCK_TURN_ITEMS.filter((item) => turnTargetSet.has(item.key)).map((item) => {
                    const selected = activeTurn === item.key;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        aria-label={item.label}
                        title={item.label}
                        className={"mdstudio-block-turn__btn" + (selected ? " is-active" : "")}
                        onClick={() => runTurn(item.key)}
                      >
                        <LakexIcon icon={item.icon} />
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}
            <div className="mdstudio-block-menu__rows" role="group" aria-label="块操作">
              <button type="button" role="menuitem" className="mdstudio-toolbar-menu__item mdstudio-block-menu__row" onClick={() => setView("insert")}>
                <span className="mdstudio-toolbar-menu__icon"><LakexIcon icon="add" /></span>
                <span className="mdstudio-toolbar-menu__label">在下方添加</span>
                <span className="mdstudio-block-menu__arrow" aria-hidden="true"><LakexIcon icon="arrow-right" /></span>
              </button>
              <button type="button" role="menuitem" className="mdstudio-toolbar-menu__item mdstudio-block-menu__row" onClick={runDuplicate}>
                <span className="mdstudio-toolbar-menu__icon"><LakexIcon icon="action-copy" /></span>
                <span className="mdstudio-toolbar-menu__label">创建副本</span>
              </button>
              <button type="button" role="menuitem" className="mdstudio-toolbar-menu__item mdstudio-block-menu__row mdstudio-block-menu__row--danger" onClick={runDelete}>
                <span className="mdstudio-toolbar-menu__icon"><LakexIcon icon="action-delete" /></span>
                <span className="mdstudio-toolbar-menu__label">删除</span>
              </button>
            </div>
          </>
        ) : null}

        {view === "insert" ? (
          <>
            {initialView === "block" ? (
              <button type="button" className="mdstudio-insert-back" onClick={() => setView("root")}>← 在下方添加</button>
            ) : (
              <div className="mdstudio-block-menu__heading">插入块</div>
            )}
            <div className="mdstudio-block-insert-quick" role="group" aria-label="基础块">
              {BLOCK_INSERT_QUICK.map((item) => (
                <button key={item.key} type="button" className="mdstudio-insert-quick__btn" title={item.label} aria-label={item.label} onClick={() => runInsert(item.key)}>
                  <LakexIcon icon={item.icon} />
                </button>
              ))}
            </div>
            {INSERT_GROUPS.map((group) => (
              <div key={group.title} className="mdstudio-insert-group">
                <div className="ne-ui-card-menu-group-title">{group.title}</div>
                <div className="mdstudio-insert-grid">
                  {group.items.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className="mdstudio-insert-item"
                      title={item.label}
                      aria-label={item.label}
                      onClick={() => { if (item.callout) setView("callout"); else runInsert(item.key); }}
                    >
                      <span className="mdstudio-insert-item__icon"><LakexIcon icon={item.icon} /></span>
                      <span className="mdstudio-insert-item__label">{item.label}</span>
                      {item.callout ? <span className="mdstudio-insert-item__arrow" aria-hidden="true">›</span> : null}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </>
        ) : null}

        {view === "callout" ? (
          <>
            <button type="button" className="mdstudio-insert-back" onClick={() => setView("insert")}>← 高亮块</button>
            {CALLOUT_TYPES.map((type) => (
              <button key={type.id} type="button" role="menuitem" className="mdstudio-insert-row" onClick={() => runInsert("callout", type.id)}>
                <span>{type.label}</span>
              </button>
            ))}
          </>
        ) : null}
      </div>
    </Overlay>
  );
}

/* -------------------------------------------------------------------------- */
/* ProseMirror 句柄                                                            */
/* -------------------------------------------------------------------------- */

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

function createLakexIconElement(icon: LocalMdLakexIconKey): HTMLDivElement {
  const meta = LOCAL_MD_LAKEX_ICON_META[icon];
  const host = document.createElement("div");
  host.className = "ne-icon ne-icon-kitchen ne-icon-" + icon;
  host.dataset.name = meta.dataName;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", "ne-icon-symbol");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG_NS, "use");
  use.setAttribute("href", "#md-" + meta.symbol);
  use.setAttributeNS(XLINK_NS, "xlink:href", "#md-" + meta.symbol);
  svg.appendChild(use);
  host.appendChild(svg);
  return host;
}

/** 句柄只挂顶层块（嵌套内容随容器移动）；frontmatter / 行内公式不出句柄。 */
export const localMdBlockFilterNodes: FilterNodes = (pos: ResolvedPos, node: ProseNode) => {
  if (node.type.name === "frontmatter" || node.type.name === "math_inline") return false;
  return pos.parent.type.name === "doc";
};

function firstLineAnchorRect(el: HTMLElement): Omit<DOMRect, "toJSON"> {
  const rect = el.getBoundingClientRect();
  let top = rect.top;
  let height = rect.height;
  try {
    const style = window.getComputedStyle(el);
    const lineHeight = Number.parseFloat(style.lineHeight);
    const paddingTop = Number.parseFloat(style.paddingTop) || 0;
    const paddingBottom = Number.parseFloat(style.paddingBottom) || 0;
    if (Number.isFinite(lineHeight) && lineHeight > 0) {
      top = rect.top + paddingTop;
      height = Math.max(1, Math.min(rect.height - paddingTop - paddingBottom, lineHeight));
    }
  } catch { /* jsdom/隐藏元素：退回整块矩形 */ }
  return {
    x: rect.x, y: top, width: rect.width, height,
    top, left: rect.left, right: rect.right, bottom: top + height,
  };
}

function createHandleButton(content: HTMLDivElement): HTMLDivElement {
  const button = document.createElement("div");
  button.className = "mdstudio-block-handle__btn";
  button.setAttribute("role", "button");
  button.setAttribute("tabindex", "0");
  button.setAttribute("aria-haspopup", "menu");
  button.setAttribute("aria-expanded", "false");
  button.setAttribute("aria-label", "块操作");
  content.appendChild(button);
  return button;
}

class LocalBlockHandleView implements PluginView {
  readonly #ctx: Ctx;
  readonly #options: LocalMdBlockHandleOptions;
  readonly #view: EditorView;
  readonly #content: HTMLDivElement;
  readonly #button: HTMLDivElement;
  readonly #provider: BlockProvider;
  #active: ActiveNode | null = null;
  #menuHost: HTMLDivElement | null = null;
  #menuRoot: Root | null = null;
  #menuBlock: { pos: number; node: ProseNode } | null = null;
  #destroyed = false;
  #initTimer: number | null = null;
  #initAttempts = 0;

  constructor(ctx: Ctx, view: EditorView, options: LocalMdBlockHandleOptions = {}) {
    this.#ctx = ctx;
    this.#options = options;
    this.#view = view;
    ensureLocalMdLakexIconSprite();
    const content = document.createElement("div");
    content.className = "mdstudio-block-handle";
    content.dataset.testid = "md-block-handle";
    content.dataset.show = "false";
    this.#content = content;
    this.#button = createHandleButton(content);
    this.#button.addEventListener("click", this.#onClick);
    this.#button.addEventListener("contextmenu", this.#onContextMenu);
    this.#button.addEventListener("keydown", this.#onKeyDown);
    this.#renderButton(null);
    this.#provider = new BlockProvider({
      ctx,
      content,
      getOffset: () => 10,
      getPlacement: () => "left",
      getPosition: ({ active }) => firstLineAnchorRect(active.el),
    });
    const show = this.#provider.show;
    this.#provider.show = (active) => {
      this.#active = active;
      this.#renderButton(active);
      show(active);
    };
    this.update();
    // BlockProvider 只在 update 后的 rAF 里尝试挂载一次，失败（插件尚未就绪）会被它内部吞掉且不再重试；
    // 这里在元素真正挂进 `.milkdown` 之前补几次重试，避免刷新后偶发没有句柄。
    this.#scheduleInitRetry();
  }

  #scheduleInitRetry() {
    if (this.#destroyed || this.#content.isConnected || this.#initAttempts >= 20) return;
    this.#initTimer = window.setTimeout(() => {
      this.#initTimer = null;
      if (this.#destroyed || this.#content.isConnected) return;
      this.#provider.update();
      this.#initAttempts += 1;
      this.#scheduleInitRetry();
    }, 80);
  }

  #renderButton(active: ActiveNode | null) {
    const empty = active ? isEmptyParagraph(active.node) : false;
    const icon: LocalMdLakexIconKey = empty ? "add" : "drag";
    this.#button.replaceChildren(createLakexIconElement(icon));
    this.#button.dataset.variant = empty ? "add" : "drag";
    this.#button.setAttribute("aria-label", empty ? "插入块" : "块操作");
    this.#button.setAttribute("title", empty ? "点击插入块" : "点击打开块菜单，拖动调整顺序");
  }

  #onClick = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (this.#menuRoot) { this.#closeMenu("dismiss"); return; }
    this.#openMenu();
  };

  #onContextMenu = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (this.#menuRoot) { this.#closeMenu("dismiss"); return; }
    this.#openMenu();
  };

  #onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    if (this.#menuRoot) { this.#closeMenu("dismiss"); return; }
    this.#openMenu();
  };

  #openMenu() {
    if (this.#destroyed) return;
    const active = this.#active;
    if (!active) return;
    const { state } = this.#view;
    const pos = active.$pos.pos;
    if (!blockStillAt(state.doc, pos, active.node)) return;
    // 句柄按下时 plugin-block 已设 NodeSelection；键盘/右键路径这里补一次，让整块高亮并作为菜单目标。
    const current = state.selection;
    if (!(current instanceof NodeSelection) || current.from !== pos) {
      try {
        this.#view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, pos)));
      } catch { /* 非可选块（理论上顶层块都可选）：继续用位置快照打开菜单 */ }
    }
    const blockNode = state.doc.nodeAt(pos) ?? active.node;
    const initialView = isEmptyParagraph(blockNode) ? "insert" : "block";
    const host = document.createElement("div");
    host.className = "mdstudio-block-menu-host";
    document.body.appendChild(host);
    const root = createRoot(host);
    this.#menuHost = host;
    this.#menuRoot = root;
    this.#menuBlock = { pos, node: blockNode };
    this.#button.setAttribute("aria-expanded", "true");
    this.#content.classList.add("is-menu-open");
    root.render(
      <LocalMarkdownBlockMenu
        ctx={this.#ctx}
        blockPos={pos}
        blockNode={blockNode}
        anchor={this.#button}
        initialView={initialView}
        onPickImages={this.#options.pickImages}
        ignoreOutside={(target) => this.#content.contains(target)}
        onClose={this.#closeMenu}
      />,
    );
  }

  #closeMenu = (reason: BlockMenuCloseReason) => {
    const root = this.#menuRoot;
    if (!root) return;
    const host = this.#menuHost;
    const block = this.#menuBlock;
    this.#menuRoot = null;
    this.#menuHost = null;
    this.#menuBlock = null;
    this.#button.setAttribute("aria-expanded", "false");
    this.#content.classList.remove("is-menu-open");
    const activeEl = document.activeElement;
    const focusWasInMenu = activeEl instanceof Element && Boolean(activeEl.closest(".mdstudio-block-menu")) || activeEl === document.body;
    root.unmount();
    host?.remove();
    if (this.#destroyed) return;
    if (reason === "dismiss" && block) {
      const { state } = this.#view;
      const selection = state.selection;
      if (selection instanceof NodeSelection && selection.from === block.pos) {
        const end = Math.min(block.pos + block.node.nodeSize - 1, state.doc.content.size);
        this.#view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(end), -1)));
      }
    }
    if (reason === "action" || focusWasInMenu) {
      try { this.#view.focus(); } catch { /* 编辑器已销毁 */ }
    }
  };

  update = () => {
    this.#provider.update();
    if (!this.#content.isConnected) this.#scheduleInitRetry();
  };

  destroy = () => {
    this.#destroyed = true;
    if (this.#initTimer !== null) { window.clearTimeout(this.#initTimer); this.#initTimer = null; }
    const root = this.#menuRoot;
    const host = this.#menuHost;
    this.#menuRoot = null;
    this.#menuHost = null;
    this.#button.removeEventListener("click", this.#onClick);
    this.#button.removeEventListener("contextmenu", this.#onContextMenu);
    this.#button.removeEventListener("keydown", this.#onKeyDown);
    if (root) root.unmount();
    host?.remove();
    this.#provider.destroy();
    this.#content.remove();
  };
}

/** 在 LocalMarkdownEditor 上覆盖 Crepe BlockEdit 的句柄 view / 过滤规则（保留 BlockProvider 拖拽；slash 菜单由自有插件接管）。 */
export function configureLocalMdBlockHandle(ctx: Ctx, options: LocalMdBlockHandleOptions = {}): void {
  ctx.set(blockConfig.key, {
    showInReadonly: false,
    filterNodes: localMdBlockFilterNodes,
  });
  ctx.set(blockPlugin.key, {
    view: (view) => new LocalBlockHandleView(ctx, view, options),
  });
}
