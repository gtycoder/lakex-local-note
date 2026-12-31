/**
 * 本地 Markdown 图片直选（261231 第四轮）：
 * - 从 `+` 面板 / `/` 斜杠菜单 / 块菜单选择「图片」时，直接弹系统文件选择器（隐藏 input[type=file]），
 *   选完走既有 Workspace.importImage → local_md_import_asset 落 assets/<笔记名>/，再插入 image-block；
 *   不再先插入 Crepe 空图片占位再让用户点第二次上传。
 * - 多选按选择顺序导入并一次性插入（单事务/单次撤销）；取消不产生任何改动；失败的文件跳过，
 *   错误由既有 importImage 的横幅提示负责（importImage 已 setFileError + throw）。
 * - 只做图片：本地 Markdown 没有通用附件 / 附件卡片模型，非图片附件不在本轮范围。
 * - 图片块插入后若后面没有文字块，补一个空段落承接光标，避免光标卡在原子块上。
 */
import type { Ctx } from "@milkdown/kit/ctx";
import { editorViewCtx } from "@milkdown/kit/core";
import { Fragment, type Node as ProseNode } from "@milkdown/kit/prose/model";
import { NodeSelection, TextSelection, type EditorState } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { imageBlockSchema } from "@milkdown/kit/component/image-block";
import { isEmptyParagraph } from "./blockHandleOps";

export type LocalMdImageInsertMode = "auto" | "replace" | "below";

export interface LocalMdImageInsertTarget {
  readonly mode: LocalMdImageInsertMode;
  /** 指定目标顶层块位置（块菜单 / 斜杠菜单传入）；`auto` 且缺省时按当前选区计算。 */
  readonly pos?: number;
}

export interface LocalMdImageInsertResult {
  readonly inserted: number;
  readonly failed: number;
  /** 用户在系统选择器里取消（没有选任何文件）。 */
  readonly cancelled: boolean;
}

/**
 * 弹系统图片选择器（隐藏 `<input type=file accept="image/*" multiple>`）；取消 resolve `[]`。
 * 与 features/ink/inkImageImport.ts 的 pickInkImageFiles 同口径：Chromium 的 cancel 事件 + 窗口 focus 兜底，
 * 否则 await 可能永不落地；用完移除 input，不给 DOM 留垃圾。
 */
export function pickLocalMarkdownImageFiles(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/*";
    input.multiple = true;
    input.style.display = "none";
    let done = false;
    const finish = (files: File[]): void => {
      if (done) return;
      done = true;
      window.removeEventListener("focus", onFocus);
      input.remove();
      resolve(files);
    };
    const onFocus = (): void => {
      // 回到前台后给 change 一点时间；仍没有文件 = 用户取消。
      window.setTimeout(() => finish(Array.from(input.files ?? [])), 300);
    };
    input.addEventListener("change", () => finish(Array.from(input.files ?? [])));
    input.addEventListener("cancel", () => finish([]));
    window.addEventListener("focus", onFocus, { once: true });
    document.body.appendChild(input);
    input.click();
  });
}

interface ResolvedImageTarget {
  mode: "replace" | "below";
  pos: number;
  node: ProseNode;
}

function blockTargetAt(state: EditorState, pos: number, mode: "replace" | "below"): ResolvedImageTarget | null {
  const node = state.doc.nodeAt(pos);
  if (!node) return null;
  // 目标块可能在选图期间被改动（例如外部输入/撤销）：只有空段落才允许替换，否则退化为「插到后面」。
  if (mode === "replace" && !isEmptyParagraph(node)) return { mode: "below", pos, node };
  return { mode, pos, node };
}

/** 解析图片插入目标：显式 pos（块菜单/斜杠菜单）优先；否则按当前选区取当前顶层块（空段落替换、非空插到后面）。 */
export function resolveImageInsertTarget(state: EditorState, target?: LocalMdImageInsertTarget): ResolvedImageTarget | null {
  if (target && target.mode !== "auto" && typeof target.pos === "number") {
    return blockTargetAt(state, target.pos, target.mode);
  }
  const selection = state.selection;
  if (selection instanceof NodeSelection) {
    const node = state.doc.nodeAt(selection.from);
    if (node) return blockTargetAt(state, selection.from, isEmptyParagraph(node) ? "replace" : "below");
  }
  const $from = selection.$from;
  if ($from.depth >= 1) {
    const pos = $from.before(1);
    const node = state.doc.nodeAt(pos);
    if (node) return blockTargetAt(state, pos, isEmptyParagraph(node) ? "replace" : "below");
  }
  return null;
}

/**
 * 把已导入的图片相对路径作为 image-block 节点插入编辑器（单事务）。
 * - replace：替换目标空段落（斜杠 `/` 触发块、块菜单空块 `+`）；below：插到目标块之后（`+` 面板非空块 / 在下方添加）；
 * - 插入后若后面不是文字块（或没有块）则补一个空段落并把光标放进去，保证能继续输入。
 */
export function insertImageBlocks(ctx: Ctx, sources: readonly string[], target?: LocalMdImageInsertTarget): boolean {
  if (sources.length === 0) return false;
  let view: EditorView;
  try { view = ctx.get(editorViewCtx); } catch { return false; }
  const schema = view.state.schema;
  const imageType = schema.nodes["image-block"] ?? imageBlockSchema.type(ctx);
  if (!imageType) return false;
  const nodes: ProseNode[] = sources.map((src) => imageType.create({ src, alt: null, caption: "", ratio: 1 }));
  const fragment = Fragment.fromArray(nodes);
  const resolved = resolveImageInsertTarget(view.state, target);
  const tr = view.state.tr;
  let insertPos: number;
  if (resolved?.mode === "replace") {
    insertPos = resolved.pos;
    tr.replaceWith(resolved.pos, resolved.pos + resolved.node.nodeSize, fragment);
  } else if (resolved) {
    insertPos = resolved.pos + resolved.node.nodeSize;
    tr.insert(insertPos, fragment);
  } else {
    insertPos = view.state.doc.content.size;
    tr.insert(insertPos, fragment);
  }
  const afterPos = Math.min(insertPos + nodes.reduce((sum, node) => sum + node.nodeSize, 0), tr.doc.content.size);
  const $after = tr.doc.resolve(afterPos);
  const paragraphType = schema.nodes.paragraph;
  if ($after.nodeAfter?.isTextblock && $after.nodeAfter) {
    tr.setSelection(TextSelection.create(tr.doc, afterPos + 1));
  } else if (paragraphType && $after.parent?.canReplaceWith($after.index(), $after.index(), paragraphType)) {
    tr.insert(afterPos, paragraphType.create());
    tr.setSelection(TextSelection.create(tr.doc, afterPos + 1));
  } else {
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(0, Math.min(afterPos, tr.doc.content.size))), -1));
  }
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

export interface PickAndInsertLocalImagesOptions {
  readonly ctx: Ctx;
  /** 既有 Workspace.importImage（本地 importAsset → 返回 assets 相对路径）。 */
  readonly importImage: (file: File) => Promise<string>;
  readonly target?: LocalMdImageInsertTarget;
  /** 测试注入；缺省 pickLocalMarkdownImageFiles。 */
  readonly pickFiles?: () => Promise<File[]>;
  /** 失败提示；缺省不额外提示（importImage 已负责文件错误横幅）。 */
  readonly onError?: (message: string) => void;
}

/** 选图 → 逐个 importImage → 一次性插入 image-block；取消/失败不插入空占位。 */
export async function pickAndInsertLocalImages({
  ctx,
  importImage,
  target,
  pickFiles = pickLocalMarkdownImageFiles,
  onError,
}: PickAndInsertLocalImagesOptions): Promise<LocalMdImageInsertResult> {
  let view: EditorView | null = null;
  try { view = ctx.get(editorViewCtx); } catch { view = null; }
  let files: File[];
  try {
    files = await pickFiles();
  } catch (error) {
    onError?.("打开文件选择器失败：" + (error instanceof Error ? error.message : String(error)));
    return { inserted: 0, failed: 0, cancelled: true };
  }
  if (files.length === 0) {
    try { view?.focus(); } catch { /* 编辑器已销毁 */ }
    return { inserted: 0, failed: 0, cancelled: true };
  }
  const sources: string[] = [];
  let failed = 0;
  for (const file of files) {
    try {
      const src = await importImage(file);
      if (typeof src === "string" && src) sources.push(src);
      else failed += 1;
    } catch (error) {
      failed += 1;
      onError?.("插入图片失败：" + (error instanceof Error ? error.message : String(error)));
    }
  }
  if (sources.length === 0) {
    try { view?.focus(); } catch { /* 编辑器已销毁 */ }
    return { inserted: 0, failed, cancelled: false };
  }
  let inserted = false;
  try { inserted = insertImageBlocks(ctx, sources, target); } catch { inserted = false; }
  if (!inserted) {
    try { view?.focus(); } catch { /* 编辑器已销毁 */ }
    return { inserted: 0, failed: failed + sources.length, cancelled: false };
  }
  return { inserted: sources.length, failed, cancelled: false };
}
