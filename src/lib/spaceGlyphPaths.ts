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
export type SpaceGlyphId = "library" | "quick" | "tags" | "ai" | "diary" | "local";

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
  // 坐标按 256 网格取整并用空格分隔数字（避免相邻数字粘连成非法路径），几何仍与页面原 SVG 对齐。
  quick: {
    viewBox: "0 0 256 256",
    strokeWidth: 1.7,
    paths: [{ tag: "path", d: 'M 154 31 c -21 7 -36 15 -50 26 l -1 1 c -17 14 -28 28 -45 57 -14 24 -26 59 -35 94 l -1 3 a 383 383 0 0 0 -2 7 10 10 0 0 0 5 11 c 5 3 11 1 14 -4 l 1 -1 0 0 c 4 -7 8 -13 11 -16 l 0 0 c 1 -1 7 -5 13 -8 l 1 -1 c 7 -4 14 -7 19 -8 l 1 0 6 -2 c 10 -3 16 -5 22 -7 l 1 0 1 0 1 -1 c 4 -1 7 -3 12 -5 l 1 0 c 27 -12 47 -27 62 -48 l 0 0 c 1 -1 2 -4 4 -8 l 7 -13 -6 -1 9 -3 1 -1 c 3 -2 6 -5 7 -8 l 20 -41 a 20 20 0 0 0 2 -6 c 1 -10 -6 -20 -16 -21 -19 -2 -46 1 -65 8 Z m 60 12 1 0 -20 40 0 0 0 0 -45 15 c -2 1 -4 2 -5 4 -3 4 -2 9 1 12 1 1 2 2 3 2 0 0 1 0 1 1 1 0 2 0 3 1 l 1 0 c 1 0 2 0 3 1 l 3 0 2 0 c 1 0 2 0 3 0 l 5 1 0 0 c -12 15 -27 26 -48 35 l -1 0 c -5 2 -8 4 -12 5 l -1 0 c -6 2 -13 4 -24 8 l -5 2 0 0 c -7 2 -18 7 -27 13 l -1 1 0 -1 c 7 -22 15 -43 24 -58 l 1 -2 c 15 -26 25 -38 40 -50 12 -10 25 -16 43 -23 16 -5 38 -9 54 -7 Z', fill: true }],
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
  // 本地文件（桌面附加空间）：lucide folder-open，延续原目录栏入口的图形
  local: {
    viewBox: "0 0 24 24",
    strokeWidth: 1.7,
    paths: [
      { tag: "path", d: "m6 14 1.5-2.9A2 2 0 0 1 9.24 10H20a2 2 0 0 1 1.94 2.5l-1.54 6a2 2 0 0 1-1.95 1.5H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H18a2 2 0 0 1 2 2v2" },
    ],
  },
} as const;
