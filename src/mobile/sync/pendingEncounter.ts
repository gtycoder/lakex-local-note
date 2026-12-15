import { parseFirstEncounterChoice, type FirstEncounterChoice } from "../../core/firstEncounter.js";

// 旧键可能由未受理的调用写入，只有新键能证明轮次已经开始。
const KEY = "lakex-local-notes-mobile.accepted-first-encounter";

export function writePendingEncounter(choice: FirstEncounterChoice): void {
  try { localStorage.setItem(KEY, JSON.stringify(choice)); } catch { /* 存储不可用：本轮仍使用入参 */ }
}

export function readPendingEncounter(): FirstEncounterChoice | undefined {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? parseFirstEncounterChoice(raw) : undefined;
  } catch { return undefined; }
}

export function clearPendingEncounter(): void {
  try { localStorage.removeItem(KEY); } catch { /* 存储不可用 */ }
}
