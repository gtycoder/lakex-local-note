/**
 * 首次同步「选择合并方式」全局弹窗（261215）：MobileSyncHost 按需 lazy 加载本组件。
 * 选项动态裁切来自 core/firstEncounter.visibleEncounterOptions（仅首次同步触发）；
 * 选定/取消都交给 manualSync（重跑同步、取消清续传标记）。
 */
import { useSyncExternalStore } from "react";
import { MobileSheet } from "../ui/MobileSheet";
import { encounterFactsText, visibleEncounterOptions } from "../../core/firstEncounter.js";
import { getPendingEncounterFacts, subscribePendingEncounterFacts } from "./encounterStore";
import { chooseEncounter, cancelEncounter } from "./manualSync";

export function FirstEncounterSheet() {
  const facts = useSyncExternalStore(subscribePendingEncounterFacts, getPendingEncounterFacts, getPendingEncounterFacts);
  if (!facts) return null;
  return (
    <MobileSheet
      open
      title="首次同步：选择合并方式"
      onClose={cancelEncounter}
      bodyClassName="mb-sheet__body--form"
      className="mb-sheet--auto"
      resizable={false}
    >
      <p className="mb-sync-encounter__desc">
        {encounterFactsText(facts)}。本机与云端此前没有共同历史，请选择这次怎么合并（选定后不再询问）：
      </p>
      <div className="mb-sync-encounter__options">
        {visibleEncounterOptions(facts).map((o) => (
          <button key={o.mode} className="mb-btn mb-btn--outlined" title={o.hint} onClick={() => void chooseEncounter({ mode: o.mode, targetKey: facts.targetKey })}>
            {o.label}
          </button>
        ))}
      </div>
      <button className="mb-btn mb-btn--ghost mb-sync-encounter__cancel" onClick={cancelEncounter}>取消（本次不同步）</button>
    </MobileSheet>
  );
}
