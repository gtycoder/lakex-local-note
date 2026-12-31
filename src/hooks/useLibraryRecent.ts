/**
 * 知识库打开历史（261231 第四轮）：记录 + 校验 + 设备本地持久化，仅空态展示最近打开。
 *
 * 记录口径：以 activeNoteId 落到「知识库活跃文档」为激活信号 —— 树点击 / openNote / 搜索 / 面包屑 /
 * AI 跳转 / 启动恢复标签 / 切 tab 最终都体现为 activeNoteId 变化；日记条目、回收站/gone、无效 id 不在
 * live 文档集合里，因此不会记录。改名时 live 标题即时生效且不刷新 openedAt。
 * 树未加载完（treeLoaded=false）不记录、不裁剪、不返回列表；树加载完后自动剔除已删/进回收站的记录。
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  addLibraryRecent,
  buildLibraryRecentNotes,
  pruneLibraryRecent,
  readLibraryRecent,
  removeLibraryRecent,
  writeLibraryRecent,
  type LibraryRecentEntry,
  type LibraryRecentNote,
  type LibraryRecentStorage,
} from "../features/editor/libraryRecent";

export interface LibraryRecentDocument {
  noteId: string;
  title: string;
}

export interface UseLibraryRecentOptions {
  /** 当前知识库活跃文档（调用方从文档树排除日记/回收站后投影；标题为当前标题）。 */
  documents: readonly LibraryRecentDocument[];
  /** 目录树是否已加载完（加载中不记录、不裁剪、不展示）。 */
  treeLoaded: boolean;
  /** 当前活动文档 id（null = 无活动文档）。 */
  activeNoteId: string | null;
  /** 测试注入时钟 / 存储。 */
  now?: () => number;
  storage?: LibraryRecentStorage | null;
}

const defaultNow = () => Date.now();

export function useLibraryRecent({ documents, treeLoaded, activeNoteId, now = defaultNow, storage }: UseLibraryRecentOptions) {
  const [entries, setEntries] = useState<LibraryRecentEntry[]>(() => readLibraryRecent(storage));
  const entriesRef = useRef(entries);
  entriesRef.current = entries;

  const apply = useCallback((next: LibraryRecentEntry[]) => {
    if (next === entriesRef.current) return;
    entriesRef.current = next;
    setEntries(next);
    writeLibraryRecent(next, storage);
  }, [storage]);

  /** 当前知识库活跃文档 id → 当前标题（重名/改名即时生效）；日记/回收站/无效 id 不在表内。 */
  const liveTitles = useMemo(() => {
    const map = new Map<string, string>();
    for (const doc of documents) {
      if (doc && typeof doc.noteId === "string" && doc.noteId) map.set(doc.noteId, doc.title || "无标题");
    }
    return map;
  }, [documents]);

  /** 同一次激活只记一次：改名 / 目录树刷新（activeNoteId 不变）不会刷新 openedAt。 */
  const lastRecordedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!treeLoaded || !activeNoteId) { lastRecordedRef.current = null; return; }
    const title = liveTitles.get(activeNoteId);
    if (title === undefined) { lastRecordedRef.current = null; return; }
    if (lastRecordedRef.current === activeNoteId) return;
    lastRecordedRef.current = activeNoteId;
    apply(addLibraryRecent(entriesRef.current, { noteId: activeNoteId, title }, now()));
  }, [activeNoteId, apply, liveTitles, now, treeLoaded]);

  /** 删除 / 进回收站后自动剔除；树加载中绝不清洗（避免启动期空树误清历史）。 */
  useEffect(() => {
    if (!treeLoaded) return;
    apply(pruneLibraryRecent(entriesRef.current, new Set(liveTitles.keys())));
  }, [apply, liveTitles, treeLoaded]);

  const recentNotes = useMemo<LibraryRecentNote[]>(
    () => (treeLoaded ? buildLibraryRecentNotes(entries, liveTitles) : []),
    [entries, liveTitles, treeLoaded],
  );

  const removeRecentNote = useCallback((noteId: string) => {
    if (!noteId) return;
    apply(removeLibraryRecent(entriesRef.current, noteId));
  }, [apply]);

  const clearRecentNotes = useCallback(() => {
    apply([]);
  }, [apply]);

  return { recentNotes, removeRecentNote, clearRecentNotes };
}
