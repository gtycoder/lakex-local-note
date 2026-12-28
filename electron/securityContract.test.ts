/**
 * 安全边界静态契约（261212）：这些属性一旦回退，只在打包/真实攻击面才暴露。
 * 只做源码级断言，不启动 Electron；运行时窗口选项由 mainWindowOptions.test.ts 覆盖。
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { stripComments } from "./testing/sourceText.js";

const read = (rel: string): string => fs.readFileSync(path.join(process.cwd(), rel), "utf8");
const readCode = (rel: string): string => stripComments(read(rel));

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

  it("electron-builder 启用安全 Fuses（关 RunAsNode/NODE_OPTIONS/inspect，强制只从 asar 加载 + 完整性校验）", () => {
    const pkg = JSON.parse(read("package.json")) as {
      build?: { asar?: boolean; electronFuses?: Record<string, boolean> };
    };
    expect(pkg.build?.asar).toBe(true);
    expect(pkg.build?.electronFuses).toEqual({
      runAsNode: false,
      // 261228：cookie 加密必须关闭。开启会让 Chromium 启动时访问 macOS 钥匙串
      // "<name> Safe Storage"（用户现场授权弹窗），违背 261204「密钥一律自管理、不进系统钥匙串」；
      // 应用不依赖 Electron 的 Cookie 持久化（Web 客户端 cookie 只是本机 HTTP 会话头，不进 Chromium）。
      enableCookieEncryption: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
    });
    // 例外（有意保留默认 true）：启动 splash / PDF 导出临时页走 file://（loadFile），
    // 不能关 grantFileProtocolExtraPrivileges；此处锁住「不要误关」。
    expect(pkg.build?.electronFuses?.grantFileProtocolExtraPrivileges).not.toBe(false);
  });

  it("应用级权限 request/check 双处理器默认拒绝；只对可信窗口 + 应用页面放行白名单", () => {
    const perms = readCode("electron/window/appPermissions.ts");
    expect(perms).toContain("setPermissionRequestHandler");
    expect(perms).toContain("setPermissionCheckHandler");
    expect(perms).toContain("\"clipboard-read\"");
    expect(perms).toContain("\"clipboard-sanitized-write\"");
    expect(perms).toContain("\"fullscreen\"");
    expect(perms).toContain("isAppPageUrl");
    // 默认拒绝：两个处理器都必须以白名单判据结果回调，不允许无条件 callback(true)/return true。
    expect(perms).not.toContain("callback(true)");
    expect(perms).not.toContain("setPermissionRequestHandler(null)");
    expect(perms).not.toContain("setPermissionCheckHandler(null)");
    const main = readCode("electron/main.ts");
    const installAt = main.indexOf("installAppPermissions({ session: session.defaultSession");
    const bootAt = main.indexOf("createBootWindow(bootSplashDeps())");
    expect(installAt, "main.ts 必须安装应用级权限处理器").toBeGreaterThan(0);
    expect(bootAt).toBeGreaterThan(0);
    expect(installAt, "权限处理器必须在创建任何窗口前安装").toBeLessThan(bootAt);
  });
});
