// @vitest-environment jsdom
/** 261228：useAsyncResource 读侧状态机护栏（乱序 / 失败 / key 切换 / reload）。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAsyncResource, type AsyncResource } from "./useAsyncResource";

type LoadFn = (token: number) => Promise<string[]>;
let latest: AsyncResource<string[]> | null = null;

function Harness({ load, token }: { load: LoadFn; token: number }) {
  const res = useAsyncResource(token > 0 ? () => load(token) : null, [token], [] as string[]);
  latest = res;
  return <span data-testid="state">{res.status}</span>;
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  latest = null;
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = "";
});

describe("useAsyncResource（261228）", () => {
  it("初始加载：未返回前 loading / loaded=false；成功后才 loaded", async () => {
    let resolveFirst: ((v: string[]) => void) | undefined;
    const load: LoadFn = () => new Promise((resolve) => { resolveFirst = resolve; });
    act(() => root.render(<Harness load={load} token={1} />));
    expect(latest!.status).toBe("loading");
    expect(latest!.loaded).toBe(false);
    expect(latest!.data).toEqual([]);
    await act(async () => { resolveFirst?.(["a"]); await Promise.resolve(); });
    expect(latest!.status).toBe("success");
    expect(latest!.loaded).toBe(true);
    expect(latest!.data).toEqual(["a"]);
  });

  it("失败 ≠ 空：error 明确、loaded 保持 false；手动 reload 失败保留旧数据", async () => {
    let rejectNext = false;
    const load: LoadFn = async () => {
      if (rejectNext) throw new Error("boom");
      return ["a"];
    };
    await act(async () => { root.render(<Harness load={load} token={1} />); await Promise.resolve(); });
    expect(latest!.loaded).toBe(true);
    expect(latest!.data).toEqual(["a"]);
    rejectNext = true;
    await act(async () => { await latest!.reload(); });
    expect(latest!.status).toBe("error");
    expect(latest!.error).toContain("boom");
    expect(latest!.loaded).toBe(true); // 仍有上一次成功的数据，不是「未知」
    expect(latest!.data).toEqual(["a"]);
  });

  it("初始失败：loaded=false、数据不冒充空结果", async () => {
    const load: LoadFn = async () => { throw new Error("ipc down"); };
    await act(async () => { root.render(<Harness load={load} token={1} />); await Promise.resolve(); await Promise.resolve(); });
    expect(latest!.status).toBe("error");
    expect(latest!.error).toContain("ipc down");
    expect(latest!.loaded).toBe(false);
  });

  it("key 切换：旧请求晚到不能覆盖新 key 的结果；切换时清空旧数据", async () => {
    const resolvers: Record<number, (v: string[]) => void> = {};
    const load: LoadFn = (token) => new Promise((resolve) => { resolvers[token] = resolve; });
    act(() => root.render(<Harness load={load} token={1} />));
    await act(async () => { resolvers[1]?.(["old"]); await Promise.resolve(); });
    expect(latest!.data).toEqual(["old"]);
    act(() => root.render(<Harness load={load} token={2} />));
    expect(latest!.status).toBe("loading");
    expect(latest!.loaded).toBe(false);
    expect(latest!.data).toEqual([]);
    await act(async () => { resolvers[2]?.(["new"]); resolveOld(); await Promise.resolve(); await Promise.resolve(); });
    expect(latest!.data).toEqual(["new"]);
    expect(latest!.status).toBe("success");
    expect(latest!.loaded).toBe(true);
    function resolveOld() { resolvers[1]?.(["old-late"]); }
  });

  it("禁用（loader=null）不请求，状态 idle", async () => {
    const load = vi.fn(async () => ["x"]);
    await act(async () => { root.render(<Harness load={load} token={0} />); await Promise.resolve(); });
    expect(load).not.toHaveBeenCalled();
    expect(latest!.status).toBe("idle");
    expect(latest!.loaded).toBe(false);
  });
});
