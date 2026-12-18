/**
 * Windows/Linux 系统托盘（261218 用户裁决「与思源一致」）：
 * 思源 closeButtonBehavior=1 在 Win/Linux = 点关闭 → 最小化并隐藏到系统托盘；托盘图标点击显示/隐藏，
 * 托盘菜单可显示/隐藏窗口或退出。macOS 不用托盘（红叉 = hide，Dock 可唤回，见 createMainWindow）。
 * 本模块只被主窗口持有；图标复用已进包的 electron/boot-poster.png（不新增打包资源）。
 */
import fs from "node:fs";
import path from "node:path";
import { app, Menu, nativeImage, Tray, type BrowserWindow } from "electron";
import { log } from "../logger.js";

export const WINDOW_TRAY_ICON_RELATIVE_PATH = "electron/boot-poster.png";

export interface WindowTrayHandle {
  tray: Tray;
  destroy: () => void;
}

/** 只有 Win32 / Linux 使用「关闭到托盘」；macOS 保持 hide → Dock 唤回。 */
export function windowTraySupported(platform: NodeJS.Platform = process.platform): boolean {
  return platform === "win32" || platform === "linux";
}

export function createWindowTray(mainWindow: BrowserWindow, appDir: string = app.getAppPath()): WindowTrayHandle | null {
  if (!windowTraySupported()) return null;
  try {
    const iconPath = path.join(appDir, WINDOW_TRAY_ICON_RELATIVE_PATH);
    const icon = nativeImage.createFromBuffer(fs.readFileSync(iconPath)).resize({ width: 16, height: 16 });
    if (icon.isEmpty()) throw new Error("tray icon is empty: " + iconPath);
    const tray = new Tray(icon);
    tray.setToolTip("LakexLocalNote");
    const show = () => {
      if (mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
    };
    const hide = () => {
      if (mainWindow.isDestroyed()) return;
      mainWindow.minimize();
      mainWindow.hide();
    };
    const toggle = () => { if (mainWindow.isDestroyed()) return; if (mainWindow.isVisible()) hide(); else show(); };
    const refreshMenu = () => {
      if (tray.isDestroyed() || mainWindow.isDestroyed()) return;
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: mainWindow.isVisible() ? "隐藏主窗口" : "显示主窗口", click: toggle },
        { type: "separator" },
        { label: "退出 LakexLocalNote", click: () => app.quit() },
      ]));
    };
    tray.on("click", toggle);
    mainWindow.on("show", refreshMenu);
    mainWindow.on("hide", refreshMenu);
    refreshMenu();
    log.app.info("[tray] Windows/Linux tray installed");
    return {
      tray,
      destroy: () => {
        mainWindow.removeListener("show", refreshMenu);
        mainWindow.removeListener("hide", refreshMenu);
        if (!tray.isDestroyed()) tray.destroy();
      },
    };
  } catch (error) {
    log.app.warn("[tray] 创建系统托盘失败，关闭按钮将保留原退出行为：" + (error instanceof Error ? error.message : String(error)));
    return null;
  }
}
