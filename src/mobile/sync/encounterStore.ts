/**
 * 移动端「首次同步选择合并方式」弹窗状态（261215）。
 *
 * 放在独立轻量模块：进度条/MobileSyncHost 在入口 chunk 里订阅它，而手动同步控制器
 * （manualSync，含闸门/确认/首遇解析）与弹窗 UI（FirstEncounterSheet）按需懒加载，
 * 避免把 firstEncounter 等实现拉进首屏 entry（check:bundle 移动端入口预算）。
 */
import type { EncounterPrompt } from "../../core/firstEncounter.js";

let encounterFacts: EncounterPrompt | null = null;
const listeners = new Set<() => void>();

export function getPendingEncounterFacts(): EncounterPrompt | null { return encounterFacts; }

export function subscribePendingEncounterFacts(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setPendingEncounterFacts(next: EncounterPrompt | null): void {
  encounterFacts = next;
  for (const listener of [...listeners]) {
    try { listener(); } catch { /* 订阅方自行负责 */ }
  }
}
