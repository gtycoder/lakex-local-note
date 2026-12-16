import { useSyncExternalStore } from "react";
import { ArrowDown, ArrowUp, Cloud, CloudDownload, CloudUpload } from "lucide-react";
import { describeSyncProgress, readSyncProgress, subscribeSyncProgress } from "./syncProgressStore";
import { readPendingUploads, subscribePendingUploads } from "./pendingUploadStore";
import { readPendingDownloads, subscribePendingDownloads } from "./pendingDownloadStore";

export function MobileCloudSyncButton({ onClick }: { onClick: () => void }) {
  const pendingUpload = useSyncExternalStore(subscribePendingUploads, readPendingUploads, readPendingUploads);
  const pendingDownload = useSyncExternalStore(subscribePendingDownloads, readPendingDownloads, readPendingDownloads);
  const progress = useSyncExternalStore(subscribeSyncProgress, readSyncProgress, readSyncProgress);
  const upload = pendingUpload && !progress;
  const download = pendingDownload && !progress;
  const label = progress ? "同步中：" + describeSyncProgress(progress)
    : upload && download ? "有待上传和待下载的变更，立即同步"
    : upload ? "有待上传的变更，立即同步"
    : download ? "有待下载的变更，立即同步"
    : "立即同步";
  return (
    <button type="button" className={"toolbar__button" + (upload ? " mb-cloud-sync--pending" : "") + (download ? " mb-cloud-sync--download" : "")}
      onClick={onClick} title={label} aria-label={label}>
      {upload && download ? (
        <span className="mb-cloud-sync-directions" aria-hidden="true">
          <Cloud className="mb-cloud-sync-outline" />
          <ArrowUp className="mb-cloud-sync-up" />
          <ArrowDown className="mb-cloud-sync-down" />
        </span>
      ) : download ? <CloudDownload aria-hidden="true" /> : <CloudUpload aria-hidden="true" />}
    </button>
  );
}
