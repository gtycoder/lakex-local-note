/**
 * 移动端专属设置元数据（settingsCatalog.ts 的移动端子集）。
 *
 * 为什么单列：移动端设置页只打包自己需要的几条元数据，不能因为共享整份桌面目录把全部桌面设置文案
 * 拖进移动首屏预算（check-arch 的 mobile 首屏预算很紧）。主目录会原样并入这些声明，
 * MOBILE_ONLY_SETTING_IDS 由另一端的 platforms 派生；两端 UI（ln-* / mb-*）仍然各自独立实现。
 */
export const MOBILE_ONLY_SETTING_ENTRIES = [
  { id: "s3-endpoint", category: "sync", platforms: ["mobile"], label: "Endpoint" },
  { id: "s3-access-key", category: "sync", platforms: ["mobile"], label: "Access Key" },
  { id: "s3-secret-key", category: "sync", platforms: ["mobile"], label: "Secret Key", desc: "仅保存在本机；不改动即可沿用已保存密钥。" },
  { id: "s3-bucket", category: "sync", platforms: ["mobile"], label: "Bucket" },
  { id: "s3-region", category: "sync", platforms: ["mobile"], label: "Region" },
  { id: "s3-prefix", category: "sync", platforms: ["mobile"], label: "Object prefix" },
] as const;

export interface MobileSettingCopy {
  name: string;
  desc?: string;
}

/** 移动端设置行从同一份目录读取静态标题/描述（渲染层只保留 itemId、控件与布局）。 */
export function mobileSettingCopy(id: string): MobileSettingCopy {
  const entry = MOBILE_ONLY_SETTING_ENTRIES.find((row) => row.id === id);
  if (!entry) throw new Error(`未知的移动端设置项：${id}`);
  return { name: entry.label, desc: "desc" in entry ? entry.desc : undefined };
}
