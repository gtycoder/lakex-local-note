import { describe, expect, it } from "vitest";
import type { PlaitBoard, PlaitElement } from "@plait/core";
import { preserveMindRootPaint } from "../../../vendor/lakex-doc-react/src/cards/DrawingBoard/mindRootPaint";

describe("261228：主题更新保留导图根自定义外观", () => {
  it("applyTheme 跳过导图根，其它块照常交给原实现", () => {
    const calls: PlaitElement[] = [];
    const board = { applyTheme: (element: PlaitElement) => calls.push(element) } as unknown as PlaitBoard;
    preserveMindRootPaint(board);
    const mindRoot = { id: "m1", type: "mind", fill: "#00CED1", strokeColor: "#808080" } as unknown as PlaitElement;
    const paragraph = { id: "p1", type: "paragraph" } as unknown as PlaitElement;
    board.applyTheme(mindRoot);
    board.applyTheme(paragraph);
    expect(calls).toEqual([paragraph]);
  });
});
