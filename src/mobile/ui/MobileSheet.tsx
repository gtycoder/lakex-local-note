/**
 * 移动端底部 Sheet 原语（MOB-11）。
 *
 * 背景：以前每个面板各写一套骨架 —— scrim、`data-prevent-swipe`（别让底层抽屉手势同时触发）、
 * `useSwipeDownDismiss`、`pushBackHandler`（返回键/返回手势先关面板）。少写一件就是 MOB-01 那类洞：
 * 返回键直接退出 App 或退出工作区（用户体感「闪退」）。这里一次做对，业务面板只留「标题 + 内容」。
 *
 * 表面与几何**全部沿用既有 `.mb-sheet` 系列类名**（floating.css 是唯一来源，不新造第二套弹层）：
 *   .mb-scrim + .mb-sheet > (.mb-sheet__grab, .mb-sheet__head > .mb-sheet__title, .mb-sheet__body)
 * ⇒ 迁移方把原来手写的 scrim/sheet 换成 <MobileSheet> 即可，类名与 DOM 结构不变（视觉快照不变）。
 *
 * 边界（不要在本文件里加视觉）：
 *  · 只有**底部** Sheet；左右抽屉走 `.side-panel` + `usePanelDrag`，不属本原语。
 *  · 可下钻菜单走 `MobileSheetMenu`（子菜单整屏平移、返回栈先退子层），不要套本原语。
 *  · 焦点：打开时把焦点收进面板、关闭时还给原元素；**不做 Tab 硬陷阱** —— 移动端没有 Tab 遍历，
 *    硬 trap 会跟 WebView 软键盘/输入法抢焦点，且本仓没有设备门禁能验（AGENTS §7#17 口径）。
 *  · 滚动锁：打开期间锁住页面滚动（html/body 的 overflow），按**打开中的面板数**嵌套计数，
 *    叠层时先关掉的那一个不会把锁提前放开。
 *  · 下滑关闭：判据 = `swipeDownDismiss.ts`、接线 = `useSwipeDownDismiss.ts`；拖动进度写在 scrim 与 sheet
 *    的**共同祖先**的 `--mb-sheet-drag` 上（floating.css 的 scrim 用 opacity 跟手）。
 *  · 打开前等视口稳定：键盘收起途中视口连发 resize ⇒ 先不挂载，稳定 32ms（超时 1s）再开（sheetViewportGate.ts）。
 */
import { useCallback, useEffect, useRef, useState, isValidElement, type ReactNode, type Ref } from "react";
import { lockPageScroll } from "../../lib/pageScrollLock";
import { restoreFocus } from "../../lib/focusRestore";
import { X } from "lucide-react";
import { isBackStackTop, pushBackHandler } from "./backStack";
import { useKeyboardStableSheet } from "../hooks/useKeyboardStableSheet";
import { dismissKeyboardOnPointerDown } from "./dismissKeyboard";
import { useSheetResize } from "./useSheetResize";
import { useSwipeDownDismiss } from "./useSwipeDownDismiss";
import { SHEET_VIEWPORT_POLL_MS, gateSheetViewport, viewportIsFull } from "./sheetViewportGate";

/** 此刻能不能直接开：无 visualViewport（桌面/测试）或视口已经是满高。 */
function viewportGateReadyNow(): boolean {
  if (typeof window === "undefined" || !window.visualViewport) return true;
  return viewportIsFull(window.visualViewport.height, window.innerHeight);
}

/**
 * 打开前等视口稳定（261209，思源 waitForSheetViewport 同口径）：键盘收起途中视口会连发多帧 resize，
 * 这时挂 Sheet 会「先弹半屏再被顶走」。判据在 sheetViewportGate.ts；这里只做采样循环。
 * 无 visualViewport（桌面/测试环境）= 立即打开，零副作用。
 * 打开那一刻视口已是满高 = 没有正在收的键盘 ⇒ 立即打开（见 sheetViewportGate 头注释：调用方的
 * 「open 同一次更新里聚焦/全选」副作用不能晚于内容挂载）。
 */
function useSheetViewportGate(open: boolean): boolean {
  const gated = typeof window !== "undefined" && !!window.visualViewport;
  const [state, setState] = useState(() => ({ open, ready: open ? viewportGateReadyNow() : false }));
  // open 变化的那一帧**同步**给出初值（React 的「props 变化时调整 state」模式）：
  // 满高 = 立即开，不空转一帧 —— 否则调用方「同一次更新里聚焦/全选输入框」的副作用会早于内容挂载。
  if (state.open !== open) setState({ open, ready: open ? viewportGateReadyNow() : false });

  useEffect(() => {
    if (!open || !gated || state.ready) return;
    if (!window.visualViewport) { setState({ open: true, ready: true }); return; }
    const startedAt = Date.now();
    let stableSince: number | null = null;
    let timer = 0;
    let stopped = false;
    const step = (): void => {
      if (stopped) return;
      const viewport = window.visualViewport;
      if (!viewport) { setState({ open: true, ready: true }); return; }
      const result = gateSheetViewport({
        height: viewport.height,
        fullHeight: window.innerHeight,
        now: Date.now(),
        startedAt,
        stableSince,
      });
      stableSince = result.stableSince;
      if (result.decision === "open") { setState({ open: true, ready: true }); return; }
      timer = window.setTimeout(step, SHEET_VIEWPORT_POLL_MS);
    };
    step();
    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
    };
  }, [open, gated, state.ready]);

  // state 还没跟上 open 的那一帧也返回正确答案（见上面的同步初值）。
  return state.open === open ? state.ready : open ? viewportGateReadyNow() : false;
}

/** 模态移动浮层共用焦点收放与嵌套滚动锁；不规定头部/正文结构，不增加Tab陷阱。 */
const SHEET_INERT_OWNERS = new Map<HTMLElement, number>();
export function useSheetModalFocus(open: boolean, surfaceRef: import("react").RefObject<HTMLElement | null>): void {
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  // 滚动锁：面板开着时页面不跟着滚。
  useEffect(() => { if (!open) return; return lockPageScroll(); }, [open]);

  // 焦点收进面板 / 关闭时归还。
  useEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    restoreFocusRef.current = active instanceof HTMLElement ? active : null;
    // 子内容自带 autoFocus（搜索框 / 知识库名称输入）时不要抢焦点：React 的 autoFocus
    // 在本次 effect 之前已聚焦，再 focus 面板会把光标抢走、软键盘也跟着消失。
    const sheet = surfaceRef.current;
    if (sheet && !(active instanceof Node && sheet.contains(active))) sheet.focus({ preventScroll: true });
    return () => {
      const previous = restoreFocusRef.current;
      restoreFocusRef.current = null;
      // 261116：触发器（卡片「更多」）常在打开 Sheet 的同一次更新里卸载 ⇒ 退到主区域，不落 body。
      restoreFocus(previous);
    };
  }, [open]);

  // 261116：模态 Sheet 打开期间让背景不可聚焦（aria-modal 只是声明）。
  // 做法 = 沿 Sheet 的祖先链，把每一级的兄弟节点惰性化（Sheet 自身与祖先保持可用）；
  // 遮罩 .mb-scrim 必须跳过 —— 它是关闭入口，inert 掉就点不动了。
  // 引用计数：嵌套移动浮层同时挂着时，先关下层也不撤掉上层仍需要的 inert；
  // 完全外部加的 inert（owners=0 且已有属性，如分页 inert）不接管、关闭时也不摘。
  useEffect(() => {
    if (!open) return;
    const sheet = surfaceRef.current;
    if (!sheet) return;
    const applied: HTMLElement[] = [];
    let node: HTMLElement | null = sheet;
    while (node && node !== document.body) {
      const parent: HTMLElement | null = node.parentElement;
      if (!parent) break;
      for (const sibling of Array.from(parent.children)) {
        if (!(sibling instanceof HTMLElement) || sibling === node) continue;
        if (sibling.matches(".mb-scrim")) continue;
        if (["SCRIPT", "STYLE", "LINK", "TEMPLATE"].includes(sibling.tagName)) continue;
        const owners = SHEET_INERT_OWNERS.get(sibling) ?? 0;
        if (owners === 0 && sibling.hasAttribute("inert")) continue;
        SHEET_INERT_OWNERS.set(sibling, owners + 1);
        if (owners === 0) sibling.setAttribute("inert", "");
        applied.push(sibling);
      }
      node = parent;
    }
    return () => {
      for (const el of applied) {
        const owners = (SHEET_INERT_OWNERS.get(el) ?? 1) - 1;
        if (owners <= 0) {
          SHEET_INERT_OWNERS.delete(el);
          el.removeAttribute("inert");
        } else {
          SHEET_INERT_OWNERS.set(el, owners);
        }
      }
    };
  }, [open, surfaceRef]);
}

/** footer 槽兜底（261119 按钮边界审计 B-1）：底栏根节点缺 `.mb-sheet__foot` 时需要包一层。
 *  宿主元素看 className；文本/多节点/Fragment 一律包；复合组件不包（契约自带，护栏兜底）。 */
function footerNeedsFoot(footer: ReactNode): boolean {
  if (!isValidElement(footer)) return true;
  if (typeof footer.type !== "string") return false;
  const cls = (footer.props as { className?: unknown }).className;
  return typeof cls !== "string" || !/(^|\s)mb-sheet__foot(\s|$)/.test(cls);
}

export interface MobileSheetProps {
  open: boolean;
  /** 标题（不给就只留关闭按钮）；无障碍名默认取字符串标题。 */
  title?: ReactNode;
  /** 追加到 `.mb-sheet__title` 的类名（例：`mb-ellipsis` 长标题省略号 —— 迁移既有面板时保持原类名）。 */
  titleClassName?: string;
  /** 关闭入口：遮罩 / 右滑 / 返回键 / 右上 × 共用同一个回调。 */
  onClose: () => void;
  /** 允许用户关闭（false = 只能由流程自己关：不收遮罩点击、不响应右滑/返回键，也不画 × ）。 */
  dismissible?: boolean;
  /** 固定在 `.mb-sheet` 底部的脚注（flex 子项；样式由使用方给现有 mb-* 类，本原语不加 CSS）。
   *  契约（261119 按钮边界审计 B-1 收口）：**底栏根节点必须是 `.mb-sheet__foot`**（唯一底栏几何）。
   *  兜底：裸节点（页面级 `.mb-set-block__actions` 之类）由本原语包一层 `.mb-sheet__foot`；
   *  复合组件按契约自带底栏几何（`SheetFooter` 根 = `.mb-sheet__foot`；`SelectionActionBar` =
   *  自管安全区账的浮动卡，不并账）——由 `sheetFooterContract.test.ts` 钉住。 */
  footer?: ReactNode;
  /** 追加到 `.mb-sheet` 的类名（迁移既有面板时保留原类名 ⇒ 视觉不变）。 */
  className?: string;
  /** 追加到 `.mb-sheet__body` 的类名。 */
  bodyClassName?: string;
  /** 追加到 `.mb-sheet__body` 的 ref（长列表虚拟化需要拿到滚动容器；不改变默认行为）。 */
  bodyRef?: Ref<HTMLDivElement>;
  /** 无障碍名（默认取字符串标题）。 */
  ariaLabel?: string;
  /** 头部拖拽可**自主调整高度**（261117 用户点单，默认开 —— 全站 Sheet 手势统一）：
   *  上拉变高、下拉变矮、松手停驻；到最小高度继续下拉松手 = 关闭。传 false 可退出（暂无用例）。 */
  resizable?: boolean;
  children: ReactNode;
}

export function MobileSheet({
  open,
  title,
  titleClassName,
  onClose,
  dismissible = true,
  footer,
  className,
  bodyClassName,
  bodyRef,
  ariaLabel,
  resizable = true,
  children,
}: MobileSheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  // 视口稳定门控：门控通过前不挂载（挂载才有 ref ⇒ 下面所有手势/焦点 hook 用 active 而不是 open）。
  const viewportReady = useSheetViewportGate(open);
  const active = open && viewportReady;

  const dismiss = useCallback(() => { if (dismissible) onClose(); }, [dismissible, onClose]);

  // 返回键 + Esc：面板自己消费（否则会落到父层「退工作区 / 退出 App」）。
  // 261227 M-06：Esc 只在栈顶且非输入法组合态时关闭（下层 Sheet 不跟着关）。
  useEffect(() => {
    if (!open || !dismissible) return;
    const handler = () => { onClose(); return true; };
    const off = pushBackHandler(handler);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
      if (!isBackStackTop(handler)) return;
      event.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      off();
    };
  }, [open, dismissible, onClose]);

  // 下滑关闭（data-prevent-swipe 让底层抽屉手势不重复响应）。
  // 261110 用户点单：底部 Sheet = 下滑关闭（手柄的本义）；内部滚动不在顶部时不启动，避免抢列表滚动。
  // 261209：距离**或**速度判定、起手点在输入控件内不接管、拖动进度写 --mb-sheet-drag（遮罩跟手）。
  // resizable Sheet 的**头部**拖拽归 useSheetResize（调高度）⇒ 下滑关闭忽略头部起点。
  useSwipeDownDismiss(sheetRef, dismiss, {
    enabled: active && dismissible,
    scrollSelector: ".mb-sheet__body",
    ignoreSelector: resizable ? ".mb-sheet__head" : undefined,
  });
  // 261117 用户点单：头部拖拽自主调整高度（自由停驻；到最小高度继续下拉松手 = 关闭）。
  useSheetResize(headRef, sheetRef, { enabled: active && resizable, onDismiss: dismiss });

  useSheetModalFocus(active, sheetRef);
  // 261106 task-94：键盘弹起时**不推动弹窗**（top/height 钉在键盘前几何，键盘覆盖下方列表；输入框自动滚入可见区）。
  // 本原语覆盖全部含输入/无输入的底部 Sheet；无输入焦点时零副作用。
  useKeyboardStableSheet(sheetRef, active);

  if (!active) return null;

  const label = ariaLabel ?? (typeof title === "string" ? title : undefined);
  return (
    <>
      <div className="mb-scrim" data-prevent-swipe onClick={dismiss} aria-hidden="true" />
      <div
        ref={sheetRef}
        className={"mb-sheet" + (className ? " " + className : "")}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-prevent-swipe
      >
        <div className="mb-sheet__grab" onPointerDown={dismissKeyboardOnPointerDown} />
        {/* 261117：点标题区 = 「完成编辑」的显式出口（收起键盘、露出底部确认钮）；返回键优先收键盘见 backStack。 */}
        <div ref={headRef} className="mb-sheet__head mb-glass mb-glass--bar" data-mb-topbar data-edge="sheet" onPointerDown={dismissKeyboardOnPointerDown}>
          <span className={"mb-sheet__title" + (titleClassName ? " " + titleClassName : "")}>{title}</span>
          {dismissible && (
            // 261119 B-8：头部变薄后关闭钮 40×40 < 44 ⇒ 挂 .mb-tap 补足命中区（视觉不变）。
            <button type="button" className="mobile-icon-btn mb-tap" onClick={onClose} aria-label="关闭"><X size={20} /></button>
          )}
        </div>
        <div ref={bodyRef} className={"mb-sheet__body" + (bodyClassName ? " " + bodyClassName : "")}>{children}</div>
        {footer ? (footerNeedsFoot(footer) ? <div className="mb-sheet__foot">{footer}</div> : footer) : null}
      </div>
    </>
  );
}

export default MobileSheet;
