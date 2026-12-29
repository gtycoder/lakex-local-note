/** 本地 Markdown 编辑器的纯工具函数（不依赖 React / Electron）。 */

export interface LocalMarkdownStats { chars: number; words: number; lines: number; }

export function countMarkdownStats(text: string): LocalMarkdownStats {
  const cjk = text.match(/[\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/g)?.length ?? 0;
  const latin = text.match(/[A-Za-z0-9_]+/g)?.length ?? 0;
  const lines = text.length === 0 ? 1 : text.split("\n").length;
  return { chars: text.replace(/\s/g, "").length, words: cjk + latin, lines };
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
