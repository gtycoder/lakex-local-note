/**
 * 表格「删除行/列」悬停高亮 + 行列加号收起 的宿主兜底清理（261211 / 261221 用户报障）。
 *
 * 内核（闭源 bundle）在删除按钮上挂 `mouseenter` → 给 `ne-table-wrap` 加
 * `ne-ui-selection-highlight-row` 并显示 `.ne-table-highlight`，`mouseleave` → 移除。
 * 但 Electron 44 的 Chromium 实测**不会给表格 UI 内的这些元素派发 mouseleave**
 * （同一场景 pointerleave / mouseout 正常；普通 DOM 的 mouseleave 正常），于是移开鼠标后
 * 类名永久留在 wrap 上：
 *   ① 之后任何行/列被选中，都会命中
 *      `.ne-ui-selection-highlight-row .ne-ui-table-row-bar.ne-ui-selected { background: danger !important }`
 *      ⇒ 选中条永远是「删除红」，用户看到的就是「碰过删除后所有行都选不中/选不对」；
 *   ② 行/列条的拖拽手柄（`.ne-ui-table-row-bar-move`）也被同一类名 display:none。
 * 关闭文档再打开能恢复，正是因为 wrap 被重建。
 *
 * 内核 mouseleave 修不了（vendor 是构建产物），所以在这里用**可靠派发**的 pointerout /
 * mouseout 清理与内核 mouseleave 完全相同的 DOM 状态；另外 click 前（pointerdown）、滚动、
 * 窗口失焦/隐藏也兜一次，覆盖「指针没移开但高亮已失效」的路径。只做 DOM 状态清理，
 * 不碰内核 selection context（下一次 hover 的 show() 会重新建立，行为与内核一致）。
 */

const HIGHLIGHT_CLASSES = [
  "ne-ui-selection-highlight",
  "ne-ui-selection-highlight-table",
  "ne-ui-selection-highlight-row",
  "ne-ui-selection-highlight-column",
] as const;

const DELETE_BUTTON_SELECTOR =
  ".ne-ui-table-row-delete-button, .ne-ui-table-column-delete-button";
/** 行列控制器：鼠标离开后内核本应靠 mouseleave 收起加号；Electron 44 下同删除按钮一样丢 mouseleave，
 *  于是加号「无光标也常驻」。pointerout 正常 ⇒ 宿主代发一次 mouseleave，走内核原 handler 清状态。 */
const ADD_CONTROLLER_SELECTOR = ".ne-ui-table-column-controller, .ne-ui-table-row-controller";
const ADD_SHOW_CLASSES = ["ne-add-column-btn-show", "ne-add-row-btn-show"] as const;

/** 清掉容器内所有残留的表格悬停高亮（类名 + 覆盖层显示）。幂等。 */
function clearTableHoverHighlights(root: ParentNode): void {
  for (const wrap of root.querySelectorAll<HTMLElement>("ne-table-wrap.ne-ui-selection-highlight")) {
    wrap.classList.remove(...HIGHLIGHT_CLASSES);
    for (const overlay of wrap.querySelectorAll<HTMLElement>(".ne-table-highlight")) {
      overlay.style.display = "none";
    }
  }
}

/** 给仍处于「加号已显示」状态的行列控制器补发 mouseleave：内核 handler 会同时清 inline display
 *  与 _mouseX / _addColType / _addRowType 等内部态（只清样式会留下迟到的 debounce 再次弹出）。
 *  无 show class 时不补发，pointerout + mouseout 双入口只会生效一次。 */
function clearStaleTableAddButtons(root: ParentNode): void {
  for (const controller of root.querySelectorAll<HTMLElement>(ADD_CONTROLLER_SELECTOR)) {
    if (ADD_SHOW_CLASSES.some((cls) => controller.classList.contains(cls))) {
      controller.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
    }
  }
}

/**
 * 在编辑器宿主编排层挂载清理器，返回 dispose。
 * 只监听删除按钮边界事件 + 点击/滚动/失焦等低频信号，不做 rAF/全局 pointermove。
 */
export function setupTableSelectionHighlightGuard(host: HTMLElement): () => void {
  const clearAll = () => clearTableHoverHighlights(host);

  const onPointerOut = (event: Event): void => {
    const target = event.target as Element | null;
    const related = (event as MouseEvent).relatedTarget as Node | null;
    const controller = target?.closest?.(ADD_CONTROLLER_SELECTOR);
    // 删除按钮在控制器 DOM 内：先判删除按钮，保留 261211 的高亮清收路径。
    const button = target?.closest?.(DELETE_BUTTON_SELECTOR);
    if (button) {
      if (related && button.contains(related)) return;
      clearAll();
      if (!controller || !related || !controller.contains(related)) clearStaleTableAddButtons(host);
      return;
    }
    if (controller) {
      if (related && controller.contains(related)) return;
      if (ADD_SHOW_CLASSES.some((cls) => controller.classList.contains(cls))) {
        controller.dispatchEvent(new MouseEvent("mouseleave", { bubbles: false }));
      }
    }
  };

  const onPointerDown = (event: Event): void => {
    const target = event.target as Element | null;
    if (target?.closest?.(DELETE_BUTTON_SELECTOR)) return;
    clearAll();
    // 点在行列控制器 / 加号上时不能先收起（后面的 click 要作用于它）；点其它地方则收掉残留加号。
    if (!target?.closest?.(ADD_CONTROLLER_SELECTOR)) clearStaleTableAddButtons(host);
  };

  const onScroll = (): void => {
    clearAll();
    clearStaleTableAddButtons(host);
  };

  const onWindowBlur = (): void => {
    clearAll();
    clearStaleTableAddButtons(host);
  };
  const onVisibilityChange = (): void => {
    if (document.visibilityState === "hidden") { clearAll(); clearStaleTableAddButtons(host); }
  };

  // pointerout / mouseout 用捕获：内核在删除按钮上 stopPropagation 的是 mousemove，
  // 但捕获能保证即使以后内核再拦冒泡也收得到。
  host.addEventListener("pointerout", onPointerOut, true);
  host.addEventListener("mouseout", onPointerOut, true);
  host.addEventListener("pointerdown", onPointerDown, true);
  host.addEventListener("scroll", onScroll, true);
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);

  return () => {
    host.removeEventListener("pointerout", onPointerOut, true);
    host.removeEventListener("mouseout", onPointerOut, true);
    host.removeEventListener("pointerdown", onPointerDown, true);
    host.removeEventListener("scroll", onScroll, true);
    window.removeEventListener("blur", onWindowBlur);
    document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}
