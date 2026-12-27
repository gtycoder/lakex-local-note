/**
 * 自定义皮肤包运行时（轻量）：只读「已编译」记录，供首帧/主题切换解析 base 与挂载 CSS。
 * 校验/编译在 skinPackSchema（懒加载 chunk）；本文件不得 import 它，否则校验器会进入移动入口 chunk。
 *
 * localStorage 键：`lakex-local-notes-v1.skin-packs`（本机偏好，不参与同步、不进入正文/附件/便携包）。
 * 存储形状：{ version: 1, packs: { [id]: { pack, css, base, name, installedAt } } }
 */
import { isLakeThemeId, type LakeThemeId } from "./themes";

export const SKIN_PACKS_STORAGE_KEY = "lakex-local-notes-v1.skin-packs";
export const SKIN_PACKS_STORE_VERSION = 1;

export interface InstalledSkinPackRuntime {
  id: string;
  name: string;
  base: LakeThemeId;
  css: string;
}

/** 读取已安装皮肤包的运行时信息；记录损坏/未安装/形状不符一律返回 null。 */
export function readInstalledSkinPackRuntime(id: unknown): InstalledSkinPackRuntime | null {
  if (typeof id !== "string" || !id) return null;
  try {
    const raw = localStorage.getItem(SKIN_PACKS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { version?: unknown; packs?: Record<string, unknown> } | null;
    if (!parsed || parsed.version !== SKIN_PACKS_STORE_VERSION || !parsed.packs || typeof parsed.packs !== "object") return null;
    if (!Object.prototype.hasOwnProperty.call(parsed.packs, id)) return null;
    const record = parsed.packs[id] as { base?: unknown; name?: unknown; css?: unknown } | null;
    if (!record || !isLakeThemeId(record.base) || typeof record.name !== "string" || !record.name || typeof record.css !== "string" || !record.css) return null;
    return { id, name: record.name, base: record.base, css: record.css };
  } catch {
    return null;
  }
}
