/**
 * Lake 正文 HTML 的粗粒度纯文本投影（搜索/摘要/多维表展示用）。
 * 只做读侧镜像，不参与正文序列化；结构由 Lake 自己渲染。
 */
export function lakeHtmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|h[1-6]|li|blockquote|pre|tr|div)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** 只看有没有空白内容（空段落 `<p><br></p>` 算空）。 */
export function lakeHtmlIsEmpty(html: string): boolean {
  if (lakeHtmlToPlainText(html).trim()) return false;
  return !/<(?:img|video|audio|table|hr|card|ne-(?:card|image|file|video|audio|table|hr|board|drawnix))\b/i.test(html);
}
