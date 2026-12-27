/**
 * sharp（libvips 原生模块）懒加载：首次真正处理图片时再加载，不占主进程启动关键路径。
 * 失败时不缓存 rejected promise（下次可重试）；错误文案由 importColdModule 统一给出。
 */
import { importColdModule } from "./lazyImport.js";

type SharpFactory = typeof import("sharp").default;

let sharpPromise: Promise<SharpFactory> | null = null;

export function loadSharp(): Promise<SharpFactory> {
  if (!sharpPromise) {
    sharpPromise = importColdModule("图片处理模块（sharp）", () => import("sharp")).then((mod) => mod.default).catch((error: unknown) => {
      sharpPromise = null;
      throw error;
    });
  }
  return sharpPromise;
}
