// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import { s3ConfigFingerprint } from "../core/cloudSyncGate";
import { S3_VERIFIED_FINGERPRINT_KEY, isS3ConfigVerified, readS3VerifiedFingerprint, writeS3VerifiedFingerprint } from "./s3VerificationStore";

const S3 = { endpoint: "https://s3.example.com", region: "r", bucket: "b", prefix: "p", accessKeyId: "ak", secretAccessKey: "sk", forcePathStyle: false };

describe("S3 测试通过指纹持久化", () => {
  beforeEach(() => localStorage.clear());

  it("写入后跨读取保留；改任一连接字段即不匹配", () => {
    writeS3VerifiedFingerprint(s3ConfigFingerprint(S3));
    expect(readS3VerifiedFingerprint()).toBe(s3ConfigFingerprint(S3));
    expect(isS3ConfigVerified(S3)).toBe(true);
    expect(isS3ConfigVerified({ ...S3, prefix: "other" })).toBe(false);
    expect(isS3ConfigVerified({ ...S3, accessKeyId: "other" })).toBe(false);
    expect(isS3ConfigVerified(null)).toBe(false);
  });

  it("清除后回到未验证", () => {
    writeS3VerifiedFingerprint("fp");
    writeS3VerifiedFingerprint(null);
    expect(readS3VerifiedFingerprint()).toBeNull();
    expect(localStorage.getItem(S3_VERIFIED_FINGERPRINT_KEY)).toBeNull();
  });
});
