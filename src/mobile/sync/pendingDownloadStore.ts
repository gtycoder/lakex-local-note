import { Capacitor } from "@capacitor/core";
import { canTouchNetwork } from "../../core/cloudState";
import { sameSyncTargetKey, targetKeyOf } from "../../core/firstEncounter";
import type { S3v3Settings } from "../../core/s3v3Ports";
import type { S3v3Baseline, S3v3Pointer } from "../../core/s3v3/protocol/s3v3Types";
import { readSyncProgress } from "./syncProgressStore";

export const DOWNLOAD_CHECK_INTERVAL_MS = 60 * 60_000;
const listeners = new Set<() => void>();
let pending = false;
let config: S3v3Settings | null = null;
let revision = 0;
let configurationVersion = 0;
let inFlight = false;
let foreground = true;
let startupChecked = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let nextCheckAt: number | undefined;
let detach: (() => void) | undefined;

export function isDownloadPending(pointer: S3v3Pointer, baseline: S3v3Baseline | null): boolean {
  if (!baseline) return true;
  return pointer.epoch === baseline.epoch && pointer.generation > baseline.generation
    && (pointer.lake.commit !== baseline.lakeCommit || pointer.quickNotes.commit !== baseline.quickNotesCommit);
}

export function readPendingDownloads(): boolean { return pending; }

function publish(next: boolean): void {
  if (next === pending) return;
  pending = next;
  for (const listener of listeners) listener();
}

function scheduleNext(reset = false): void {
  clearTimeout(timer);
  timer = undefined;
  if (reset || nextCheckAt === undefined) nextCheckAt = Date.now() + DOWNLOAD_CHECK_INTERVAL_MS;
  if (!config || !foreground || !listeners.size) return;
  timer = setTimeout(() => {
    timer = undefined;
    void probe();
  }, Math.max(0, nextCheckAt - Date.now()));
}

/** 本轮同步已经核对云端版本，作废此前尚未返回的指针探测。 */
export function settlePendingDownloads(): void {
  revision += 1;
  publish(false);
  scheduleNext(true);
}

async function probe(): Promise<void> {
  const settings = config;
  if (!settings || !listeners.size || !foreground) return;
  scheduleNext(true);
  if (inFlight || readSyncProgress()) return;
  const current = revision;
  inFlight = true;
  try {
    const [{ ensureDb }, { readBaselineForPendingUploads }, { getMobileS3v3RemoteCached }, protocol] = await Promise.all([
      import("../bridge/context"), import("../data/v3BaselineFile"), import("../v3/s3v3Remote"), import("../../core/s3v3/protocol/index"),
    ]);
    if (current !== revision) return;
    const bytes = await getMobileS3v3RemoteCached(settings).get(protocol.S3V3_POINTER_KEY);
    if (current !== revision) return;
    if (!bytes) { publish(false); return; }
    const parsed = protocol.validatePointer(JSON.parse(new TextDecoder().decode(bytes)));
    if (!parsed.ok) return;
    const saved = await readBaselineForPendingUploads(await ensureDb());
    const baseline = saved && !saved.bootstrap && (!saved.targetKey || sameSyncTargetKey(saved.targetKey, targetKeyOf(settings))) ? saved : null;
    if (current === revision) publish(isDownloadPending(parsed.pointer, baseline));
  } catch {
    // 网络或指针暂不可读时保留已确认状态。
  } finally {
    inFlight = false;
  }
}

export function refreshPendingDownloadConfiguration(checkOnStartup = false): void {
  const previous = config;
  config = null;
  revision += 1;
  const current = ++configurationVersion;
  scheduleNext();
  if (!listeners.size) { publish(false); return; }
  void import("../bridge/sync")
    .then(({ mobileCloudContext }) => mobileCloudContext())
    .then(({ cfg, state }) => {
      if (current !== configurationVersion) return;
      config = cfg && canTouchNetwork(state) ? cfg : null;
      if (!config || !previous || !sameSyncTargetKey(targetKeyOf(previous), targetKeyOf(config))) {
        publish(false);
        nextCheckAt = undefined;
      }
      if (checkOnStartup && !startupChecked) {
        startupChecked = true;
        void probe();
      } else scheduleNext();
    })
    .catch(() => { if (current === configurationVersion) publish(false); });
}

export function subscribePendingDownloads(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1) {
    foreground = document.visibilityState !== "hidden";
    refreshPendingDownloadConfiguration(true);
    const setForeground = (active: boolean) => {
      if (active === foreground) return;
      foreground = active;
      if (active) void probe();
      else scheduleNext();
    };
    if (Capacitor.isNativePlatform()) {
      let listening = true;
      const appState = import("@capacitor/app").then(({ App }) =>
        App.addListener("appStateChange", ({ isActive }) => {
          if (listening) setForeground(isActive);
        })).catch(() => undefined);
      detach = () => {
        listening = false;
        void appState.then((handle) => handle?.remove()).catch(() => undefined);
      };
    } else {
      const visibilityChanged = () => setForeground(document.visibilityState !== "hidden");
      document.addEventListener("visibilitychange", visibilityChanged);
      detach = () => document.removeEventListener("visibilitychange", visibilityChanged);
    }
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    detach?.();
    detach = undefined;
    configurationVersion += 1;
    revision += 1;
    scheduleNext();
  };
}
