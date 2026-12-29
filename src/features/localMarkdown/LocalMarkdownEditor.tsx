/**
 * 本地 Markdown 编辑器（CodeMirror 6）：源码 / 渲染（MDnotes livePreview）双模式。
 * 只负责编辑体验；文件读写/保存策略由 LocalMarkdownWorkspace 负责。
 * 少量适配自 MDnotes v0.4.3（MIT，Copyright (c) 2026 liqiang）——见 livePreview/formatCommands/theme 头注释。
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, type ForwardedRef } from "react";
import { Compartment, EditorState, type Text } from "@codemirror/state";
import { EditorView, dropCursor, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { localMarkdownSyntax } from "./parsing";
import { livePreview, type LivePreviewResolver } from "./livePreview";
import { localMarkdownEditorTheme, localMarkdownHighlighting } from "./theme";
import { applyFormatCommand, type FormatCommand } from "./formatCommands";
import { inlineFormatStateAt, type InlineFormatState } from "./inlineFormatState";

export interface LocalMarkdownStats { chars: number; words: number; lines: number; }

export interface LocalMarkdownEditorHandle {
  /** 提交当前表格单元格（如有）后返回完整 Markdown 原文。 */
  getContent(): string;
  format(command: FormatCommand): void;
  focus(): void;
}

export interface LocalMarkdownEditorProps {
  /** 首次挂载时的正文；换文件/重载由父级改 key 重新挂载。 */
  initialContent: string;
  sourceMode: boolean;
  /** 当前文件引用的本地图片 → data URL（注入；不依赖网络/服务）。 */
  resolveImage: LivePreviewResolver;
  onSaveRequest: () => void;
  onToggleSourceMode: () => void;
  onDocChange?: () => void;
  onStats?: (stats: LocalMarkdownStats) => void;
  /** 选区/光标变化时的行内样式状态（工具栏回显）。 */
  onFormatState?: (state: InlineFormatState) => void;
}

function countWords(text: string): number {
  const cjk = text.match(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z0-9_]+/g)?.length ?? 0;
  return cjk + latin;
}

function LocalMarkdownEditorInner(props: LocalMarkdownEditorProps, ref: ForwardedRef<LocalMarkdownEditorHandle>) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const liveModeRef = useRef(!props.sourceMode);
  const sourceModeRef = useRef(props.sourceMode);
  const resolveImageRef = useRef(props.resolveImage);
  const saveRef = useRef(props.onSaveRequest);
  const toggleRef = useRef(props.onToggleSourceMode);
  const docChangeRef = useRef(props.onDocChange);
  const statsRef = useRef(props.onStats);
  const formatStateRef = useRef(props.onFormatState);
  const statsTimerRef = useRef<number | null>(null);
  const liveCompartmentRef = useRef(new Compartment());
  sourceModeRef.current = props.sourceMode;
  resolveImageRef.current = props.resolveImage;
  saveRef.current = props.onSaveRequest;
  toggleRef.current = props.onToggleSourceMode;
  docChangeRef.current = props.onDocChange;
  statsRef.current = props.onStats;
  formatStateRef.current = props.onFormatState;
  const lastFormatDocRef = useRef<Text | null>(null);
  const lastFormatSourceRef = useRef("");

  const emitStats = (view: EditorView) => {
    const text = view.state.doc.toString();
    const lines = text.length === 0 ? 1 : text.split("\n").length;
    statsRef.current?.({ chars: text.replace(/\s/g, "").length, words: countWords(text), lines });
  };

  const emitFormatState = (editorState: EditorState) => {
    const cb = formatStateRef.current;
    if (!cb) return;
    if (editorState.doc !== lastFormatDocRef.current) {
      lastFormatDocRef.current = editorState.doc;
      lastFormatSourceRef.current = editorState.doc.toString();
    }
    const { anchor, head } = editorState.selection.main;
    cb(inlineFormatStateAt(lastFormatSourceRef.current, { anchor, head }));
  };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    statsRef.current?.({ chars: 0, words: 0, lines: 1 });
    const state = EditorState.create({
      doc: props.initialContent,
      extensions: [
        keymap.of([
          { key: "Mod-s", preventDefault: true, run: () => { saveRef.current(); return true; } },
          { key: "Mod-Shift-m", preventDefault: true, run: () => { toggleRef.current(); return true; } },
          { key: "Mod-Shift-z", preventDefault: true, run: redo },
          ...([
            ["Mod-0", "paragraph"], ["Mod-1", "h1"], ["Mod-2", "h2"], ["Mod-3", "h3"],
            ["Mod-4", "h4"], ["Mod-5", "h5"], ["Mod-6", "h6"],
            ["Mod-b", "bold"], ["Mod-i", "italic"], ["Mod-Shift-x", "strike"],
            ["Mod-e", "inlineCode"], ["Mod-Shift-c", "codeblock"], ["Mod-k", "link"],
            ["Mod-Shift-q", "quote"], ["Mod-Shift-7", "ol"], ["Mod-Shift-8", "ul"], ["Mod-Shift-9", "todo"],
          ] as [string, FormatCommand][]).map(([key, command]) => ({
            key,
            preventDefault: true,
            run: () => {
              const view = viewRef.current;
              if (view) applyFormatCommand(view, command, { sourceMode: sourceModeRef.current, reinvoke: (next) => { if (viewRef.current) applyFormatCommand(viewRef.current, next, { sourceMode: sourceModeRef.current }); } });
              return true;
            },
          })),
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        history(),
        dropCursor(),
        indentOnInput(),
        bracketMatching(),
        EditorView.lineWrapping,
        EditorState.allowMultipleSelections.of(true),
        EditorView.contentAttributes.of({ "aria-label": "Markdown 编辑器" }),
        localMarkdownSyntax.language,
        localMarkdownHighlighting,
        localMarkdownEditorTheme,
        liveCompartmentRef.current.of(
          liveModeRef.current ? livePreview({ resolveImage: (url) => resolveImageRef.current(url) }) : [],
        ),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            docChangeRef.current?.();
            if (statsTimerRef.current !== null) window.clearTimeout(statsTimerRef.current);
            statsTimerRef.current = window.setTimeout(() => {
              statsTimerRef.current = null;
              if (viewRef.current) emitStats(viewRef.current);
            }, 200);
          }
          if (update.docChanged || update.selectionSet) emitFormatState(update.state);
        }),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    emitStats(view);
    emitFormatState(view.state);
    const onSave = () => saveRef.current();
    const onToggle = () => toggleRef.current();
    view.dom.addEventListener("mdnotes-save-request", onSave);
    view.dom.addEventListener("mdnotes-toggle-mode", onToggle);
    return () => {
      if (statsTimerRef.current !== null) { window.clearTimeout(statsTimerRef.current); statsTimerRef.current = null; }
      view.dom.removeEventListener("mdnotes-save-request", onSave);
      view.dom.removeEventListener("mdnotes-toggle-mode", onToggle);
      view.destroy();
      viewRef.current = null;
    };
    // 只在挂载时建实例；文件/父级变更由调用方改 key 重新挂载。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    liveModeRef.current = !props.sourceMode;
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: liveCompartmentRef.current.reconfigure(
        props.sourceMode ? [] : livePreview({ resolveImage: (url) => resolveImageRef.current(url) }),
      ),
    });
  }, [props.sourceMode]);

  useImperativeHandle(ref, () => ({
    getContent: () => {
      const view = viewRef.current;
      if (!view) return "";
      const active = document.activeElement as HTMLElement | null;
      const tableRoot = active?.closest?.(".cm-lp-table-block") as HTMLElement | null;
      if (tableRoot) tableRoot.dispatchEvent(new CustomEvent("mdnotes-table-commit"));
      return view.state.doc.toString();
    },
    format: (command: FormatCommand) => {
      const view = viewRef.current;
      if (!view) return;
      const reinvoke = (next: FormatCommand) => {
        const current = viewRef.current;
        if (current) applyFormatCommand(current, next, { sourceMode: sourceModeRef.current, reinvoke });
      };
      applyFormatCommand(view, command, { sourceMode: sourceModeRef.current, reinvoke });
    },
    focus: () => viewRef.current?.focus(),
  }), []);

  return <div ref={hostRef} className="mdstudio-editor-host" data-source-mode={props.sourceMode ? "true" : "false"} />;
}

export const LocalMarkdownEditor = forwardRef(LocalMarkdownEditorInner);
LocalMarkdownEditor.displayName = "LocalMarkdownEditor";
