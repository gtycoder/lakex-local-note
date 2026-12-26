/**
 * 页签卡高度（261227 用户点单：块底拖拽句柄放大/缩小）。
 * 与代码块高度同口径：只记设备本地 localStorage（noteId → { cardId: height }），
 * 不写 TabsCardValue / 不进正文 / 不同步；重开/阅读态重放。
 */
import { writeLocalStorage } from "../../lib/localStorageSafe";

export const TABS_CARD_HEIGHT_KEY_PREFIX = "lakex-local-notes-v3.tabs-card-height.";
export const TABS_CARD_HEIGHT_MIN = 120;
export const TABS_CARD_HEIGHT_MAX = 1600;

export type TabsCardHeightMap = Record<string, number>;

export function clampTabsCardHeight(value: number): number {
  if (!Number.isFinite(value)) return TABS_CARD_HEIGHT_MIN;
  return Math.max(TABS_CARD_HEIGHT_MIN, Math.min(TABS_CARD_HEIGHT_MAX, Math.round(value)));
}

export function readTabsCardHeights(noteId: string): TabsCardHeightMap {
  try {
    const raw = localStorage.getItem(TABS_CARD_HEIGHT_KEY_PREFIX + noteId);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!parsed || typeof parsed !== "object") return {};
    const out: TabsCardHeightMap = {};
    for (const [cardId, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value !== "number" || !Number.isFinite(value) || value < TABS_CARD_HEIGHT_MIN) continue;
      out[cardId] = Math.min(TABS_CARD_HEIGHT_MAX, Math.round(value));
    }
    return out;
  } catch {
    return {};
  }
}

export function writeTabsCardHeight(noteId: string, cardId: string, height: number): boolean {
  if (!noteId || !cardId || !Number.isFinite(height)) return false;
  const next = readTabsCardHeights(noteId);
  next[cardId] = clampTabsCardHeight(height);
  return writeLocalStorage(TABS_CARD_HEIGHT_KEY_PREFIX + noteId, JSON.stringify(next));
}
