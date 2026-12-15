/**
 * S3「连接测试通过」状态的持久化指纹（261215 用户裁决：跨重启保留）。
 *
 * 语义（与 core/cloudSyncGate 同源）：
 *  - 测试通过 ⇒ 记录当时的 s3ConfigFingerprint（连接字段：endpoint/region/bucket/prefix/accessKeyId）；
 *  - 任一连接字段变化 ⇒ 指纹不再匹配 ⇒ 自动失效；
 *  - 只存指纹、不存 Secret；本机 localStorage，不进 S3。
 *  - 桌面与移动各自 origin 独立存储，但判据与 key 单一来源在这里。
 */
import { s3ConfigFingerprint } from "../core/cloudSyncGate";

export const S3_VERIFIED_FINGERPRINT_KEY = "lakex-local-notes.s3-verified-fingerprint";

export function readS3VerifiedFingerprint(): string | null {
  try {
    const value = localStorage.getItem(S3_VERIFIED_FINGERPRINT_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writeS3VerifiedFingerprint(fingerprint: string | null): void {
  try {
    if (fingerprint === null) localStorage.removeItem(S3_VERIFIED_FINGERPRINT_KEY);
    else localStorage.setItem(S3_VERIFIED_FINGERPRINT_KEY, fingerprint);
  } catch { /* 存储不可用：按未验证处理（fail-closed）；不阻断设置页 */ }
}

/** 当前配置是否就是持久化记下的「测试通过」那份（连接字段任一变化即 false）。 */
export function isS3ConfigVerified(s3: Parameters<typeof s3ConfigFingerprint>[0] | null | undefined): boolean {
  if (!s3) return false;
  const saved = readS3VerifiedFingerprint();
  return saved !== null && saved === s3ConfigFingerprint(s3);
}
