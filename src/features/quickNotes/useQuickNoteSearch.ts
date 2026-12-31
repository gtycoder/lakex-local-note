/**
 * 小记空间内搜索的输入/防抖状态（261231 Q6）：200–250ms 防抖即时过滤；Enter 立即提交、Esc 清除；
 * 中文输入法组合期间不提交（compositionstart/end）。范围仍是 core/quickNoteSearch 的轻量字段。
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const QUICK_NOTE_SEARCH_DEBOUNCE_MS = 220;

export interface QuickNoteSearchApi {
  searchOpen: boolean;
  searchInput: string;
  /** 实际过滤用的查询（防抖 / Enter / 清空后更新）。 */
  searchQuery: string;
  setSearchInput(value: string): void;
  /** 打开搜索框：回填上次提交的查询（对齐旧行为）。 */
  open(): void;
  close(): void;
  /** 立即提交（Enter）：取消防抖计时器。 */
  commit(): void;
  /** 清空输入与查询（保持搜索框打开）。 */
  clear(): void;
  onCompositionStart(): void;
  onCompositionEnd(): void;
}

export function useQuickNoteSearch(): QuickNoteSearchApi {
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchInput, setSearchInputState] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const latestInputRef = useRef("");
  const composingRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) { window.clearTimeout(timerRef.current); timerRef.current = null; }
  }, []);

  const schedule = useCallback((value: string) => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setSearchQuery(value.trim());
    }, QUICK_NOTE_SEARCH_DEBOUNCE_MS);
  }, [clearTimer]);

  const setSearchInput = useCallback((value: string) => {
    latestInputRef.current = value;
    setSearchInputState(value);
    // 组合输入中不提交（避免打断中文输入法）；compositionend 后再排防抖。
    if (composingRef.current) return;
    schedule(value);
  }, [schedule]);

  const open = useCallback(() => {
    setSearchOpen(true);
    clearTimer();
    setSearchInputState(searchQuery);
    latestInputRef.current = searchQuery;
  }, [searchQuery, clearTimer]);

  const close = useCallback(() => {
    clearTimer();
    setSearchOpen(false);
    setSearchInputState("");
    latestInputRef.current = "";
    setSearchQuery("");
  }, [clearTimer]);

  const commit = useCallback(() => {
    clearTimer();
    setSearchQuery(latestInputRef.current.trim());
  }, [clearTimer]);

  const clear = useCallback(() => {
    clearTimer();
    setSearchInputState("");
    latestInputRef.current = "";
    setSearchQuery("");
  }, [clearTimer]);

  const onCompositionStart = useCallback(() => {
    composingRef.current = true;
    clearTimer();
  }, [clearTimer]);

  const onCompositionEnd = useCallback(() => {
    composingRef.current = false;
    schedule(latestInputRef.current);
  }, [schedule]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  return { searchOpen, searchInput, searchQuery, setSearchInput, open, close, commit, clear, onCompositionStart, onCompositionEnd };
}
