/**
 * AI 写作 · 输入卡（261116 chat-demo 造型；对齐 AI 助手 261116 定稿）。
 *
 * 造型：**一张大圆角卡片**（--lake-chat-radius-composer / 0.5px 边 / 卡片阴影）=
 *   上方输入（无边框、`field-sizing: content` 自增高；**min 96px** 起步，纯对话区明显更大）
 *   + 底部一行控制：左 = 工具组药丸（深度思考开关 / 提示词 / 请选择文档），
 *     右 = 发送组：模型选择器（261231 第三轮追加布局修正：靠右、在附件左侧）+ 添加附件
 *     （Phase 1：从已选资料文档的图片里选）+ 圆形发送（生成中同格变停止）。
 *     窄宽度时右侧发送组先收缩、模型名省略（不换行），左侧工具组不收缩。
 *
 * **两端输入卡有意不同尺寸（261116 用户裁决）**：AI 写作 = 纯对话，卡片内距更大、textarea 最小 96px；
 * AI 助手 = 资料修改的轻对话，紧凑卡（textarea max 120）。这不是待统一的偏差，**后续不要再合并**。
 * 全部走 --lake-* 令牌（禁止颜色字面量）；发送圆形 32px 主色、disabled 走 --lake-disabled-opacity。
 *
 * 提示词库（261110 用户定稿）：点卡片 = 把该卡片的完整提示词**直接写进输入框**（可继续补充上下文），
 * 不再挂成 chip。chip 只保留给旧会话（历史里存过 promptText 的仍会显示并可移除）。
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUp, Brain, Check, ChevronDown, Feather, FileImage, FilePlus2, FileText, Paperclip, Settings2, Sparkles, Square, X } from "lucide-react";
import type { TreeNode } from "../../lib/types";
import { Menu, Popover } from "../../components/ui/Overlay";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";
import { FileKindIcon } from "../bitable/FileKindIcon";
import {
  aiWritingAttachmentKey,
  aiWritingModeCapabilities,
  isAiWritingLocalAttachment,
  type AiWritingAttachment,
  type AiWritingDocRef,
  type AiWritingMode,
} from "../../core/aiWriting";
import { aiWritingAttachmentLabel, aiWritingAttachmentPreviewUrl, aiWritingAttachmentUrl, aiWritingLocalImageUrl, formatAttachmentBytes } from "./aiWritingAttachments";
import { openImagePreview } from "../editor/imagePreview";
import { buildDocNotebookMap, buildDocTitleMap, docRefKey, toggleDocRef } from "./aiWritingDocs";
import { AI_WRITING_PROMPT_CARDS, type AiWritingPromptCard } from "./aiWritingPrompts";
import { AiPromptLibrary } from "./AiPromptLibrary";
import { AiDocPicker } from "./AiDocPicker";
import { AiImagePicker } from "./AiImagePicker";

export interface AiComposerProps {
  mode: AiWritingMode;
  input: string;
  busy: boolean;
  promptText: string | null;
  docRefs: readonly AiWritingDocRef[];
  /** 待发送附件（文档资产图片 / 本机文件；只随下一轮 user 消息；发送后由 controller 清空）。 */
  attachRefs: readonly AiWritingAttachment[];
  treeNodes: readonly TreeNode[];
  /** 当前供应商支持切换时才提供。 */
  thinking?: boolean;
  /** 当前供应商不支持深度思考（隐藏药丸不行；保留禁用药丸 + title 说明原因）。 */
  thinkingUnsupported?: boolean;
  /** 261231 第三轮：当前生效模型（会话覆盖 ?? 设置默认；空 = 未配置模型）。未传/无 onSelectModel 不渲染模型药丸。 */
  model?: string;
  /** 同供应商可选模型（controller 已合并静态兜底 + 懒加载 + 默认/当前值）。 */
  modelOptions?: readonly string[];
  /** 模型列表是否正在拉取（仅菜单内轻提示；失败静默回落静态列表）。 */
  modelListLoading?: boolean;
  /** 打开模型菜单时触发懒加载（controller 做缓存 + 在途去重）。 */
  onLoadModels?: () => void;
  /** 选择本次写作会话的模型覆盖（不自动发送、不改设置默认）。 */
  onSelectModel?: (model: string) => void;
  /** 模型菜单底部「管理模型…」→ 设置 → AI 助手。 */
  onOpenSettings?: () => void;
  /** A1：草稿恢复后提示「请重新添加附件」（附件不跨会话恢复）。 */
  attachRestoreHint?: boolean;
  /** A5：快捷改写 / 追问写入后聚焦输入框（值变化即触发一次）。 */
  focusSignal?: number;
  placeholder?: string;
  onInput: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onThinkingChange: (value: boolean) => void;
  onSetPrompt: (text: string | null) => void;
  onSetDocRefs: (refs: AiWritingDocRef[]) => void;
  onAddAttachments: (refs: readonly AiWritingAttachment[]) => void;
  onRemoveAttachment: (asset: AiWritingAttachment) => void;
  /** 主进程 dialog 选本机文件。 */
  onPickLocalFiles: () => void;
  /** 粘贴剪贴板图片。 */
  onPasteImages: (files: File[]) => void;
}

function promptTitleOf(promptText: string): string {
  const card = AI_WRITING_PROMPT_CARDS.find((item) => item.prompt === promptText);
  return card?.title ?? "提示词";
}

export function AiComposer({
  mode, input, busy, promptText, docRefs, attachRefs, treeNodes, thinking, thinkingUnsupported = false, model, modelOptions, modelListLoading = false, onLoadModels, onSelectModel, onOpenSettings, attachRestoreHint = false, focusSignal,
  placeholder = "从这里开始对话",
  onInput, onSend, onStop, onThinkingChange, onSetPrompt, onSetDocRefs, onAddAttachments, onRemoveAttachment, onPickLocalFiles, onPasteImages,
}: AiComposerProps) {

  const caps = aiWritingModeCapabilities(mode);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  /**
   * 气泡锚点 = **触发它的那个按钮**（用户 261111 报「提示词弹窗位置错误」：
   * 曾经锚到整张输入卡并居中，弹层飘在卡片中下方、和按钮对不上）。
   * 现在点哪个按钮就贴哪个按钮的左缘展开（放不下时由 usePopoverPosition 翻到上方）。
   */
  const [promptAnchor, setPromptAnchor] = useState<HTMLElement | null>(null);
  const [docAnchor, setDocAnchor] = useState<HTMLElement | null>(null);
  /** A4：已选资料 chip 展开的清单气泡（输入阶段只展示现有数据：篇名 / 类型 / 篇数 / 所在笔记本）。 */
  const [docChipAnchor, setDocChipAnchor] = useState<HTMLElement | null>(null);
  const docChipPop = usePopoverPosition({ open: Boolean(docChipAnchor), anchor: docChipAnchor, gap: 6, margin: 10, width: 360 });
  const docPillRef = useRef<HTMLButtonElement | null>(null);
  /** 261231 第三轮：模型选择器（与提示词同一行；菜单用既有 Overlay Menu + .ln-menu__item + 选中勾）。 */
  const [modelAnchor, setModelAnchor] = useState<HTMLElement | null>(null);
  const modelMenuPos = usePopoverPosition({ open: Boolean(modelAnchor), anchor: modelAnchor, gap: 6, margin: 10, width: 300 });
  const [attachAnchor, setAttachAnchor] = useState<HTMLElement | null>(null);
  /** 附件来源菜单（文档附件 / 本机文件）。 */
  const [attachMenuAnchor, setAttachMenuAnchor] = useState<HTMLElement | null>(null);
  const attachMenu = usePopoverPosition({ open: Boolean(attachMenuAnchor), anchor: attachMenuAnchor, gap: 6, margin: 10, width: 232 });
  /** 浏览文档附件时的文档选择，独立于参考资料。 */
  const [assetDocAnchor, setAssetDocAnchor] = useState<HTMLElement | null>(null);
  const [assetDoc, setAssetDoc] = useState<AiWritingDocRef | null>(null);
  const attachBtnRef = useRef<HTMLButtonElement | null>(null);
  /** 261116 P1-3：O(全树) 映射只在 treeNodes 变时重建（打字/切附件不再每键重算）。 */
  const docTitleById = useMemo(() => buildDocTitleMap(treeNodes), [treeNodes]);
  /** A4：所在笔记本（能从 tree 取则取）；同样只在 treeNodes 变时重建。 */
  const docNotebookById = useMemo(() => buildDocNotebookMap(treeNodes), [treeNodes]);
  /** 模型药丸文本与菜单项：始终包含当前选中值（防御 controller 未合并时的旧调用），去重保序。 */
  const modelDisplay = model?.trim() || "未配置模型";
  const menuModels = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const add = (value: unknown) => {
      if (typeof value !== "string") return;
      const trimmed = value.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      list.push(trimmed);
    };
    for (const item of modelOptions ?? []) add(item);
    add(model ?? "");
    return list;
  }, [modelOptions, model]);

  /** 打开模型菜单时懒加载同供应商模型；设置保存 / 供应商切换使回调身份变化时也会刷新。 */
  useEffect(() => {
    if (!modelAnchor) return;
    onLoadModels?.();
  }, [modelAnchor, onLoadModels]);
  /** 生成中关闭模型菜单（药丸本身同时禁用，与深度思考开关同口径）。 */
  useEffect(() => {
    if (busy) setModelAnchor(null);
  }, [busy]);

  /** A5：快捷改写 / 追问写入后把焦点交给输入框（不是点击即发送）。 */
  useEffect(() => {
    if (!focusSignal) return;
    const area = textareaRef.current;
    if (!area) return;
    area.focus();
    const end = area.value.length;
    try { area.setSelectionRange(end, end); } catch { /* 非输入元素/只读时忽略 */ }
  }, [focusSignal]);

  const canSend = input.trim().length > 0 && !busy;
  /**
   * 点提示词卡片 = 把完整提示词写进输入框（261110 用户定稿）：
   *  · 已有文字 ⇒ 换行追加，不覆盖用户已输入的内容；
   *  · 同时清掉 chip 里的旧提示词（否则同一条要求会在请求里出现两次）；
   *  · 关闭面板、聚焦输入框并把光标放到末尾，用户可以马上接着补上下文。
   */
  const pickPrompt = (card: AiWritingPromptCard | null) => {
    setPromptAnchor(null);
    if (!card) return;
    const baseText = input.replace(/\s+$/, "");
    onInput(baseText.length > 0 ? baseText + "\n" + card.prompt : card.prompt);
    onSetPrompt(null);
    window.setTimeout(() => {
      const area = textareaRef.current;
      if (!area) return;
      area.focus();
      const end = area.value.length;
      try { area.setSelectionRange(end, end); } catch { /* 非输入元素/只读时忽略 */ }
    }, 0);
  };

  // 已选图片 → 可点开的大图集合（资产图走全尺寸档去 ?w；本机图片走 /ai-local/<token>）。
  const imagePreviews = attachRefs.flatMap((ref) => {
    const src = isAiWritingLocalAttachment(ref)
      ? aiWritingLocalImageUrl(ref, null)
      : aiWritingAttachmentUrl(ref as Exclude<typeof ref, { kind: "local" }>, null);
    return src ? [{ key: aiWritingAttachmentKey(ref), src }] : [];
  });

  return (
    <div className="aiw-composer">
      {(promptText || (caps.docs && docRefs.length > 0) || attachRefs.length > 0 || attachRestoreHint) && (
        <div className="aiw-composer__chips">
          {attachRestoreHint && (
            <span className="aiw-draft-hint" role="status">
              <Paperclip size={12} aria-hidden="true" />
              请重新添加附件
            </span>
          )}
          {promptText && (
            <div className="ln-tag aiw-chip">
              <Sparkles size={13} aria-hidden="true" />
              <span className="ln-ellipsis">{promptTitleOf(promptText)}</span>
              <button type="button" className="ln-iconbtn ln-iconbtn--compact aiw-chip__close" aria-label="移除提示词" onClick={() => onSetPrompt(null)}>
                <X size={12} aria-hidden="true" />
              </button>
            </div>
          )}
          {caps.docs && docRefs.length > 0 && (
            <>
              <div className="ln-tag aiw-chip aiw-doc-chip">
                <FileText size={13} aria-hidden="true" />
                <button
                  type="button"
                  className="aiw-doc-chip__toggle"
                  aria-expanded={Boolean(docChipAnchor)}
                  aria-haspopup="dialog"
                  title="查看已选资料"
                  onClick={(event) => setDocChipAnchor(docChipAnchor ? null : event.currentTarget)}
                >
                  <span className="ln-ellipsis">{docRefs.length} 篇文档</span>
                </button>
                <button type="button" className="ln-iconbtn ln-iconbtn--compact aiw-chip__close" aria-label="清空已选文档" onClick={() => onSetDocRefs([])}>
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
              <Popover
                open={Boolean(docChipAnchor)}
                onDismiss={() => setDocChipAnchor(null)}
                label="已选资料"
                className="aiw-docs"
                style={docChipPop.style ?? undefined}
                surfaceRef={docChipPop.surfaceRef}
              >
                <div className="aiw-docs__head">
                  <span className="aiw-docs__title">已选资料</span>
                  <span className="aiw-docs__count">{docRefs.length} 篇</span>
                </div>
                <div className="aiw-docs__list" role="list">
                  {docRefs.map((ref) => {
                    const notebook = ref.kind === "note" ? docNotebookById.get(ref.id) : undefined;
                    return (
                      <div key={docRefKey(ref)} className="aiw-docs__row" role="listitem">
                        {ref.kind === "quick-note"
                          ? <Feather size={13} className="aiw-docs__icon" aria-hidden="true" />
                          : <FileText size={13} className="aiw-docs__icon" aria-hidden="true" />}
                        <span className="ln-ellipsis aiw-docs__name" title={ref.title}>{ref.title}</span>
                        {notebook && <span className="ln-ellipsis aiw-docs__notebook" title={notebook}>{notebook}</span>}
                        <span className="aiw-docs__kind">{ref.kind === "quick-note" ? "小记" : "文档"}</span>
                      </div>
                    );
                  })}
                </div>
                <div className="aiw-docs__foot">
                  <button
                    type="button"
                    className="ln-btn ln-btn--secondary ln-btn--compact aiw-docs__replace"
                    onClick={() => {
                      const anchor = docPillRef.current ?? docChipAnchor;
                      setDocChipAnchor(null);
                      setDocAnchor(anchor);
                    }}
                  >
                    更换文档
                  </button>
                </div>
              </Popover>
            </>
          )}
          {attachRefs.map((ref) => {
            const label = aiWritingAttachmentLabel(ref);
            const previewUrl = aiWritingAttachmentPreviewUrl(ref) ?? aiWritingLocalImageUrl(ref);
            return (
              <div key={aiWritingAttachmentKey(ref)} className="aiw-attach-chip">
                {previewUrl ? (
                  <button
                    type="button"
                    className="aiw-attach-chip__preview"
                    aria-label={"预览附件：" + label}
                    title="点击预览"
                    onClick={() => {
                      const index = imagePreviews.findIndex((item) => item.key === aiWritingAttachmentKey(ref));
                      openImagePreview(imagePreviews.map((item) => ({ src: item.src })), index);
                    }}
                  >
                    <img className="aiw-attach-chip__thumb" src={previewUrl} alt="" loading="lazy" decoding="async" />
                  </button>
                ) : (
                  <FileKindIcon name={isAiWritingLocalAttachment(ref) ? ref.name : "文件"} size={18} className="aiw-attach-chip__kind" />
                )}
                {!caps.docs && !isAiWritingLocalAttachment(ref) && docTitleById.get(ref.noteId) && (
                  <span className="aiw-attach-chip__doc">{docTitleById.get(ref.noteId)}</span>
                )}
                <span className="ln-ellipsis aiw-attach-chip__name">{label}</span>
                {isAiWritingLocalAttachment(ref) && (
                  <span className="aiw-attach-chip__size">{formatAttachmentBytes(ref.size)}{ref.pages ? " / " + ref.pages + " 页" : ""}</span>
                )}
                <button type="button" className="ln-iconbtn ln-iconbtn--compact aiw-attach-chip__remove" aria-label={"移除附件：" + label} onClick={() => onRemoveAttachment(ref)}>
                  <X size={12} aria-hidden="true" />
                </button>
              </div>
            );
          })}
        </div>
      )}
      {/* 输入：无边框、随内容自增高（field-sizing: content，见 aiWriting.css；不再用 JS 量 scrollHeight）。 */}
      <textarea
        ref={textareaRef}
        className="aiw-composer__input"
        value={input}
        placeholder={placeholder}
        rows={1}
        aria-label={placeholder}
        onChange={(event) => onInput(event.target.value)}
        onPaste={(event) => {
          // 第三方图片粘贴：只拦截 clipboardData 里 image/* 的文件项；纯文本粘贴保持默认。
          const items = Array.from(event.clipboardData?.items ?? []).filter((item) => item.kind === "file" && item.type.startsWith("image/"));
          if (items.length === 0) return;
          const files = items.map((item) => item.getAsFile()).filter((file): file is File => Boolean(file));
          if (files.length === 0) return;
          event.preventDefault();
          onPasteImages(files);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
          event.preventDefault();
          if (canSend) onSend();
        }}
      />
      <div className="aiw-composer__bar">
        {/* 261231 第三轮（追加布局修正）：左侧工具组 = 深度思考 → 提示词 → docs 文档胶囊；模型选择器在右侧发送组附件左侧。 */}
        <div className="aiw-composer__tools">
          {thinking !== undefined && (
            <button
              type="button"
              className={"ln-pill" + (thinking ? " is-on" : "")}
              aria-pressed={thinking}
              aria-label="深度思考"
              title={thinking ? "深度思考已开启" : "深度思考已关闭"}
              disabled={busy}
              onClick={() => onThinkingChange(!thinking)}
            >
              <Brain size={14} aria-hidden="true" />
              <span>深度思考</span>
            </button>
          )}
          {thinking === undefined && thinkingUnsupported && (
            /* 当前供应商没有思考能力 ⇒ 不静默缺少「深度思考」：保留禁用药丸并说明原因。 */
            <button
              type="button"
              className="ln-pill"
              aria-label="深度思考（当前供应商不支持）"
              aria-pressed={false}
              title="当前供应商不支持深度思考"
              disabled
            >
              <Brain size={14} aria-hidden="true" />
              <span>深度思考</span>
            </button>
          )}
          <button
            type="button"
            className={"ln-pill" + (promptText ? " is-on" : "")}
            aria-expanded={Boolean(promptAnchor)}
            onClick={(event) => setPromptAnchor(promptAnchor ? null : event.currentTarget)}
          >
            <Sparkles size={14} aria-hidden="true" />
            <span>提示词</span>
          </button>
          {mode === "docs" && (
            <button
              ref={docPillRef}
              type="button"
              className={"ln-pill" + (docRefs.length > 0 ? " is-on" : "")}
              aria-expanded={Boolean(docAnchor)}
              onClick={(event) => setDocAnchor(docAnchor ? null : event.currentTarget)}
            >
              <FileText size={14} aria-hidden="true" />
              <span>{docRefs.length > 0 ? "已选 " + docRefs.length + " 篇" : "请选择文档"}</span>
            </button>
          )}
        </div>
        <div className="aiw-composer__send">
          {onSelectModel && (
            /* 261231 第三轮（追加布局修正）：模型药丸放右侧发送组、附件左侧（靠右对齐）；窄宽度先压缩省略模型名。 */
            <button
              type="button"
              className={"ln-pill aiw-model-pill" + (modelAnchor ? " is-on" : "")}
              aria-label={"模型：" + modelDisplay}
              aria-haspopup="menu"
              aria-expanded={Boolean(modelAnchor)}
              title={model ? "当前模型：" + model + "（本次写作会话覆盖；默认模型在设置 → AI 助手中修改）" : "未配置模型（到设置 → AI 助手配置）"}
              disabled={busy || !model}
              onClick={(event) => setModelAnchor(modelAnchor ? null : event.currentTarget)}
            >
              <span className="ln-ellipsis aiw-model-pill__name">{modelDisplay}</span>
              <ChevronDown size={13} className="aiw-model-pill__chevron" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            ref={(node) => { attachBtnRef.current = node; }}
            className={"aiw-attach" + (attachRefs.length > 0 ? " is-on" : "")}
            aria-label="添加附件"
            aria-expanded={Boolean(attachMenuAnchor || assetDocAnchor || attachAnchor)}
            title="添加附件"
            disabled={busy}
            onClick={(event) => {
              attachBtnRef.current = event.currentTarget;
              setAttachMenuAnchor(attachMenuAnchor ? null : event.currentTarget);
            }}
          >
            <Paperclip size={16} aria-hidden="true" />
          </button>
          {busy ? (
            /* 停止 = 同格换按钮（261008 语义）：红底圆形，中断是看得见的动作。 */
            <button type="button" className="aiw-send-circle aiw-send-circle--stop" aria-label="停止生成" onClick={onStop}>
              <Square size={14} aria-hidden="true" />
            </button>
          ) : (
            <button type="button" className="aiw-send-circle" aria-label="发送" disabled={!canSend} onClick={onSend}>
              <ArrowUp size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      <Menu
        open={Boolean(modelAnchor)}
        onDismiss={() => setModelAnchor(null)}
        label="选择模型"
        className="aiw-models"
        style={modelMenuPos.style ?? undefined}
        surfaceRef={modelMenuPos.surfaceRef}
      >
        {menuModels.map((option) => {
          const selected = option === (model ?? "").trim();
          return (
            <button
              key={option}
              type="button"
              role="menuitemradio"
              aria-checked={selected}
              className={"ln-menu__item aiw-models__item" + (selected ? " is-selected" : "")}
              title={option}
              onClick={() => { setModelAnchor(null); onSelectModel?.(option); }}
            >
              <span className="ln-ellipsis aiw-models__name">{option}</span>
              {selected && <Check size={14} className="aiw-models__check" aria-hidden="true" />}
            </button>
          );
        })}
        {modelListLoading && <p className="aiw-models__hint" role="status">正在获取模型列表…</p>}
        <p className="aiw-models__note">此处选择仅本次写作会话生效；默认模型在设置 → AI 助手中修改。</p>
        <div className="context-menu-sep" role="separator" />
        <button
          type="button"
          role="menuitem"
          className={"ln-menu__item aiw-models__item" + (onOpenSettings ? "" : " is-disabled")}
          disabled={!onOpenSettings}
          onClick={() => { setModelAnchor(null); onOpenSettings?.(); }}
        >
          <Settings2 size={15} aria-hidden="true" />
          <span className="ln-ellipsis aiw-models__name">管理模型…</span>
        </button>
      </Menu>
      <AiPromptLibrary
        open={Boolean(promptAnchor)}
        anchor={promptAnchor}
        activePrompt={promptText}
        onPick={pickPrompt}
        onDismiss={() => setPromptAnchor(null)}
      />
      <AiDocPicker
        open={Boolean(docAnchor)}
        anchor={docAnchor}
        treeNodes={treeNodes}
        selected={docRefs}
        onToggle={(ref) => onSetDocRefs(toggleDocRef(docRefs, ref))}
        onReplace={onSetDocRefs}
        onDismiss={() => setDocAnchor(null)}
      />
      <AiImagePicker
        open={Boolean(attachAnchor)}
        anchor={attachAnchor}
        docs={assetDoc ? [assetDoc] : []}
        onBackToDocs={() => { setAttachAnchor(null); setAssetDocAnchor(attachBtnRef.current); }}
        selected={attachRefs}
        onAdd={onAddAttachments}
        onDismiss={() => setAttachAnchor(null)}
      />
      <AiDocPicker
        open={Boolean(assetDocAnchor)}
        singleDocument
        anchor={assetDocAnchor}
        treeNodes={treeNodes}
        selected={assetDoc ? [assetDoc] : []}
        onToggle={(ref) => {
          setAssetDoc(ref);
          setAssetDocAnchor(null);
          setAttachAnchor(attachBtnRef.current);
        }}
        onReplace={(refs) => {
          const first = refs[refs.length - 1] ?? null;
          setAssetDoc(first);
          setAssetDocAnchor(null);
          if (first) setAttachAnchor(attachBtnRef.current);
        }}
        onDismiss={() => setAssetDocAnchor(null)}
      />
      <Popover
        open={Boolean(attachMenuAnchor)}
        onDismiss={() => setAttachMenuAnchor(null)}
        label="添加附件"
        className="aiw-attach-menu"
        style={attachMenu.style ?? undefined}
        surfaceRef={attachMenu.surfaceRef}
      >
        <button
          type="button"
          className="ln-row aiw-attach-menu__item"
          onClick={() => {
            setAttachMenuAnchor(null);
            setAssetDoc(null);
            setAssetDocAnchor(attachBtnRef.current);
          }}
        >
          <FileImage size={16} className="ln-row__icon" aria-hidden="true" />
          <span className="ln-ellipsis">从文档里选附件</span>
        </button>
        <button
          type="button"
          className="ln-row aiw-attach-menu__item"
          onClick={() => {
            setAttachMenuAnchor(null);
            onPickLocalFiles();
          }}
        >
          <FilePlus2 size={16} className="ln-row__icon" aria-hidden="true" />
          <span className="ln-ellipsis">从电脑选择文件…</span>
        </button>
      </Popover>
    </div>
  );
}
