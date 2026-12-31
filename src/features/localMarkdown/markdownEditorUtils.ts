/** 本地 Markdown 编辑器的纯工具函数（不依赖 React / Electron）。 */

export interface LocalMarkdownStats { chars: number; words: number; lines: number; }

export function countMarkdownStats(text: string): LocalMarkdownStats {
  const cjk = text.match(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z0-9_]+/g)?.length ?? 0;
  const lines = text.length === 0 ? 1 : text.split("\n").length;
  return { chars: text.replace(/\s/g, "").length, words: cjk + latin, lines };
}

/** 阅读时长估算（F10，只读参考）：中文按字、英文按词计入 words，约 400 词/分钟，非空至少 1 分钟。 */
export const LOCAL_MARKDOWN_READING_WORDS_PER_MINUTE = 400;

export function estimateReadingMinutes(stats: Pick<LocalMarkdownStats, "words">): number {
  return Math.max(1, Math.ceil(Math.max(0, stats.words) / LOCAL_MARKDOWN_READING_WORDS_PER_MINUTE));
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("读取图片失败"));
    reader.readAsDataURL(file);
  });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 渲染态文档变更通知闸（261229）：
 * - 打开后内容仍等于初始内容 ⇒ 不通知（打开不标脏）；
 * - 一旦离开初始内容，之后每次 markdownUpdated 都通知（包括撤销回初始内容）；
 *   是否真的脏由工作区按「当前内容 vs 已保存内容」重新判定，撤销回已保存状态即可恢复「已保存」。
 */
export function createDocChangeGate(initialContent: string): (markdown: string) => boolean {
  let edited = false;
  return (markdown) => {
    if (markdown !== initialContent) edited = true;
    return edited;
  };
}
