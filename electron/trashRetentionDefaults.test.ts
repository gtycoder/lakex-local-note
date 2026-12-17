import Database from "better-sqlite3";
import { describe, expect, it } from "vitest";
import { SettingsRepository } from "./settingsRepository.js";
import type { DbLike } from "./dbLike.js";

const cipher = { encrypt: (value: string) => value, decrypt: (value: string) => value };
const S3 = { endpoint: "https://s3.example.com", region: "cn-north-1", bucket: "b", prefix: "p", accessKeyId: "ak", secretAccessKey: "sk", forcePathStyle: false };

describe("trash retention defaults after configuring S3", () => {
  it("keeps the default 90 visible and proposes it on the first sync", () => {
    const db = new Database(":memory:");
    db.exec("CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    const repo = new SettingsRepository(db as unknown as DbLike, cipher);
    repo.saveS3Settings(S3);
    const target = repo.trashRetentionTarget()!;
    expect(repo.getS3GcSettings().trashAutoPurgeDays).toBe(90);
    expect(repo.getS3GcSettings().trashRetention).toEqual({ days: 90, shared: true, pending: false });
    const proposal = repo.loadTrashRetentionProposal(target);
    expect(proposal).toMatchObject({ expectedRevision: null, policy: { days: 90 } });
    expect(repo.loadTrashRetentionProposal(target)).toEqual(proposal);
    expect(repo.getS3GcSettings().trashRetention).toEqual({ days: 90, shared: true, pending: true });
    db.close();
  });
});
