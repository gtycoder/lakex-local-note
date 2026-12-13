/**
 * 文档标题（261213 用户点单：lake 文档默认在正文最开头展示文档名，可直接改）。
 *
 * 放在 EditorTab 的面包屑之下、`.lake-editor-main` 之上（文档宿主内常驻一条）——
 * 不改内核正文（标题是元数据，不进 Lake 内容 ⇒ 不污染正文 hash / 同步）。
 * 编辑语义：Enter / 失焦提交（去首尾空格、空值回退原文），Esc 放弃；只读（锁定 / 回收站 / 日记日期）只展示。
 * 重命名复用既有写路径（上层 native.renameTreeNode ⇒ 目录树 / 标签页 / 搜索一起刷新）。
 */
import { useEffect, useRef, useState } from "react";

export interface DocumentTitleProps {
  title: string;
  /** 只展示、不提供输入（锁定 / 云端已删除 / 日记的日期标题）。 */
  readOnly?: boolean;
  /** 提交新标题；缺省 = 只展示（无写路径的宿主）。 */
  onCommit?: (nextTitle: string) => void;
}

export function DocumentTitle({ title, readOnly = false, onCommit }: DocumentTitleProps) {
  const [draft, setDraft] = useState(title);
  const focusedRef = useRef(false);
  const cancelRef = useRef(false);

  // 外部改名（目录树 / 同步 / 日记日期）时同步显示；正在输入时不抢用户正在编辑的文字。
  useEffect(() => {
    if (!focusedRef.current) setDraft(title);
  }, [title]);

  const commit = () => {
    if (cancelRef.current) {
      cancelRef.current = false;
      setDraft(title);
      return;
    }
    const next = draft.trim();
    if (!next || next === title) {
      setDraft(next === title ? draft : title);
      return;
    }
    setDraft(next);
    onCommit?.(next);
  };

  if (readOnly || !onCommit) {
    return (
      <h1 className="doc-title doc-title--readonly">{title || "无标题"}</h1>
    );
  }

  return (
    <h1 className="doc-title">
      <input
        className="doc-title__input"
        type="text"
        aria-label="文档标题"
        placeholder="无标题"
        value={draft}
        spellCheck={false}
        onChange={(event) => setDraft(event.target.value)}
        onFocus={() => { focusedRef.current = true; }}
        onBlur={() => { focusedRef.current = false; commit(); }}
        onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); event.currentTarget.blur(); }
          else if (event.key === "Escape") { event.preventDefault(); cancelRef.current = true; event.currentTarget.blur(); }
        }}
      />
    </h1>
  );
}
