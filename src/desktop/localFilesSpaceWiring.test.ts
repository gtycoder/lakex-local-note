/**
 * 261229 本地文件空间接线护栏：
 * 入口只在左侧活动轨（目录栏头部不再有按钮）；工作区是内嵌空间页而不是全屏 Dialog；
 * 首次进入才挂载，之后 keep-alive；活动时挂起壳层快捷键。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const APP = read("../App.tsx");
const SIDEBAR = read("../components/app/Sidebar.tsx");
const LOCAL_MD = read("../features/localMarkdown/LocalMarkdownWorkspace.tsx");
const CHROME = read("../styles/chrome.css");

describe("本地文件独立空间（261229）", () => {
  it("入口只保留在左侧活动轨；目录栏头部不再有本地目录按钮", () => {
    expect(SIDEBAR).not.toContain("onOpenLocalMarkdown");
    expect(SIDEBAR).not.toContain("local-md-open-btn");
    expect(SIDEBAR).not.toContain("打开本地目录");
    expect(APP).toContain("const localFilesAvailable = hostCapabilities().localFileSystem;");
    expect(APP).toContain("localFilesAvailable={localFilesAvailable}");
    expect(APP).not.toContain("onOpenLocalMarkdown");
  });

  it("独立空间页：首次进入挂载 + keep-alive，活动时挂起壳层快捷键，不再是全屏 Dialog", () => {
    expect(APP).toContain('desktopWorkspace === "local-files" ? "local-files-active" : ""');
    expect(APP).toContain('topBarLeadingFor("local-files")');
    expect(APP).toContain('topBarTrailingFor("local-files")');
    expect(APP).toContain('topbarLeading={topBarLeadingFor("local-files")}');
    expect(APP).toContain('topbarTrailing={topBarTrailingFor("local-files")}');
    expect(APP).toContain('suspended: desktopWorkspace === "local-files"');
    expect(APP).toContain('shortcutsSuspended: desktopWorkspace === "local-files"');
    expect(APP).toContain('visible={desktopWorkspace === "local-files"}');
    expect(APP).toContain("setLocalFilesKeepAlive(true)");
    expect(APP).toContain("const mountLocalFiles = localFilesAvailable && (localFilesKeepAlive || desktopWorkspace === \"local-files\")");
    expect(APP).not.toContain("localMarkdownOpen");
    expect(LOCAL_MD).not.toContain("<Dialog");
    expect(LOCAL_MD).toContain('className="mdstudio-space"');
    expect(LOCAL_MD).toContain('data-mdstudio-space={visible ? "active" : "idle"}');
  });

  it("顶栏不设退出空间叉号：关闭文件走标签条，退出空间走左侧活动轨", () => {
    expect(LOCAL_MD).not.toContain("关闭本地 Markdown");
    expect(LOCAL_MD).not.toContain("保存并关闭？");
    expect(LOCAL_MD).not.toContain("mdstudio-unsaved-dialog");
    expect(APP).not.toContain("setLocalFilesKeepAlive(false)");
  });

  it("多标签直接复用文档空间 TabStrip：同一套切换器/拖拽排序/右键关闭族，不另造本地标签条", () => {
    expect(LOCAL_MD).toContain('import { TabStrip } from "../editor/TabStrip";');
    expect(LOCAL_MD).toContain('<TabStrip');
    expect(LOCAL_MD).toContain('tabsLabel="打开的本地文件"');
    expect(LOCAL_MD).toContain('allowPin={false}');
    expect(LOCAL_MD).toContain('onTabsClose={(keys) => void closeTabs(keys)}');
    expect(LOCAL_MD).not.toContain('className="mdstudio-tab');
    expect(read("../features/editor/TabStrip.tsx")).toContain("onTabsClose");
  });

  it("壳层：本地文件空间隐藏目录栏与状态栏，工作区整窗铺满（与标签/日记同口径）", () => {
    expect(CHROME).toContain(".app-shell.local-files-active .sidebar { display: none; }");
    expect(CHROME).toContain(".app-shell.local-files-active .statusbar { display: none; }");
    expect(CHROME).toContain("grid-template-columns: var(--activity-rail-width) 0 minmax(0, 1fr);");
  });
});
