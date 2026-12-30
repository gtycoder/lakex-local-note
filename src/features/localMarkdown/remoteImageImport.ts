/**
 * 本地 Markdown 远程图片自动落地（261230）：
 * - WYSIWYG：ProseMirror 插件监听文档里的 image / image-block 节点，src 是 http(s) 或协议相对地址时
 *   调 importRemote 下载到 `assets/<笔记名>/`，完成后把节点 src 换成相对路径（addToHistory=false，
 *   撤销不会把远程地址恢复回来）；粘贴网页图片后即时触发，不需要等保存。
 * - 源码模式 / 粘贴 Markdown 文本 / 插件漏网：保存前由 materializeRemoteImages 扫描 Markdown 图片语法
 *   （跳过围栏代码块与行内代码）兜底；失败保留原远程地址，不让保存失败；失败地址冷却 30s，避免自动保存
 *   反复重试。
 * - 下载本身复用 Lakex 主进程下载核心（electron/remoteImageDownload.ts）：SSRF 校验、防盗链 Referer 候选、
 *   超时/重试预算、体积/像素/格式校验；落盘与命名由 local_md_import_remote_asset 负责。
 */
import { $prose } from "@milkdown/kit/utils";
import { Plugin, PluginKey } from "@milkdown/kit/prose/state";
import type { Node as ProseNode } from "@milkdown/kit/prose/model";
import { errorMessage } from "./markdownEditorUtils";

/** 远程图片地址：http(s) 或协议相对（//host/path）；service 会统一规范化为 https。 */
export const REMOTE_IMAGE_URL_RE = /^(?:https?:)?\/\//i;

const REMOTE_IMAGE_NODE_NAMES = new Set(["image", "image-block", "image-inline"]);
const IMAGE_NODE_ATTR_SRC = "src";

/** 保存兜底用的 Markdown 图片语法：`![alt](https?://... "title")`，兼容尖括号 URL / 协议相对 / 空 alt。 */
const REMOTE_IMAGE_MD_SOURCE = "(?<!\\\\)!\\[([^\\]\\n]*)\\]\\(\\s*(?:<((?:https?:)?\\/\\/[^>\\s]+)>|((?:https?:)?\\/\\/[^\\s)]+))(\\s+(?:\"[^\"\\n]*\"|'[^'\\n]*'|\\([^)\\n]*\\)))?\\s*\\)";

function remoteImageMarkdownRegex(): RegExp {
  // i：同时识别 `HTTPS://` 等大写 scheme（与 REMOTE_IMAGE_URL_RE 一致）。
  return new RegExp(REMOTE_IMAGE_MD_SOURCE, "gi");
}

export interface RemoteImageRetryGate {
  /** 该地址是否允许再试（未失败过或已过冷却期）。 */
  canAttempt(url: string, now?: number): boolean;
  markFailed(url: string, now?: number): void;
  clear(url: string): void;
}

/** 失败地址冷却闸：同一 URL 冷却期内不再自动重试，避免自动保存 / 初扫反复发起下载。 */
export function createRemoteImageRetryGate(cooldownMs = 30_000): RemoteImageRetryGate {
  const failedAt = new Map<string, number>();
  return {
    canAttempt(url, now = Date.now()) {
      const at = failedAt.get(url);
      return at === undefined || now - at >= cooldownMs;
    },
    markFailed(url, now = Date.now()) { failedAt.set(url, now); },
    clear(url) { failedAt.delete(url); },
  };
}

export interface RemoteImageImportOptions {
  /** 下载远程图片并落盘，返回可用于正文 / 渲染器的相对路径（如 `assets/笔记/示意图.png`）。 */
  importRemote: (url: string, alt?: string) => Promise<string>;
  /** 下载失败提示（同 URL 冷却期内只提示一次）。 */
  onError?: (message: string) => void;
  /** 节点 src 替换成功并 dispatch 后回调：该事务带 addToHistory=false，Milkdown listener 不会发出
   *  markdownUpdated，宿主需借此刷新最新正文并触发自动保存/统计。 */
  onReplaced?: () => void;
  /** 失败冷却（ms），默认 30s。 */
  retryCooldownMs?: number;
  /** 可注入共享冷却闸；缺省按 retryCooldownMs 新建。 */
  gate?: RemoteImageRetryGate;
}

function isImageNode(node: ProseNode): boolean {
  return REMOTE_IMAGE_NODE_NAMES.has(node.type.name) && typeof node.attrs?.[IMAGE_NODE_ATTR_SRC] === "string";
}

function remoteImageRefs(doc: ProseNode): Array<{ url: string; alt: string }> {
  const refs: Array<{ url: string; alt: string }> = [];
  doc.descendants((node) => {
    if (!isImageNode(node)) return true;
    const url = String(node.attrs.src ?? "").trim();
    if (REMOTE_IMAGE_URL_RE.test(url)) {
      refs.push({ url, alt: typeof node.attrs.alt === "string" ? node.attrs.alt : "" });
    }
    return false;
  });
  return refs;
}

/**
 * WYSIWYG 自动下载插件：文档变化后合并扫描，发现远程图片节点即下载；完成后批量替换同 URL 节点的 src。
 * 下载期间节点保留远程地址（渲染失败按 Crepe 默认占位）；失败写冷却闸并回调 onError。
 */
export function createRemoteImageImportPlugin(options: RemoteImageImportOptions) {
  const gate = options.gate ?? createRemoteImageRetryGate(options.retryCooldownMs);
  return $prose(() => new Plugin({
    key: new PluginKey("local-md-remote-image-import"),
    view(editorView) {
      let destroyed = false;
      let scheduled = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const inflight = new Set<string>();

      function scan(): void {
        if (destroyed) return;
        if (editorView.composing) { schedule(150); return; }
        for (const item of remoteImageRefs(editorView.state.doc)) {
          if (inflight.has(item.url) || !gate.canAttempt(item.url)) continue;
          inflight.add(item.url);
          void options.importRemote(item.url, item.alt || undefined).then((replacement) => {
            inflight.delete(item.url);
            if (destroyed) return;
            const relPath = typeof replacement === "string" ? replacement.trim() : "";
            if (!relPath || relPath === item.url || REMOTE_IMAGE_URL_RE.test(relPath)) {
              gate.markFailed(item.url);
              options.onError?.("网络图片下载失败：未返回本地附件路径");
              return;
            }
            gate.clear(item.url);
            // 重新扫描当前文档（用户可能在下载期间编辑/删除），只替换仍指向同一 URL 的图片节点。
            const tr = editorView.state.tr;
            let changed = false;
            editorView.state.doc.descendants((node, pos) => {
              if (isImageNode(node) && String(node.attrs.src ?? "").trim() === item.url) {
                tr.setNodeMarkup(pos, undefined, { ...node.attrs, src: relPath });
                changed = true;
              }
              return true;
            });
            if (!changed) return;
            // 不进入撤销历史：撤销一次粘贴不应把远程 URL 恢复回来（否则又触发一轮下载）。
            tr.setMeta("addToHistory", false);
            editorView.dispatch(tr);
            // Milkdown listener 会跳过 addToHistory=false 的事务（不触发 markdownUpdated），
            // 因此显式通知宿主：刷新最新正文并触发保存/统计。
            try { options.onReplaced?.(); } catch { /* 宿主回调失败不影响已完成的替换 */ }
          }).catch((error: unknown) => {
            inflight.delete(item.url);
            gate.markFailed(item.url);
            if (destroyed) return;
            options.onError?.("网络图片下载失败：" + errorMessage(error));
          });
        }
      }

      function schedule(delay = 0): void {
        if (destroyed || scheduled) return;
        scheduled = true;
        timer = setTimeout(() => {
          scheduled = false;
          timer = null;
          scan();
        }, delay);
      }

      const onCompositionEnd = () => schedule();
      editorView.dom.addEventListener("compositionend", onCompositionEnd);
      // 初次挂载也扫一遍：打开含远程图片的笔记时自动下载落地（与粘贴即时下载同一路径）。
      schedule();

      return {
        update(view, prevState) {
          if (view.state.doc !== prevState.doc) schedule();
        },
        destroy() {
          destroyed = true;
          if (timer !== null) { clearTimeout(timer); timer = null; }
          editorView.dom.removeEventListener("compositionend", onCompositionEnd);
        },
      };
    },
  }));
}

/* -------------------------------------------------------------------------- */
/* 保存时兜底：Markdown 文本里的远程图片                                           */
/* -------------------------------------------------------------------------- */

function fenceOf(line: string): { char: string; length: number } | null {
  const match = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
  return match ? { char: match[1][0], length: match[1].length } : null;
}

function isFenceClose(line: string, fence: { char: string; length: number }): boolean {
  const trimmed = line.trim();
  return trimmed.length >= fence.length && [...trimmed].every((ch) => ch === fence.char);
}

/** 对一行里「不在行内代码中」的片段做变换；行内代码（成对反引号包裹）原样保留。 */
function mapOutsideInlineCode(line: string, transform: (segment: string) => string): string {
  let out = "";
  let index = 0;
  while (index < line.length) {
    const start = line.indexOf("`", index);
    if (start < 0) { out += transform(line.slice(index)); break; }
    let run = 0;
    while (line[start + run] === "`") run += 1;
    let search = start + run;
    let close = -1;
    while (search < line.length) {
      const at = line.indexOf("`", search);
      if (at < 0) break;
      let closeRun = 0;
      while (line[at + closeRun] === "`") closeRun += 1;
      if (closeRun === run) { close = at; break; }
      search = at + closeRun;
    }
    if (close < 0) { out += transform(line.slice(index)); break; }
    out += transform(line.slice(index, start)) + line.slice(start, close + run);
    index = close + run;
  }
  return out;
}

/** 逐行遍历，跳过围栏代码块；回调拿到不在代码块中的行。 */
function mapMarkdownLines(content: string, transform: (line: string) => string): string {
  let fence: { char: string; length: number } | null = null;
  const lines = content.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (fence) {
      if (isFenceClose(line, fence)) fence = null;
      continue;
    }
    const opening = fenceOf(line);
    if (opening) { fence = opening; continue; }
    lines[i] = mapOutsideInlineCode(line, transform);
  }
  return lines.join("\n");
}

/** 收集正文里所有远程图片（保持出现顺序、按 URL 去重），跳过围栏代码块与行内代码。 */
export function collectRemoteMarkdownImages(content: string): Array<{ url: string; alt: string }> {
  const seen = new Set<string>();
  const out: Array<{ url: string; alt: string }> = [];
  mapMarkdownLines(content, (segment) => {
    for (const match of segment.matchAll(remoteImageMarkdownRegex())) {
      const url = match[2] ?? match[3] ?? "";
      if (!url || seen.has(url)) continue;
      seen.add(url);
      out.push({ url, alt: (match[1] ?? "").trim() });
    }
    return segment;
  });
  return out;
}

function replaceRemoteMarkdownImages(content: string, replacements: Map<string, string>): string {
  return mapMarkdownLines(content, (segment) =>
    segment.replace(remoteImageMarkdownRegex(), (whole, alt: string, angleUrl: string | undefined, bareUrl: string | undefined, title: string | undefined) => {
      const url = angleUrl ?? bareUrl ?? "";
      const relPath = replacements.get(url);
      if (!relPath) return whole;
      return `![${alt}](${relPath}${title ?? ""})`;
    }),
  );
}

export interface MaterializeRemoteImagesOptions {
  /** 失败冷却闸；缺省不冷却（每次调用都尝试）。 */
  gate?: RemoteImageRetryGate;
  /** 该 URL 目前由 WYSIWYG 插件下载中：跳过且不计失败，交给插件完成后触发下一次保存（不阻塞保存）。 */
  shouldSkip?: (url: string) => boolean;
  /** 某个地址本次下载失败时回调（冷却期跳过不重复提示）；用于提示用户「已保留原链接」。 */
  onFailed?: (url: string, message: string) => void;
}

export interface MaterializeRemoteImagesResult {
  content: string;
  changed: boolean;
  /** 未能转存的远程图片数量（失败 + 冷却跳过）。 */
  failed: number;
}

/**
 * 保存前兜底：把 Markdown 正文里的远程图片下载到本地，并替换为 `assets/<笔记名>/...` 相对路径。
 * - 顺序处理，保证同基础名的重名序号按正文出现顺序稳定分配；
 * - 同一 URL 只下载一次；失败 / 冷却中保留原远程地址并计入 failed，不影响保存；
 * - 只识别标准 Markdown 图片语法，不碰链接、裸 URL、代码块与行内代码。
 */
export async function materializeRemoteImages(
  content: string,
  importRemote: (url: string, alt?: string) => Promise<string>,
  options: MaterializeRemoteImagesOptions = {},
): Promise<MaterializeRemoteImagesResult> {
  if (!content || !/https?:\/\/|\/\//i.test(content)) {
    return { content, changed: false, failed: 0 };
  }
  const targets = collectRemoteMarkdownImages(content);
  if (targets.length === 0) return { content, changed: false, failed: 0 };
  const gate = options.gate;
  const replacements = new Map<string, string>();
  let failed = 0;
  for (const target of targets) {
    if (options.shouldSkip?.(target.url)) continue;
    if (gate && !gate.canAttempt(target.url)) { failed += 1; continue; }
    try {
      const replacement = (await importRemote(target.url, target.alt || undefined)).trim();
      if (!replacement || replacement === target.url || REMOTE_IMAGE_URL_RE.test(replacement)) {
        throw new Error("未返回本地附件路径");
      }
      replacements.set(target.url, replacement);
      gate?.clear(target.url);
    } catch (error) {
      failed += 1;
      gate?.markFailed(target.url);
      options.onFailed?.(target.url, errorMessage(error));
    }
  }
  if (replacements.size === 0) return { content, changed: false, failed };
  const next = replaceRemoteMarkdownImages(content, replacements);
  return { content: next, changed: next !== content, failed };
}
