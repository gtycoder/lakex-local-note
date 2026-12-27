/**
 * @aws-sdk/client-s3 懒加载：只有真正走 S3（连接测试/同步/GC）时才加载 SDK，
 * 避免未配置云同步的用户在启动时求值数 MB 的 SDK。
 */
import { importColdModule } from "../lazyImport.js";

export type S3Sdk = typeof import("@aws-sdk/client-s3");

let sdkPromise: Promise<S3Sdk> | null = null;

export function loadS3Sdk(): Promise<S3Sdk> {
  if (!sdkPromise) {
    sdkPromise = importColdModule("S3 客户端模块", () => import("@aws-sdk/client-s3")).catch((error: unknown) => {
      sdkPromise = null;
      throw error;
    });
  }
  return sdkPromise;
}
