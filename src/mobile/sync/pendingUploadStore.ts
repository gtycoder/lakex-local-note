import { canTouchNetwork } from "../../core/cloudState";
import { targetKeyOf } from "../../core/firstEncounter";

type Listener = () => void;
const listeners = new Set<Listener>();
let pending = false;
let target: string | null = null;
let configurationVersion = 0;
let revision = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
let reading = false;

export function readPendingUploads(): boolean { return pending; }

function publish(next: boolean): void {
  if (next === pending) return;
  pending = next;
  for (const listener of listeners) listener();
}

/** 同一批写入只取一次状态。在途读取过时则丢弃结果，再读最新快照。 */
export function invalidatePendingUploads(): void {
  revision += 1;
  schedule();
}

function schedule(): void {
  if (!target || !listeners.size || reading || timer !== undefined) return;
  timer = setTimeout(() => {
    timer = undefined;
    const currentTarget = target;
    if (!currentTarget || !listeners.size) return;
    const currentRevision = revision;
    reading = true;
    void Promise.all([import("../bridge/context"), import("../data/pendingUploadRepository")])
      .then(async ([{ ensureDb }, { hasPendingUploads }]) => {
        const next = await hasPendingUploads(await ensureDb(), currentTarget);
        if (currentRevision === revision) publish(next);
      })
      .catch((error) => { console.warn("[sync] 无法读取待上传状态", error); })
      .finally(() => {
        reading = false;
        if (currentRevision !== revision) schedule();
      });
  }, 80);
}

/** 配置只在首次显示和同步设置变动时重新读取，普通保存不读密钥。 */
export function refreshPendingUploadConfiguration(): void {
  const version = ++configurationVersion;
  revision += 1;
  target = null;
  if (!listeners.size) return;
  void import("../bridge/sync")
    .then(({ mobileCloudContext }) => mobileCloudContext())
    .then(({ cfg, state }) => {
      if (version !== configurationVersion) return;
      target = cfg && canTouchNetwork(state) ? targetKeyOf(cfg) ?? null : null;
      if (!target) publish(false);
      invalidatePendingUploads();
    })
    .catch(() => { if (version === configurationVersion) publish(false); });
}

export function subscribePendingUploads(listener: Listener): () => void {
  listeners.add(listener);
  if (listeners.size === 1) refreshPendingUploadConfiguration();
  return () => {
    listeners.delete(listener);
    if (listeners.size) return;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    configurationVersion += 1;
    revision += 1;
    target = null;
    pending = false;
  };
}
