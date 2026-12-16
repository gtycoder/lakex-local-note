import { extOf } from "./assetNaming.js";

const IMAGE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);
/** 已知但**不支持**的图片容器：只用于给出可执行文案，绝不当图片处理。 */
const UNSUPPORTED_IMAGE_EXTS = new Set(["heic", "heif"]);
const PDF_EXTS = new Set(["pdf"]);
const TEXT_EXTS = new Set([
  "txt", "text", "md", "markdown", "mdx", "json", "jsonc", "csv", "tsv", "log", "yaml", "yml",
  "toml", "ini", "cfg", "conf", "xml", "html", "htm", "css", "scss", "less", "js", "jsx", "ts", "tsx",
  "mjs", "cjs", "vue", "svelte", "py", "go", "rs", "java", "kt", "kts", "swift", "c", "h", "cc", "cpp",
  "hpp", "cs", "rb", "php", "sh", "bash", "zsh", "fish", "sql", "tex", "graphql", "gql", "env",
  "gitignore", "dockerfile", "makefile", "properties", "gradle",
]);

/** 选文件对话框的扩展名白名单（不含点；与上面的类型表保持同源导出，避免两处漂移）。 */
export const LOCAL_ATTACHMENT_IMAGE_EXTS = [...IMAGE_EXTS];
export const LOCAL_ATTACHMENT_TEXT_EXTS = [...TEXT_EXTS];
export const LOCAL_ATTACHMENT_PDF_EXTS = [...PDF_EXTS];

/** 单个文本附件读取上限（字节）与单次注入总字符上限（与 PDF 的 6 万字符同口径）。 */
export const AI_LOCAL_TEXT_MAX_BYTES = 200 * 1024;
export const AI_LOCAL_TEXT_TOTAL_CHARS = 60_000;

export type LocalAttachmentKind = "image" | "text" | "pdf" | "unsupported";

/**
 * HEIC/HEIF 的专属可执行提示（返回 null = 不是这两种格式）。
 * 附件图片输入使用两端共同支持的容器。
 */
export function heicConversionHint(filename: string): string | null {
  return UNSUPPORTED_IMAGE_EXTS.has(extOf(filename).toLowerCase())
    ? "HEIC/HEIF 暂不支持（" + filename + "），请先转换为 JPEG 或 PNG 再添加"
    : null;
}

export function localAttachmentKindOf(filename: string): LocalAttachmentKind {
  const ext = extOf(filename).toLowerCase() || filename.toLowerCase();
  if (IMAGE_EXTS.has(ext)) return "image";
  if (TEXT_EXTS.has(ext)) return "text";
  if (PDF_EXTS.has(ext)) return "pdf";
  return "unsupported";
}

const MIB_BYTES = 1024 * 1024;
export const AI_PDF_MAX_BYTES = 32 * MIB_BYTES;
export const AI_PDF_MAX_CHARS = 60_000;
