/**
 * 261228：导图根的自定义 fill / strokeColor / branchColor 是用户外观，属于文档数据。
 * @plait/mind 的 withMind.applyTheme 会在主题更新时对导图根调用 Transforms.setNode 清掉这三项；
 * 初始化阶段会破坏 MIND_ELEMENT_TO_NODE（重开 / 只读整卡报 can not get node），运行期会静默丢外观并触发保存。
 * 这里让主题切换仍更新 board.theme，但导图根跳过上游的 paint 清理。
 */
import type { PlaitBoard } from "@plait/core";
import { PlaitMind } from "@plait/mind";

export function preserveMindRootPaint(board: PlaitBoard): void {
  const applyTheme = board.applyTheme;
  board.applyTheme = (element) => {
    if (!PlaitMind.isMind(element)) applyTheme(element);
  };
}
