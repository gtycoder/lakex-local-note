/**
 * 「页签卡」自定义块卡：注册契约 + 斜杠入口（复刻思源页签块，261226 用户点单）。
 *
 * 入口位置 = 「插入」面板的「布局和样式」分组（与思源同一语义）；斜杠项必须叫 `custom-${name}`，
 * 且必须把项加进 `slash.cardSelect.<面板>.groups[].items`（只配 slash 不会出现在面板里）。
 * 卡注册/图标必须发生在 lakeRuntime.prepareCustomCards 之前（否则 anchor label 归一化/图标丢失）。
 */
import { Suspense, forwardRef, lazy } from "react";
import { appendCustomCard, withCustomCardSlashItem } from "./customCardUtils";
import {
  TABS_CARD_INITIAL_VALUE,
  TABS_CARD_NAME,
  tabsCardWriteHtml,
  tabsCardWriteText,
  type TabsCardValue,
} from "../../core/tabsCard";

export const TABS_SLASH_ITEM = `custom-${TABS_CARD_NAME}`;
export const TABS_MAIN_SEARCH = "/tabs";
export const TABS_SLASH_GROUP_TITLE = "布局和样式";
export const TABS_ICON_ID = "icon-lake-tabs";

/** 斜杠面板图标：三页签 + 顶栏（沿 dataTable 的 symbol 约定，currentColor 随主题）。 */
export function TabsIconSymbol() {
  return (
    <symbol id={TABS_ICON_ID} viewBox="0 0 72 72" fill="none">
      <rect x="8" y="16" width="56" height="42" rx="6" stroke="currentColor" strokeWidth="3" />
      <rect x="15" y="20" width="16" height="10" rx="3" fill="currentColor" fillOpacity="0.18" stroke="currentColor" strokeWidth="2.5" />
      <rect x="35" y="20" width="16" height="10" rx="3" stroke="currentColor" strokeWidth="2.5" />
      <path d="M58 23V31M54 27H62" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M8 35H64" stroke="currentColor" strokeWidth="3" />
    </symbol>
  );
}

/** 卡片描述里与 React 无关的部分。 */
export const TABS_CARD_META = {
  name: TABS_CARD_NAME,
  cardType: "block" as const,
  slash: {
    icon: TABS_ICON_ID,
    mainSearch: TABS_MAIN_SEARCH,
    label: "页签卡",
    description: "多页内容，点击切换",
    keywords: ["tabs", "tab", "页签", "页签卡", "页签块", "标签页", "分页"],
  },
  initValue: TABS_CARD_INITIAL_VALUE,
  writeText: (value: unknown): string => tabsCardWriteText(value),
  writeHtml: (value: unknown): string => tabsCardWriteHtml(value),
};

export interface TabsCardComponentProps {
  editor?: unknown;
  cardValue?: unknown;
  updateCardValue?: (value: TabsCardValue) => void;
}

const loadCard = () => import("./tabsCard");
const LazyEditor = lazy(async () => ({ default: (await loadCard()).TabsCardEditor }));
const LazyViewer = lazy(async () => ({ default: (await loadCard()).TabsCardViewer }));

const TabsEditorComponent = forwardRef<unknown, TabsCardComponentProps>(function TabsEditorComponent(props, _ref) {
  return <Suspense fallback={<div role="status" data-event-boundary="card" className="lake-tabs-card-loading">正在加载页签卡…</div>}><LazyEditor {...props} /></Suspense>;
});

const TabsViewerComponent = forwardRef<unknown, TabsCardComponentProps>(function TabsViewerComponent(props, _ref) {
  return <Suspense fallback={<div role="status" data-event-boundary="card" className="lake-tabs-card-loading">正在加载页签卡…</div>}><LazyViewer {...props} /></Suspense>;
});

/** 内核注册用的完整卡片描述。 */
export const tabsCardConfig = {
  ...TABS_CARD_META,
  editorComponent: TabsEditorComponent,
  viewerComponent: TabsViewerComponent,
};

/** 把本卡追加进 `customCard.cards`（幂等；必须在 prepareCustomCards 之前调用）。 */
export function registerTabsCard(config: Record<string, unknown>): void {
  appendCustomCard(config, TABS_CARD_NAME, tabsCardConfig, TabsIconSymbol);
}

/** 把 `custom-lake-tabs` 追加进「布局和样式」分组（general + table 两套面板都调；幂等）。 */
export function withTabsCardSlashItem(groups: unknown[]): unknown[] {
  return withCustomCardSlashItem(groups, TABS_SLASH_ITEM, TABS_SLASH_GROUP_TITLE);
}
