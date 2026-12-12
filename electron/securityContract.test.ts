/**
 * 安全边界静态契约（261212）：这些属性一旦回退，只在打包/真实攻击面才暴露。
 * 只做源码级断言，不启动 Electron；运行时窗口选项由 mainWindowOptions.test.ts 覆盖。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const read = (rel: string): string => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

describe("Electron 安全边界", () => {
  it("preload 只通过 contextBridge 暴露，不启用 nodeIntegration", () => {
    const src = read("electron/preload.cjs");
    expect(src).toContain("contextBridge.exposeInMainWorld");
    expect(src).toContain('require("electron")');
    expect(src).not.toContain("nodeIntegration");
  });

  it("所有 BrowserWindow 创建点都启用 contextIsolation + sandbox 且关闭 nodeIntegration", () => {
    const files = ["electron/mainWindowOptions.ts", "electron/window/bootSplash.ts", "electron/startupRecoveryWindow.ts", "electron/pdfRenderer.ts"];
    for (const file of files) {
      const src = read(file);
      if (!src.includes("webPreferences")) continue;
      expect(src, file + " 必须 contextIsolation: true").toContain("contextIsolation: true");
      expect(src, file + " 必须 nodeIntegration: false").toContain("nodeIntegration: false");
      expect(src, file + " 必须 sandbox: true").toContain("sandbox: true");
    }
  });

  it("资产服务只绑定 loopback，并给资产响应加 sandbox CSP", () => {
    const src = read("electron/assetServer.ts");
    expect(src).toContain('server.listen(port, "127.0.0.1")');
    expect(src).toContain("Content-Security-Policy");
    expect(src).toContain("sandbox; default-src 'none'");
  });

  it("IPC 入口先验证 sender，再交给 handler", () => {
    const src = read("electron/boot/ipcWiring.ts");
    expect(src).toContain("validateSender(event.senderFrame, event.sender)");
    expect(src).toContain("IPC 调用来源不受信任");
  });

  it("页面来源判定用 scheme+host，不依赖 URL.origin", () => {
    const src = read("electron/boot/protocolWiring.ts");
    expect(src).toContain("isAppOriginUrl");
    expect(src).not.toContain("url.origin");
  });
});
