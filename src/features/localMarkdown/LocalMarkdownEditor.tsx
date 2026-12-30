/**
 * 本地 Markdown 编辑器（261229）：
 * - 所见即所得：Milkdown Crepe（ProseMirror + remark，MIT），渲染/行内样式/表格/选区由成熟引擎负责；
 * - 源码：CodeMirror 6，只做纯源码编辑与语法高亮；
 * - 文档统一走 preserveSource：未编辑的内容保存时逐字节保留，只重写真正改动的块；
 * - 只负责编辑体验，文件读写/保存策略仍由 LocalMarkdownWorkspace 负责。
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ForwardedRef } from "react";
import { Crepe, type CrepeLocale } from "@milkdown/crepe";
import type { Editor } from "@milkdown/kit/core";
import "./crepe-vendor.css";
import { SourceMarkdownEditor, type SourceMarkdownEditorHandle } from "./SourceMarkdownEditor";
import { countMarkdownStats, createDocChangeGate, errorMessage, readFileAsDataUrl, type LocalMarkdownStats } from "./markdownEditorUtils";
import { calloutBlock } from "./calloutBlock";
import { LocalMarkdownFloatingToolbar, LocalMarkdownTopBar } from "./LocalMarkdownToolbar";
import { configureLocalMdBlockHandle } from "./LocalMarkdownBlockHandle";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax, restoreObsidianSource } from "./obsidianSyntax";
import { createRemoteImageImportPlugin } from "./remoteImageImport";
import type { RemoteImageRetryGate } from "./remoteImageImport";

export type { LocalMarkdownStats };

export interface LocalMarkdownEditorHandle {
  /** 返回完整 Markdown 原文（WYSIWYG 经 preserveSource 只改写变更块）。 */
  getContent(): string;
  /** 用新的 Markdown 替换当前正文（仅用于保存时把 data:image 外置成 assets 后的同步；保留选区/可撤销）。 */
  setContent(markdown: string): void;
  focus(): void;
}

export interface LocalMarkdownEditorProps {
  /** 首次挂载时的正文；换文件/重载由父级改 key 重新挂载。 */
  initialContent: string;
  sourceMode: boolean;
  /** 当前文件引用的本地图片 → data URL（注入；不依赖网络/服务）。 */
  resolveImage: (url: string) => Promise<string | null>;
  /** 粘贴/拖入图片时保存到本地目录并返回相对路径；未提供时退化为 data URL。 */
  importImage?: (file: File) => Promise<string>;
  /** 粘贴/打开含远程图片的内容时自动下载到本地目录并返回相对路径（复用 Lakex 下载链路）。 */
  importRemoteImage?: (url: string, alt?: string) => Promise<string>;
  /** 远程图片自动下载失败时的提示文案。 */
  onRemoteImageError?: (message: string) => void;
  /** 与工作区保存兜底共享的失败冷却闸；缺省由插件自建（同一 URL 失败后 30s 内不重试）。 */
  remoteImageGate?: RemoteImageRetryGate;
  onSaveRequest: () => void;
  onToggleSourceMode: () => void;
  onDocChange?: () => void;
  onStats?: (stats: LocalMarkdownStats) => void;
  onError?: (message: string) => void;
}

const CREPE_LOCALE_ZH: Partial<CrepeLocale> = {
  "common.confirm": "确定",
  "placeholder.text": "输入内容…",
  "format.bold": "加粗",
  "format.italic": "斜体",
  "format.strikethrough": "删除线",
  "format.inlineCode": "行内代码",
  "format.inlineMath": "行内公式",
  "format.link": "链接",
  "format.footnote": "脚注",
  "block.paragraph": "正文",
  "block.heading1": "标题 1",
  "block.heading2": "标题 2",
  "block.heading3": "标题 3",
  "block.heading4": "标题 4",
  "block.heading5": "标题 5",
  "block.heading6": "标题 6",
  "block.quote": "引用",
  "block.divider": "分隔线",
  "block.bulletList": "无序列表",
  "block.orderedList": "有序列表",
  "block.taskList": "待办列表",
  "block.image": "图片",
  "block.table": "表格",
  "block.codeBlock": "代码块",
  "block.mathBlock": "公式块",
  "block.diagram": "图表",
  "block.frontmatter": "文档属性",
  "slashMenu.textGroup": "文本",
  "slashMenu.listGroup": "列表",
  "slashMenu.advancedGroup": "高级",
  "slashMenu.text": "正文",
  "slashMenu.bulletList": "无序列表",
  "slashMenu.orderedList": "有序列表",
  "slashMenu.taskList": "待办列表",
  "slashMenu.codeBlock": "代码块",
  "slashMenu.math": "公式",
  "blockHandle.add": "添加块",
  "link.placeholder": "粘贴链接…",
  "link.copy": "复制链接",
  "link.edit": "编辑链接",
  "link.remove": "移除链接",
  "image.upload": "上传",
  "image.uploadFile": "上传图片",
  "image.pasteLink": "或粘贴链接",
  "image.caption": "图片说明",
  "code.searchLanguage": "搜索语言",
  "code.noResult": "无匹配",
  "code.noLanguage": "纯文本",
  "code.copy": "复制",
  "code.edit": "编辑",
  "code.hide": "收起",
  "code.preview": "预览",
  "code.previewLoading": "加载中…",
  "table.addRow": "添加行",
  "table.addColumn": "添加列",
  "table.deleteRow": "删除行",
  "table.deleteColumn": "删除列",
  "table.alignLeft": "左对齐",
  "table.alignCenter": "居中对齐",
  "table.alignRight": "右对齐",
  "frontmatter.source": "源码",
  "frontmatter.empty": "暂无属性",
  "frontmatter.addProperty": "添加属性",
  "frontmatter.propertyName": "属性名",
  "frontmatter.removeProperty": "移除 {key}",
  "frontmatter.renameProperty": "重命名 {key}",
  "frontmatter.moveProperty": "移动 {key}",
  "frontmatter.type.text": "文本",
  "frontmatter.type.number": "数字",
  "frontmatter.type.checkbox": "复选框",
  "frontmatter.type.date": "日期",
  "frontmatter.type.datetime": "日期时间",
  "frontmatter.type.list": "列表",
  "frontmatter.addItem": "添加项",
  "frontmatter.removeItem": "移除 {item}",
  "frontmatter.listItem": "第 {index} 项",
  "frontmatter.added": "已添加 {key}",
  "frontmatter.removed": "已移除 {key}",
  "frontmatter.emptyName": "请输入名称",
  "frontmatter.duplicateName": "已存在同名属性",
  "frontmatter.invalidNumber": "请输入数字",
  "frontmatter.invalidDate": "请输入完整日期",
  "frontmatter.writeFailed": "此改动无法精确写回，请切到源码编辑",
  "frontmatter.flowDatetime": "该属性无法用表格表示日期时间，请切到源码编辑",
  "frontmatter.changed": "该值已在别处修改，按 Enter 保留你的输入，或按 Esc 查看新值",
};

interface WysiwygHandle { getContent(): string; setContent(markdown: string): void; focus(): void; }

const WysiwygMarkdownEditor = forwardRef<WysiwygHandle, Omit<LocalMarkdownEditorProps, "sourceMode">>(function WysiwygMarkdownEditor(props, ref: ForwardedRef<WysiwygHandle>) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const crepeRef = useRef<Crepe | null>(null);
  const readyRef = useRef(false);
  const disposedRef = useRef(false);
  const latestRef = useRef(props.initialContent);
  const initialContentRef = useRef(props.initialContent);
  const resolveImageRef = useRef(props.resolveImage);
  const importImageRef = useRef(props.importImage);
  const importRemoteImageRef = useRef(props.importRemoteImage);
  const onRemoteImageErrorRef = useRef(props.onRemoteImageError);
  const remoteImageGateRef = useRef(props.remoteImageGate);
  const onDocChangeRef = useRef(props.onDocChange);
  const onStatsRef = useRef(props.onStats);
  const onErrorRef = useRef(props.onError);
  const statsTimerRef = useRef<number | null>(null);
  const focusPendingRef = useRef(false);
  /** 编辑器 ready 之前插件已替换远程图片 src：ready 后补发一次内容变更通知，确保初扫也能触发保存。 */
  const replacedBeforeReadyRef = useRef(false);
  const [toolbarEditor, setToolbarEditor] = useState<Editor | null>(null);
  const [toolbarVersion, setToolbarVersion] = useState(0);
  resolveImageRef.current = props.resolveImage;
  importImageRef.current = props.importImage;
  importRemoteImageRef.current = props.importRemoteImage;
  onRemoteImageErrorRef.current = props.onRemoteImageError;
  remoteImageGateRef.current = props.remoteImageGate;
  onDocChangeRef.current = props.onDocChange;
  onStatsRef.current = props.onStats;
  onErrorRef.current = props.onError;

  const scheduleStats = useCallback((markdown: string) => {
    if (statsTimerRef.current !== null) window.clearTimeout(statsTimerRef.current);
    statsTimerRef.current = window.setTimeout(() => {
      statsTimerRef.current = null;
      onStatsRef.current?.(countMarkdownStats(markdown));
    }, 160);
  }, []);

  useImperativeHandle(ref, () => ({
    getContent: () => {
      const crepe = crepeRef.current;
      if (crepe && readyRef.current) {
        try { return restoreObsidianSource(crepe.getMarkdown()); } catch { /* 创建/销毁竞态时退回最后一次已知内容 */ }
      }
      return restoreObsidianSource(latestRef.current);
    },
    setContent: (markdown: string) => {
      latestRef.current = markdown;
      const crepe = crepeRef.current;
      if (crepe && readyRef.current) {
        try { crepe.setMarkdown(markdown); } catch { /* 创建/销毁竞态时留给下次 getContent 退回 latestRef */ }
      }
    },
    focus: () => {
      const editable = hostRef.current?.querySelector<HTMLElement>(".ProseMirror");
      if (editable) editable.focus();
      else focusPendingRef.current = true;
    },
  }), []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    disposedRef.current = false;
    readyRef.current = false;
    let crepe: Crepe | null = null;
    void (async () => {
      try {
        crepe = new Crepe({
          root: host,
          defaultValue: initialContentRef.current,
          preserveSource: true,
          theme: "frame",
          ariaLabel: "Markdown 编辑器",
          locale: CREPE_LOCALE_ZH,
          features: {
            // 顶部/浮动工具栏由 LocalMarkdownToolbar 自绘（样式与顺序对齐 Lakex）。
            [Crepe.Feature.TopBar]: false,
            [Crepe.Feature.Toolbar]: false,
            // 保留 gapcursor / drop indicator：块拖拽时显示落点线；virtual 光标关闭，不改变现有输入观感。
            [Crepe.Feature.Cursor]: true,
            [Crepe.Feature.Mermaid]: false,
            [Crepe.Feature.AI]: false,
            [Crepe.Feature.Mdx]: false,
          },
          featureConfigs: {
            [Crepe.Feature.ImageBlock]: {
              proxyDomURL: async (url: string) => {
                if (!url) return url;
                if (/^(https?:|data:|blob:)/i.test(url)) return url;
                const resolved = await resolveImageRef.current(url).catch(() => null);
                return resolved ?? url;
              },
              onUpload: async (file: File) => {
                const importImage = importImageRef.current;
                if (importImage) return importImage(file);
                return readFileAsDataUrl(file);
              },
            },
            [Crepe.Feature.Placeholder]: { text: "开始写点什么…" },
            [Crepe.Feature.Cursor]: { virtual: false, width: 2, color: "var(--lake-accent)" },
          },
        });
        crepeRef.current = crepe;
        // 顺序：Obsidian 文本语法 → 行内格式（颜色/下划线/上下标）→ Callout 块 → 远程图片自动下载；
        // Callout 放在行内格式之后，避免 inlineFormatMarks 把 Callout 的子块当行内兄弟处理。
        // 远程图片插件只在宿主提供下载回调时启用（无回调的嵌入/测试保持原行为）。
        const remoteImagePlugin = importRemoteImageRef.current
          ? createRemoteImageImportPlugin({
              importRemote: (url, alt) => {
                const importRemoteImage = importRemoteImageRef.current;
                if (!importRemoteImage) throw new Error("未配置网络图片下载");
                return importRemoteImage(url, alt);
              },
              onError: (message) => { if (!disposedRef.current) onRemoteImageErrorRef.current?.(message); },
              gate: remoteImageGateRef.current,
              onReplaced: () => {
                if (disposedRef.current) return;
                if (!readyRef.current) { replacedBeforeReadyRef.current = true; return; }
                const currentCrepe = crepeRef.current;
                if (currentCrepe) {
                  try {
                    const markdown = currentCrepe.getMarkdown();
                    latestRef.current = markdown;
                    scheduleStats(markdown);
                  } catch { /* 创建/销毁竞态：下次 getContent 仍会从 Crepe 取 */ }
                }
                onDocChangeRef.current?.();
              },
            })
          : null;
        crepe.editor.use([
          ...obsidianSyntax,
          ...inlineFormatMarks,
          ...calloutBlock,
          ...(remoteImagePlugin ? [remoteImagePlugin] : []),
        ]);
        // 覆盖 Crepe BlockEdit 自带句柄：保留 plugin-block 的悬停/选中/拖拽与 slash 菜单，
        // 句柄 UI 与块菜单换成 Lakex 风格 + quiet-md 交互（config 后于 feature 生效）。
        crepe.editor.config(configureLocalMdBlockHandle);
        await crepe.create();
        if (disposedRef.current) {
          try { await crepe.destroy(); } catch { /* 已卸载 */ }
          return;
        }
        readyRef.current = true;
        latestRef.current = initialContentRef.current;
        if (replacedBeforeReadyRef.current) {
          replacedBeforeReadyRef.current = false;
          try {
            const markdown = crepe.getMarkdown();
            latestRef.current = markdown;
            scheduleStats(markdown);
          } catch { /* 初扫替换后序列化失败时保留初始内容，后续编辑仍会触发 markdownUpdated */ }
          onDocChangeRef.current?.();
        }
        const shouldNotifyDocChange = createDocChangeGate(initialContentRef.current);
        if (!disposedRef.current) {
          setToolbarEditor(crepe.editor);
          setToolbarVersion((value) => value + 1);
        }
        crepe.on((listener) => {
          listener.markdownUpdated((_ctx, markdown) => {
            if (disposedRef.current) return;
            latestRef.current = markdown;
            if (shouldNotifyDocChange(markdown)) onDocChangeRef.current?.();
            scheduleStats(markdown);
          });
          const bumpToolbar = () => { if (!disposedRef.current) setToolbarVersion((value) => value + 1); };
          listener.updated(bumpToolbar);
          listener.selectionUpdated(bumpToolbar);
          listener.focus(bumpToolbar);
          listener.blur(bumpToolbar);
        });
        onStatsRef.current?.(countMarkdownStats(initialContentRef.current));
        if (focusPendingRef.current) {
          focusPendingRef.current = false;
          host.querySelector<HTMLElement>(".ProseMirror")?.focus();
        }
      } catch (error) {
        if (!disposedRef.current) onErrorRef.current?.(errorMessage(error));
      }
    })();
    return () => {
      disposedRef.current = true;
      readyRef.current = false;
      setToolbarEditor(null);
      if (statsTimerRef.current !== null) { window.clearTimeout(statsTimerRef.current); statsTimerRef.current = null; }
      const current = crepe;
      if (crepeRef.current === current) crepeRef.current = null;
      if (current) { try { void current.destroy().catch(() => {}); } catch { /* ignore */ } }
    };
  }, [scheduleStats]);

  return (
    <div className="mdstudio-wysiwyg-shell">
      <LocalMarkdownTopBar editor={toolbarEditor} version={toolbarVersion} hostRef={hostRef} />
      <div ref={hostRef} className="mdstudio-wysiwyg" data-testid="md-wysiwyg" />
      <LocalMarkdownFloatingToolbar editor={toolbarEditor} version={toolbarVersion} hostRef={hostRef} />
    </div>
  );
});

export const LocalMarkdownEditor = forwardRef<LocalMarkdownEditorHandle, LocalMarkdownEditorProps>(function LocalMarkdownEditor(props, ref) {
  const sourceRef = useRef<SourceMarkdownEditorHandle | null>(null);
  const wysiwygRef = useRef<WysiwygHandle | null>(null);
  const { initialContent, sourceMode } = props;
  useImperativeHandle(ref, () => ({
    getContent: () => (sourceMode ? sourceRef.current?.getContent() : wysiwygRef.current?.getContent()) ?? initialContent,
    setContent: (markdown: string) => {
      if (sourceMode) sourceRef.current?.setContent(markdown);
      else wysiwygRef.current?.setContent(markdown);
    },
    focus: () => { if (sourceMode) sourceRef.current?.focus(); else wysiwygRef.current?.focus(); },
  }), [initialContent, sourceMode]);
  if (sourceMode) {
    return (
      <SourceMarkdownEditor
        ref={sourceRef}
        initialContent={initialContent}
        onSaveRequest={props.onSaveRequest}
        onToggleSourceMode={props.onToggleSourceMode}
        onDocChange={props.onDocChange}
        onStats={props.onStats}
      />
    );
  }
  return (
    <WysiwygMarkdownEditor
      ref={wysiwygRef}
      initialContent={initialContent}
      resolveImage={props.resolveImage}
      importImage={props.importImage}
      importRemoteImage={props.importRemoteImage}
      onRemoteImageError={props.onRemoteImageError}
      remoteImageGate={props.remoteImageGate}
      onSaveRequest={props.onSaveRequest}
      onToggleSourceMode={props.onToggleSourceMode}
      onDocChange={props.onDocChange}
      onStats={props.onStats}
      onError={props.onError}
    />
  );
});
LocalMarkdownEditor.displayName = "LocalMarkdownEditor";
