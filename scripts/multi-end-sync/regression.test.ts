import { execFile } from "node:child_process";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { expect, it } from "vitest";
import { startLoopbackS3 } from "./loopback-s3.mjs";

const run = promisify(execFile);

it("拒绝已有对象的同步前缀后不删除云对象，也保留本机父目录的原有文件", async () => {
  const root = await mkdtemp(path.join(tmpdir(), "lake-regression-prefix-test-"));
  const server = await startLoopbackS3();
  try {
    const prefix = "audit-occupied";
    const key = prefix + "/existing.txt";
    const fixture = Buffer.from("existing data");
    server.objects.set(key, fixture);
    const localFile = path.join(root, "existing.txt");
    await writeFile(localFile, fixture);
    const logsDir = path.join(root, "logs");
    await expect(run(process.execPath, [
      "scripts/multi-end-sync/regression.mjs",
      "--prefix", prefix,
      "--base-prefix", "",
      "--logs-dir", logsDir,
      "--userdata-root", root,
    ], {
      env: {
        ...process.env,
        S3_ENDPOINT: server.endpoint,
        S3_BUCKET: server.bucket,
        S3_REGION: server.region,
        S3_AK: "test-only",
        S3_SK: "test-only",
        S3_ENV_FILE: "",
        S3_BASE_PREFIX: "",
      },
      timeout: 15_000,
    })).rejects.toMatchObject({ code: 2, stdout: expect.stringContaining("已有 1 个对象") });
    expect(server.objects.get(key)).toEqual(fixture);
    expect(server.events.map((event) => event.method)).toEqual(["GET"]);
    expect(await readFile(localFile)).toEqual(fixture);
    expect(await readdir(root)).not.toContainEqual(expect.stringMatching(/^instances-/));
  } finally {
    await server.close();
    await rm(root, { recursive: true, force: true });
  }
});
