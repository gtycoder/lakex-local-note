import { useEffect, useState, useSyncExternalStore } from "react";

/**
 * 261228：全应用「持久化数据版本」。主进程广播数据变更（同步完成 / library-changed / 定时 purge / 历史清理）
 * 时由 App 的单点监听调用 bumpWorkspaceRevision；打开中的资源/历史/回收站面板订阅它重读。
 *
 * 只做失效信号，不做缓存：各面板仍是自己从 IPC 读；同一轮内多次 bump 由 useSettledWorkspaceRevision 合并。
 */
let revision = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

export function bumpWorkspaceRevision(): void {
  revision += 1;
  for (const listener of [...listeners]) listener();
}

export function currentWorkspaceRevision(): number {
  return revision;
}

/** 订阅全局数据版本（渲染用；面板直接消费时用 useSettledWorkspaceRevision 做合并）。 */
export function useWorkspaceRevision(): number {
  return useSyncExternalStore(subscribe, currentWorkspaceRevision, currentWorkspaceRevision);
}

/** 合并短时间内的多次失效（同步广播、批量删除循环），默认 150ms 后对面板可见；首次挂载立即返回当前值。 */
export function useSettledWorkspaceRevision(delayMs = 150): number {
  const current = useWorkspaceRevision();
  const [settled, setSettled] = useState(current);
  useEffect(() => {
    if (current === settled) return;
    const timer = window.setTimeout(() => setSettled(current), delayMs);
    return () => window.clearTimeout(timer);
  }, [current, settled, delayMs]);
  return settled;
}
