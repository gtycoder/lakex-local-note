/**
 * IPC 载荷体量估算（261227）：只给慢/错/逐次日志补 bytes 字段，**绝不序列化 payload**。
 *
 * 约束：
 * - 不调用 JSON.stringify / 不读字段内容语义（避免巨大 payload 再次序列化 + 不把正文/密钥写进日志）；
 * - 有上限地遍历：字符串只扫描前 8KB 字符、数组/对象键数/访问节点/深度都有封顶；
 * - 一旦超过上限（1MiB）立即停：bytes = 上限、capped = true（表示「至少这么大」）。
 * - 二进制（Buffer/TypedArray/ArrayBuffer）直接按 byteLength 计，O(1) 不遍历内容。
 */

/** 估算上限（字节）：超过后 capped=true，bytes 固定为该值。 */
export const IPC_PAYLOAD_BYTE_CAP = 1024 * 1024;
/** 单字符串最多扫描的字符数（UTF-8 字节数按这段估算；超过即 capped）。 */
const MAX_STRING_SCAN_CHARS = 8192;
/** 单次调用最多访问的值个数。 */
const MAX_VISITS = 2048;
/** 最大对象/数组嵌套深度。 */
const MAX_DEPTH = 4;
/** 单层数组/对象/Map/Set 最多展开的条目数。 */
const MAX_ENTRIES_PER_CONTAINER = 128;
/** 数字/布尔等标量的近似体积（只为量级参考）。 */
const SCALAR_BYTES = 8;

export interface IpcPayloadSize {
  /** 估算字节数（封顶 IPC_PAYLOAD_BYTE_CAP；capped=true 时是下界）。 */
  bytes: number;
  /** 顶层参数个数。 */
  args: number;
  /** 是否触发了任何封顶/截断（真实体量可能更大）。 */
  capped: boolean;
}

/** 有界估算一组 IPC 参数的载荷字节数；不序列化、不读内容语义。 */
export function estimateIpcPayloadSize(args: readonly unknown[]): IpcPayloadSize {
  let bytes = 0;
  let capped = false;
  let visits = 0;
  const seen = new Set<object>();

  const addBytes = (n: number): void => {
    if (!Number.isFinite(n) || n <= 0 || capped) return;
    if (bytes + n > IPC_PAYLOAD_BYTE_CAP) {
      bytes = IPC_PAYLOAD_BYTE_CAP;
      capped = true;
      return;
    }
    bytes += n;
  };

  const visit = (value: unknown, depth: number): void => {
    if (capped) return;
    visits += 1;
    if (visits > MAX_VISITS) { capped = true; return; }
    if (typeof value === "string") {
      if (value.length > MAX_STRING_SCAN_CHARS) {
        addBytes(Buffer.byteLength(value.slice(0, MAX_STRING_SCAN_CHARS), "utf8"));
        capped = true;
        return;
      }
      addBytes(Buffer.byteLength(value, "utf8"));
      return;
    }
    if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint") {
      addBytes(SCALAR_BYTES);
      return;
    }
    if (value === null || value === undefined) return;
    if (ArrayBuffer.isView(value)) { addBytes(value.byteLength); return; }
    if (value instanceof ArrayBuffer) { addBytes(value.byteLength); return; }
    if (typeof value !== "object") return;
    if (seen.has(value)) return;
    seen.add(value);
    if (depth >= MAX_DEPTH) { capped = true; return; }

    const nextDepth = depth + 1;
    if (Array.isArray(value)) {
      const limit = Math.min(value.length, MAX_ENTRIES_PER_CONTAINER);
      for (let i = 0; i < limit && !capped; i += 1) visit(value[i], nextDepth);
      if (value.length > limit) capped = true;
      return;
    }
    if (value instanceof Map) {
      let count = 0;
      for (const [k, v] of value) {
        if (count >= MAX_ENTRIES_PER_CONTAINER) { capped = true; break; }
        count += 1;
        visit(k, nextDepth);
        visit(v, nextDepth);
        if (capped) break;
      }
      addBytes(value.size * SCALAR_BYTES);
      return;
    }
    if (value instanceof Set) {
      let count = 0;
      for (const v of value) {
        if (count >= MAX_ENTRIES_PER_CONTAINER) { capped = true; break; }
        count += 1;
        visit(v, nextDepth);
        if (capped) break;
      }
      addBytes(value.size * SCALAR_BYTES);
      return;
    }
    const record = value as Record<string, unknown>;
    const keys = Object.keys(record);
    if (keys.length > MAX_ENTRIES_PER_CONTAINER) capped = true;
    const limit = Math.min(keys.length, MAX_ENTRIES_PER_CONTAINER);
    for (let i = 0; i < limit && !capped; i += 1) {
      const key = keys[i];
      addBytes(Buffer.byteLength(key, "utf8"));
      visit(record[key], nextDepth);
    }
  };

  visit(args, 0);
  return { bytes, args: args.length, capped };
}
