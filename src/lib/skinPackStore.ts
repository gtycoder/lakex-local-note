/**
 * 自定义皮肤包存储（本机 localStorage；不参与同步、不作为正文/附件数据）。
 *
 * localStorage 键：`lakex-local-notes-v1.skin-packs`（版本 1）。
 *   { version: 1, packs: { [id]: { pack, css, base, name, installedAt } } }
 * 校验器/编译器（skinPackSchema）与主题应用（theme）均按需动态 import，
 * 让桌面/移动入口只背轻量运行时（skinPackRuntime）。
 */
import { writeLocalStorage } from "./localStorageSafe";
import { isLakeThemeId, isSkinPackId, type LakeThemeId, type SkinPackId } from "./themes";
import { loadSettings, saveSettings, type ThemeMode } from "./settings";
import type { SkinPackPreview, SkinPackV1 } from "./skinPackSchema";

/** 与 skinPackRuntime.SKIN_PACKS_STORAGE_KEY 保持一致（此处复制字面量，避免 entry↔lazy 共享 chunk 把运行时拆成预加载块）。 */
const SKIN_PACKS_STORAGE_KEY = "lakex-local-notes-v1.skin-packs";
const SKIN_PACKS_STORE_VERSION = 1;

export interface StoredSkinPackRecord {
  pack: SkinPackV1;
  /** 编译后的作用域 CSS（未包 @layer；桌面端运行时包 @layer skins，移动端直接注入）。 */
  css: string;
  /** 冗余 base/name，供首帧内联脚本与轻量运行时读取。 */
  base: LakeThemeId;
  name: string;
  installedAt: number;
}

export interface InstalledSkinPack {
  id: SkinPackId;
  name: string;
  base: LakeThemeId;
  preview: SkinPackPreview;
  css: string;
  installedAt: number;
  pack: SkinPackV1;
}

export type SkinPackInstallResult = { ok: true; pack: SkinPackV1 } | { ok: false; errors: string[] };
export type SkinPackUninstallResult = { ok: true; fallback?: ThemeMode } | { ok: false; error: string };

interface SkinPackStoreFile { version: 1; packs: Record<string, StoredSkinPackRecord>; }

const listeners = new Set<() => void>();

/** 订阅本机皮肤包变化（安装/卸载/覆盖）。返回取消订阅函数。 */
export function subscribeSkinPacks(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function notifySkinPacks(): void {
  for (const listener of [...listeners]) {
    try { listener(); } catch { /* 订阅者异常不影响存储 */ }
  }
}

function isPreview(value: unknown): value is SkinPackPreview {
  if (!value || typeof value !== "object") return false;
  const p = value as Record<string, unknown>;
  return ["bg", "panel", "accent", "text"].every((key) => typeof p[key] === "string");
}

function isStoredRecord(id: string, value: unknown): value is StoredSkinPackRecord {
  if (!value || typeof value !== "object") return false;
  const record = value as Partial<StoredSkinPackRecord>;
  if (!isLakeThemeId(record.base) || typeof record.name !== "string" || !record.name) return false;
  if (typeof record.css !== "string" || !record.css || typeof record.installedAt !== "number") return false;
  const pack = record.pack;
  if (!pack || typeof pack !== "object") return false;
  return pack.id === id && pack.format === "lakex-skin" && pack.version === 1
    && isLakeThemeId(pack.base) && pack.base === record.base && typeof pack.name === "string" && isPreview(pack.preview)
    && !!pack.tokens && typeof pack.tokens === "object";
}

function readStore(): SkinPackStoreFile {
  try {
    const raw = localStorage.getItem(SKIN_PACKS_STORAGE_KEY);
    if (!raw) return { version: 1, packs: {} };
    const parsed = JSON.parse(raw) as { version?: unknown; packs?: unknown } | null;
    if (!parsed || parsed.version !== SKIN_PACKS_STORE_VERSION || !parsed.packs || typeof parsed.packs !== "object" || Array.isArray(parsed.packs)) {
      return { version: 1, packs: {} };
    }
    const packs: Record<string, StoredSkinPackRecord> = {};
    for (const [id, value] of Object.entries(parsed.packs as Record<string, unknown>)) {
      if (isSkinPackId(id) && isStoredRecord(id, value)) packs[id] = value;
    }
    return { version: 1, packs };
  } catch {
    return { version: 1, packs: {} };
  }
}

function saveStore(store: SkinPackStoreFile): boolean {
  try {
    return writeLocalStorage(SKIN_PACKS_STORAGE_KEY, JSON.stringify(store));
  } catch {
    return false;
  }
}

/** 列出已安装的自定义皮肤包（跳过损坏记录；按安装时间升序）。 */
export function listInstalledSkinPacks(): InstalledSkinPack[] {
  const store = readStore();
  return Object.entries(store.packs)
    .map(([id, record]) => ({
      id: id as SkinPackId,
      name: record.name,
      base: record.base,
      preview: record.pack.preview,
      css: record.css,
      installedAt: record.installedAt,
      pack: record.pack,
    }))
    .sort((a, b) => a.installedAt - b.installedAt || a.name.localeCompare(b.name));
}

/** 导出某套已安装皮肤包的 v1 JSON（便于分享/备份）；不存在返回 null。 */
export function exportInstalledSkinPackJson(id: string): string | null {
  const store = readStore();
  const record = store.packs[id];
  return record ? JSON.stringify(record.pack, null, 2) + "\n" : null;
}

/** 安装/覆盖一套皮肤包对象（校验 + 编译 + 落盘；同 id 覆盖更新）。 */
export async function installSkinPackObject(input: unknown): Promise<SkinPackInstallResult> {
  const schema = await import("./skinPackSchema");
  const parsed = schema.validateSkinPack(input);
  if (!parsed.ok) return parsed;
  const store = readStore();
  const exists = Object.prototype.hasOwnProperty.call(store.packs, parsed.pack.id);
  if (!exists && Object.keys(store.packs).length >= schema.SKIN_PACK_MAX_INSTALLED) {
    return { ok: false, errors: [`最多安装 ${schema.SKIN_PACK_MAX_INSTALLED} 套自定义皮肤包，请先卸载不用的`] };
  }
  let css: string;
  try {
    css = schema.compileSkinPackCss(parsed.pack);
  } catch (error) {
    return { ok: false, errors: [(error as Error).message] };
  }
  store.packs[parsed.pack.id] = {
    pack: parsed.pack, css, base: parsed.pack.base, name: parsed.pack.name, installedAt: Date.now(),
  };
  if (!saveStore(store)) return { ok: false, errors: ["写入本机存储失败（可能空间不足或存储被禁用）"] };
  notifySkinPacks();
  // 覆盖当前激活包：由调用方（皮肤管理 UI）重新选中该 id 触发 settings 订阅；桌面 AppearanceSection 也订阅
  // notifySkinPacks 并 applyTheme(当前 theme)，因此新编译 CSS 会立即重挂。
  return { ok: true, pack: parsed.pack };
}

/** 从 JSON 文本导入并安装（校验失败不落盘）。 */
export async function installSkinPackFromJson(text: string): Promise<SkinPackInstallResult> {
  const schema = await import("./skinPackSchema");
  const parsed = schema.parseSkinPackJson(text);
  if (!parsed.ok) return parsed;
  return installSkinPackObject(parsed.pack);
}

/** 卸载自定义皮肤包；若正被选中，则回退到其 base 内置皮肤（无 base 时回退 light）并写回 settings.theme。 */
export async function uninstallSkinPack(id: string): Promise<SkinPackUninstallResult> {
  const store = readStore();
  const record = store.packs[id];
  if (!record) return { ok: false, error: "未找到该自定义皮肤包" };
  delete store.packs[id];
  if (!saveStore(store)) return { ok: false, error: "写入本机存储失败（可能空间不足或存储被禁用）" };
  notifySkinPacks();
  if (loadSettings().theme === id) {
    const fallback: ThemeMode = isLakeThemeId(record.base) ? record.base : "light";
    // 写回内置 base（或 light）→ settings 订阅者（桌面 lifecycle / 移动 main）同步应用主题。
    saveSettings({ theme: fallback });
    return { ok: true, fallback };
  }
  return { ok: true };
}