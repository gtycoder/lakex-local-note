import { Component, Suspense, forwardRef, type ReactNode } from "react";
import { prepareModuleRetry, retryableModule } from "../../lib/retryableLazy";
import { appendCustomCard, withCustomCardSlashGroup } from "./customCardUtils";
import {
  DATA_TABLE_CARD_NAME,
  DATA_TABLE_GALLERY_CARD_NAME,
  DATA_TABLE_GALLERY_INITIAL_VALUE,
  DATA_TABLE_INITIAL_VALUE,
  DATA_TABLE_KANBAN_CARD_NAME,
  DATA_TABLE_KANBAN_INITIAL_VALUE,
  type DataTableTemplate,
} from "./dataTableCard/initValues.js";
import { dataTableWriteHtml, dataTableWriteText } from "./dataTableCard/writeRepresentation.js";
import type { DataTableCardProps } from "./dataTableCard";

/** 斜杠项名：官方规定必须是 `custom-${name}`。 */
export const DATA_TABLE_SLASH_ITEM = `custom-${DATA_TABLE_CARD_NAME}`;
export const DATA_TABLE_GALLERY_SLASH_ITEM = `custom-${DATA_TABLE_GALLERY_CARD_NAME}`;
export const DATA_TABLE_KANBAN_SLASH_ITEM = `custom-${DATA_TABLE_KANBAN_CARD_NAME}`;
export const DATA_TABLE_SLASH_ITEMS = [
  DATA_TABLE_SLASH_ITEM,
  DATA_TABLE_GALLERY_SLASH_ITEM,
  DATA_TABLE_KANBAN_SLASH_ITEM,
] as const;
/**
 * 插入面板里的**独立分组**（261209 用户点单：三个入口不再堆进「小工具」）。
 * 组名取内核 `group-datatable` 语义；本仓固定 zh-cn 默认配置，组位置按 title 定位。
 * 位置 = 面板最末（261210 用户点单「放到最后边」；第三方服务组已被裁掉 ⇒ 在「小工具」之后）。
 */
export const DATA_TABLE_SLASH_GROUP_TITLE = "数据视图";
export const DATA_TABLE_SLASH_GROUP_NAME = "group-datatable";
/** 斜杠面板主搜索词（/table、/gallery、/kanban）。 */
export const DATA_TABLE_MAIN_SEARCH = "/table";
export const DATA_TABLE_GALLERY_MAIN_SEARCH = "/gallery";
export const DATA_TABLE_KANBAN_MAIN_SEARCH = "/kanban";
/** 插入面板图标 symbol id（全限定；见 DataTableIconSymbol）：表格 / 画册 / 看板三个入口各一个。 */
export const DATA_TABLE_ICON_ID = "icon-lake-data-table";
export const DATA_TABLE_GALLERY_ICON_ID = "icon-lake-data-table-gallery";
export const DATA_TABLE_KANBAN_ICON_ID = "icon-lake-data-table-kanban";
/** 插入面板图标：只渲染 `<symbol>`（内核 sprite 约定；颜色继承 currentColor，不锁主题）。 */
export function DataTableIconSymbol() {
  return (
    <>
      <symbol id={DATA_TABLE_ICON_ID} viewBox="0 0 72 72" fill="none">
        <rect x="9" y="14" width="54" height="44" rx="6" stroke="currentColor" strokeWidth="3" />
        <path d="M9 28H63" stroke="currentColor" strokeWidth="3" />
        <path d="M27 28V58M45 28V58" stroke="currentColor" strokeWidth="3" />
        <path d="M9 28V18C9 15.8 10.8 14 13 14H59C61.2 14 63 15.8 63 18V28Z" fill="currentColor" fillOpacity="0.14" />
      </symbol>
      {/* 画册：封面墙（2×2 卡片，语雀 Add tab 同款语义）。 */}
      <symbol id={DATA_TABLE_GALLERY_ICON_ID} viewBox="0 0 72 72" fill="none">
        <rect x="9" y="14" width="54" height="44" rx="6" stroke="currentColor" strokeWidth="3" />
        <rect x="15" y="21" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" fill="currentColor" fillOpacity="0.14" />
        <rect x="39" y="21" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" />
        <rect x="15" y="39" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" />
        <rect x="39" y="39" width="18" height="13" rx="3" stroke="currentColor" strokeWidth="2.5" fill="currentColor" fillOpacity="0.14" />
      </symbol>
      {/* 看板：三列 + 列内卡片（语雀 Add tab 同款语义）。 */}
      <symbol id={DATA_TABLE_KANBAN_ICON_ID} viewBox="0 0 72 72" fill="none">
        <rect x="9" y="14" width="54" height="44" rx="6" stroke="currentColor" strokeWidth="3" />
        <path d="M27 14V58M45 14V58" stroke="currentColor" strokeWidth="3" />
        <rect x="13" y="21" width="10" height="9" rx="2.5" fill="currentColor" fillOpacity="0.14" />
        <rect x="31" y="21" width="10" height="14" rx="2.5" fill="currentColor" fillOpacity="0.14" />
        <rect x="49" y="21" width="10" height="6" rx="2.5" fill="currentColor" fillOpacity="0.14" />
      </symbol>
    </>
  );
}

/** 卡片描述里**与 React 无关**的部分（同名同形对齐全仓 customCard 约定）。 */
export const DATA_TABLE_CARD_META = {
  name: DATA_TABLE_CARD_NAME,
  cardType: "block" as const,
  slash: {
    icon: DATA_TABLE_ICON_ID,
    mainSearch: DATA_TABLE_MAIN_SEARCH,
    label: "数据表",
    description: "在文档里直接编辑",
    keywords: ["table", "数据表", "表格", "多维表", "bitable", "grid"],
  },
  initValue: DATA_TABLE_INITIAL_VALUE,
  writeText: (value: unknown): string => dataTableWriteText(value),
  writeHtml: (value: unknown): string => dataTableWriteHtml(value),
};

export const DATA_TABLE_GALLERY_CARD_META = {
  ...DATA_TABLE_CARD_META,
  name: DATA_TABLE_GALLERY_CARD_NAME,
  slash: {
    ...DATA_TABLE_CARD_META.slash,
    mainSearch: DATA_TABLE_GALLERY_MAIN_SEARCH,
    icon: DATA_TABLE_GALLERY_ICON_ID,
    label: "画册",
    description: "封面墙展示记录",
    keywords: ["gallery", "画册", "图库", "封面", "table"],
  },
  initValue: DATA_TABLE_GALLERY_INITIAL_VALUE,
};

export const DATA_TABLE_KANBAN_CARD_META = {
  ...DATA_TABLE_CARD_META,
  name: DATA_TABLE_KANBAN_CARD_NAME,
  slash: {
    ...DATA_TABLE_CARD_META.slash,
    mainSearch: DATA_TABLE_KANBAN_MAIN_SEARCH,
    icon: DATA_TABLE_KANBAN_ICON_ID,
    label: "看板",
    description: "按单选字段分组",
    keywords: ["kanban", "看板", "状态", "分组", "table"],
  },
  initValue: DATA_TABLE_KANBAN_INITIAL_VALUE,
};

const loadCard = () => import("./dataTableCard");
const LazyEditor = retryableModule(loadCard, "DataTableCardEditor");
const LazyViewer = retryableModule(loadCard, "DataTableCardViewer");

class DataTableLoadBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    prepareModuleRetry(error);
    console.error("[data-table]", error);
  }

  render() {
    if (this.state.failed) {
      const button = document.body.classList.contains("lake-mobile") ? "mb-btn mb-btn--secondary" : "ln-btn ln-btn--secondary";
      return <div role="alert" data-event-boundary="card">
        数据表加载失败
        <button type="button" className={button} onClick={() => this.setState({ failed: false })}>重试</button>
      </div>;
    }
    return <Suspense fallback={<div role="status" data-event-boundary="card">正在加载数据表…</div>}>{this.props.children}</Suspense>;
  }
}

// 内核的 React 代理会把 ref 传给卡。三个编辑入口只固定各自的初始视图。
function makeEditorComponent(template: DataTableTemplate) {
  return forwardRef<unknown, DataTableCardProps>(function DataTableEditorComponent(props, _ref) {
    return <DataTableLoadBoundary><LazyEditor {...props} template={template} /></DataTableLoadBoundary>;
  });
}

const DataTableEditorComponent = makeEditorComponent("grid");
const DataTableGalleryEditorComponent = makeEditorComponent("gallery");
const DataTableKanbanEditorComponent = makeEditorComponent("kanban");

const DataTableViewerComponent = forwardRef<unknown, DataTableCardProps>(function DataTableViewerComponent(props, _ref) {
  return <DataTableLoadBoundary><LazyViewer cardValue={props.cardValue} /></DataTableLoadBoundary>;
});

/** 内核注册用的完整卡片描述（组件 + meta）。 */
export const dataTableCardConfig = {
  ...DATA_TABLE_CARD_META,
  editorComponent: DataTableEditorComponent,
  viewerComponent: DataTableViewerComponent,
};

export const dataTableGalleryCardConfig = {
  ...DATA_TABLE_GALLERY_CARD_META,
  editorComponent: DataTableGalleryEditorComponent,
  viewerComponent: DataTableViewerComponent,
};

export const dataTableKanbanCardConfig = {
  ...DATA_TABLE_KANBAN_CARD_META,
  editorComponent: DataTableKanbanEditorComponent,
  viewerComponent: DataTableViewerComponent,
};

/**
 * 把本卡追加进内核 `customCard.cards`（幂等；必须在 prepareCustomCards 之前调用）。
 * 三个入口共用组件，只有 name / initValue / 斜杠项不同；图标 sprite 只由第一张卡注入一次
 * （三张卡引用同一个 symbol id，重复注入会产生重复 id）。
 */
export function registerDataTableCard(config: Record<string, unknown>): void {
  appendCustomCard(config, DATA_TABLE_CARD_NAME, dataTableCardConfig, DataTableIconSymbol);
  appendCustomCard(config, DATA_TABLE_GALLERY_CARD_NAME, dataTableGalleryCardConfig);
  appendCustomCard(config, DATA_TABLE_KANBAN_CARD_NAME, dataTableKanbanCardConfig);
}

/** 把三个斜杠项放进独立的「数据视图」分组（官方口径；幂等，其它组一字不动）。 */
export function withDataTableSlashGroup(groups: unknown[]): unknown[] {
  return withCustomCardSlashGroup(groups, {
    title: DATA_TABLE_SLASH_GROUP_TITLE,
    name: DATA_TABLE_SLASH_GROUP_NAME,
    items: DATA_TABLE_SLASH_ITEMS,
  });
}
