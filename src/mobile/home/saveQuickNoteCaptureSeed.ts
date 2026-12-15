import { bridge } from "../bridge";
import { sha256Sync } from "../../core/sha256Sync.js";
import { quickNoteBodyFromTextAndImages, type StoredQuickNoteImage } from "../../core/quickNoteModel.js";
import { localAssetHttpUrl } from "../../core/assetUrl.js";
import type { QuickNoteSeed } from "../native/sharedContent";

export async function saveQuickNoteCaptureSeed(captureSeed: QuickNoteSeed): Promise<void> {
  const id = crypto.randomUUID();
  const images: StoredQuickNoteImage[] = [];
  for (const img of captureSeed.images) {
    try {
      const staged = await bridge.stageQuickNoteAsset(id, { filename: img.filename, bytes: img.bytes });
      images.push({
        id: crypto.randomUUID(),
        filename: staged.filename,
        mimeType: staged.mimeType,
        width: null,
        height: null,
        size: staged.size,
        hash: sha256Sync(img.bytes),
      });
    } catch { /* 坏图跳过，不阻断带入 */ }
  }
  const body = quickNoteBodyFromTextAndImages(
    captureSeed.text,
    images,
    (filename) => localAssetHttpUrl(id, filename, { space: "quick-notes" }),
    () => crypto.randomUUID(),
  );
  await bridge.saveQuickNoteDraft({ id, text: captureSeed.text, body, images });
}
