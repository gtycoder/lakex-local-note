/**
 * 一级五空间图标（数据单一来源，桌面活动轨 + 移动 Dock 共用）。
 *
 * 261213 用户裁决：自绘图形全部作废，改为「抄思源图标」：
 * - 知识库 = 思源 iconFileText（文档折角页 + 文本行）；
 * - 标签 = 思源 iconTag；AI = 思源 iconSparkles；日记 = 思源 iconCalendar。
 *   以上均取自本机 SiYuan.app 的 litheness 图标集原样路径（AGPL-3.0，关于页已署名）。
 * - 小记 = 语雀网页左侧导航「小记」的**原样 SVG 路径**：用 Edge 打开
 *   https://www.yuque.com/dashboard/collections，从页面 `svg.larkui-icon-note[data-name=Note]`
 *   直接取回 path（viewBox 256，实心图形；不是品牌 logo、也不是截图）。
 *
 * 选中态不再用「线稿/实心」两套：两端统一 = 同一套线稿 + 主题色（与思源自己的选中口径一致）。
 */
export type SpaceGlyphId = "library" | "quick" | "tags" | "ai" | "diary";

export type SpaceGlyphShape =
  | { tag: "path"; d: string; fillRule?: "evenodd"; /** true = 这条 path 自己就是实心图形（如语雀小记图标），不再描边 */ fill?: boolean }
  | { tag: "circle"; cx: number; cy: number; r: number };

export interface SpaceGlyphData {
  viewBox: string;
  strokeWidth: number;
  paths: readonly SpaceGlyphShape[];
}

export const SPACE_GLYPH_PATHS: Record<SpaceGlyphId, SpaceGlyphData> = {
  // 思源 iconFilesRoot：思源文档树的「文档」图标（叠页 + 折角）
  library: {
    viewBox: "0 0 24 24",
    strokeWidth: 1.7,
    paths: [
      { tag: "path", d: "M5 7a2 2 0 0 0-2 2v11" },
      { tag: "path", d: "M5.803 18H5a2 2 0 0 0 0 4h9.5a.5.5 0 0 0 .5-.5V21" },
      { tag: "path", d: "M9 15V4a2 2 0 0 1 2-2h9.5a.5.5 0 0 1 .5.5v14a.5.5 0 0 1-.5.5H11a2 2 0 0 1 0-4h10" },
    ],
  },
  // 语雀网页左侧导航「小记」的图标：直接复用页面里的 svg.larkui-icon-note[data-name=Note] 路径（viewBox 256，实心图形）。
  quick: {
    viewBox: "0 0 256 256",
    strokeWidth: 1.7,
    paths: [{ tag: "path", d: 'M154 31c-21 7-36 15-50 26l-1.86c-17 14-28 28-45 57-14 24-26 59-35 94l-.649 3a383 383 0 0 0-2 7 10 10 0 0 0 5 11c5 3 11.694 14-4l.592-1.057-.097c4-7 8-13 11-16l.126-.133c1-1 7-5 13-8l1-.64c7-4 14-7 19-8l1-.304 6-2c10-3 16-5 22-7l.813-.295-.297 1-.507c4-1 7-3 12-5l.82-.356c27-12 47-27 62-48l.277-.413c.959-1 2-4 4-8l7-13-6-.852 9-3 1-.81c3-2 6-5 7-8l20-41a20 20 0 0 0 2-6c1-10-6-20-16-21-19-2-46 1-65 8Zm60 12.732-20 40-.193-.67-45 15c-2.665-4 2-5 4-3 4-2 9.725 12 1 1 2 2 3 2.469.898 1.575.285 2.482 3.7l.788c.94 2.383 3.61l3.415 2.375c.882 2.268 3.411l5.714-.39c-12 15-27 26-48 35l-.936c-5 2-8 4-12 5l-.751c-6 2-13 4-24 8l-5 2-.423c-7 2-18 7-27 13l-.87.2-.62c7-22 15-43 24-58l1-2c15-26 25-38 40-50 12-10 25-16 43-23 16-5 38-9 54-7Z', fill: true }],
  },
  // 思源 iconTags：双层标签 + 穿绳孔
  tags: {
    viewBox: "0 0 24 24",
    strokeWidth: 1.7,
    paths: [
      { tag: "path", d: "M13.172 2a2 2 0 0 1 1.414.586l6.71 6.71a2.4 2.4 0 0 1 0 3.408l-4.592 4.592a2.4 2.4 0 0 1-3.408 0l-6.71-6.71A2 2 0 0 1 6 9.172V3a1 1 0 0 1 1-1z" },
      { tag: "path", d: "M2 7v6.172a2 2 0 0 0 .586 1.414l6.71 6.71a2.4 2.4 0 0 0 3.191.193" },
      { tag: "circle", cx: 10.5, cy: 6.5, r: 0.5 },
    ],
  },
  // 思源 iconSparkles（AI 写作）
  ai: {
    viewBox: "0 0 24 24",
    strokeWidth: 1.5,
    paths: [
      { tag: "path", d: "m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" },
      { tag: "path", d: "m14 7 3 3" },
      { tag: "path", d: "M5 6v4" },
      { tag: "path", d: "M19 14v4" },
      { tag: "path", d: "M10 2v2" },
      { tag: "path", d: "M7 8H3" },
      { tag: "path", d: "M21 16h-4" },
      { tag: "path", d: "M11 3H9" },
    ],
  },
  // 思源 iconCalendar
  diary: {
    viewBox: "0 0 24 24",
    strokeWidth: 1.7,
    paths: [
      { tag: "path", d: "M8 2v4" },
      { tag: "path", d: "M16 2v4" },
      { tag: "path", d: "M3 6a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" },
      { tag: "path", d: "M3 10h18" },
    ],
  },
} as const;
