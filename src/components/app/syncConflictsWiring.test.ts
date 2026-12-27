import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * 「同步记录」UI 接线护栏（P1 第 4 项）：账本读数/入口/面板在 SyncStatusPopover 内自洽
 * （不依赖桌面壳新增 props：角标要常显，所以由 popover 自己按 visible 拉取），
 * 通道类型在 src/lib/native.ts + types.ts 单一来源。
 */
const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), "utf8");
const POPOVER = read("./SyncStatusPopover.tsx");
const CONTROLLER = read("./useSyncConflicts.ts");
const PANEL = read("./SyncConflictsPanel.tsx");
const TYPES = read("../../lib/types.ts");
const NATIVE = read("../../lib/native.ts");
const PRELOAD = read("../../../electron/preload.cjs");
const WEB = read("../../../electron/webApiServer.ts");
const CSS = read("../../styles/components.css");
const SECTION = read("./settings/sections/SyncSection.tsx");
const OVERLAYS = read("../../desktop/DesktopOverlays.tsx");
const APP = read("../../App.tsx");
const HOST = read("../../hooks/useSyncConflictHost.ts");

describe("同步记录 UI 接线（P1 第 4 项）", () => {
  it("角标：同步按钮上有未读小圆点 + 隐藏文案（a11y）；只有可见那份顶栏拉账本", () => {
    expect(POPOVER).toContain("<SyncConflictBadge count={conflicts.unacked} />");
    expect(POPOVER).toContain("条未读同步记录");
    expect(POPOVER).toContain("useSyncConflicts({ enabled: visible, syncToken: sync.lastSyncedAt, onRestored: onConflictRestored, beforeRestore: onConflictBeforeRestore })");
    expect(CONTROLLER).toContain("if (!options.enabled || !syncConflictBridgeAvailable()) return;");
  });

  it("入口：not open 时也拉（角标常显）；浮层内一行「最近同步有 N 处覆盖/删除 → 查看」", () => {
    expect(POPOVER).toContain("data-sync-conflicts-entry");
    // 261110：文案改为按 kind 聚合的摘要（不再是"同步覆盖/删除"的一刀切），两个分支共用同一区块
    expect(POPOVER).toContain("syncConflictsSummary(conflicts.items)");
    expect(POPOVER).toContain("知道了");
    expect(POPOVER).toContain("查看同步记录");
    expect(POPOVER).toContain("sync.lastSyncedAt");
  });

  it("页面：独立浮层（不打断同步），恢复走二次确认 + 成功/失败文案", () => {
    expect(POPOVER).toContain("<SyncConflictsPanel");
    expect(PANEL).toContain("useConfirm");
    expect(PANEL).toContain("按本机版本重新上传");
    expect(PANEL).toContain("最近没有同步记录");
    expect(PANEL).toContain("全部标记已读");
    // 只对可恢复类型给恢复按钮（save_external_changed 是审计事件）
    expect(PANEL).toContain("canRestoreSyncConflict(row)");
  });

  it("同步 warning 列表（261112 审计 17 P1 + task-105）：≤5 行、可点行打开文档、hint 走视觉隐藏+aria-describedby、间距全令牌", () => {
    expect(POPOVER).toContain("syncWarningRows(warnings)");
    expect(POPOVER).toContain("rows.slice(0, 5)");
    expect(POPOVER).toContain("条见「设置 → 同步诊断」");
    // task-105：处理提示不只挂 title（读屏不稳）⇒ 视觉隐藏文本 + aria-describedby
    expect(POPOVER).toContain("aria-describedby={hintId}");
    expect(POPOVER).toContain('className="a11y-visually-hidden"');
    expect(POPOVER).toContain("onOpenNote?.(warning.noteId!)");
    // task-105 P3-3：行内间距走令牌（2/4/6px 都有同值档）
    expect(CSS).toContain(".sync-status-warning-list { display: grid; gap: var(--lake-space-xxs); margin: var(--lake-space-xs) 0 0;");
    expect(POPOVER).toContain('className="ln-btn ln-btn--ghost ln-btn--compact sync-status-warning-open"');
    expect(CSS).toContain(".sync-status-warning-open { justify-content: flex-start; width: 100%; min-width: 0; text-align: left; }");
    expect(CSS).not.toMatch(/\.sync-status-warning[^{]*\{[^}]*\b[246]px\b/);
  });

  it("类型与通道单一来源：SyncConflictRow/Snapshot + 三个 IPC 封装", () => {
    expect(TYPES).toContain("export interface SyncConflictRow");
    expect(TYPES).toContain("export interface SyncConflictsSnapshot");
    expect(TYPES).toContain('export type SyncConflictKind = "remote_wins" | "remote_purged" | "save_external_changed"');
    expect(NATIVE).toContain("listSyncConflicts: () => api().listSyncConflicts()");
    expect(NATIVE).toContain("ackSyncConflicts: (ids?: string[]) => api().ackSyncConflicts(ids)");
    expect(NATIVE).toContain("restoreSyncConflict: (id: string) => api().restoreSyncConflict(id)");
    // 三处同步（task-36 落地；通道一致性由 ipcChannelParity.test.ts 统一校验）
    expect(PRELOAD).toContain('listSyncConflicts: () => invoke("list_sync_conflicts")');
    expect(PRELOAD).toContain('ackSyncConflicts: (ids) => invoke("ack_sync_conflicts", ids)');
    expect(PRELOAD).toContain('restoreSyncConflict: (id) => invoke("restore_sync_conflict", id)');
    expect(WEB).toContain('listSyncConflicts: "list_sync_conflicts"');
    expect(WEB).toContain('restoreSyncConflict: "restore_sync_conflict"');
  });
});

describe("261224 · 设置→同步诊断 也能弹同一份同步记录", () => {
  it("同步诊断按钮：同一 useSyncConflicts / SyncConflictsPanel，不是第二套实现", () => {
    expect(SECTION).toContain('>同步记录</button>');
    expect(SECTION).toContain("useSyncConflicts({");
    expect(SECTION).toContain("<SyncConflictsPanel");
    expect(SECTION).toContain("onRestored: c.onConflictRestored");
    expect(SECTION).toContain("beforeRestore: c.onConflictBeforeRestore");
    expect(SECTION).toContain("c.onConflictOpenNote?.(row)");
    expect(SECTION).toContain("c.onConflictViewHistory?.(row)");
  });
  it("顶栏与设置消费同一份模块级账本（useSyncExternalStore 单实例），不各建一份内存账本", () => {
    expect(CONTROLLER).toContain("useSyncExternalStore");
    expect(CONTROLLER).toContain("export const syncConflictsStore = createSyncConflictsStore()");
    expect(CONTROLLER).not.toContain("useState<SyncConflictRow[]>");
    expect(CONTROLLER).toContain("ensureLoaded");
    expect(POPOVER).toContain("useSyncConflicts({");
    expect(SECTION).toContain("useSyncConflicts({");
  });
  it("设置弹窗宿主回调由 App 既有同步记录逻辑注入（打开设置 / 历史、恢复后刷新）", () => {
    expect(OVERLAYS).toContain("onConflictRestored={onConflictRestored}");
    expect(OVERLAYS).toContain("onConflictBeforeRestore={onConflictBeforeRestore}");
    // 261227：回调逻辑从 App 抽到 useSyncConflictHost（顶栏与设置共用一份）；App 只负责注入。
    expect(APP).toContain("useSyncConflictHost({");
    expect(APP).toContain("openQuickNoteHistory: openQuickNoteHistoryFromNotice");
    expect(HOST).toContain("void quickNotesRef.current?.refreshAfterSyncConflictRestore(result.noteId)");
    expect(HOST).toContain("prepareForHistoryRestore(row.noteId)");
    expect(HOST).toContain("void openNote(row.noteId)");
    expect(HOST).toContain("void openQuickNoteHistory(row.noteId)");
    expect(APP).toContain("onConflictOpenNote={syncConflictHost.onConflictOpenNote}");
    expect(APP).toContain("onConflictViewHistory={syncConflictHost.onConflictViewHistory}");
    expect(APP).toContain("onConflictRestored={syncConflictHost.onConflictRestored}");
  });
});
