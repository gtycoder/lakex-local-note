/**
 * 移动端表格编辑态面板（面板占住键盘区域展开，dock 停在面板上沿）。
 *
 * 261215 样式收口：面板外壳与内部条目统一复用文档编辑 dock 的 `med-panel` / `med-font-panel` /
 * `med-f-row` / `med-f-card` / `med-f-btn` / `med-f-sw` 等原语，表格只保留与文档相同的白色分组卡片和
 * 统一图标（B/I/U/S 等不再用文本字形）。表格特有的「插入行列 4 连块」「冻结/缩放」「数字格式等二级项」
 * 仍保留原功能，只换成文档面板同一套几何与状态色。
 *
 * 纯展示：所有动作经 props 抛给 MobileUsheetViewer（命令分派仍在 useSheetCommandActions）。
 */
import type { ReactNode } from "react";
import { USHEET_DEFAULT_FONT_SIZE } from "../../core/usheetDoc";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDownAZ,
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpAZ,
  ArrowUpToLine,
  Bold,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Eraser,
  FileText,
  Filter,
  FunctionSquare,
  Hash,
  Image,
  Italic,
  Link2,
  Merge,
  Minus,
  Paintbrush,
  PenLine,
  Plus,
  Search,
  Snowflake,
  SquareDashed,
  Strikethrough,
  Underline,
} from "lucide-react";
import {
  SHEET_ALIGN_H,
  SHEET_ALIGN_V,
  SHEET_DATA_ROWS,
  SHEET_DOCK_ITEMS,
  SHEET_FILL_LIGHT,
  SHEET_FILL_STRONG,
  SHEET_FONT_COLORS,
  SHEET_FONT_SIZES,
  SHEET_FORMAT_TOGGLES,
  SHEET_INSERTER_ACTIONS,
  SHEET_INSERT_TILES,
  SHEET_MORE_ROWS,
  SHEET_VIEW_ROWS,
  SHEET_ZOOM_LEVELS,
  buildMoreSubMenu,
  sheetColorEquals,
  type SheetCellFormatLite,
  type SheetDockId,
  type SheetMoreId,
  type SheetPanelRow,
} from "./usheetChromeModel";

const INS_ICONS = {
  "row-above": ArrowUpToLine,
  "row-below": ArrowDownToLine,
  "col-left": ArrowLeftToLine,
  "col-right": ArrowRightToLine,
} as const;

const TILE_ICONS = {
  image: Image,
  sign: PenLine,
  link: Link2,
  date: Calendar,
} as const;

const FORMAT_ICONS = {
  bold: Bold,
  italic: Italic,
  underline: Underline,
  strike: Strikethrough,
} as const;

/** 面板列表行的行首图标（模型里只存 id，组件映射在这里，单一来源）。 */
const ROW_ICONS: Record<string, typeof Search> = {
  sortAsc: ArrowUpAZ,
  sortDesc: ArrowDownAZ,
  filter: Filter,
  find: Search,
  freeze: Snowflake,
  form: FileText,
  number: Hash,
  border: SquareDashed,
  formula: FunctionSquare,
  merge: Merge,
  painter: Paintbrush,
  clear: Eraser,
};

export interface SheetDockPanelProps {
  open: SheetDockId;
  fmt: SheetCellFormatLite;
  filterOn: boolean;
  freeze: "none" | "row" | "col";
  zoom: number;
  sub: "numfmt" | "border" | "formula" | null;
  onInsert: (id: string) => void;
  onFormat: (id: string) => void;
  onAlignH: (value: "left" | "center" | "right") => void;
  onAlignV: (value: "top" | "middle" | "bottom") => void;
  onFontColor: (value: string) => void;
  onFill: (value: string) => void;
  onFontSize: (size: number) => void;
  onClearFormat: () => void;
  onData: (id: string) => void;
  onView: (id: string) => void;
  onZoom: (value: number) => void;
  onMore: (id: SheetMoreId) => void;
  onMoreSub: (id: string) => void;
  onSubBack: () => void;
}

function chunkRows<T>(rows: ReadonlyArray<T>, size: number): T[][] {
  const groups: T[][] = [];
  for (let index = 0; index < rows.length; index += size) groups.push(rows.slice(index, index + size));
  return groups;
}

export function SheetDockPanel(props: SheetDockPanelProps) {
  const { open, sub } = props;
  return (
    <div className="med-font-panel" role="region" aria-label={SHEET_DOCK_ITEMS.find((item) => item.id === open)?.label}>
      {open === "insert" ? <InsertPanel {...props} /> : null}
      {open === "format" ? <FormatPanel {...props} /> : null}
      {open === "data" ? <DataPanel {...props} /> : null}
      {open === "view" ? <ViewPanel {...props} /> : null}
      {open === "more" ? (sub ? <MoreSubPanel {...props} sub={sub} /> : <MorePanel {...props} />) : null}
    </div>
  );
}

function InsertPanel({ onInsert }: SheetDockPanelProps) {
  return (
    <>
      <div className="med-f-row">
        <div className="med-f-card" role="group" aria-label="插入行列">
          {SHEET_INSERTER_ACTIONS.map((action) => {
            const Icon = INS_ICONS[action.id];
            return (
              <button
                key={action.id}
                type="button"
                className="med-f-btn"
                aria-label={action.label}
                title={action.label}
                onClick={() => onInsert(action.id)}
              >
                <Icon size={20} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="med-ins-grid med-ins-grid--tile" role="group" aria-label="插入内容">
        {SHEET_INSERT_TILES.map((tile) => {
          const Icon = TILE_ICONS[tile.id];
          return (
            <button
              key={tile.id}
              type="button"
              className="med-ins-item"
              aria-label={tile.label}
              onClick={() => onInsert(tile.id)}
            >
              <Icon size={22} />
              <span className="med-ins-label">{tile.label}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

const ALIGN_H_ICONS = { left: AlignLeft, center: AlignCenter, right: AlignRight } as const;
const ALIGN_V_ICONS = {
  top: AlignVerticalJustifyStart,
  middle: AlignVerticalJustifyCenter,
  bottom: AlignVerticalJustifyEnd,
} as const;

/** 字号步进：− 当前 +（显示真实字号；未设式样回退 = USHEET_DEFAULT_FONT_SIZE，与渲染底一致）。 */
function FontSizeStepper({ size, onFontSize }: { size?: number; onFontSize: (size: number) => void }) {
  const current = size || USHEET_DEFAULT_FONT_SIZE;
  let index = SHEET_FONT_SIZES.findIndex((value) => value >= current);
  if (index < 0) index = SHEET_FONT_SIZES.length - 1;
  const prev = SHEET_FONT_SIZES[Math.max(0, index - 1)];
  const next = SHEET_FONT_SIZES[Math.min(SHEET_FONT_SIZES.length - 1, index + 1)];
  return (
    <div className="med-f-step" role="group" aria-label="字号">
      <span className="med-f-step__label">字号</span>
      <button
        type="button"
        className="med-f-btn med-f-step__btn"
        aria-label="减小字号"
        title="减小字号"
        disabled={current <= SHEET_FONT_SIZES[0]}
        onClick={() => onFontSize(prev)}
      >
        <Minus size={18} />
      </button>
      <span className="med-f-step__value" aria-label="当前字号">{current}</span>
      <button
        type="button"
        className="med-f-btn med-f-step__btn"
        aria-label="增大字号"
        title="增大字号"
        disabled={current >= SHEET_FONT_SIZES[SHEET_FONT_SIZES.length - 1]}
        onClick={() => onFontSize(next)}
      >
        <Plus size={18} />
      </button>
    </div>
  );
}

function FormatPanel({ fmt, onFormat, onAlignH, onAlignV, onFontColor, onFill, onFontSize, onClearFormat }: SheetDockPanelProps) {
  const alignCurrent = fmt.align === "normal" ? "right" : fmt.align;
  // 内核默认垂直对齐读出来是 general；视觉上等价于居中，反显要落在「中」上。
  const valignCurrent = !fmt.valign || fmt.valign === "general" ? "middle" : fmt.valign;
  return (
    <>
      <div className="med-f-row">
        <div className="med-f-card med-f-step">
          <FontSizeStepper size={fmt.size} onFontSize={onFontSize} />
        </div>
        <div className="med-f-card">
          {SHEET_FORMAT_TOGGLES.map((item) => {
            const Icon = FORMAT_ICONS[item.id];
            return (
              <button
                key={item.id}
                type="button"
                className={"med-f-btn" + (fmt[item.id] ? " med-f-on" : "")}
                aria-label={item.label}
                title={item.label}
                aria-pressed={Boolean(fmt[item.id])}
                onClick={() => onFormat(item.id)}
              >
                <Icon size={19} />
              </button>
            );
          })}
          <button type="button" className="med-f-btn" aria-label="清除格式" title="清除格式" onClick={onClearFormat}>
            <Eraser size={20} />
          </button>
        </div>
      </div>
      <div className="med-f-row">
        <div className="med-f-card" role="group" aria-label="水平对齐">
          {SHEET_ALIGN_H.map((item) => {
            const Icon = ALIGN_H_ICONS[item.id];
            return (
              <button
                key={item.id}
                type="button"
                className={"med-f-btn" + (alignCurrent === item.id ? " med-f-on" : "")}
                aria-label={"水平对齐 " + item.label}
                title={"水平对齐 " + item.label}
                aria-pressed={alignCurrent === item.id}
                onClick={() => onAlignH(item.id)}
              >
                <Icon size={20} />
              </button>
            );
          })}
        </div>
        <div className="med-f-card" role="group" aria-label="垂直对齐">
          {SHEET_ALIGN_V.map((item) => {
            const Icon = ALIGN_V_ICONS[item.id];
            return (
              <button
                key={item.id}
                type="button"
                className={"med-f-btn" + (valignCurrent === item.id ? " med-f-on" : "")}
                aria-label={"垂直对齐 " + item.label}
                title={"垂直对齐 " + item.label}
                aria-pressed={valignCurrent === item.id}
                onClick={() => onAlignV(item.id)}
              >
                <Icon size={20} />
              </button>
            );
          })}
        </div>
      </div>
      <div className="med-f-row">
        <div className="med-f-card med-f-colors" role="group" aria-label="字体颜色">
          {SHEET_FONT_COLORS.map((color) => {
            const on = sheetColorEquals(fmt.fontColor, color.value);
            return (
              <button
                key={color.id}
                type="button"
                className={"med-f-btn" + (on ? " med-f-on" : "")}
                aria-label={"字体颜色 " + color.label}
                aria-pressed={on}
                title={"字体颜色 " + color.label}
                style={color.value ? { color: color.value } : undefined}
                onClick={() => onFontColor(color.value)}
              >
                A
              </button>
            );
          })}
        </div>
      </div>
      <div className="med-f-row">
        <div className="med-f-card med-f-board" role="group" aria-label="背景填充">
          <div className="med-f-board-row">
            {SHEET_FILL_LIGHT.map((fill) => {
              const on = sheetColorEquals(fmt.bgColor, fill.value);
              return (
                <button
                  key={fill.id}
                  type="button"
                  className={"med-f-sw" + (fill.value ? "" : " med-f-sw--none") + (on ? " is-on" : "")}
                  aria-label={"背景填充 " + fill.label}
                  aria-pressed={on}
                  title={"背景填充 " + fill.label}
                  style={fill.value ? { background: fill.value } : undefined}
                  onClick={() => onFill(fill.value)}
                />
              );
            })}
          </div>
          <div className="med-f-board-row">
            {SHEET_FILL_STRONG.map((fill) => {
              const on = sheetColorEquals(fmt.bgColor, fill.value);
              return (
                <button
                  key={fill.id}
                  type="button"
                  className={"med-f-sw" + (on ? " is-on" : "")}
                  aria-label={"背景填充 " + fill.label}
                  aria-pressed={on}
                  title={"背景填充 " + fill.label}
                  style={{ background: fill.value }}
                  onClick={() => onFill(fill.value)}
                />
              );
            })}
          </div>
        </div>
      </div>
    </>
  );
}

const ROW_ICON_COMPONENT = (row: { icon?: string }) => {
  const Icon = row.icon ? ROW_ICONS[row.icon] : undefined;
  return Icon ? <Icon size={18} aria-hidden="true" /> : null;
};

function SheetActionButton({
  row,
  note,
  hasChild,
  trailing,
  onClick,
}: {
  row: Pick<SheetPanelRow, "label" | "icon" | "disabled">;
  note?: string;
  hasChild?: boolean;
  trailing?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="med-f-btn"
      aria-label={row.label}
      disabled={row.disabled}
      onClick={onClick}
    >
      <ROW_ICON_COMPONENT icon={row.icon} />
      <span className="med-f-label">{row.label}</span>
      {note ? <span className="mb-usheet-note">{note}</span> : null}
      {trailing}
      {hasChild ? <ChevronRight size={16} className="mb-usheet-chevron" aria-hidden="true" /> : null}
    </button>
  );
}

function DataPanel({ filterOn, onData }: SheetDockPanelProps) {
  return (
    <>
      {chunkRows(SHEET_DATA_ROWS, 2).map((group) => (
        <div className="med-f-row" key={group.map((row) => row.id).join("-")}>
          <div className="med-f-card">
            {group.map((row) => (
              <SheetActionButton
                key={row.id}
                row={row}
                onClick={() => onData(row.id)}
                trailing={row.switch ? <span className={"mb-usheet-switch" + (filterOn ? " is-on" : "")} aria-hidden="true" /> : null}
              />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function ViewPanel({ freeze, zoom, onView, onZoom }: SheetDockPanelProps) {
  const freezeText = freeze === "none" ? "未冻结" : freeze === "row" ? "首行" : "首列";
  return (
    <>
      {chunkRows(SHEET_VIEW_ROWS, 2).map((group) => (
        <div className="med-f-row" key={group.map((row) => row.id).join("-")}>
          <div className="med-f-card">
            {group.map((row) => (
              <SheetActionButton
                key={row.id}
                row={row}
                note={row.id === "freeze" ? freezeText : row.note}
                onClick={() => onView(row.id)}
              />
            ))}
          </div>
        </div>
      ))}
      <div className="med-f-row" role="group" aria-label="视图比例">
        <div className="med-f-card">
          {SHEET_ZOOM_LEVELS.map((level) => (
            <button
              key={level.id}
              type="button"
              className={"med-f-btn" + (Math.abs(zoom - level.value) < 0.001 ? " med-f-on" : "")}
              aria-label={level.label}
              aria-pressed={Math.abs(zoom - level.value) < 0.001}
              onClick={() => onZoom(level.value)}
            >
              <span className="med-f-label">{level.label}</span>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}

function MorePanel({ onMore }: SheetDockPanelProps) {
  return (
    <>
      {chunkRows(SHEET_MORE_ROWS, 2).map((group) => (
        <div className="med-f-row" key={group.map((row) => row.id).join("-")}>
          <div className="med-f-card">
            {group.map((row) => (
              <SheetActionButton
                key={row.id}
                row={row}
                hasChild={["numfmt", "border", "formula"].includes(row.id)}
                onClick={() => onMore(row.id)}
              />
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

function MoreSubPanel({ sub, fmt, onMoreSub, onSubBack }: SheetDockPanelProps & { sub: "numfmt" | "border" | "formula" }) {
  const items = buildMoreSubMenu(sub, fmt.numfmt);
  const title = sub === "numfmt" ? "数字格式" : sub === "border" ? "边框" : "公式";
  return (
    <>
      <div className="med-f-row">
        <div className="med-f-card">
          <button type="button" className="mb-usheet-back med-f-btn" onClick={onSubBack}>
            <ChevronLeft size={18} />
            <span className="med-f-label">{title}</span>
          </button>
        </div>
      </div>
      {chunkRows(items, 2).map((group) => (
        <div className="med-f-row" key={group.map((item) => item.id).join("-")}>
          <div className="med-f-card">
            {group.map((item) => (
              <button
                key={item.id}
                type="button"
                className="med-f-btn"
                aria-label={item.label}
                onClick={() => onMoreSub(item.id)}
              >
                <span className="med-f-label">{item.label}</span>
                {item.note ? <span className="mb-usheet-note">{item.note}</span> : null}
              </button>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}

export default SheetDockPanel;
