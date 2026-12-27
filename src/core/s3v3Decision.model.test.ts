/**
 * 三方合并判定的确定性模型/性质测试（不引随机库；失败带 seed + 输入）。
 *
 * 为什么单测之外还要这层：s3v3Decision / positionMerge 是两端共用的**纯决策单一来源**，
 * 任何一个优先级写反（恢复标记、删除压编辑、缺席/新增、位置/锁独立合并）都会变成跨端丢数据。
 * 这里用自写 seeded PRNG（mulberry32）固定种子生成大量输入，对「协议写死的判定顺序」逐条对照，
 * 而不是只覆盖手写例子。每个 it 的种子固定 → 失败可直接重放；错误消息带 seed 与完整输入。
 */
import { describe, expect, it } from "vitest";
import { decideItem, type ItemAction, type ItemDecisionInput } from "./s3v3Decision.js";
import {
  lockStateOf,
  mergeNoteLock,
  mergeNotePosition,
  positionOf,
  samePosition,
  type NoteLockState,
  type NotePosition,
} from "./s3v3/plan/positionMerge.js";

/** mulberry32：与 inkDoc.fuzz.test 同款，确定性、无依赖。 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(rng: () => number, values: readonly T[]): T => values[Math.floor(rng() * values.length) % values.length]!;
const chance = (rng: () => number, p: number): boolean => rng() < p;

function check(condition: unknown, seed: number, index: number, label: string, input: unknown, extra?: unknown): asserts condition {
  if (condition) return;
  throw new Error(
    "[s3v3 model] " + label + " failed seed=" + seed + " index=" + index
    + "\nreplay: mulberry32(" + seed + ") iteration " + index
    + "\ninput=" + JSON.stringify(input)
    + (extra === undefined ? "" : "\nextra=" + JSON.stringify(extra)),
  );
}

/** 协议 §9.1 的独立转写（不用实现做 oracle）：restore → purge → 缺席/新增 → contentHash。 */
function oracleDecide(i: ItemDecisionInput): ItemAction {
  if (i.restorePending && i.localPresent) return "restore-upload";
  if (i.localPurgeIntent && !i.localPresent && i.remotePresent) return "local-purge-wins";
  if (!i.basePresent) {
    if (i.localPresent && !i.remotePresent) return "upload";
    if (!i.localPresent && i.remotePresent) return "download";
    if (i.localPresent && i.remotePresent) return i.localHash === i.remoteHash ? "none" : "remote-wins-keep-history";
    return "none";
  }
  if (i.localPresent && !i.remotePresent) return "remote-purged-move-to-trash";
  if (!i.localPresent && i.remotePresent) return "download";
  if (!i.localPresent && !i.remotePresent) return "none";
  const localChanged = i.localHash !== i.baseHash;
  const remoteChanged = i.remoteHash !== i.baseHash;
  if (!localChanged && !remoteChanged) return "none";
  if (localChanged && !remoteChanged) return "upload";
  if (!localChanged && remoteChanged) return "download";
  return "remote-wins-keep-history";
}

describe("decideItem 的判定顺序（性质测试）", () => {
  it("随机 3000 组输入与协议顺序一致，且不修改输入", () => {
    const seed = 0x5eed0001;
    const rng = mulberry32(seed);
    const hashes = ["a", "b", "c"] as const;
    for (let index = 0; index < 3000; index += 1) {
      const basePresent = chance(rng, 0.65);
      const localPresent = chance(rng, 0.65);
      const remotePresent = chance(rng, 0.65);
      const input: ItemDecisionInput = {
        basePresent,
        baseHash: basePresent ? pick(rng, hashes) : null,
        localPresent,
        localHash: localPresent ? pick(rng, hashes) : null,
        remotePresent,
        remoteHash: remotePresent ? pick(rng, hashes) : null,
        restorePending: chance(rng, 0.2),
        localPurgeIntent: chance(rng, 0.2),
      };
      const before = JSON.stringify(input);
      const actual = decideItem(input);
      const expected = oracleDecide(input);
      check(actual === expected, seed, index, "decideItem", input, { actual, expected });
      check(JSON.stringify(input) === before, seed, index, "decideItem 不得修改输入", input, actual);
    }
  });

  it("关键不变量：恢复优先、删除压编辑、缺席/新增语义", () => {
    const seed = 0x5eed0002;
    const rng = mulberry32(seed);
    for (let index = 0; index < 1000; index += 1) {
      const input: ItemDecisionInput = {
        basePresent: chance(rng, 0.6),
        baseHash: null,
        localPresent: chance(rng, 0.6),
        localHash: null,
        remotePresent: chance(rng, 0.6),
        remoteHash: null,
        restorePending: chance(rng, 0.3),
        localPurgeIntent: chance(rng, 0.3),
      };
      input.baseHash = input.basePresent ? pick(rng, ["h1", "h2"] as const) : null;
      input.localHash = input.localPresent ? pick(rng, ["h1", "h2"] as const) : null;
      input.remoteHash = input.remotePresent ? pick(rng, ["h1", "h2"] as const) : null;
      const action = decideItem(input);
      // 恢复是唯一显式例外：只要本地有内容就上传。
      if (input.restorePending && input.localPresent) {
        check(action === "restore-upload", seed, index, "恢复标记优先", input, action);
      }
      // 删除压编辑：本地无内容 + 持久删除意图 + 远端仍有条目 ⇒ local-purge-wins。
      if (!(input.restorePending && input.localPresent) && input.localPurgeIntent && !input.localPresent && input.remotePresent) {
        check(action === "local-purge-wins", seed, index, "删除压编辑", input, action);
      }
      // 无基线的新增：只有一侧有内容 ⇒ 该侧胜出（upload/download），不会互相覆盖。
      if (!input.basePresent && !input.localPurgeIntent && !(input.restorePending && input.localPresent)) {
        if (input.localPresent && !input.remotePresent) check(action === "upload", seed, index, "无基线仅本地 → upload", input, action);
        if (!input.localPresent && input.remotePresent) check(action === "download", seed, index, "无基线仅远端 → download", input, action);
        if (input.localPresent && input.remotePresent && input.localHash === input.remoteHash) {
          check(action === "none", seed, index, "无基线同内容 → none", input, action);
        }
      }
      // 有基线、本地缺席且无删除意图 ⇒ 按云端恢复（不冒充删除传播）。
      if (input.basePresent && !input.localPresent && input.remotePresent && !input.localPurgeIntent) {
        check(action === "download", seed, index, "本地缺席无删除意图 → download", input, action);
      }
    }
  });
});

const POSITION_VALUES: readonly NotePosition[] = [
  { parentId: null, trashedAt: null, deletedFromParentId: null },
  { parentId: "nb1", trashedAt: null, deletedFromParentId: null },
  { parentId: "nb2", trashedAt: null, deletedFromParentId: null },
  { parentId: null, trashedAt: "T1", deletedFromParentId: "nb1" },
  { parentId: null, trashedAt: "T2", deletedFromParentId: "nb2" },
];
const TIMES = ["2026-01-01T00:00:00.000Z", "2026-01-02T00:00:00.000Z", "2026-01-03T00:00:00.000Z"] as const;

describe("mergeNotePosition 的独立三方合并（性质测试）", () => {
  it("随机 1000 组：winner / position / changed 标志与契约一致", () => {
    const seed = 0x5eed0003;
    const rng = mulberry32(seed);
    for (let index = 0; index < 1000; index += 1) {
      const base = pick(rng, POSITION_VALUES);
      const local = pick(rng, POSITION_VALUES);
      const remote = pick(rng, POSITION_VALUES);
      const input = {
        base, local, remote,
        localUpdatedAt: pick(rng, TIMES),
        remoteUpdatedAt: pick(rng, TIMES),
      };
      const result = mergeNotePosition(input);
      const again = mergeNotePosition(input);
      check(JSON.stringify(result) === JSON.stringify(again), seed, index, "位置合并确定性", input, result);
      const localChanged = !samePosition(local, base);
      const remoteChanged = !samePosition(remote, base);
      let winner: "local" | "remote" | "same";
      if (!localChanged && !remoteChanged) winner = "same";
      else if (localChanged && !remoteChanged) winner = "local";
      else if (!localChanged && remoteChanged) winner = "remote";
      else winner = input.localUpdatedAt >= input.remoteUpdatedAt ? "local" : "remote";
      const expectedPosition = winner === "remote" ? remote : winner === "local" ? local : local;
      check(result.winner === winner, seed, index, "位置 winner", input, result);
      check(result.localChanged === localChanged && result.remoteChanged === remoteChanged, seed, index, "位置 changed 标志", input, result);
      check(samePosition(result.position!, expectedPosition), seed, index, "位置 position", input, result);
    }
  });

  it("任一边缺席（无 base / 新增 / 删除）⇒ 不判位置（same，flags=false，position=local）", () => {
    const seed = 0x5eed0004;
    const rng = mulberry32(seed);
    for (let index = 0; index < 300; index += 1) {
      const side = Math.floor(rng() * 3);
      const base = side === 0 ? null : pick(rng, POSITION_VALUES);
      const local = side === 1 ? null : pick(rng, POSITION_VALUES);
      const remote = side === 2 ? null : pick(rng, POSITION_VALUES);
      const input = { base, local, remote, localUpdatedAt: pick(rng, TIMES), remoteUpdatedAt: pick(rng, TIMES) };
      const result = mergeNotePosition(input);
      check(result.winner === "same", seed, index, "缺席不判位置", input, result);
      check(result.localChanged === false && result.remoteChanged === false, seed, index, "缺席 flags", input, result);
      check(JSON.stringify(result.position) === JSON.stringify(local), seed, index, "缺席 position=local", input, result);
    }
  });

  it("trashed 投影：parentId 恒 null，原父兜底到 deletedFromParentId（回收站容器不外泄）", () => {
    expect(positionOf({ parentId: "notebook-trash", trashedAt: "T1" })).toEqual({ parentId: null, trashedAt: "T1", deletedFromParentId: null });
    expect(positionOf({ parentId: "nb1", trashedAt: "T1" })).toEqual({ parentId: null, trashedAt: "T1", deletedFromParentId: "nb1" });
    expect(positionOf({ parentId: "nb1", trashedAt: "T1", deletedFromParentId: "nb0" })).toEqual({ parentId: null, trashedAt: "T1", deletedFromParentId: "nb0" });
    expect(positionOf({ parentId: "nb1", trashedAt: null })).toEqual({ parentId: "nb1", trashedAt: null, deletedFromParentId: null });
    // 桌面本地 trashed 行（parent=notebook-trash）与移动端（parent=原父）投影后是同一位置。
    const desktop = positionOf({ parentId: "notebook-trash", trashedAt: "T1", deletedFromParentId: "nb1" })!;
    const mobile = positionOf({ parentId: "nb1", trashedAt: "T1", deletedFromParentId: "nb1" })!;
    expect(samePosition(desktop, mobile)).toBe(true);
  });
});

const LOCK_VALUES: readonly (NoteLockState | null)[] = [
  null,
  { locked: false, lockedAt: null },
  { locked: true, lockedAt: "2026-01-01T00:00:00.000Z" },
  { locked: true, lockedAt: "2026-01-02T00:00:00.000Z" },
  { locked: false, lockedAt: "2026-01-02T00:00:00.000Z" },
  { locked: false, lockedAt: "2026-01-03T00:00:00.000Z" },
];

describe("mergeNoteLock 的独立三方合并（性质测试）", () => {
  const sameLock = (a: NoteLockState, b: NoteLockState): boolean => a.locked === b.locked && (a.lockedAt ?? "") === (b.lockedAt ?? "");
  const lww = (local: NoteLockState, remote: NoteLockState): "local" | "remote" | "same" => {
    const la = local.lockedAt ?? "";
    const ra = remote.lockedAt ?? "";
    if (la > ra) return "local";
    if (ra > la) return "remote";
    if (local.locked !== remote.locked) return local.locked ? "local" : "remote";
    return "same";
  };

  it("随机 1000 组：本地单改/远端单改/双改 LWW/加锁优先 tie-break", () => {
    const seed = 0x5eed0005;
    const rng = mulberry32(seed);
    for (let index = 0; index < 1000; index += 1) {
      const base = pick(rng, LOCK_VALUES);
      const local = pick(rng, LOCK_VALUES);
      const remote = pick(rng, LOCK_VALUES);
      const input = { base, local, remote };
      const result = mergeNoteLock(input);
      const again = mergeNoteLock(input);
      check(JSON.stringify(result) === JSON.stringify(again), seed, index, "锁合并确定性", input, result);
      if (!local || !remote) {
        const state = local ?? remote;
        check(result.winner === "same", seed, index, "锁缺席 same", input, result);
        check(JSON.stringify(result.state) === JSON.stringify(state), seed, index, "锁缺席 state", input, result);
        continue;
      }
      let winner: "local" | "remote" | "same";
      if (!base) winner = lww(local, remote);
      else {
        const localChanged = !sameLock(local, base);
        const remoteChanged = !sameLock(remote, base);
        if (!localChanged && !remoteChanged) winner = "same";
        else if (localChanged && !remoteChanged) winner = "local";
        else if (!localChanged && remoteChanged) winner = "remote";
        else winner = lww(local, remote);
      }
      const expectedState = winner === "remote" ? remote : local;
      check(result.winner === winner, seed, index, "锁 winner", input, result);
      check(JSON.stringify(result.state) === JSON.stringify(expectedState), seed, index, "锁 state", input, result);
    }
  });

  it("无时间戳的解锁也能传播；两边同时加/解锁且时间戳相同 ⇒ 加锁优先（两端同选）", () => {
    const base = { locked: true, lockedAt: "2026-01-01T00:00:00.000Z" };
    // 本地缺时间戳的解锁：仍因「本地相对基线变了」而赢。
    expect(mergeNoteLock({ base, local: { locked: false, lockedAt: null }, remote: base })).toEqual({
      winner: "local", state: { locked: false, lockedAt: null },
    });
    expect(mergeNoteLock({ base, local: base, remote: { locked: false, lockedAt: null } })).toEqual({
      winner: "remote", state: { locked: false, lockedAt: null },
    });
    // 双改且 lockedAt 相同：加锁优先，两种朝向都选 locked=true。
    const unlocked = { locked: false, lockedAt: "2026-01-02T00:00:00.000Z" };
    const locked = { locked: true, lockedAt: "2026-01-02T00:00:00.000Z" };
    expect(mergeNoteLock({ base, local: locked, remote: unlocked }).state).toEqual(locked);
    expect(mergeNoteLock({ base, local: unlocked, remote: locked }).state).toEqual(locked);
    // 无基线 ⇒ lockedAt LWW；均空时加锁优先。
    expect(mergeNoteLock({ base: null, local: locked, remote: unlocked })).toEqual({ winner: "local", state: locked });
    expect(mergeNoteLock({ base: null, local: { locked: false, lockedAt: null }, remote: { locked: true, lockedAt: null } })).toEqual({
      winner: "remote", state: { locked: true, lockedAt: null },
    });
  });

  it("lockStateOf 把缺字段归一成未锁、无版本", () => {
    expect(lockStateOf(null)).toBeNull();
    expect(lockStateOf({})).toEqual({ locked: false, lockedAt: null });
    expect(lockStateOf({ isLocked: true })).toEqual({ locked: true, lockedAt: null });
  });
});
