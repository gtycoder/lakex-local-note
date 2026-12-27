import { describe, expect, it, vi } from "vitest";

vi.mock("../boot/protocolWiring.js", () => ({
  isAppPageUrl: (url: string): boolean => {
    try {
      const parsed = new URL(url);
      return (parsed.protocol === "lakexlocalnote-electron:" && parsed.hostname === "app")
        || parsed.origin === "http://127.0.0.1:1421";
    } catch { return false; }
  },
}));
vi.mock("../logger.js", () => ({ log: { app: { warn: vi.fn() } } }));

import { ALLOWED_APP_PERMISSIONS, installAppPermissions, isAppPermissionAllowed } from "./appPermissions.js";
import type { Session, WebContents } from "electron";

const APP_URL = "lakexlocalnote-electron://app/index.html";
const DEV_URL = "http://127.0.0.1:1421/";

function fakeSession() {
  let request: ((...args: unknown[]) => void) | null = null;
  let check: ((...args: unknown[]) => boolean) | null = null;
  const session = {
    setPermissionRequestHandler: (fn: (...args: unknown[]) => void) => { request = fn; },
    setPermissionCheckHandler: (fn: (...args: unknown[]) => boolean) => { check = fn; },
  } as unknown as Session;
  return {
    session,
    installed: () => Boolean(request && check),
    request: (webContents: WebContents, permission: string, details: Record<string, unknown> = {}) => {
      let granted: boolean | null = null;
      request!(webContents, permission, (value: boolean) => { granted = value; }, details);
      return granted;
    },
    check: (webContents: WebContents | null, permission: string, origin: string, details: Record<string, unknown> = {}) =>
      check!(webContents, permission, origin, details),
  };
}

function wc(id: number, url: string): WebContents {
  return { id, getURL: () => url } as unknown as WebContents;
}

function install(trusted: number[] = [1]) {
  const fake = fakeSession();
  const denied: Array<[string, string]> = [];
  installAppPermissions({
    session: fake.session,
    isTrustedWebContents: (id) => trusted.includes(id),
    onDenied: (permission, url) => { denied.push([permission, url]); },
  });
  return { ...fake, denied };
}

describe("应用级权限：默认拒绝 + 最小白名单", () => {
  it("白名单只含渲染层实际用到的 clipboard-read / clipboard-sanitized-write / fullscreen", () => {
    expect([...ALLOWED_APP_PERMISSIONS].sort()).toEqual(["clipboard-read", "clipboard-sanitized-write", "fullscreen"]);
    for (const denied of ["notifications", "media", "geolocation", "midi", "usb", "serial", "display-capture", "openExternal", "fileSystem", "pointerLock"]) {
      expect(ALLOWED_APP_PERMISSIONS).not.toContain(denied);
    }
  });

  it("request + check 双处理器都安装；未列权限（通知/媒体/定位/外链等）默认拒绝并记录", () => {
    const h = install([1]);
    expect(h.installed()).toBe(true);
    const page = wc(1, APP_URL);
    for (const permission of ["notifications", "media", "geolocation", "midi", "usb", "serial", "display-capture", "openExternal", "fileSystem", "pointerLock", "window-management", "unknown"]) {
      expect(h.request(page, permission, { requestingUrl: APP_URL, isMainFrame: true }), permission).toBe(false);
      expect(h.check(page, permission, APP_URL, { requestingUrl: APP_URL, isMainFrame: true }), permission).toBe(false);
    }
    expect(h.denied.length).toBeGreaterThan(20);
    expect(h.denied.every(([permission]) => !ALLOWED_APP_PERMISSIONS.includes(permission))).toBe(true);
  });

  it("白名单权限只对可信窗口 + 应用页面放行（packaged 私有协议与 dev server 都认）", () => {
    const h = install([1]);
    for (const permission of ALLOWED_APP_PERMISSIONS) {
      expect(h.request(wc(1, APP_URL), permission, { requestingUrl: APP_URL, isMainFrame: true })).toBe(true);
      expect(h.check(wc(1, APP_URL), permission, "lakexlocalnote-electron://app", { requestingUrl: APP_URL, isMainFrame: true })).toBe(true);
      expect(h.request(wc(1, DEV_URL), permission, { requestingUrl: DEV_URL, isMainFrame: true })).toBe(true);
      expect(h.check(wc(1, DEV_URL), permission, "http://127.0.0.1:1421", {})).toBe(true);
    }
    expect(h.denied).toEqual([]);
  });

  it("不可信窗口 / 外部 URL / 子帧外部来源一律拒绝（即使权限在白名单）", () => {
    const h = install([1]);
    expect(h.request(wc(99, APP_URL), "clipboard-read", { requestingUrl: APP_URL, isMainFrame: true })).toBe(false);
    expect(h.check(wc(99, APP_URL), "fullscreen", "lakexlocalnote-electron://app", { requestingUrl: APP_URL, isMainFrame: true })).toBe(false);
    for (const url of ["https://evil.example/", "file:///etc/passwd", "about:blank", "lakexlocalnote-electron://evil/"]) {
      expect(h.request(wc(1, url), "clipboard-read", { requestingUrl: url, isMainFrame: true }), url).toBe(false);
      expect(h.check(wc(1, url), "clipboard-sanitized-write", url, { requestingUrl: url, isMainFrame: true }), url).toBe(false);
    }
    // 可信主窗口里的外部子帧请求：以子帧 requestingUrl 为准，拒绝。
    expect(h.request(wc(1, APP_URL), "clipboard-read", { requestingUrl: "https://evil.example/frame", isMainFrame: false })).toBe(false);
    // check handler 无 webContents（service worker 等）：默认拒绝。
    expect(h.check(null, "fullscreen", APP_URL, { requestingUrl: APP_URL, isMainFrame: false })).toBe(false);
    expect(isAppPermissionAllowed({ permission: "media", url: APP_URL, trustedWebContents: true })).toBe(false);
    expect(isAppPermissionAllowed({ permission: "clipboard-read", url: "https://evil.example/", trustedWebContents: true })).toBe(false);
  });
});
