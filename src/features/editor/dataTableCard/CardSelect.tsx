/**
 * 内联数据表卡的下拉选择器（字段单元格 / 看板分组配置 / 看板卡片分组）。
 *
 * 桌面：统一走桌面 AdaptiveSelect 原语（支持 base-select 时是 NativeSelect，否则在同一位置回退到
 * Select 的自有菜单）——弹层、深色主题、键盘/Esc 与焦点归还都由原语负责；卡只给自己的
 * `.lake-data-table__card-select*` 修饰类约束宽度与单元格排版（不覆盖 .ln-* 原语）。
 * 移动端：保留原生 <select>（移动端自有样式层不加载桌面 kit/overlay，沿用本卡移动段的触控几何）。
 */
import { AdaptiveSelect } from "../../../components/ui/AdaptiveSelect";

export interface CardSelectOption {
  value: string;
  label: string;
}

export interface CardSelectProps {
  value: string;
  options: CardSelectOption[];
  onChange: (value: string) => void;
  label: string;
  /** cell = 表格单元格；config = 看板分组字段配置；card = 看板卡片上的分组切换。 */
  variant: "cell" | "config" | "card";
  mobile?: boolean;
  onBlur?: () => void;
}

export function CardSelect({ value, options, onChange, label, variant, mobile = false, onBlur }: CardSelectProps) {
  if (mobile) {
    return (
      <select
        className={"lake-data-table__select lake-data-table__select--" + variant}
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    );
  }
  return (
    <span
      className={"lake-data-table__card-select-wrap lake-data-table__card-select-wrap--" + variant}
      onBlur={(event) => {
        if (!onBlur) return;
        const next = event.relatedTarget as Node | null;
        if (!next || !event.currentTarget.contains(next)) onBlur();
      }}
    >
      <AdaptiveSelect
        label={label}
        value={value}
        options={options}
        onChange={onChange}
        className={"lake-data-table__card-select lake-data-table__card-select--" + variant}
      />
    </span>
  );
}
