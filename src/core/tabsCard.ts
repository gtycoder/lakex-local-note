/**
 * 「页签卡」纯卡值模型（lake-tabs）—— 复刻思源页签块的核心交互（261226 用户点单）。
 *
 * 模型只描述可 JSON 序列化的卡值与纯函数操作：一个页签 = { title, content }；
 * active 是当前显示的页签下标（缺省/越界时回退第一页）。不依赖 React / DOM / 内核。
 * 思源语义对齐：新建默认 2 页；空标题界面占位「页签项块」（不写进卡值）；
 * 新增页签追加到末尾并选中；删当前页优先选后一页否则前一页；至少保留 1 页。
 */

export const TABS_CARD_NAME = "lake-tabs";
export const TABS_CARD_VERSION = 1 as const;
export const TABS_DEFAULT_TITLE = "页签项块";
export const TABS_DEFAULT_TAB_COUNT = 2;

/** 261226 试验：页签内容格式。缺省/ text = 旧纯文本；lake = content 是一份 .lake 子文档正文。 */
export type TabsCardTabFormat = "text" | "lake";

export interface TabsCardTab {
  /** 页签标题（允许空串——界面回退显示 TABS_DEFAULT_TITLE）。 */
  title: string;
  /** 页签内容（text 时是多行纯文本；format === 'lake' 时是 .lake 子文档正文）。 */
  content: string;
  /** 内容格式（261226 富文本试验）：缺省 = text（纯文本）；lake = Lake 子文档正文。 */
  format?: TabsCardTabFormat;
}

export interface TabsCardValue {
  version: typeof TABS_CARD_VERSION;
  tabs: TabsCardTab[];
  active: number;
}

export function emptyTabsCardTab(): TabsCardTab {
  return { title: "", content: "" };
}

export function createTabsCardValue(): TabsCardValue {
  return { version: TABS_CARD_VERSION, tabs: Array.from({ length: TABS_DEFAULT_TAB_COUNT }, emptyTabsCardTab), active: 0 };
}

/** 插入时的共享 initValue（与思源一致：新建页签块默认两页、各是空正文）。只读使用，绝不就地改写。 */
export const TABS_CARD_INITIAL_VALUE: TabsCardValue = createTabsCardValue();

export function tabsCardTitle(tab: TabsCardTab | null | undefined): string {
  const title = typeof tab?.title === "string" ? tab.title.trim() : "";
  return title || TABS_DEFAULT_TITLE;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function clampActive(value: unknown, tabCount: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.trunc(value) : Number(value);
  if (!Number.isFinite(n) || tabCount <= 0) return 0;
  return Math.max(0, Math.min(tabCount - 1, n));
}

/** 宽容解码：接受对象或 JSON 串；缺页签 / 坏值回退到默认两页；active 非法回退第 1 页。 */
export function decodeTabsCardValue(raw: unknown): TabsCardValue {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
  }
  const source = isRecord(parsed) && Array.isArray(parsed.tabs) ? parsed.tabs : [];
  const tabs: TabsCardTab[] = source.filter(isRecord).map((tab) => ({
    title: typeof tab.title === "string" ? tab.title : "",
    content: typeof tab.content === "string" ? tab.content : "",
    ...(tab.format === "lake" ? { format: "lake" as const } : {}),
  }));
  if (tabs.length === 0) return createTabsCardValue();
  return { version: TABS_CARD_VERSION, tabs, active: clampActive(parsed && typeof parsed === "object" ? (parsed as { active?: unknown }).active : 0, tabs.length) };
}

export function selectTabsCard(value: TabsCardValue, index: number): TabsCardValue {
  if (!Number.isInteger(index) || index < 0 || index >= value.tabs.length || index === value.active) return value;
  return { ...value, active: index };
}

/** 新增一页：追加到末尾、成为当前页（空标题，由界面进入标题编辑）。 */
export function addTabsCardTab(value: TabsCardValue): TabsCardValue {
  return { ...value, tabs: [...value.tabs, emptyTabsCardTab()], active: value.tabs.length };
}

export function renameTabsCardTab(value: TabsCardValue, index: number, title: string): TabsCardValue {
  const tab = value.tabs[index];
  if (!tab || tab.title === title) return value;
  const tabs = value.tabs.slice();
  tabs[index] = { ...tab, title };
  return { ...value, tabs };
}

export function setTabsCardTabContent(value: TabsCardValue, index: number, content: string): TabsCardValue {
  const tab = value.tabs[index];
  if (!tab || tab.content === content) return value;
  const tabs = value.tabs.slice();
  tabs[index] = { ...tab, content };
  return { ...value, tabs };
}

/** 删除一页（至少保留 1 页）：删当前页时优先选后一页，否则前一页。 */
export function removeTabsCardTab(value: TabsCardValue, index: number): TabsCardValue {
  if (value.tabs.length <= 1 || index < 0 || index >= value.tabs.length) return value;
  const tabs = value.tabs.filter((_, i) => i !== index);
  const nextActive = index < value.active ? value.active - 1 : index === value.active ? Math.min(index, tabs.length - 1) : value.active;
  const active = Math.max(0, Math.min(tabs.length - 1, nextActive));
  return { ...value, tabs, active };
}

/** 纯文本导出：所有页（思源未选中的页在文字导出里也展开），空标题用「页签项块」。 */
export function tabsCardWriteText(value: unknown): string {
  const decoded = decodeTabsCardValue(value);
  return decoded.tabs.map((tab) => {
    const title = tabsCardTitle(tab);
    const content = (tab.format === "lake" ? lakeHtmlToPlainText(tab.content) : tab.content).trim();
    return content ? title + "\n" + content : title;
  }).join("\n\n");
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** 粗粒度 HTML -> 纯文本（只用于搜索/字数镜像；精确结构由 Lake 自己渲染）。 */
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

/** HTML 导出：保留每页标题与换行（复制到外部 / DOCX / PDF 均能看到全部分页）。 */
export function tabsCardWriteHtml(value: unknown): string {
  const decoded = decodeTabsCardValue(value);
  return decoded.tabs.map((tab) => {
    const title = escapeHtml(tabsCardTitle(tab));
    if (tab.format === "lake") {
      return "<section data-lake-tabs-page><h3>" + title + "</h3>" + tab.content + "</section>";
    }
    const content = escapeHtml(tab.content).replace(/\r\n|\r|\n/g, "<br>");
    return "<section data-lake-tabs-page><h3>" + title + "</h3>" + (content ? "<p>" + content + "</p>" : "") + "</section>";
  }).join("");
}
