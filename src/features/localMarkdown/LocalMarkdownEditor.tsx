/**
 * 本地 Markdown 编辑器（261229）：
 * - 所见即所得：Milkdown Crepe（ProseMirror + remark，MIT），渲染/行内样式/表格/选区由成熟引擎负责；
 * - 源码：CodeMirror 6，只做纯源码编辑与语法高亮；
 * - 文档统一走 preserveSource：未编辑的内容保存时逐字节保留，只重写真正改动的块；
 * - 只负责编辑体验，文件读写/保存策略仍由 LocalMarkdownWorkspace 负责。
 */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState, type ForwardedRef } from "react";
import { Crepe, type CrepeLocale } from "@milkdown/crepe";
import { editorViewCtx, type Editor } from "@milkdown/kit/core";
import "./crepe-vendor.css";
import "./localMarkdownCodeBlock.css";
import { localCodeBlockTheme } from "./localCodeBlockTheme";
import { SourceMarkdownEditor, type SourceMarkdownEditorHandle } from "./SourceMarkdownEditor";
import { countMarkdownStats, createDocChangeGate, errorMessage, readFileAsDataUrl, type LocalMarkdownStats } from "./markdownEditorUtils";
import { calloutBlock } from "./calloutBlock";
import { LocalMarkdownFloatingToolbar, LocalMarkdownTopBar } from "./LocalMarkdownToolbar";
import { configureLocalMdBlockHandle } from "./LocalMarkdownBlockHandle";
import { LocalMarkdownSlashMenu } from "./LocalMarkdownSlashMenu";
import { createLocalMdSlashPlugin, type LocalMdSlashTrigger } from "./localSlashPlugin";
import { pickAndInsertLocalImages, type LocalMdImageInsertTarget } from "./localImageInsert";
import type { EditorView } from "@milkdown/kit/prose/view";
import { inlineFormatMarks } from "./inlineFormatMarks";
import { obsidianSyntax, restoreObsidianSource } from "./obsidianSyntax";
import { createRemoteImageImportPlugin } from "./remoteImageImport";
import type { RemoteImageRetryGate } from "./remoteImageImport";
import type { FindMatchReport } from "./find";
import { createLocalMdFindPlugin, localMdFindReport, readLocalMdFind, updateLocalMdFind, type LocalMdFindPluginState } from "./proseFind";
import { activeOutlineIndexByTops, type LocalMarkdownOutlineHeading } from "./outline";

export type { LocalMarkdownStats };

export interface LocalMarkdownEditorHandle {
  /** 返回完整 Markdown 原文（WYSIWYG 经 preserveSource 只改写变更块）。 */
  getContent(): string;
  /** 用新的 Markdown 替换当前正文（仅用于保存时把 data:image 外置成 assets 后的同步；保留选区/可撤销）。 */
  setContent(markdown: string): void;
  focus(): void;
  /** F4：当前可见标题序号（渲染态按标题 DOM 顶部，源码态按可见行；无标题返回 -1）。 */
  getActiveHeadingOrder(headings: readonly Pick<LocalMarkdownOutlineHeading, "line">[]): number;
  /** F4：跳到第 order 个标题（源码态用 Markdown 行号 line）。 */
  jumpToHeading(order: number, line: number): void;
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
  /** F4：正文变更时回传 Markdown（源码态节流后回传；渲染态随 markdownUpdated）。 */
  onMarkdownChange?: (markdown: string) => void;
  /** F3：文内查找（渲染态与源码态共用）；query 为空表示未查找 / 清空高亮。 */
  findQuery?: string;
  findActiveIndex?: number;
  onFindMatches?: (report: FindMatchReport) => void;
  onError?: (message: string) => void;
  /** 代码块复制成功（Lakex viewer 同款反馈）：由宿主展示轻提示；不改变复制内容。 */
  onCopyCode?: (code: string) => void;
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


/**
 * Crepe ImageBlock 的自定义图标槽（图片占位 / 上传 / 说明）：换成 Lakex 图标体系（与工具栏/块菜单同源），
 * 不用 Crepe 默认的 Material 风格 SVG / emoji。直接选择图片后占位只在极端路径（源码手写 ![]()）出现。
 */
const LAKEX_IMAGE_BLOCK_ICON = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 256 256'><path d='M197 27c17.673 0 32 14.327 32 32v138c0 17.673-14.327 32-32 32H59c-17.673 0-32-14.327-32-32V59c0-17.673 14.327-32 32-32h138Zm0 20H59c-6.525 0-11.834 5.209-11.996 11.695L47 59v138c0 6.525 5.209 11.834 11.695 11.996L59 209h138c6.525 0 11.834-5.209 11.996-11.695L209 197V59c0-6.525-5.209-11.834-11.695-11.996L197 47Z' fill='currentColor' fill-rule='evenodd'></path><path d='M64.983 134.434c5.322-7.419 15.65-9.118 23.07-3.796a16.532 16.532 0 0 1 3.503 3.401l.292.395 23.388 32.6c3.219 4.488 2.19 10.736-2.297 13.955-4.407 3.162-10.512 2.226-13.779-2.06l-.175-.236-20.57-28.672-32.289 45.01c-3.162 4.407-9.245 5.477-13.712 2.464l-.242-.168c-4.408-3.162-5.478-9.245-2.465-13.713l.168-.242 35.108-48.938Z' fill='currentColor' fill-rule='evenodd'></path><path d='M143.578 105.01c5.33-7.412 15.66-9.101 23.073-3.771a16.532 16.532 0 0 1 3.481 3.38l.29.391 56.34 78.353c3.225 4.484 2.204 10.733-2.28 13.957-4.404 3.167-10.51 2.238-13.782-2.044l-.175-.237L157 120.602l-41.771 58.1c-3.167 4.403-9.25 5.467-13.715 2.45l-.242-.17c-4.404-3.166-5.468-9.25-2.45-13.714l.168-.242 44.587-62.015ZM99.826 104c7.732 0 14-6.268 14-14s-6.268-14-14-14-14 6.268-14 14 6.268 14 14 14Z' fill='currentColor' fill-rule='evenodd'></path></svg>";
const LAKEX_CAPTION_ICON = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1024 1024'><path d='M853.333 159.289v102.4a22.756 22.756 0 0 1-22.755 22.755h-34.134a22.756 22.756 0 0 1-22.755-22.755v-68.324l-221.924-.057v637.27h108.146c12.516 0 22.756 10.24 22.756 22.755v34.134a22.756 22.756 0 0 1-22.756 22.755H364.09a22.756 22.756 0 0 1-22.756-22.755v-34.134c0-12.515 10.24-22.755 22.756-22.755h108.03l.057-637.27-221.924.057v68.324a22.756 22.756 0 0 1-22.698 22.755h-34.134a22.756 22.756 0 0 1-22.755-22.755v-102.4a45.511 45.511 0 0 1 45.51-45.511h591.645a45.511 45.511 0 0 1 45.511 45.51z' fill='currentColor' fill-rule='evenodd'></path></svg>";
const LAKEX_IMAGE_CONFIRM_ICON = "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1024 1024'><path d='M884.992 216.768a44.032 44.032 0 0 1 66.624 57.024l-4.608 5.44-532.672 528a44.032 44.032 0 0 1-56.512 4.608l-5.44-4.608L77.056 534.4a43.968 43.968 0 0 1 56.448-67.2l5.44 4.608L383.296 713.92l501.76-497.28-.064.128z' fill='currentColor' fill-rule='evenodd'></path></svg>";

interface WysiwygHandle {
  getContent(): string;
  setContent(markdown: string): void;
  focus(): void;
  getActiveHeadingOrder(): number;
  jumpToHeading(order: number): void;
}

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
  const onCopyCodeRef = useRef(props.onCopyCode);
  const remoteImageGateRef = useRef(props.remoteImageGate);
  const onDocChangeRef = useRef(props.onDocChange);
  const onStatsRef = useRef(props.onStats);
  const onMarkdownChangeRef = useRef(props.onMarkdownChange);
  const onFindMatchesRef = useRef(props.onFindMatches);
  const findQueryRef = useRef(props.findQuery ?? "");
  const findActiveIndexRef = useRef(props.findActiveIndex ?? 0);
  const lastFindReportRef = useRef("");
  const onErrorRef = useRef(props.onError);
  const statsTimerRef = useRef<number | null>(null);
  const focusPendingRef = useRef(false);
  /** 编辑器 ready 之前插件已替换远程图片 src：ready 后补发一次内容变更通知，确保初扫也能触发保存。 */
  const replacedBeforeReadyRef = useRef(false);
  const [toolbarEditor, setToolbarEditor] = useState<Editor | null>(null);
  const [toolbarVersion, setToolbarVersion] = useState(0);
  /** 261231 第四轮：`/` 斜杠菜单锚点与目标块（null = 关闭）。 */
  const [slashMenu, setSlashMenu] = useState<LocalMdSlashTrigger | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  resolveImageRef.current = props.resolveImage;
  importImageRef.current = props.importImage;
  importRemoteImageRef.current = props.importRemoteImage;
  onRemoteImageErrorRef.current = props.onRemoteImageError;
  onCopyCodeRef.current = props.onCopyCode;
  remoteImageGateRef.current = props.remoteImageGate;
  onDocChangeRef.current = props.onDocChange;
  onStatsRef.current = props.onStats;
  onMarkdownChangeRef.current = props.onMarkdownChange;
  onFindMatchesRef.current = props.onFindMatches;
  findQueryRef.current = props.findQuery ?? "";
  findActiveIndexRef.current = props.findActiveIndex ?? 0;
  onErrorRef.current = props.onError;

  const closeSlashMenu = useCallback((refocus = true) => {
    setSlashMenu(null);
    if (!refocus) return;
    window.setTimeout(() => { try { viewRef.current?.focus(); } catch { /* 编辑器已销毁 */ } }, 0);
  }, []);

  /**
   * 图片直选：`+` 面板（auto：空块替换、非空块插到后面）/ `/` 与块菜单（显式块位置）/ 块菜单「在下方添加」。
   * 走既有 importImage → local_md_import_asset；取消/失败不产生空图片占位。
   */
  const pickImages = (target: LocalMdImageInsertTarget = { mode: "auto" }): void => {
    const crepe = crepeRef.current;
    if (!crepe || !readyRef.current) return;
    try {
      crepe.editor.action((ctx) => {
        void pickAndInsertLocalImages({
          ctx,
          importImage: (file) => (importImageRef.current ? importImageRef.current(file) : readFileAsDataUrl(file)),
          target,
        }).finally(() => {
          try { viewRef.current?.focus(); } catch { /* 编辑器已销毁 */ }
        });
      });
    } catch { /* 编辑器销毁竞态 */ }
  };

  const scheduleStats = useCallback((markdown: string) => {
    if (statsTimerRef.current !== null) window.clearTimeout(statsTimerRef.current);
    statsTimerRef.current = window.setTimeout(() => {
      statsTimerRef.current = null;
      onStatsRef.current?.(countMarkdownStats(markdown));
    }, 160);
  }, []);
  /** 把渲染态查找命中数报告给工作区（按 count+truncated 去重，避免无谓重渲染）。 */
  const reportFindFromEditor = useCallback((editor: Editor) => {
    try {
      const view = editor.action((ctx) => ctx.get(editorViewCtx));
      const report = localMdFindReport(readLocalMdFind(view.state));
      const key = report.count + ":" + (report.truncated ? "1" : "0");
      if (lastFindReportRef.current === key) return;
      lastFindReportRef.current = key;
      onFindMatchesRef.current?.(report);
    } catch { /* 创建/销毁竞态：下次查找更新仍会再报 */ }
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
    getActiveHeadingOrder: () => {
      const host = hostRef.current;
      if (!host) return -1;
      const headings = Array.from(host.querySelectorAll<HTMLElement>(".ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6"));
      if (headings.length === 0) return -1;
      const hostRect = host.getBoundingClientRect();
      return activeOutlineIndexByTops(headings.map((heading) => heading.getBoundingClientRect().top), hostRect.top + 64);
    },
    jumpToHeading: (order: number) => {
      const host = hostRef.current;
      if (!host) return;
      const headings = Array.from(host.querySelectorAll<HTMLElement>(".ProseMirror h1, .ProseMirror h2, .ProseMirror h3, .ProseMirror h4, .ProseMirror h5, .ProseMirror h6"));
      const target = headings[order];
      if (!target) return;
      const hostRect = host.getBoundingClientRect();
      host.scrollTop += target.getBoundingClientRect().top - hostRect.top - 64;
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
            [Crepe.Feature.CodeMirror]: {
              theme: localCodeBlockTheme,
              // 复制按钮本身由 Crepe 写剪贴板；成功后再通知宿主给轻提示（Lakex viewer「复制成功」同口径）。
              onCopy: (text: string) => { onCopyCodeRef.current?.(text); },
            },
            // 261231 第四轮：`/` 菜单完全由 LocalMarkdownSlashMenu 接管（自带触发 + Lakex SearchCardMenu 面板）。
            // 关掉 Crepe 默认的文本/列表/高级分组并给一个空 renderMenu：Crepe 的 SlashProvider 仍做定位/监听但
            // 不渲染任何内容、分组筛到 0 会自动 hide；localMarkdown.css 同时把 .milkdown-slash-menu 兜底隐藏。
            [Crepe.Feature.BlockEdit]: {
              textGroup: null,
              listGroup: null,
              advancedGroup: null,
              componentGroup: null,
              renderMenu: () => ({ update: () => { /* 自有斜杠菜单接管 */ }, destroy: () => { /* 无 DOM */ } }),
            },
            [Crepe.Feature.ImageBlock]: {
              // 图片占位/上传/说明图标统一 Lakex（Crepe 默认是 Material SVG + emoji）。
              blockImageIcon: LAKEX_IMAGE_BLOCK_ICON,
              inlineImageIcon: LAKEX_IMAGE_BLOCK_ICON,
              blockCaptionIcon: LAKEX_CAPTION_ICON,
              blockConfirmButton: LAKEX_IMAGE_CONFIRM_ICON,
              inlineConfirmButton: LAKEX_IMAGE_CONFIRM_ICON,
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
        // 文内查找插件随首次创建一起注册（初始查询来自挂载时 props；后续由 updateLocalMdFind 推送）。
        const findPlugin = createLocalMdFindPlugin({ query: findQueryRef.current, activeIndex: findActiveIndexRef.current });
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
        const slashPlugin = createLocalMdSlashPlugin((trigger) => {
          if (!disposedRef.current) setSlashMenu(trigger);
        });
        crepe.editor.use([
          ...obsidianSyntax,
          ...inlineFormatMarks,
          ...calloutBlock,
          ...(remoteImagePlugin ? [remoteImagePlugin] : []),
          findPlugin,
          slashPlugin,
        ]);
        // 覆盖 Crepe BlockEdit 自带句柄：保留 plugin-block 的悬停/选中/拖拽；
        // 句柄 UI 与块菜单换成 Lakex 风格 + quiet-md 交互（config 后于 feature 生效）。
        // 块菜单的「图片」优先走系统选择器直选（picker-first）；没有回调时退回旧的空图片块占位。
        crepe.editor.config((ctx) => configureLocalMdBlockHandle(ctx, { pickImages: (target) => pickImages(target) }));
        await crepe.create();
        if (disposedRef.current) {
          try { await crepe.destroy(); } catch { /* 已卸载 */ }
          return;
        }
        readyRef.current = true;
        try { viewRef.current = crepe.editor.action((ctx) => ctx.get(editorViewCtx)); } catch { viewRef.current = null; }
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
            onMarkdownChangeRef.current?.(markdown);
            const activeCrepe = crepeRef.current;
            if (activeCrepe && findQueryRef.current.trim()) reportFindFromEditor(activeCrepe.editor);
            scheduleStats(markdown);
          });
          const bumpToolbar = () => { if (!disposedRef.current) setToolbarVersion((value) => value + 1); };
          listener.updated(bumpToolbar);
          listener.selectionUpdated(bumpToolbar);
          listener.focus(bumpToolbar);
          listener.blur(bumpToolbar);
        });
        onStatsRef.current?.(countMarkdownStats(initialContentRef.current));
        reportFindFromEditor(crepe.editor);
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
      viewRef.current = null;
      setToolbarEditor(null);
      if (statsTimerRef.current !== null) { window.clearTimeout(statsTimerRef.current); statsTimerRef.current = null; }
      const current = crepe;
      if (crepeRef.current === current) crepeRef.current = null;
      if (current) { try { void current.destroy().catch(() => {}); } catch { /* ignore */ } }
    };
  }, [scheduleStats]);

  // F3：把工作区的查找状态推给 ProseMirror 插件，并把当前命中滚进可视区（不移动选区 / 不改正文）。
  useEffect(() => {
    const editor = toolbarEditor;
    if (!editor) return;
    let state: LocalMdFindPluginState | null = null;
    try {
      const view = editor.action((ctx) => ctx.get(editorViewCtx));
      state = updateLocalMdFind(view, { query: props.findQuery ?? "", activeIndex: props.findActiveIndex ?? 0 });
    } catch { state = null; }
    if (!state) return;
    const report = localMdFindReport(state);
    const key = report.count + ":" + (report.truncated ? "1" : "0");
    if (lastFindReportRef.current !== key) {
      lastFindReportRef.current = key;
      onFindMatchesRef.current?.(report);
    }
    if ((props.findQuery ?? "") && state.matches.length > 0) {
      window.setTimeout(() => {
        const host = hostRef.current;
        if (!host) return;
        const active = host.querySelector<HTMLElement>(".mdstudio-find-match--current");
        if (!active) return;
        const hostRect = host.getBoundingClientRect();
        const rect = active.getBoundingClientRect();
        if (rect.top < hostRect.top + 72 || rect.bottom > hostRect.bottom - 32) {
          host.scrollTop += rect.top - hostRect.top - hostRect.height / 2;
        }
      }, 0);
    }
  }, [toolbarEditor, props.findQuery, props.findActiveIndex]);

  // F3 查找开始（或在查找中）时关闭斜杠菜单，避免两个面板叠在一起；Esc/点外仍由 Overlay 负责。
  useEffect(() => {
    if ((props.findQuery ?? "").trim()) setSlashMenu(null);
  }, [props.findQuery]);

  return (
    <div className="mdstudio-wysiwyg-shell">
      <LocalMarkdownTopBar editor={toolbarEditor} version={toolbarVersion} hostRef={hostRef} onPickImages={() => pickImages({ mode: "auto" })} />
      <div ref={hostRef} className="mdstudio-wysiwyg" data-testid="md-wysiwyg" />
      <LocalMarkdownFloatingToolbar editor={toolbarEditor} version={toolbarVersion} hostRef={hostRef} />
      {slashMenu && toolbarEditor && (
        <LocalMarkdownSlashMenu
          editor={toolbarEditor}
          at={slashMenu.at}
          blockPos={slashMenu.blockPos}
          onClose={closeSlashMenu}
          onPickImages={(pos) => pickImages({ mode: "replace", pos })}
        />
      )}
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
    getActiveHeadingOrder: (headings) => (sourceMode ? sourceRef.current?.getActiveHeadingOrder(headings) : wysiwygRef.current?.getActiveHeadingOrder()) ?? -1,
    jumpToHeading: (order: number, line: number) => {
      if (sourceMode) sourceRef.current?.jumpToHeading(order, line);
      else wysiwygRef.current?.jumpToHeading(order);
    },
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
        onMarkdownChange={props.onMarkdownChange}
        findQuery={props.findQuery}
        findActiveIndex={props.findActiveIndex}
        onFindMatches={props.onFindMatches}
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
      onMarkdownChange={props.onMarkdownChange}
      findQuery={props.findQuery}
      findActiveIndex={props.findActiveIndex}
      onFindMatches={props.onFindMatches}
      onError={props.onError}
    />
  );
});
LocalMarkdownEditor.displayName = "LocalMarkdownEditor";
