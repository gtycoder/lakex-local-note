import type { HomeTab } from "./tabPager";
import { SPACE_GLYPH_PATHS, type SpaceGlyphShape } from "../../lib/spaceGlyphPaths";

/**
 * 移动端首层五空间图标（261213 用户裁决：图标改为思源图标 + 语雀鸟形）。
 * 图形数据在 src/lib/spaceGlyphPaths.ts（桌面活动轨共用同一份）；选中态只换主题色，不做实心/背景。
 */
export interface SpaceIconProps {
  name: HomeTab;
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
  // 思源 tag 的小圆点用实心（外圈仍然只有描边，不继承 fill=none）。
  return <circle key={index} cx={shape.cx} cy={shape.cy} r={shape.r} fill="currentColor" stroke="none" />;
}

export function SpaceIcon({ name, size = 22 }: SpaceIconProps) {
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
