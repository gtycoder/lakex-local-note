import { TRASH_AUTO_PURGE_DAYS } from "../../core/settingsDefaults.js";
import {
  localTrashRetention, observeTrashRetention, parseTrashRetentionDays, proposeTrashRetention, readSharedTrashRetention,
  trashRetentionKey, trashRetentionView,
  type LocalTrashRetention, type SharedTrashRetention, type TrashRetentionPolicy, type TrashRetentionProposal, type TrashRetentionView,
} from "../../core/trashPolicy.js";
import type { MobileDb } from "./dbPortTypes.js";

const localKey = "trash_retention_local";

async function read(db: MobileDb, key: string): Promise<string | undefined> {
  const row = await db.prepare("SELECT value FROM device_state WHERE key=?").get(key) as { value: string } | undefined;
  return row?.value;
}

async function write(db: MobileDb, key: string, value: string): Promise<void> {
  await db.prepare("INSERT INTO device_state(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, value);
}

async function localDays(db: MobileDb): Promise<number> {
  const raw = await read(db, localKey);
  return parseTrashRetentionDays(raw === undefined ? undefined : Number(raw)) ?? TRASH_AUTO_PURGE_DAYS;
}

async function shared(db: MobileDb, target: string): Promise<SharedTrashRetention> {
  return readSharedTrashRetention(await read(db, trashRetentionKey(target)));
}

export async function getTrashRetention(db: MobileDb, target?: string): Promise<TrashRetentionView> {
  return trashRetentionView(await localDays(db), target ? await shared(db, target) : undefined);
}

export async function getLocalTrashRetention(db: MobileDb, target?: string): Promise<LocalTrashRetention> {
  const mirrored = target || await db.prepare("SELECT 1 FROM sync_v3_state WHERE id='state'").get();
  return localTrashRetention(await localDays(db), !!mirrored, target ? await shared(db, target) : undefined);
}

export async function setTrashRetention(db: MobileDb, days: number, target?: string): Promise<void> {
  if (parseTrashRetentionDays(days) === undefined) throw new Error("回收站保留天数必须是 0 到 3650 的整数");
  await db.transaction(async () => {
    if (target) {
      const state = proposeTrashRetention(await shared(db, target), days);
      await write(db, trashRetentionKey(target), JSON.stringify(state));
    } else await write(db, localKey, String(days));
  });
}

export async function loadTrashRetentionProposal(db: MobileDb, target: string): Promise<TrashRetentionProposal | undefined> {
  return (await shared(db, target)).pending;
}

export async function settleTrashRetention(
  db: MobileDb, target: string, policy: TrashRetentionPolicy | undefined, attempted?: TrashRetentionProposal,
): Promise<void> {
  await db.transaction(async () => {
    const current = await shared(db, target);
    const settled = observeTrashRetention(current, policy, attempted);
    if (JSON.stringify(current) !== JSON.stringify(settled)) await write(db, trashRetentionKey(target), JSON.stringify(settled));
  });
}
