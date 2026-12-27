/**
 * 冷模块动态加载（Electron 主进程减负，261227）。
 *
 * 背景：主进程入口的静态 import 链会拖着重库在启动即求值（openai / mammoth / unpdf /
 * S3 SDK / sharp / 导出库…），冷路径才用的模块不该付启动成本和常驻内存。
 * 统一走本文件：动态 import 只在 handler/首次使用时触发，失败时给用户可读错误（不吞原始原因）。
 * 纪律：只用于「冷路径」；热路径（启动就要用的 better-sqlite3 / electron-log）不做延迟。
 */

/** 动态加载一个冷模块；失败包装成带标签的可读错误（保留原始 message）。 */
export async function importColdModule<T>(label: string, load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(label + "加载失败：" + reason + "（请重启应用后重试）");
  }
}
