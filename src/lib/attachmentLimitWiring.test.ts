import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { requireSetting } from "../components/model/settingsCatalog";

const DESKTOP = readFileSync(new URL("../desktop/useDesktopShell.ts", import.meta.url), "utf8");
const MOBILE = readFileSync(new URL("../mobile/MobileApp.tsx", import.meta.url), "utf8");
const DESKTOP_SETTINGS = readFileSync(new URL("../components/app/settings/sections/EditorSection.tsx", import.meta.url), "utf8");
const MOBILE_SETTINGS = readFileSync(new URL("../mobile/settings/SettingsDrawer.tsx", import.meta.url), "utf8");

describe("附件超限提示接线", () => {
  it("桌面订阅共享错误总线，并提供打开附件设置的动作", () => {
    expect(DESKTOP).toContain("subscribeAttachmentLimitErrors");
    expect(DESKTOP).toContain('setSettingsCategory("general")');
    expect(DESKTOP).toContain('label: "打开设置"');
  });

  it("移动端订阅共享错误总线并用 error toast 展示", () => {
    expect(MOBILE).toContain('import("../lib/attachmentLimit")');
    expect(MOBILE).toContain("subscribeAttachmentLimitErrors");
    expect(MOBILE).toContain('type: "error"');
  });

  it("两端设置说明明确覆盖图片、视频、PDF 和附件", () => {
    // 261227 单源化：桌面标题/说明在 settingsCatalog，页面只保留 itemId + 控件接线。
    expect(DESKTOP_SETTINGS).toContain('itemId="editor-max-attachment"');
    expect(requireSetting("editor-max-attachment").label).toBe("附件大小上限");
    expect(requireSetting("editor-max-attachment").desc).toContain("图片、视频、PDF");
    expect(MOBILE_SETTINGS).toContain("图片、视频、PDF");
    expect(MOBILE_SETTINGS).toContain("附件大小上限");
  });
});
