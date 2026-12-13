/**
 * 左侧常驻活动轨（261213 用户定稿：空间入口从顶栏下拉搬到固定左侧展示）。
 *
 * 形态（A 方案）：38px 图标轨（`--lake-rail-width`，材料/层级沿用壳层既有 .activity-rail 规则）。
 *  上组 = 五个一级空间（知识库/小记/标签/AI 写作/日记；顺序与 ⌘1–5 一致，可关闭的空间自动不渲染）；
 *  下组 = 回收站 / 资源，最底 = 偏好设置。
 * 交互：单击切空间；选中态 = kit 的 `.ln-iconbtn.is-selected`；提示 = 既有 Tooltip（含 ⌘ 提示）。
 * 目录栏的 docked/floating/collapsed 与本轨解耦；专注模式由壳层 CSS 隐藏（栅格列同时收 0）。
 * 判据单一来源 = spaceNav（标签/图标/顺序/快捷键）+ spaceVisibility（可关闭空间）。
 */
import { Settings } from "lucide-react";
import { Tooltip } from "../components/ui/Tooltip";
import { useHiddenDesktopSpaces } from "../hooks/useHiddenDesktopSpaces";
import type { DesktopWorkspace } from "./desktopTypes";
import { DESKTOP_PRIMARY_NAV, DESKTOP_TOOL_NAV, type DesktopNavItem } from "./spaceNav";
import { isDesktopHideableSpace } from "./spaceVisibility";

export interface DesktopActivityRailProps {
  desktopWorkspace: DesktopWorkspace;
  onSwitchWorkspace: (workspace: DesktopWorkspace) => void;
  onOpenSettings: () => void;
}

export function DesktopActivityRail({ desktopWorkspace, onSwitchWorkspace, onOpenSettings }: DesktopActivityRailProps) {
  // 261114：设置里关闭的 AI 写作 / 日记不再出现在轨上（与快捷键失效同一判据）。
  const { isVisible } = useHiddenDesktopSpaces();
  const primary = DESKTOP_PRIMARY_NAV.filter((item) => !isDesktopHideableSpace(item.id) || isVisible(item.id));
  const renderItem = (item: DesktopNavItem) => {
    const active = desktopWorkspace === item.id;
    return (
      <Tooltip key={item.id} label={item.hint ? `${item.label}（${item.hint}）` : item.label}>
        <button
          type="button"
          className={"ln-iconbtn ln-iconbtn--accent activity-rail__btn" + (active ? " is-selected" : "")}
          aria-label={item.label}
          aria-current={active ? "page" : undefined}
          onClick={() => onSwitchWorkspace(item.id)}
        >
          <item.Icon size={17} aria-hidden="true" />
        </button>
      </Tooltip>
    );
  };
  return (
    <nav className="activity-rail" aria-label="一级空间">
      {primary.map(renderItem)}
      <div className="activity-rail__spacer" aria-hidden="true" />
      {DESKTOP_TOOL_NAV.map(renderItem)}
      <span className="activity-rail__sep" aria-hidden="true" />
      <Tooltip label="偏好设置">
        <button type="button" className="ln-iconbtn ln-iconbtn--accent activity-rail__btn" aria-label="偏好设置" onClick={onOpenSettings}>
          <Settings size={17} aria-hidden="true" />
        </button>
      </Tooltip>
    </nav>
  );
}
