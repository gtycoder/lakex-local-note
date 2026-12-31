/**
 * 本地 Markdown 源码编辑器：CodeMirror 6 纯源码模式。
 * 渲染态交给 Milkdown Crepe；这里保留原始 Markdown 编辑、撤销重做、语法高亮与自建文内查找（CodeMirror StateField decoration）。
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, type ForwardedRef } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab, redo } from "@codemirror/commands";
import { bracketMatching, indentOnInput } from "@codemirror/language";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { localMarkdownEditorTheme, localMarkdownHighlighting } from "./theme";
import { countMarkdownStats, type LocalMarkdownStats } from "./markdownEditorUtils";
import type { FindMatchReport } from "./find";
import { sourceFindExtensions, sourceFindField, sourceFindReport, updateSourceFind, type SourceFindState } from "./sourceMarkdownFind";
import { activeOutlineIndexByLine, type LocalMarkdownOutlineHeading } from "./outline";

export interface SourceMarkdownEditorHandle {
  getContent(): string;
  setContent(markdown: string): void;
  focus(): void;
  /** F4：当前可见行 → 标题序号（无标题返回 -1）。 */
  getActiveHeadingOrder(headings: readonly Pick<LocalMarkdownOutlineHeading, "line">[]): number;
  /** F4：跳到 Markdown 第 line 行（标题文字行）。 */
  jumpToHeading(order: number, line: number): void;
}

export interface SourceMarkdownEditorProps {
  initialContent: string;
  onSaveRequest: () => void;
  onToggleSourceMode: () => void;
  onDocChange?: () => void;
  onStats?: (stats: LocalMarkdownStats) => void;
  onMarkdownChange?: (markdown: string) => void;
  findQuery?: string;
  findActiveIndex?: number;
  onFindMatches?: (report: FindMatchReport) => void;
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
  const markdownChangeRef = useRef(props.onMarkdownChange);
  const onFindMatchesRef = useRef(props.onFindMatches);
  const lastFindReportRef = useRef("");
  const statsTimerRef = useRef<number | null>(null);
  const markdownTimerRef = useRef<number | null>(null);
  saveRef.current = props.onSaveRequest;
  toggleRef.current = props.onToggleSourceMode;
  docChangeRef.current = props.onDocChange;
  statsRef.current = props.onStats;
  markdownChangeRef.current = props.onMarkdownChange;
  onFindMatchesRef.current = props.onFindMatches;

  const reportFind = useCallback((state: SourceFindState | null | undefined) => {
    const report = sourceFindReport(state);
    const key = report.count + ":" + (report.truncated ? "1" : "0");
    if (lastFindReportRef.current === key) return;
    lastFindReportRef.current = key;
    onFindMatchesRef.current?.(report);
  }, []);

  useImperativeHandle(ref, () => ({
    getContent: () => viewRef.current?.state.doc.toString() ?? initialContentRef.current,
    setContent: (markdown: string) => {
      const view = viewRef.current;
      if (!view) { initialContentRef.current = markdown; return; }
      if (view.state.doc.toString() === markdown) return;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: markdown } });
    },
    focus: () => viewRef.current?.focus(),
    getActiveHeadingOrder: (headings) => {
      const view = viewRef.current;
      if (!view) return -1;
      let topLine = 1;
      try {
        const topPos = view.lineBlockAtHeight(Math.max(0, view.scrollDOM.scrollTop + 48)).from;
        topLine = view.state.doc.lineAt(topPos).number;
      } catch { topLine = 1; }
      return activeOutlineIndexByLine(headings, topLine);
    },
    jumpToHeading: (_order: number, line: number) => {
      const view = viewRef.current;
      if (!view) return;
      const safeLine = Math.max(1, Math.min(view.state.doc.lines, line));
      const target = view.state.doc.line(safeLine);
      view.dispatch({ selection: { anchor: target.from }, effects: EditorView.scrollIntoView(target.from, { y: "start", yMargin: 64 }) });
    },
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
        ...sourceFindExtensions,
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          docChangeRef.current?.();
          reportFind(update.state.field(sourceFindField));
          if (markdownTimerRef.current !== null) window.clearTimeout(markdownTimerRef.current);
          markdownTimerRef.current = window.setTimeout(() => {
            markdownTimerRef.current = null;
            const current = viewRef.current;
            if (current) markdownChangeRef.current?.(current.state.doc.toString());
          }, 200);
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
    reportFind(view.state.field(sourceFindField));
    return () => {
      if (statsTimerRef.current !== null) { window.clearTimeout(statsTimerRef.current); statsTimerRef.current = null; }
      if (markdownTimerRef.current !== null) { window.clearTimeout(markdownTimerRef.current); markdownTimerRef.current = null; }
      view.destroy();
      viewRef.current = null;
    };
  }, [reportFind]);

  // F3：把工作区查找状态推给 CodeMirror（装饰高亮 + 滚动到当前命中）；两态切换时同一查询自动重新定位。
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const next = updateSourceFind(view, { query: props.findQuery ?? "", activeIndex: props.findActiveIndex ?? 0 });
    reportFind(next);
    if ((props.findQuery ?? "") && next.matches.length > 0) {
      const active = next.matches[Math.min(next.activeIndex, next.matches.length - 1)];
      if (active) view.dispatch({ effects: EditorView.scrollIntoView(active.from, { y: "center" }) });
    }
  }, [props.findQuery, props.findActiveIndex, reportFind]);

  return <div ref={hostRef} className="mdstudio-source-editor" data-testid="md-source" />;
});

export const SourceMarkdownEditor = SourceMarkdownEditorInner;
SourceMarkdownEditor.displayName = "SourceMarkdownEditor";
