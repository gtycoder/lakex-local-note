// @vitest-environment jsdom
/**
 * 页面渲染文案与 settingsCatalog 的一致性（261227 单源化）：
 * 用真实 SettingsPanel + 真实各 section 渲染 7 个分类，逐行比较 data-set-id 的标题/说明与目录（静态）。
 * 动态行（s3-config/gc-log/更新中心/关于页路径等）用目录的 settingText 结果对拍，防止页面另写一份模板。
 */
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDateTime } from "../../core/dateFormat";
import { formatBytes } from "../../core/update/updateManifest";

const api = vi.hoisted(() => {
  const SYS_INFO = {
    app: { name: "LakexLocalNote", version: "2.1.13", description: "本地优先笔记" },
    runtime: { electron: "45.7.0", chromium: "140", node: "24", platform: "darwin", arch: "arm64" },
    deps: { react: "18.3.1", "better-sqlite3": "13.2.0" },
    paths: { userData: "/tmp/userData", workspace: "/tmp/userData/workspace", logs: "/tmp/userData/logs" },
    storage: {
      root: "/tmp/userData", dbBytes: 1024, notes: 3, notebooks: 1, groups: 0, trashedNodes: 0, tombstones: 0,
      historySnapshots: 2, historyBytes: 2048, assetFiles: 4, assetBytes: 4096, orphanRows: 0,
    },
    quickNotes: 2,
    packaged: true,
  };
  const S3 = {
    endpoint: "https://s3.example.com", region: "cn-north-1", bucket: "lake-bucket", prefix: "lakex",
    accessKeyId: "ak", secretAccessKey: "********", forcePathStyle: false,
  };
  const WEB = { enabled: true, port: 19880, url: "http://127.0.0.1:19880" };
  const UPDATE_STATE = {
    status: "available", currentVersion: "2.1.13", lastCheckAt: null, lastCheckWasAuto: false, lastError: null,
    manifest: { schemaVersion: 1, version: "9.9.9", versionCode: 90909, publishedAt: "2026-12-20T00:00:00.000Z", notes: "", releasePageUrl: "https://example.com", assets: [] },
    asset: { os: "mac", arch: "arm64", filename: "LakexLocalNote-9.9.9.dmg", url: "https://example.com/a.dmg", sha256: "0".repeat(64), size: 2048 },
    ignored: false, progress: null, downloadedPath: null,
    settings: { autoCheck: true, checkIntervalHours: 24, autoDownload: true, ignoredVersion: "" },
  };
  const defaults: Record<string, () => unknown> = {
    getFileScanSettings: () => ({ intervalHours: 24 }),
    getHistoryStats: () => ({ snapshotCount: 2, totalBytes: 1024 }),
    getHistorySettings: () => ({ maxSnapshots: 50, retentionDays: 30, cleanupIntervalHours: 24, snapshotIntervalMinutes: 10 }),
    getLastHistoryCleanup: () => null,
    getS3Settings: () => S3,
    getS3GcSettings: () => ({ gcRetentionDays: 7, gcIntervalHours: 24, trashAutoPurgeDays: 30 }),
    getSyncSettings: () => ({ enabled: true, autoMode: "interval", autoIntervalMinutes: 15 }),
    getWebStatus: () => WEB,
    listS3GcLog: () => [],
    getBackupSettings: () => ({ settings: { enabled: true, intervalDays: 1, keepCount: 7, maxTotalBytes: 300 * 1024 * 1024 }, state: null }),
    getBackupUsage: () => ({ dir: "/tmp/backups", exists: true, groups: 2, files: 4, totalBytes: 10 * 1024, newestAt: "2026-12-20T00:00:00.000Z", oldestAt: "2026-12-19T00:00:00.000Z", warnings: [] }),
    portableExportStatus: () => ({ cloudActive: true, busy: false }),
    aiGetSettings: () => ({ version: 1, activeProviderId: "deepseek", providers: [{ id: "deepseek", protocol: "openai-compatible", baseUrl: "https://api.deepseek.com/v1", model: "deepseek-flash", temperature: 0.7, reasoningEffort: "high", thinking: "disabled", hasApiKey: true }] }),
    getSystemInfo: () => SYS_INFO,
    getSyncStatus: () => ({ v3Reports: [] }),
    updateGetState: () => UPDATE_STATE,
    listSyncConflicts: () => ({ items: [], unacked: 0 }),
  };
  const events: Record<string, (...args: unknown[]) => unknown> = {
    onUpdateState: () => () => undefined,
    onPortableExportProgress: () => () => undefined,
  };
  return { SYS_INFO, S3, WEB, UPDATE_STATE, defaults, events };
});

vi.mock("../../lib/native", () => {
  const native = new Proxy({ capabilities: { browserClient: false, localFileSystem: true } } as Record<string, unknown>, {
    get: (target, key) => {
      if (typeof key !== "string") return undefined;
      if (key in target) return target[key];
      if (key in api.events) return api.events[key];
      if (key in api.defaults) return () => Promise.resolve(api.defaults[key]());
      return () => Promise.resolve(undefined);
    },
  });
  return { native };
});

import { SettingsPanel } from "./SettingsPanel";
import { SETTINGS_CATALOG, isDesktopSetting, settingText, type SettingDefinition } from "../model/settingsCatalog";
import type { SettingsCategory } from "./settings/settingsPanelTypes";
import type { AppSettings } from "../../lib/settings";

const { SYS_INFO, S3, WEB, UPDATE_STATE } = api;
const desktopEntries = SETTINGS_CATALOG.filter(isDesktopSetting);
const byId = new Map(desktopEntries.map((entry) => [entry.id, entry]));
const dynamicTitles: Record<string, string> = {
  "about-app": settingText.aboutAppTitle(SYS_INFO.app.version, SYS_INFO.packaged),
  "gc-log": settingText.deleteLogTitle(0),
  "update-available": settingText.updateAvailableTitle(UPDATE_STATE.manifest.version),
};
const dynamicDescs: Record<string, string | undefined> = {
  "about-data-dir": settingText.aboutDataDirDesc(SYS_INFO.storage.root),
  "about-workspace-dir": settingText.aboutWorkspaceDirDesc(SYS_INFO.paths.workspace),
  "about-logs-dir": settingText.aboutLogsDirDesc(SYS_INFO.paths.logs),
  "about-version": settingText.aboutVersionDesc(SYS_INFO.app.description),
  "browser-open": settingText.browserOpenDesc(WEB.url),
  "s3-config": settingText.s3ConfigDesc({ configured: true, endpoint: S3.endpoint, bucket: S3.bucket }),
  "trash-auto-purge-days": settingText.trashAutoPurgeDesc({}),
  "update-check": settingText.updateCheckDesc({ version: UPDATE_STATE.currentVersion, lastCheckAtText: null }),
  "update-status": settingText.updateStatusDesc(UPDATE_STATE as never),
  "update-available": settingText.updateAvailableDesc({
    publishedText: formatDateTime(new Date(UPDATE_STATE.manifest.publishedAt)),
    sizeText: formatBytes(UPDATE_STATE.asset.size),
    ignored: false,
  }),
};
const settings = { fontSize: 15 } as unknown as AppSettings;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  window.localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function rowTexts(row: HTMLElement): { title: string | null; desc: string | null } {
  if (row.classList.contains("config-block")) {
    return {
      title: row.querySelector(":scope > .config-block__name")?.textContent ?? null,
      desc: row.querySelector(":scope > .ln-label__text")?.textContent ?? null,
    };
  }
  const main = row.querySelector(":scope > .config-item__main");
  return {
    title: main?.querySelector(":scope > .config-name")?.textContent ?? null,
    desc: main?.querySelector(":scope > .ln-label__text")?.textContent ?? null,
  };
}

async function settle(expectId?: string): Promise<void> {
  for (let i = 0; i < 80; i++) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    if (!expectId || document.querySelector(`[data-set-id="${expectId}"]`)) return;
  }
}

describe("设置页渲染文案 = settingsCatalog", () => {
  it("7 个分类全部渲染行都与目录一致，且覆盖全部桌面设置条目（含动态项）", async () => {
    const categories: SettingsCategory[] = ["general", "sync", "backup", "maintenance", "ai", "browser", "about"];
    const rendered = new Map<string, { title: string | null; desc: string | null }>();
    for (const category of categories) {
      await act(async () => {
        root.render(createElement(SettingsPanel, { open: true, settings, onClose: () => undefined, onChange: () => undefined, openCategory: category, cloudConfigured: true, cloudEnabled: true }));
      });
      const waitId = category === "about" ? "update-check" : category === "sync" ? "s3-config" : undefined;
      await settle(waitId);
      const rows = [...document.querySelectorAll<HTMLElement>(".settings-content [data-set-id]")];
      for (const row of rows) {
        rendered.set(row.dataset.setId!, rowTexts(row));
      }
      await act(async () => { root.render(createElement("div")); });
    }

    expect([...rendered.keys()].filter((id) => !byId.has(id))).toEqual([]);
    expect([...rendered.keys()].sort()).toEqual(desktopEntries.map((entry) => entry.id).sort());
    for (const [id, actual] of rendered) {
      const entry = byId.get(id) as SettingDefinition;
      const expectedTitle = dynamicTitles[id] ?? (id === "ai-api-key" ? `${entry.label} 已保存` : entry.label);
      expect(actual.title, `${id} 标题`).toBe(expectedTitle);
      const expectedDesc = id in dynamicDescs ? dynamicDescs[id] : entry.desc;
      expect(actual.desc, `${id} 说明`).toBe(expectedDesc ?? null);
    }
  });
});
