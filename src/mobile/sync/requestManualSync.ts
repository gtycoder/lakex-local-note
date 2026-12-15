/**
 * 入口 chunk 的轻量同步触发函数（261215）：点击右上角云图标后按需加载 manualSync，
 * 把 firstEncounter/确认弹窗/同步闸门等实现留在按需 chunk（移动端 entry 预算 46KB）。
 */
export async function requestManualSync(): Promise<void> {
  const mod = await import("./manualSync");
  await mod.requestManualSync();
}
