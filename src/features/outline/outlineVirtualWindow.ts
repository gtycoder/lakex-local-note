/**
 * 261224 · 大纲虚拟窗口（借鉴 Aexus-Reader TocHeightIndex）。
 *
 * 用 Float64Array 保存每行高度与前缀和（offsets）。滚动时二分找首尾可见行，
 * 只挂视口上下各 OVERSCAN 行；被量到的行高与估计不同时只重算该行之后的前缀和。
 * 调用方（OutlineList）负责把真实 DOM 高度喂给 measure() 并补偿滚动位置。
 */
export const OUTLINE_ROW_ESTIMATE = 26;
export const OUTLINE_OVERSCAN = 6;

export interface OutlineVirtualWindow {
  start: number;
  end: number;
  firstVisible: number;
  lastVisible: number;
  offsetTop: number;
  totalHeight: number;
}

export class OutlineHeightIndex {
  private readonly heights: Float64Array;
  private readonly offsets: Float64Array;

  constructor(count: number, estimate = OUTLINE_ROW_ESTIMATE) {
    this.heights = new Float64Array(count).fill(estimate);
    this.offsets = new Float64Array(count + 1);
    this.rebuild(0);
  }

  get count(): number {
    return this.heights.length;
  }

  rowTop(index: number): number {
    return this.offsets[index] ?? this.offsets[this.heights.length];
  }

  rowHeight(index: number): number {
    return this.heights[index] ?? OUTLINE_ROW_ESTIMATE;
  }

  totalHeight(): number {
    return this.offsets[this.heights.length];
  }

  private rebuild(start: number): void {
    for (let i = Math.max(0, start); i < this.heights.length; i++) {
      this.offsets[i + 1] = this.offsets[i] + this.heights[i];
    }
  }

  indexAtOffset(y: number): number {
    let low = 0;
    let high = this.heights.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >>> 1;
      if (this.offsets[mid] <= y) low = mid;
      else high = mid - 1;
    }
    return low;
  }

  /** 用已挂载行的实测高度更新；返回测量前所有行总变化 delta，供调用方保锚。 */
  measure(rows: ReadonlyMap<number, number>, firstVisible: number): { delta: number; changed: boolean } {
    let start = this.heights.length;
    let delta = 0;
    for (const [i, height] of rows) {
      if (!Number.isFinite(height) || height <= 0 || i < 0 || i >= this.heights.length) continue;
      if (Math.abs(height - this.heights[i]) < 0.5) continue;
      if (i < firstVisible) delta += height - this.heights[i];
      this.heights[i] = height;
      if (i < start) start = i;
    }
    if (start < this.heights.length) this.rebuild(start);
    return { delta, changed: start < this.heights.length };
  }

  window(top: number, viewportHeight: number): OutlineVirtualWindow {
    const n = this.heights.length;
    if (n === 0) {
      return { start: 0, end: 0, firstVisible: 0, lastVisible: 0, offsetTop: 0, totalHeight: 0 };
    }
    const firstVisible = this.indexAtOffset(Math.max(0, top));
    const lastVisible = this.indexAtOffset(Math.max(0, top + Math.max(1, viewportHeight)));
    const start = Math.max(0, firstVisible - OUTLINE_OVERSCAN);
    const end = Math.min(n, lastVisible + OUTLINE_OVERSCAN + 1);
    return { start, end, firstVisible, lastVisible, offsetTop: this.offsets[start], totalHeight: this.totalHeight() };
  }
}
