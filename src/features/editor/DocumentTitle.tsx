/**
 * 文档标题（261213 用户点单：lake 文档默认在正文最开头展示文档名，可直接改）。
 *
 * 落位（261214 用户点单「标题要在文档里、工具栏下方，对齐语雀」）：编辑态由 EditorTab 用 portal 挂进
 * 内核正文列（`.ne-editor-wrap-content`，见 docTitleHost.ts）——工具栏之下、正文之上、与正文左内距对齐、
 * 随正文滚动；锁定态（Viewer）挂 `.ne-viewer-body` 紧前的滚动内容第一块（261226 用户：只读下不要
 * 固定悬浮，正常随正文滚），同样由 docTitleHost.ts 落位。
 * 不改内核正文（标题是元数据，不进 Lake 内容 ⇒ 不污染正文 hash / 同步）。
 *
 * 图标（261214 用户点单）：标题左侧一个图标位 —— 有自定义表情就显示它，没有就显示默认文件图标；
 * 点击打开**同一个**表情选择器（`NodeIconPicker`，文档类型 = 表情页），选完立即落库（上层 setNodeIcon）。
 * 选择器按需 lazy 加载（表情源表 ~123KB，不能进编辑器 chunk）。
 *
 * 编辑语义：Enter / 失焦提交（去首尾空格、空值回退原文），Esc 放弃；只读（锁定 / 回收站 / 日记日期）只展示。
 * 重命名复用既有写路径（上层 native.renameTreeNode ⇒ 目录树 / 标签页 / 搜索一起刷新）；
 * 提交失败（改名被拒/节点已删）时上层返回 false ⇒ 输入框回退到当前标题，避免显示未落库的文字。
 * 中文输入法合成期（composition）的 Enter/Esc 不触发提交/放弃。
 */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { MAX_TITLE_LENGTH } from "../../core/ipcLimits";
import { nodeIcon } from "../../components/app/treeIcons";

const NodeIconPicker = lazy(() => import("../../components/app/NodeIconPicker").then((m) => ({ default: m.NodeIconPicker })));

export type DocumentTitleCommit = (nextTitle: string) => void | boolean | Promise<void | boolean>;

export interface DocumentTitleProps {
  title: string;
  /** 文档自定义图标（表情符号；空 = 用默认文件图标）。 */
  icon?: string | null;
  /** 只展示、不提供输入（锁定 / 云端已删除 / 日记的日期标题）。 */
  readOnly?: boolean;
  /** 提交新标题；返回 false = 上层拒绝（回退显示当前标题）。缺省 = 只展示。 */
  onCommit?: DocumentTitleCommit;
  /** 更换图标（null = 清除自定义图标）；缺省 = 图标只展示、不可点。 */
  onChangeIcon?: (icon: string | null) => void;
  /** 标题输入按 Enter 提交后调用（例如把焦点交回正文第一行）。 */
  onEnter?: () => void;
}

export function DocumentTitle({ title, icon = null, readOnly = false, onCommit, onChangeIcon, onEnter }: DocumentTitleProps) {
  const [draft, setDraft] = useState(title);
  const focusedRef = useRef(false);
  const cancelRef = useRef(false);
  const mountedRef = useRef(true);
  const titleRef = useRef(title);
  titleRef.current = title;
  const iconButtonRef = useRef<HTMLButtonElement | null>(null);
  const [pickingIcon, setPickingIcon] = useState(false);

  useEffect(() => () => { mountedRef.current = false; }, []);
  // 外部改名（目录树 / 同步 / 日记日期）时同步显示；正在输入时不抢用户正在编辑的文字。
  useEffect(() => {
    if (!focusedRef.current) setDraft(title);
  }, [title]);

  const commit = async () => {
    if (cancelRef.current) {
      cancelRef.current = false;
      setDraft(titleRef.current);
      return;
    }
    const next = draft.trim();
    if (!next || next === titleRef.current) {
      setDraft(next === titleRef.current ? draft : titleRef.current);
      return;
    }
    setDraft(next);
    try {
      const accepted = await onCommit?.(next);
      if (accepted === false && mountedRef.current) setDraft(titleRef.current);
    } catch {
      if (mountedRef.current) setDraft(titleRef.current);
    }
  };

  const isComposing = (event: ReactKeyboardEvent<HTMLInputElement>) => event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229;

  // 图标单一来源 = 目录树那套（261214 用户定稿）：自定义表情显示表情，否则按节点类型给默认图形（文档 = File）。
  const iconGlyph = nodeIcon("note", false, icon, undefined, 26);
  const iconInteractive = !readOnly && !!onChangeIcon;
  const iconSlot = iconInteractive ? (
    <button
      ref={iconButtonRef}
      type="button"
      className="doc-title__icon"
      aria-label={icon ? "更换图标" : "设置图标"}
      title={icon ? "更换图标" : "设置图标"}
      onClick={() => setPickingIcon(true)}
    >
      {iconGlyph}
    </button>
  ) : (
    <span className="doc-title__icon doc-title__icon--static" aria-hidden="true">{iconGlyph}</span>
  );

  return (
    <div className="doc-title-row">
      {iconSlot}
      {readOnly || !onCommit ? (
        <h1 className="doc-title doc-title--readonly">{title || "无标题"}</h1>
      ) : (
        <h1 className="doc-title">
          <input
            className="doc-title__input"
            type="text"
            aria-label="文档标题"
            placeholder="无标题"
            maxLength={MAX_TITLE_LENGTH}
            value={draft}
            spellCheck={false}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={() => { focusedRef.current = true; }}
            onBlur={() => { focusedRef.current = false; void commit(); }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                if (isComposing(event)) return;
                event.preventDefault();
                event.currentTarget.blur();
                onEnter?.();
              } else if (event.key === "Escape") {
                if (isComposing(event)) return;
                event.preventDefault();
                cancelRef.current = true;
                event.currentTarget.blur();
              }
            }}
          />
        </h1>
      )}
      {pickingIcon && iconButtonRef.current && (
        <Suspense fallback={null}>
          <NodeIconPicker
            anchor={iconButtonRef.current}
            nodeType="note"
            value={icon}
            onPick={(next) => { onChangeIcon?.(next); setPickingIcon(false); }}
            onClose={() => setPickingIcon(false)}
          />
        </Suspense>
      )}
    </div>
  );
}
