/**
 * 应用级权限策略（261227）：默认拒绝所有 Chromium permission request/check，
 * 只对「本应用可信窗口 + 应用自身页面」放行渲染层实际用到的三项：
 * - clipboard-read / clipboard-sanitized-write：渲染层 navigator.clipboard.read/write（粘贴、复制正文/图片）；
 * - fullscreen：内核文本转图表卡与原生 <video controls> 全屏（vendor TextToDiagramCore requestFullscreen）。
 *
 * 其余（notifications / media 摄像头麦克风 / geolocation / midi / usb / serial / display-capture /
 * fileSystem / openExternal / pointerLock / window-management …）一律拒绝。
 * 文件选择（dialog.showOpenDialog 主进程 + <input type=file>）不走权限处理器；PDF viewer 也不依赖权限。
 * 注意：不改变 sandbox / contextIsolation / nodeIntegration；导航/window.open 拦截仍在 windowSecurity.ts。
 */
import type { Session, WebContents } from "electron";
import { isAppPageUrl } from "../boot/protocolWiring.js";
import { log } from "../logger.js";
import { formatLogFields } from "../../src/core/logFormat.js";

/** 允许的权限白名单（只对受信任应用页面生效）。 */
export const ALLOWED_APP_PERMISSIONS: readonly string[] = [
  "clipboard-read",
  "clipboard-sanitized-write",
  "fullscreen",
];

export interface PermissionDecisionInput {
  permission: string;
  /** 请求方页面 URL（或 origin）。 */
  url: string;
  /** webContents 是否在本应用可信白名单里。 */
  trustedWebContents: boolean;
}

/** 纯判据：受信任窗口 + 应用自身页面 + 白名单权限才放行（其余一律拒绝）。 */
export function isAppPermissionAllowed(input: PermissionDecisionInput): boolean {
  return input.trustedWebContents
    && input.url.length > 0
    && ALLOWED_APP_PERMISSIONS.includes(input.permission)
    && isAppPageUrl(input.url);
}

export interface InstallAppPermissionsDeps {
  session: Session;
  /** 本应用窗口 webContents 白名单（本体在 main.ts）。 */
  isTrustedWebContents: (webContentsId: number) => boolean;
  /** 拒绝日志出口（测试可注入；默认 log.app.warn，不记任何载荷内容）。 */
  onDenied?: (permission: string, url: string) => void;
}

function currentUrl(webContents: WebContents | null): string {
  try { return webContents?.getURL() ?? ""; } catch { return ""; }
}

/** 安装权限 request + check 双处理器：权限默认拒绝，只放行白名单 × 可信页面。 */
export function installAppPermissions(deps: InstallAppPermissionsDeps): void {
  const onDenied = deps.onDenied ?? ((permission: string, url: string) => {
    log.app.warn("[security] 拒绝权限请求" + formatLogFields({ permission, url }));
  });

  const decide = (webContents: WebContents | null, permission: string, candidateUrls: Array<string | undefined>): boolean => {
    const url = candidateUrls.find((value): value is string => typeof value === "string" && value.length > 0) ?? "";
    const allowed = isAppPermissionAllowed({
      permission,
      url,
      trustedWebContents: Boolean(webContents) && deps.isTrustedWebContents(webContents!.id),
    });
    if (!allowed) onDenied(permission, url);
    return allowed;
  };

  deps.session.setPermissionRequestHandler((webContents, permission, callback, details) => {
    callback(decide(webContents, permission, [details?.requestingUrl, currentUrl(webContents)]));
  });

  deps.session.setPermissionCheckHandler((webContents, permission, requestingOrigin, details) => {
    return decide(webContents, permission, [details?.requestingUrl, requestingOrigin, currentUrl(webContents)]);
  });
}
