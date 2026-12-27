import { ipcMain, type IpcMainInvokeEvent } from "electron";
import { encodeIpcError } from "./errors.js";
import { validateIpcArgs } from "./argValidation.js";
import { log } from "../logger.js";
import { describeError, formatLogFields } from "../../src/core/logFormat.js";
import { estimateIpcPayloadSize, type IpcPayloadSize } from "./ipcPayloadSize.js";

export type IpcArgs = unknown[];
export type IpcHandler<Args extends IpcArgs> = (...args: Args) => unknown | Promise<unknown>;
export type IpcEventHandler<Args extends IpcArgs> = (event: IpcMainInvokeEvent, ...args: Args) => unknown | Promise<unknown>;

export interface IpcRegistrar {
  handle<Args extends IpcArgs>(channel: string, handler: IpcHandler<Args>): void;
  handleEvent<Args extends IpcArgs>(channel: string, handler: IpcEventHandler<Args>): void;
  /**
   * 已注册通道的调用表（Web 客户端复用同一批 handler，见 webApiServer.ts）。
   * 不含 validateSender（鉴权由传输层负责）；handleEvent 型通道注入 stub event
   * （sync_now 只用 event.sender.send 广播进度，HTTP 调用方拿返回值 SyncResult）。
   */
  readonly registry: ReadonlyMap<string, (args: unknown[]) => Promise<unknown>>;
}

/** HTTP 调用方的替代 event 工厂：send 走注入的广播（AI 流式/同步进度），未注入时 no-op。 */
function createHttpStubEvent(httpSend?: (channel: string, payload: unknown) => void): IpcMainInvokeEvent {
  return {
    sender: {
      send: (channel: string, payload: unknown) => {
        try { httpSend?.(channel, payload); } catch { /* 广播失败不影响 IPC 调用 */ }
      },
    },
  } as unknown as IpcMainInvokeEvent;
}

/** 超过这个耗时的通道记 warn（正式环境也留，便于事后定位慢 IPC）。 */
const SLOW_IPC_MS = 200;

/**
 * 每次 IPC 调用的耗时埋点（261023；261227 补载荷体量）：
 * - 成功：debug 全量（[perf] ipc.<channel> <ms>ms bytes=<n> args=<n>）；≥SLOW_IPC_MS 升为 warn；
 * - 失败：error（带通道名 + 耗时 + 载荷体量 + 错误摘要）。
 * - 载荷只记**估算字节数**（一次有界遍历，不序列化、不记内容）；capped=true 表示至少这么大。
 * 正式环境 file=info ⇒ 逐次调用不落盘，只留慢调用与失败，不会把日志刷爆。
 */
function logIpcCall(channel: string, startedAt: number, payload: IpcPayloadSize, error?: unknown): void {
  const ms = Date.now() - startedAt;
  const fields = formatLogFields({ bytes: payload.bytes, args: payload.args, capped: payload.capped || undefined });
  if (error !== undefined) {
    log.ipc.error("[ipc] " + channel + " 失败 " + ms + "ms" + fields + " " + describeError(error));
    return;
  }
  if (ms >= SLOW_IPC_MS) log.ipc.warn("[perf] ipc.slow " + channel + " " + ms + "ms" + fields);
  else log.ipc.debug("[perf] ipc." + channel + " " + ms + "ms" + fields);
}

export function createIpcRegistrar(
  validateSender: (event: IpcMainInvokeEvent) => void,
  afterInvoke?: (channel: string) => void,
  httpSend?: (channel: string, payload: unknown) => void,
): IpcRegistrar {
  const registry = new Map<string, (args: unknown[]) => Promise<unknown>>();
  const handleEvent = <Args extends IpcArgs>(channel: string, handler: IpcEventHandler<Args>) => {
    registry.set(channel, async (args: unknown[]) => {
      const startedAt = Date.now();
      const payload = estimateIpcPayloadSize(args);
      try {
        validateIpcArgs(channel, args);
        const result = await handler(createHttpStubEvent(httpSend), ...(args as Args));
        afterInvoke?.(channel);
        logIpcCall(channel, startedAt, payload);
        return result;
      } catch (error) {
        logIpcCall(channel, startedAt, payload, error);
        throw error;
      }
    });
    ipcMain.handle(channel, async (event, ...args) => {
      const startedAt = Date.now();
      const payload = estimateIpcPayloadSize(args);
      try {
        validateSender(event);
        validateIpcArgs(channel, args);
        const result = await handler(event, ...(args as Args));
        afterInvoke?.(channel);
        logIpcCall(channel, startedAt, payload);
        return result;
      } catch (error) {
        logIpcCall(channel, startedAt, payload, error);
        // Electron 的 invoke 序列化不会可靠保留 Error 自定义字段；只抛出
        // 明确的可序列化 envelope，让 preload 能稳定恢复 code。
        throw encodeIpcError(error);
      }
    });
  };

  return {
    handle: <Args extends IpcArgs>(channel: string, handler: IpcHandler<Args>) => {
      handleEvent(channel, (_event, ...args) => handler(...(args as Args)));
    },
    handleEvent,
    registry,
  };
}
