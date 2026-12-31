/**
 * 模型名请求级覆盖的安全解析（261231 第三轮 AI 写作模型选择）。
 *
 * 约定：
 * - 只有 `requestOptions.model` 是字符串才视为覆盖；trim 后为空 / 超长 / 含控制字符一律忽略
 *   （不抛错，旧渲染层 / 脏值照常按 provider 当前 model 工作）；
 * - **不传 = 不覆盖**（本次请求与改动前逐字节一致）；
 * - 主进程只把解析结果替换 `provider.model` 后交给 aiChat，不改 Key / baseUrl / provider id。
 */
export const AI_MODEL_OVERRIDE_MAX_LENGTH = 500;
const MODEL_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

export function parseModelOverride(options: unknown): string | undefined {
  if (!options || typeof options !== "object") return undefined;
  const raw = (options as { model?: unknown }).model;
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > AI_MODEL_OVERRIDE_MAX_LENGTH) return undefined;
  if (MODEL_CONTROL_CHARS.test(trimmed)) return undefined;
  return trimmed;
}
