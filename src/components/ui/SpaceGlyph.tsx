import { SPACE_GLYPH_PATHS, type SpaceGlyphId, type SpaceGlyphShape } from "../../lib/spaceGlyphPaths";

/**
 * 一级空间图标（261213 用户裁决：改用思源图标 + 语雀鸟形，与移动端同源；261231 起活动轨与空间头共用）。
 * 只画线稿（不做实心）；活动轨选中态由外层按钮给主题色图标 + --lake-bg-selected 淡底（261218 用户改口）。
 * 空间头用它作为“空间类型”的统一标识（DesktopActivityRail / SpaceHeader）。
 */
export interface SpaceGlyphProps {
  name: SpaceGlyphId;
  size?: number;
}

function shapeNode(shape: SpaceGlyphShape, index: number) {
  if (shape.tag === "path") {
    return (
      <path
        key={index}
        d={shape.d}
        fillRule={shape.fillRule}
        fill={shape.fill ? "currentColor" : "none"}
        stroke={shape.fill ? "none" : "currentColor"}
      />
    );
  }
  return <circle key={index} cx={shape.cx} cy={shape.cy} r={shape.r} fill="currentColor" stroke="none" />;
}

export function SpaceGlyph({ name, size = 17 }: SpaceGlyphProps) {
  const glyph = SPACE_GLYPH_PATHS[name];
  return (
    <svg
      width={size}
      height={size}
      viewBox={glyph.viewBox}
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth={glyph.strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {glyph.paths.map(shapeNode)}
    </svg>
  );
}
