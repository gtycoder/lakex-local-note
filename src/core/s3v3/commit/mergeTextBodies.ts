import { escapeLakeHtml } from "../../lakeDocForm.js";
import { normalizeQuickNoteContent, serializeQuickNoteContent, validateQuickNoteContent } from "../../quickNoteModel.js";
import { sha256Hex } from "../../syncUtils.js";
import type { PlanWorld } from "../plan/plan.js";
import type { Space, SyncPlan } from "../plan/types.js";
import { lakeBodyKey, quickNoteBodyKey } from "../protocol/index.js";
import type { RoundPorts } from "./runSyncRound.js";

const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();
const paragraph = /<p(?: data-lake-id="([\w-]+)" id="\1" class="ne-p")?>(?:<span data-lake-id="([\w-]+)" id="\2">([^<>]*)<\/span>|<br\s*\/?>|([^<>]*))<\/p>/g;

function paragraphs(html: string) {
  const blocks = [...html.matchAll(paragraph)];
  if (!blocks.length || blocks.map((match) => match[0]).join("") !== html) return null;
  const ids = blocks.flatMap((match) => [match[1], match[2]].filter(Boolean));
  if (new Set(ids).size !== ids.length) return null;
  return blocks.map(([body, id, , span, plain]) => ({ body, id, text: span ?? plain ?? "" }));
}

function mergeParagraphs<T extends NonNullable<ReturnType<typeof paragraphs>>[number]>(
  base: T[],
  local: T[],
  remote: T[],
  equal: (a: T, b: T) => boolean,
) {
  if (base.length !== local.length || base.length !== remote.length) return null;
  const merged = [];
  for (const [i, before] of base.entries()) {
    const l = local[i];
    const r = remote[i];
    if (equal(l, r) || equal(before, l)) merged.push(r);
    else if (equal(before, r)) merged.push(l);
    else return null;
  }
  return paragraphs(merged.map((p) => p.body).join("")) ? merged : null;
}

/** Only merge verified, unformatted paragraphs with unambiguous positions. */
export function mergeTextBodies(space: Space, baseBytes: Uint8Array, localBytes: Uint8Array, remoteBytes: Uint8Array): Uint8Array | null {
  if (Math.max(baseBytes.length, localBytes.length, remoteBytes.length) > 256 * 1024) return null;
  try {
    const texts = [baseBytes, localBytes, remoteBytes].map((bytes) => decoder.decode(bytes));
    if (space === "lake") {
      const [base, local, remote] = texts.map(paragraphs);
      if (!base || !local || !remote || base.some((p, i) => !p.id || p.id !== local[i]?.id || p.id !== remote[i]?.id)) return null;
      const merged = mergeParagraphs(base, local, remote, (a, b) => a.body === b.body);
      return merged ? encoder.encode(merged.map((p) => p.body).join("")) : null;
    }
    const parsed = texts.map((value) => validateQuickNoteContent(JSON.parse(value)));
    const [base, local, remote] = parsed.map((item) => {
      if (item.images.length > 0) return null;
      const blocks = paragraphs(item.body);
      const lines = item.text.split(/\r?\n/);
      return blocks?.length === lines.length && blocks.every((p, i) => p.text === escapeLakeHtml(lines[i]))
        ? blocks.map((p, i) => ({ ...p, line: lines[i] }))
        : null;
    });
    if (!base || !local || !remote) return null;
    const merged = mergeParagraphs(base, local, remote, (a, b) => a.text === b.text);
    if (!merged) return null;
    const body = merged.map((p) => p.body).join("");
    const text = merged.map((p) => p.line).join("\n");
    return encoder.encode(serializeQuickNoteContent(normalizeQuickNoteContent(text, body, [])));
  } catch {
    return null;
  }
}

interface MergedBody {
  space: Space;
  id: string;
  bytes: Uint8Array;
  expectedLocalHash: string;
  hash: string;
}

export function syncEntryKey(space: Space, id: string): string {
  return space + ":" + id;
}

function bodyKey(space: Space, id: string, hash: string): string {
  return space === "lake" ? lakeBodyKey(id, hash) : quickNoteBodyKey(hash);
}

export async function prepareTextBodyMerges(
  plan: SyncPlan, base: PlanWorld | null, local: PlanWorld, remote: PlanWorld, ports: RoundPorts,
): Promise<Map<string, MergedBody>> {
  const merged = new Map<string, MergedBody>();
  const conflicts = plan.warnings.filter((warning) => warning.code === "conflict_kept_history" && warning.id);
  if (!base || !conflicts.length) return merged;
  const indexes = [base, local, remote].map((world) => ({
    lake: new Map(world.lake.notes.map((note) => [note.id, note])),
    quickNotes: new Map(world.quickNotes.items.map((note) => [note.id, note])),
  }));
  for (const conflict of conflicts) {
    const { space } = conflict;
    const id = conflict.id!;
    const [b, l, r] = indexes.map((index) => index[space].get(id));
    if (!b || !l || !r || new Set([b.contentHash, l.contentHash, r.contentHash]).size !== 3) continue;
    if ([b, l, r].some((item) => item.trashedAt || item.assetsHash || ("kind" in item && item.kind && item.kind !== "doc"))) continue;
    try {
      const [before, here, cloud] = await Promise.all([
        ports.getRemote(bodyKey(space, id, b.contentHash)),
        ports.readLocalBody(space, id),
        ports.getRemote(bodyKey(space, id, r.contentHash)),
      ]);
      if (!before || !here || !cloud) continue;
      if (sha256Hex(before) !== b.contentHash || sha256Hex(here) !== l.contentHash || sha256Hex(cloud) !== r.contentHash) continue;
      const bytes = mergeTextBodies(space, before, here, cloud);
      if (!bytes) continue;
      merged.set(syncEntryKey(space, id), { space, id, bytes, hash: sha256Hex(bytes), expectedLocalHash: l.contentHash });
    } catch {
      // Missing common history and unreadable content use the existing conflict path.
    }
  }
  return merged;
}

export function useMergedTextBodies(plan: SyncPlan, merged: ReadonlyMap<string, MergedBody>) {
  if (!plan.publish) throw new Error("缺少合并后的索引发布计划");
  const matches = (entry: { space: Space; id?: string }) => !!entry.id && merged.has(syncEntryKey(entry.space, entry.id));
  plan.writes = plan.writes.filter((entry) => entry.kind === "remove-folder" || !matches(entry));
  plan.reads = plan.reads.filter((entry) => entry.kind !== "body" || !matches(entry));
  plan.transfers = plan.transfers.filter((entry) => entry.kind !== "body" || !matches(entry));
  plan.warnings = plan.warnings.filter((entry) => entry.code !== "conflict_kept_history" || !matches(entry));
  for (const entry of merged.values()) {
    const { space, id, hash } = entry;
    plan.transfers.push({ op: "put", space, id, hash, key: bodyKey(space, id, hash), size: entry.bytes.length, kind: "body" });
    const target = space === "lake" ? plan.publish.lake.notes : plan.publish.quickNotes.items;
    const item = target.find((candidate) => candidate.id === id);
    if (!item) throw new Error("合并条目未进入发布计划");
    item.contentHash = hash;
    if (!plan.publishes[space].includes(id)) plan.publishes[space].push(id);
  }
}
