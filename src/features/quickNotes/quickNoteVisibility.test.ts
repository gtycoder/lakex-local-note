import { describe, expect, it } from "vitest";
import { matchesQuickNoteCriteria, type QuickNoteMatchCriteria } from "./quickNoteVisibility";
import type { QuickNoteListSummary } from "../../lib/types";

/** Q1/Q4b/Q6b 可见集判定：与 useQuickNoteFilters 的过滤链同口径（时间 → 标签 → 类型 → 那年今日 → 轻量∪正文）。 */
const note = (overrides: Partial<QuickNoteListSummary> = {}): QuickNoteListSummary => ({
  id: "q1",
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  previewText: "买牛奶 苹果",
  imageCount: 0,
  contentHash: "h1",
  syncState: "local",
  isConflict: false,
  tagIds: ["t1"],
  tags: ["灵感"],
  assetMimeTypes: [],
  ...overrides,
});

const criteria = (overrides: Partial<QuickNoteMatchCriteria> = {}): QuickNoteMatchCriteria => ({
  timeFilter: { kind: "any" },
  tagFilter: { kind: "all" },
  typeFilter: "all",
  onThisDay: false,
  searchQuery: "",
  bodyHitIds: null,
  ...overrides,
});

const now = new Date();
const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 10, 0, 0).toISOString();
const earlier = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 40, 10, 0, 0).toISOString();
const lastYearSameDay = new Date(now.getFullYear() - 1, now.getMonth(), now.getDate(), 9, 0, 0).toISOString();

describe("matchesQuickNoteCriteria（Q1/Q4b/Q6b 可见集判定）", () => {
  it("无条件：全部匹配；无搜索时正文命中集合为空也不影响", () => {
    expect(matchesQuickNoteCriteria(note(), criteria())).toBe(true);
    expect(matchesQuickNoteCriteria(note(), criteria({ bodyHitIds: new Set() }))).toBe(true);
  });

  it("时间筛选按创建时间：今天命中、40 天前被 today/last7/last30 排除", () => {
    expect(matchesQuickNoteCriteria(note({ createdAt: today }), criteria({ timeFilter: { kind: "today" } }))).toBe(true);
    expect(matchesQuickNoteCriteria(note({ createdAt: earlier }), criteria({ timeFilter: { kind: "today" } }))).toBe(false);
    expect(matchesQuickNoteCriteria(note({ createdAt: earlier }), criteria({ timeFilter: { kind: "last7" } }))).toBe(false);
    expect(matchesQuickNoteCriteria(note({ createdAt: earlier }), criteria({ timeFilter: { kind: "last30" } }))).toBe(false);
    // 无条件时旧小记仍匹配（时间筛选是唯一排除来源）
    expect(matchesQuickNoteCriteria(note({ createdAt: earlier }), criteria())).toBe(true);
  });

  it("标签筛选：单标签 / 无标签 / 包含排除", () => {
    expect(matchesQuickNoteCriteria(note({ tagIds: ["t1"] }), criteria({ tagFilter: { kind: "tag", id: "t1" } }))).toBe(true);
    expect(matchesQuickNoteCriteria(note({ tagIds: ["t1"] }), criteria({ tagFilter: { kind: "tag", id: "t2" } }))).toBe(false);
    expect(matchesQuickNoteCriteria(note({ tagIds: [] }), criteria({ tagFilter: { kind: "untagged" } }))).toBe(true);
    expect(matchesQuickNoteCriteria(note({ tagIds: ["t1"] }), criteria({ tagFilter: { kind: "untagged" } }))).toBe(false);
    expect(matchesQuickNoteCriteria(note({ tagIds: ["t1", "t2"] }), criteria({ tagFilter: { kind: "selection", include: ["t1"], exclude: [] } }))).toBe(true);
    expect(matchesQuickNoteCriteria(note({ tagIds: ["t1"] }), criteria({ tagFilter: { kind: "selection", include: ["t1", "t2"], exclude: [] } }))).toBe(false);
    expect(matchesQuickNoteCriteria(note({ tagIds: ["t1", "t2"] }), criteria({ tagFilter: { kind: "selection", include: ["t1"], exclude: ["t2"] } }))).toBe(false);
  });

  it("类型筛选：图片 / 附件看 assetMimeTypes；无资源两条都不命中", () => {
    const withImage = note({ assetMimeTypes: ["image/png"] });
    const withFile = note({ assetMimeTypes: ["application/pdf"] });
    expect(matchesQuickNoteCriteria(withImage, criteria({ typeFilter: "image" }))).toBe(true);
    expect(matchesQuickNoteCriteria(withImage, criteria({ typeFilter: "attachment" }))).toBe(false);
    expect(matchesQuickNoteCriteria(withFile, criteria({ typeFilter: "attachment" }))).toBe(true);
    expect(matchesQuickNoteCriteria(withFile, criteria({ typeFilter: "image" }))).toBe(false);
    expect(matchesQuickNoteCriteria(note(), criteria({ typeFilter: "image" }))).toBe(false);
  });

  it("那年今日：仅去年同月同日的历史小记；与时间筛选 AND", () => {
    expect(matchesQuickNoteCriteria(note({ createdAt: lastYearSameDay }), criteria({ onThisDay: true }))).toBe(true);
    expect(matchesQuickNoteCriteria(note({ createdAt: today }), criteria({ onThisDay: true }))).toBe(false);
    // 时间 any + 那年今日 = 命中；时间 today + 那年今日不可能同时成立
    expect(matchesQuickNoteCriteria(note({ createdAt: lastYearSameDay }), criteria({ onThisDay: true, timeFilter: { kind: "today" } }))).toBe(false);
  });

  it("搜索 = 轻量命中（标题/摘要/标签）∪ 正文命中 id；两者都未命中才排除", () => {
    const item = note({ previewText: "买牛奶 苹果", tags: ["灵感"], tagIds: ["t1"] });
    expect(matchesQuickNoteCriteria(item, criteria({ searchQuery: "牛奶" }))).toBe(true);
    expect(matchesQuickNoteCriteria(item, criteria({ searchQuery: "灵感" }))).toBe(true);
    expect(matchesQuickNoteCriteria(item, criteria({ searchQuery: "无关" }))).toBe(false);
    // 轻量未命中、正文命中 ⇒ 命中（并集）
    expect(matchesQuickNoteCriteria(item, criteria({ searchQuery: "深处", bodyHitIds: new Set(["q1"]) }))).toBe(true);
    // 正文命中 id 不是自己 ⇒ 不命中
    expect(matchesQuickNoteCriteria(item, criteria({ searchQuery: "深处", bodyHitIds: new Set(["other"]) }))).toBe(false);
    expect(matchesQuickNoteCriteria(item, criteria({ searchQuery: "深处", bodyHitIds: null }))).toBe(false);
    // 空查询忽略正文命中集合
    expect(matchesQuickNoteCriteria(item, criteria({ searchQuery: "  ", bodyHitIds: new Set() }))).toBe(true);
  });

  it("搜索与筛选仍 AND：正文命中也要过时间/标签/类型/那年今日", () => {
    const old = note({ id: "q1", createdAt: earlier, tagIds: ["t1"], assetMimeTypes: ["image/png"] });
    const body = new Set(["q1"]);
    expect(matchesQuickNoteCriteria(old, criteria({ searchQuery: "深处", bodyHitIds: body }))).toBe(true);
    expect(matchesQuickNoteCriteria(old, criteria({ searchQuery: "深处", bodyHitIds: body, timeFilter: { kind: "today" } }))).toBe(false);
    expect(matchesQuickNoteCriteria(old, criteria({ searchQuery: "深处", bodyHitIds: body, tagFilter: { kind: "tag", id: "t2" } }))).toBe(false);
    expect(matchesQuickNoteCriteria(old, criteria({ searchQuery: "深处", bodyHitIds: body, typeFilter: "attachment" }))).toBe(false);
    expect(matchesQuickNoteCriteria(old, criteria({ searchQuery: "深处", bodyHitIds: body, onThisDay: true }))).toBe(false);
  });
});
