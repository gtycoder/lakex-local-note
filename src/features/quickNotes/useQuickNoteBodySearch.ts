/**
 * 小记空间内**正文搜索**（Q6b）：复用既有 quick_notes_fts（IPC `search_quick_notes`），不建第二索引、
 * 不读正文文件到渲染层；**整条查询按单个字符串/短语匹配，不按空白拆词 AND**。
 *
 * 输入 = Q6 防抖后的 searchQuery（Enter 立即 / Esc 清除仍由 useQuickNoteSearch 负责）。
 * - 状态：idle → loading → ready / error / skipped；查询变化当帧即视为 pending（避免误报「无结果」）；
 * - 过期响应丢弃（序号）；失败降级为轻量搜索并保留「重试」；超长查询不发起 IPC（降级提示）；
 * - hits = id → snippet（buildSnippet 产物：已 HTML 转义、仅含 <mark>，渲染层直接用）。
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { native } from "../../lib/native";
import { getNativeErrorMessage } from "../../lib/nativeErrors";
import {
  QUICK_NOTE_BODY_SEARCH_LIMIT,
  QUICK_NOTE_BODY_SEARCH_MAX_QUERY,
  type QuickNoteBodySearchHit,
} from "../../core/quickNoteSearch";

export type QuickNoteBodySearchStatus = "idle" | "loading" | "ready" | "error" | "skipped";

export interface QuickNoteBodySearchState {
  status: QuickNoteBodySearchStatus;
  /** 当前查询对应的正文命中（id → 已转义 HTML snippet）。 */
  hits: ReadonlyMap<string, string>;
  /** error 状态的失败原因（可读文案）；其它状态为 null。 */
  error: string | null;
  /** 当前查询仍在进行（含查询刚变化、effect 尚未跑到的第一帧）⇒ 空态不得报「无结果」。 */
  pending: boolean;
  /** 重试当前查询（error 状态用）。 */
  retry(): void;
}

const EMPTY_HITS: ReadonlyMap<string, string> = new Map();

export function useQuickNoteBodySearch(query: string): QuickNoteBodySearchState {
  const normalized = query.trim();
  const [state, setState] = useState<{ query: string; status: QuickNoteBodySearchStatus; hits: ReadonlyMap<string, string>; error: string | null }>({
    query: "", status: "idle", hits: EMPTY_HITS, error: null,
  });
  const [reloadToken, setReloadToken] = useState(0);
  const seqRef = useRef(0);

  useEffect(() => {
    if (!normalized) {
      seqRef.current += 1;
      setState({ query: "", status: "idle", hits: EMPTY_HITS, error: null });
      return;
    }
    if (normalized.length > QUICK_NOTE_BODY_SEARCH_MAX_QUERY) {
      seqRef.current += 1;
      setState({ query: normalized, status: "skipped", hits: EMPTY_HITS, error: null });
      return;
    }
    const seq = ++seqRef.current;
    setState({ query: normalized, status: "loading", hits: EMPTY_HITS, error: null });
    void native.searchQuickNotes(normalized, QUICK_NOTE_BODY_SEARCH_LIMIT)
      .then((results: QuickNoteBodySearchHit[] | null | undefined) => {
        if (seq !== seqRef.current) return; // 过期响应：丢弃
        const hits = new Map<string, string>();
        for (const hit of results ?? []) {
          if (hit && typeof hit.id === "string" && hit.id) hits.set(hit.id, typeof hit.snippet === "string" ? hit.snippet : "");
        }
        setState({ query: normalized, status: "ready", hits, error: null });
      })
      .catch((reason: unknown) => {
        if (seq !== seqRef.current) return;
        const message = getNativeErrorMessage(reason) || "正文搜索失败";
        setState({ query: normalized, status: "error", hits: EMPTY_HITS, error: message });
      });
    return () => {
      // 查询变化 / 卸载：让在途响应作废（新查询的 effect 会自己再递增）。
      if (seq === seqRef.current) seqRef.current += 1;
    };
  }, [normalized, reloadToken]);

  const retry = useCallback(() => { setReloadToken((value) => value + 1); }, []);

  const current = state.query === normalized;
  const pending = normalized.length > 0 && (!current || state.status === "loading");
  return {
    status: current ? state.status : (normalized ? "loading" : "idle"),
    hits: current ? state.hits : EMPTY_HITS,
    error: current ? state.error : null,
    pending,
    retry,
  };
}
