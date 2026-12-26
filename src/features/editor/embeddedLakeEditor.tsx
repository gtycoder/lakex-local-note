/**
 * 嵌入式 Lake 编辑面（261226 试验）—— 在页签卡/多维表富文本这类宿主里挂一个精简 Lake 实例。
 *
 * 内容是**独立 .lake 子文档正文**（不是外层 Lake 文档树的子块 —— customCard 无子块 API）。
 * 调用方只渲染**当前**这一份；切页/卸载时销毁清空，正文防抖写回调用方（本组件不修改外层模型）。
 * 命名用 Embedded 而非 Tabs：多维表富文本展开编辑复用同一份组件（同一套 Lake 编辑面）。
 */
import { useEffect, useRef, useState } from "react";
import { AlertCircle } from "lucide-react";
import { createLakeDocument, destroyLakeEditor, type LakeEditorInstance, type LakeEditorPrefs } from "./lakeRuntime";
import { emptyLakeBody } from "../../core/lakeDocForm";

/** 261227：固定工具条 + 选字浮栏（按用户 261227 晚重新打开）；无原生 TOC；子文档小禁用虚拟渲染。 */
const EMBEDDED_LAKE_PREFS: LakeEditorPrefs = {
  showToolbar: true,
  floatingToolbar: true,
  disableNativeToc: true,
  collapseNativeToc: true,
  disableVirtualRendering: true,
  embeddedEditor: true,
};

/** 宿主文档 id：显式 noteId 优先；否则查最近的 [data-note-id] 宿主，其次内核实例的 noteId。 */
function hostNoteIdOf(root: HTMLElement | null, editor: unknown): string {
  const holder = root?.closest<HTMLElement>("[data-note-id]");
  const fromDom = holder?.dataset.noteId?.trim();
  if (fromDom) return fromDom;
  const ed = editor as { noteId?: unknown; getNoteId?: () => unknown } | undefined;
  if (typeof ed?.noteId === "string" && ed.noteId.trim()) return ed.noteId.trim();
  try {
    const value = typeof ed?.getNoteId === "function" ? ed.getNoteId() : "";
    if (typeof value === "string" && value.trim()) return value.trim();
  } catch { /* destroyed */ }
  return "";
}

export interface EmbeddedLakeEditorProps {
  /** .lake 正文（打开/切页时进；外层撤销等外部更新也会跟进）。 */
  body: string;
  /** 内容（.lake 串）变化 → 调用方写回自己的卡值/字段值（本组件不做防抖）。 */
  onChange: (body: string) => void;
  /** 宿主文档 id（多维表调用方直接传；缺省从 DOM/外层内核读）。 */
  noteId?: string;
  /** 外层 Lake 内核实例（只用来兜底读宿主 noteId）。 */
  outerEditor?: unknown;
  /** 额外类名（页签卡用 lake-tabs-card__lake 的排版作用域）。 */
  className?: string;
  /** 只读（锁定文档的页签 Viewer / 多维表只读预览）：改挂 Lake viewer，不接收编辑。 */
  readOnly?: boolean;
  /** 261227：该上下文禁止插入的 customBlock 卡名（只挡入口 + insertCard，不摘注册）。 */
  forbiddenCardNames?: readonly string[];
  /** 261227：页签卡 lite 隐藏固定工具栏「+」插入按钮（其它嵌入上下文不传）。 */
  hideCardSelect?: boolean;
}

export default function EmbeddedLakeEditor({ body, onChange, noteId: noteIdProp, outerEditor, className, readOnly = false, forbiddenCardNames, hideCardSelect = false }: EmbeddedLakeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const bodyRef = useRef(body);
  const editorRef = useRef<LakeEditorInstance | null>(null);
  const settingRef = useRef(true);
  const forbiddenCardKey = forbiddenCardNames?.join("\u0000") ?? "";

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const noteId = noteIdProp?.trim() || hostNoteIdOf(host, outerEditor);
    if (!noteId) { setError("无法确定所在文档"); return; }
    let editor: LakeEditorInstance | null = null;
    settingRef.current = true;
    bodyRef.current = body;
    try {
      performance.mark("lake-tabs:inner-create-start");
      editor = createLakeDocument(host, readOnly ? "viewer" : "editor", () => {
        if (settingRef.current || !editor) return;
        try {
          const next = editor.getDocument("text/lake");
          if (next === bodyRef.current) return;
          bodyRef.current = next;
          onChangeRef.current(next);
        } catch { /* 序列化失败不写坏旧值 */ }
      }, false, noteId, null, {
        ...EMBEDDED_LAKE_PREFS,
        ...(forbiddenCardNames?.length ? { forbiddenCardNames } : {}),
        ...(hideCardSelect ? { hideCardSelect: true } : {}),
      });
      editorRef.current = editor;
      // 空 content：用 single-source 空文档起内核（内核要 setDocument 才 ready；空串不会触发）。
      editor.setDocument("text/lake", body.trim() ? body : emptyLakeBody(noteId));
      settingRef.current = false;
      setError(null);
      performance.mark("lake-tabs:inner-create-end");
      performance.measure("lake-tabs:inner-create", "lake-tabs:inner-create-start", "lake-tabs:inner-create-end");
    } catch (reason) {
      settingRef.current = true;
      setError(reason instanceof Error ? reason.message : String(reason));
      destroyLakeEditor(editor);
    }
    return () => {
      settingRef.current = true;
      destroyLakeEditor(editor);
      editorRef.current = null;
      host.replaceChildren();
    };
    // only on mount: body 是打开快照；编辑中 props 回流会被 bodyRef 过滤
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [outerEditor, noteIdProp, readOnly, forbiddenCardKey, hideCardSelect]);

  // 外部更新（外层撤销/重做、远端覆盖、调用方 setDocument）→ 重新 setDocument 跟到内层。
  useEffect(() => {
    if (body === bodyRef.current) return;
    const editor = editorRef.current;
    if (!editor) return; // 还没挂上：mount effect 会以最新 body 初始化
    bodyRef.current = body;
    settingRef.current = true;
    try { editor.setDocument("text/lake", body); } catch { /* 内核可能已销毁 */ }
    settingRef.current = false;
  }, [body]);

  if (error) return <div className="lake-tabs-card__lake-error" role="alert"><AlertCircle size={16} /><span>页签内容加载失败：{error}</span></div>;
  return <div className={"lake-embedded-editor" + (className ? " " + className : "")} data-embedded-lake="true" ref={hostRef} />;
}
