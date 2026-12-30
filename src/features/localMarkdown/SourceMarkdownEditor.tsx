/**
 * 本地 Markdown 源码编辑器：CodeMirror 6 纯源码模式。
 * 渲染态交给 Milkdown Crepe；这里只保留原始 Markdown 编辑、撤销重做、查找（浏览器）与语法高亮。
 */
import { forwardRef, useEffect, useImperativeHandle, useRef, type ForwardedRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { localMarkdownEditorTheme, localMarkdownHighlighting } from "./theme";
import { countMarkdownStats, type LocalMarkdownStats } from "./markdownEditorUtils";

export interface SourceMarkdownEditorHandle {
  getContent(): string;
  setContent(markdown: string): void;
  focus(): void;
}

export interface SourceMarkdownEditorProps {
  initialContent: string;
  onSaveRequest: () => void;
  onToggleSourceMode: () => void;
  onDocChange?: () => void;
  onStats?: (stats: LocalMarkdownStats) => void;
}

const SourceMarkdownEditorInner = forwardRef(function SourceMarkdownEditorInner(
  props: SourceMarkdownEditorProps,
  ref: ForwardedRef<SourceMarkdownEditorHandle>,
) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const initialContentRef = useRef(props.initialContent);
  const saveRef = useRef(props.onSaveRequest);
  const toggleRef = useRef(props.onToggleSourceMode);
  const docChangeRef = useRef(props.onDocChange);
  const statsRef = useRef(props.onStats);
  const statsTimerRef = useRef<number | null>(null);
  saveRef.current = props.onSaveRequest;
  toggleRef.current = props.onToggleSourceMode;
  docChangeRef.current = props.onDocChange;
  statsRef.current = props.onStats;

  useImperativeHandle(ref, () => ({
    getContent: () => viewRef.current?.state.doc.toString() ?? initialContentRef.current,
    setContent: (markdown: string) => {
      const view = viewRef.current;
      if (!view) { initialContentRef.current = markdown; return; }
      if (view.state.doc.toString() === markdown) return;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: markdown } });
    },
    focus: () => viewRef.current?.focus(),
  }), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const emitStats = (view: EditorView) => {
      statsRef.current?.(countMarkdownStats(view.state.doc.toString()));
    };
    const state = EditorState.create({
      doc: initialContentRef.current,
      extensions: [
        keymap.of([
          { key: "Mod-s", preventDefault: true, run: () => { saveRef.current(); return true; } },
          { key: "Mod-Shift-m", preventDefault: true, run: () => { toggleRef.current(); return true; } },
          { key: "Mod-Shift-z", preventDefault: true, run: redo },
          ...defaultKeymap,
          ...historyKeymap,
          indentWithTab,
        ]),
        history(),
        EditorView.lineWrapping,
        indentOnInput(),
        bracketMatching(),
        EditorState.allowMultipleSelections.of(true),
        EditorView.contentAttributes.of({ "aria-label": "Markdown 源码编辑器" }),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        localMarkdownHighlighting,
        localMarkdownEditorTheme,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          docChangeRef.current?.();
          if (statsTimerRef.current !== null) window.clearTimeout(statsTimerRef.current);
          statsTimerRef.current = window.setTimeout(() => {
            statsTimerRef.current = null;
            if (viewRef.current) emitStats(viewRef.current);
          }, 160);
        }),
      ],
    });
    const view = new EditorView({ state, parent: host });
    viewRef.current = view;
    emitStats(view);
    return () => {
      if (statsTimerRef.current !== null) { window.clearTimeout(statsTimerRef.current); statsTimerRef.current = null; }
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  return <div ref={hostRef} className="mdstudio-source-editor" data-testid="md-source" />;
});

export const SourceMarkdownEditor = SourceMarkdownEditorInner;
SourceMarkdownEditor.displayName = "SourceMarkdownEditor";
