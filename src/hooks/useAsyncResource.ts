import { useCallback, useEffect, useRef, useState } from "react";
import { createRequestVersion } from "../core/requestVersion";
import { getNativeErrorMessage } from "../lib/nativeErrors";

export type AsyncResourceStatus = "idle" | "loading" | "success" | "error";

export interface AsyncResource<T> {
  data: T;
  status: AsyncResourceStatus;
  error: string | null;
  /** 当前 key 至少成功加载过一次（失败不会把它置 true，空数组也不会被当作「已加载的空」）。 */
  loaded: boolean;
  /** 重新请求当前 key（返回值不抛错；结果落状态，调用方可按需读 error）。 */
  reload: () => Promise<void>;
}

/**
 * 261228：读侧单一资源原语（本地 IPC 列表 / 计数 / 详情 / 预览）。
 *
 * 约束：
 *  - 一个实例只代表一个数据流 ⇒ 各流独立持有版本号、loading、error、loaded，绝不共享；
 *  - deps 变化（open / active / noteId / 预览目标 id）⇒ 作废旧请求、清空当前 key 的数据并自动重载；
 *  - 只有当前请求可以落地；失败保留之前成功的数据但不置 loaded（初始失败时 data = initialData 不能当空集展示）；
 *  - 无缓存 / 无轮询 / 无自动重试；写操作继续 useAsyncAction，动作完成后由调用方 reload；
 *  - loader 必须是 null（禁用）或返回 Promise；禁用时状态 idle。
 */
export function useAsyncResource<T>(
  loader: (() => Promise<T>) | null,
  deps: readonly unknown[],
  initialData: T,
): AsyncResource<T> {
  const [data, setData] = useState<T>(initialData);
  const [status, setStatus] = useState<AsyncResourceStatus>(loader ? "loading" : "idle");
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;
  const versionRef = useRef(createRequestVersion());

  const reload = useCallback(async () => {
    const fn = loaderRef.current;
    const version = versionRef.current.next();
    if (!fn) {
      setStatus("idle");
      return;
    }
    setStatus("loading");
    setError(null);
    try {
      const next = await fn();
      if (!versionRef.current.isCurrent(version)) return;
      setData(next);
      setLoaded(true);
      setStatus("success");
    } catch (reason) {
      if (!versionRef.current.isCurrent(version)) return;
      setError(getNativeErrorMessage(reason));
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    // 换 key = 换数据源：旧结果不可再展示，从 initialData 重新开始（只有最新请求可以提交）。
    versionRef.current.invalidate();
    setData(initialData);
    setLoaded(false);
    setError(null);
    if (loaderRef.current) {
      setStatus("loading");
      void reload();
    } else {
      setStatus("idle");
    }
    return () => { versionRef.current.invalidate(); };
    // loader 经 ref 读取，只有调用方声明的 key 才触发重载；由调用方保证 deps 完整。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, status, error, loaded, reload };
}
