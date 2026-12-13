import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LOG_FILE_NAME, LOG_OLD_FILE_NAME } from "./logFileName";

/**
 * 261213（发版前 review）：主日志文件名曾分叉 —— logger 实际写 `lakex-local-notes.log`，
 * 恢复页/数据目录展示 `lakex-local-note-electron.log` ⇒ 恢复页给的路径不存在。
 * 本用例锁：① 文件名单一来源；② 落盘/展示/日志查看三处都引用同一常量，不再各拼字面量。
 */

describe("主日志文件名单一来源", () => {
  it("轮转文件名由主文件名派生（.log → .old.log）", () => {
    expect(LOG_FILE_NAME).toBe("lakex-local-note-electron.log");
    expect(LOG_OLD_FILE_NAME).toBe("lakex-local-note-electron.old.log");
  });

  it("logger / 数据目录展示 / 日志查看 IPC / 启动路径都引用 LOG_FILE_NAME，不再写字面量", () => {
    const read = (rel: string) => readFileSync(path.join(process.cwd(), rel), "utf8");
    for (const rel of ["electron/logger.ts", "electron/ipc/registerSystemInfo.ts", "electron/ipc/registerLogIpc.ts", "electron/boot/paths.ts"]) {
      const source = read(rel);
      expect(source, rel).toContain("LOG_FILE_NAME");
      expect(source, rel + " 不应再手写日志文件名").not.toContain('"lakex-local-note-electron.log"');
    }
  });
});
