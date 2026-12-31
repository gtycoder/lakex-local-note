/**
 * 一级空间统一空间头（261231 用户定稿）：
 *   六个空间都按「SpaceGlyph 空间图标 + 空间名 + 可选计数/状态 + 右侧动作」展示，先回答“我在哪”，再是操作。
 *
 * 几何沿用目录栏 34px 工具行：左 12 / 右 6 / 0.5px 底线；标题 14px/600、meta 12px、动作复用
 * .ln-iconbtn--compact（26px）。空间名语义统一为 h1（此前 span/h1/h2 混用）；图标与活动轨同源，
 * 导航与页面里是同一套空间类型符号。小记没有独立左目录栏，用 SpaceTitle 在内容列顶部复用同一标题样式。
 *
 * 规则：主创建始终可见；次要动作收进“更多”或保留在既有工具行；不改空间顺序、数据与分组。
 */
import type { ReactNode } from "react";
import { SpaceGlyph } from "../ui/SpaceGlyph";
import type { SpaceGlyphId } from "../../lib/spaceGlyphPaths";
import "./spaceHeader.css";

export interface SpaceTitleProps {
  glyph: SpaceGlyphId;
  name: string;
  /** 可选计数或状态（最多一个；计数用纯文字，状态用 .space-title__chip 等中性 chip）。 */
  meta?: ReactNode;
  className?: string;
}

/** 空间标识本身（图标 + 空间名 + 可选 meta）。独立导出给没有左栏、复用内容页头的小记。 */
export function SpaceTitle({ glyph, name, meta, className }: SpaceTitleProps) {
  const hasMeta = meta !== undefined && meta !== null && meta !== false && meta !== "";
  return (
    <div className={"space-title" + (className ? " " + className : "")}>
      <span className="space-title__glyph"><SpaceGlyph name={glyph} size={15} /></span>
      <h1 className="space-title__name" title={name}>{name}</h1>
      {hasMeta ? <span className="space-title__meta">{meta}</span> : null}
    </div>
  );
}

export interface SpaceHeaderProps {
  glyph: SpaceGlyphId;
  name: string;
  meta?: ReactNode;
  className?: string;
  /** 关掉底部分隔线（默认开）。 */
  divider?: boolean;
  /** 右侧动作：遵循“主创建常驻 + 次要收进更多”，一屏最多 2 个常驻图标 + 1 个更多。 */
  children?: ReactNode;
}

export function SpaceHeader({ glyph, name, meta, className, divider = true, children }: SpaceHeaderProps) {
  return (
    <header
      className={"space-head" + (divider ? "" : " space-head--plain") + (className ? " " + className : "")}
      data-space-header={glyph}
    >
      <SpaceTitle glyph={glyph} name={name} meta={meta} />
      {children ? <div className="space-head__actions">{children}</div> : null}
    </header>
  );
}
