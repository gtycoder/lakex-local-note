// @vitest-environment jsdom
/**
 * 移动端宿主 id 兜底解析（卡内附件上传用）——判据 + 前缀漂移护栏。
 *
 * 为什么需要：移动端没有 data-note-id、内核实例也不带 noteId ⇒ 附件上传必须从标签存档拿活动文档 id。
 * 这里钉：① 单候选直接用；② 多候选按标题唯一匹配；③ 歧义/缺信息一律 undefined（绝不猜）；
 * ④ 前缀/suffix 与 src/mobile/notebook/tabSessionCleanup.ts 的单一来源一致（漂移会红）。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { MOBILE_TABS_ACTIVE_SUFFIX, MOBILE_TABS_KEY_PREFIX, mobileActiveNoteIds, resolveMobileHostNoteId } from "./mobileHostNoteId";

/** 最小 Storage 镜像（jsdom 的 localStorage 也够用，但显式构造便于控键序/坏值）。 */
function fakeStorage(entries: Record<string, string>): Pick<Storage, "length" | "key" | "getItem"> {
  const keys = Object.keys(entries);
  return {
    length: keys.length,
    key: (index: number) => keys[index] ?? null,
    getItem: (key: string) => (key in entries ? entries[key] : null),
  };
}

const key = (notebookId: string) => MOBILE_TABS_KEY_PREFIX + notebookId + MOBILE_TABS_ACTIVE_SUFFIX;

describe("mobileActiveNoteIds", () => {
  it("只收 tabs.*.active 的值；去重；坏存储不抛", () => {
    const storage = fakeStorage({
      [key("nb-1")]: "note-a",
      [key("nb-2")]: "note-b",
      [key("nb-2") + ".extra"]: "note-c",
      [MOBILE_TABS_KEY_PREFIX + "nb-1"]: "[]",
      "unrelated.key": "note-d",
    });
    expect(mobileActiveNoteIds(storage)).toEqual(["note-a", "note-b"]);

    const duplicated = fakeStorage({ [key("nb-1")]: "same", [key("nb-2")]: "same" });
    expect(mobileActiveNoteIds(duplicated)).toEqual(["same"]);

    const broken: Pick<Storage, "length" | "key" | "getItem"> = {
      length: 1,
      key: () => { throw new Error("storage disabled"); },
      getItem: () => null,
    };
    expect(mobileActiveNoteIds(broken)).toEqual([]);
  });
});

describe("resolveMobileHostNoteId", () => {
  it("单候选：直接返回（不需要标题）", async () => {
    await expect(resolveMobileHostNoteId({ ids: ["note-a"] })).resolves.toBe("note-a");
  });

  it("无候选：undefined", async () => {
    await expect(resolveMobileHostNoteId({ ids: [] })).resolves.toBeUndefined();
  });

  it("多候选：按当前标题唯一匹配", async () => {
    const titles: Record<string, string> = { "note-a": "文档甲", "note-b": "文档乙" };
    await expect(resolveMobileHostNoteId({
      ids: ["note-a", "note-b"],
      currentTitle: "文档乙",
      readTitle: async (id) => titles[id],
    })).resolves.toBe("note-b");
  });

  it("多候选：标题重名 / 缺标题 / 读失败 ⇒ undefined（绝不猜）", async () => {
    await expect(resolveMobileHostNoteId({
      ids: ["note-a", "note-b"],
      currentTitle: "同名",
      readTitle: async () => "同名",
    })).resolves.toBeUndefined();

    await expect(resolveMobileHostNoteId({ ids: ["note-a", "note-b"], readTitle: async () => "文档" })).resolves.toBeUndefined();

    await expect(resolveMobileHostNoteId({
      ids: ["note-a", "note-b"],
      currentTitle: "文档甲",
      readTitle: async (id) => { if (id === "note-a") return "文档甲"; throw new Error("read failed"); },
    })).resolves.toBe("note-a");

    await expect(resolveMobileHostNoteId({
      ids: ["note-a", "note-b"],
      currentTitle: "文档丙",
      readTitle: async (id) => (id === "note-a" ? "文档甲" : "文档乙"),
    })).resolves.toBeUndefined();
  });
});

describe("前缀与移动端单一来源一致（漂移即红）", () => {
  it("MOBILE_TABS_KEY_PREFIX / ACTIVE_SUFFIX 与 tabSessionCleanup.ts 同值", () => {
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../mobile/notebook/tabSessionCleanup.ts");
    const source = readFileSync(file, "utf8");
    expect(source).toContain(`export const MOBILE_TABS_KEY_PREFIX = "${MOBILE_TABS_KEY_PREFIX}";`);
    expect(source).toContain(`.active`);
    expect(source).toContain("export function notebookTabsActiveStorageKey");
    expect(MOBILE_TABS_ACTIVE_SUFFIX).toBe(".active");
  });
});
