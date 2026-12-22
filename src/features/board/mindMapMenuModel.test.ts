/**
 * 画板思维导图菜单的纯数据模型测试：标记读写 / 同值取消 / 选项表。
 * 无 DOM、无 plait 依赖。
 */
import { describe, expect, it } from "vitest";
import {
  MIND_BRANCH_SHAPE_OPTIONS,
  MIND_FLAG_COLORS,
  MIND_LAYOUT_OPTIONS,
  MIND_MARKER_GROUPS,
  MIND_MARKER_VALUES,
  MIND_NODE_SHAPE_OPTIONS,
  MIND_PRIORITY_COLORS,
  MIND_PROGRESS_RATIOS,
  describeMindMarkers,
  hasMindMarkers,
  mindMarkerAriaLabel,
  nextMindMarkerValue,
  readMindMarkers,
} from "../../../vendor/lakex-doc-react/src/cards/DrawingBoard/mindMapMenuModel";

describe("思维导图菜单数据模型", () => {
  it("结构 9 种、分支 2 种、节点形状 2 种（plait 原生能力）", () => {
    expect(MIND_LAYOUT_OPTIONS).toHaveLength(9);
    expect(new Set(MIND_LAYOUT_OPTIONS.map((option) => option.key)).size).toBe(9);
    expect(MIND_BRANCH_SHAPE_OPTIONS.map((option) => option.key)).toEqual(["bight", "polyline"]);
    expect(MIND_NODE_SHAPE_OPTIONS.map((option) => option.key)).toEqual(["round-rectangle", "underline"]);
    expect(MIND_LAYOUT_OPTIONS.every((option) => option.zh && option.en)).toBe(true);
  });

  it("三类标记各 1-7 项，颜色/比例表齐全", () => {
    expect(MIND_MARKER_GROUPS.map((group) => group.kind)).toEqual(["priority", "progress", "flag"]);
    expect(MIND_MARKER_VALUES).toEqual([1, 2, 3, 4, 5, 6, 7]);
    for (const value of MIND_MARKER_VALUES) {
      expect(MIND_PRIORITY_COLORS[value]).toMatch(/^#/);
      expect(MIND_FLAG_COLORS[value]).toMatch(/^#/);
      expect(typeof MIND_PROGRESS_RATIOS[value - 1]).toBe("number");
    }
    expect(MIND_PROGRESS_RATIOS[0]).toBe(0);
    expect(MIND_PROGRESS_RATIOS.at(-1)).toBe(1);
  });

  it("readMindMarkers 只读合法的 1-7 整数，坏字段丢弃", () => {
    expect(readMindMarkers({ data: { mindMarkers: { priority: 3, progress: 7, flag: 1 } } })).toEqual({
      priority: 3,
      progress: 7,
      flag: 1,
    });
    expect(readMindMarkers({ data: { mindMarkers: { priority: 0, progress: 8, flag: 2.5 } } })).toEqual({});
    expect(readMindMarkers({ data: { mindMarkers: { priority: "3", flag: null } } })).toEqual({});
    expect(readMindMarkers(null)).toEqual({});
    expect(readMindMarkers({ data: { mindMarkers: "oops" } })).toEqual({});
  });

  it("nextMindMarkerValue：同值 = 取消，异值 = 同类替换（三类各最多一个）", () => {
    const element = { data: { mindMarkers: { priority: 3 } } };
    expect(nextMindMarkerValue(element, "priority", 3)).toBeUndefined();
    expect(nextMindMarkerValue(element, "priority", 4)).toBe(4);
    expect(nextMindMarkerValue(element, "flag", 2)).toBe(2);
  });

  it("hasMindMarkers / describeMindMarkers / aria label", () => {
    expect(hasMindMarkers({ data: { mindMarkers: { flag: 1 } } })).toBe(true);
    expect(hasMindMarkers({ data: {} })).toBe(false);
    expect(describeMindMarkers({ data: {} }, true)).toBe("无");
    expect(describeMindMarkers({ data: { mindMarkers: { priority: 1, progress: 7 } } }, true)).toBe("2 个");
    expect(mindMarkerAriaLabel("priority", 3, true)).toBe("优先级 3");
    expect(mindMarkerAriaLabel("progress", 7, true)).toBe("进度 已完成");
    expect(mindMarkerAriaLabel("flag", 5, true)).toBe("旗帜 蓝");
  });
});

