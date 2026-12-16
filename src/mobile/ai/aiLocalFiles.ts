import {
  AI_LOCAL_TEXT_MAX_BYTES, AI_LOCAL_TEXT_TOTAL_CHARS, AI_PDF_MAX_BYTES, AI_PDF_MAX_CHARS,
  heicConversionHint, LOCAL_ATTACHMENT_PDF_EXTS, LOCAL_ATTACHMENT_TEXT_EXTS, localAttachmentKindOf,
} from "../../core/aiAttachmentFiles";
import { compressImageFile, type AiPendingImage } from "./aiImages";

export interface AiPendingFile {
  id: string;
  kind: "file";
  name: string;
  size: number;
  text: string;
}

export type AiPendingAttachment = AiPendingImage | AiPendingFile;

export const AI_LOCAL_FILE_ACCEPT = [
  "image/*", "application/pdf", ...LOCAL_ATTACHMENT_PDF_EXTS.map((ext) => "." + ext),
  ...LOCAL_ATTACHMENT_TEXT_EXTS.map((ext) => "." + ext),
].join(",");

export async function readAiLocalAttachment(file: File): Promise<AiPendingAttachment> {
  const id = crypto.randomUUID();
  const kind = localAttachmentKindOf(file.name);
  const heic = heicConversionHint(file.name);
  if (heic) throw new Error(heic);
  if (kind === "image" || file.type.startsWith("image/")) {
    const imageFile = file.type ? file : new File([file], file.name, { type: "image/jpeg" });
    const image = await compressImageFile(imageFile);
    if (!image) throw new Error("图片无法读取：" + file.name);
    return { id, kind: "temp", ...image };
  }
  let text: string;
  if (kind === "pdf" || file.type === "application/pdf") {
    if (file.size > AI_PDF_MAX_BYTES) throw new Error("PDF 文件超过 32 MiB：" + file.name);
    try {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const doc = await getDocumentProxy(new Uint8Array(await file.arrayBuffer()));
      try {
        const result = await extractText(doc, { mergePages: true });
        text = result.text.slice(0, AI_PDF_MAX_CHARS);
        if (!text.trim()) throw new Error("没有可提取的文字");
      } finally {
        await (doc as { destroy?: () => Promise<void> }).destroy?.();
      }
    } catch {
      throw new Error("无法读取 PDF：" + file.name + "。请选择可复制文字且无密码保护的 PDF。");
    }
  } else if (kind === "text") {
    if (file.size > AI_LOCAL_TEXT_MAX_BYTES) throw new Error("文本附件超过 200 KiB：" + file.name);
    text = await file.text();
    if (!text.trim() || text.includes("\0")) throw new Error("附件没有可读取的文本：" + file.name);
  } else {
    throw new Error("支持图片、PDF 与文本或代码文件：" + file.name);
  }
  return { id, kind: "file", name: file.name, size: file.size, text };
}

export function attachmentTextOf(files: readonly AiPendingFile[]): string {
  let remaining = AI_LOCAL_TEXT_TOTAL_CHARS;
  return files.map(({ name, text }) => {
    if (remaining === 0) throw new Error("附件文本合计超过 60,000 字符，请减少附件");
    const clipped = text.slice(0, remaining);
    remaining -= clipped.length;
    return "【附件：" + name + "】\n" + clipped + (clipped.length < text.length ? "\n…（已截断）" : "");
  }).join("\n\n");
}
