import { describe, expect, it } from "vitest";
import { parseReleaseNotes } from "./releaseNotes";

const FENCE = String.fromCharCode(96, 96, 96);
const RAW = [
  "# LakexLocalNote 发布说明",
  "",
  "总述一行（应被丢弃）",
  "",
  "# LakexLocalNote v1.0.5",
  "",
  "## 移动端",
  "",
  "- 支持应用内更新",
  "- 修复签名校验",
  "",
  "### 细节",
  "",
  "普通段落",
  "",
  FENCE,
  "adb install -r a.apk",
  FENCE,
  "",
  "# LakexLocalNote v1.0.4",
  "",
  "- 旧版本条目",
].join("\n");

describe("更新日志版本分组", () => {
  it("丢弃总述，按文件顺序保留每个版本的原始 Markdown", () => {
    const versions = parseReleaseNotes(RAW);
    expect(versions.map((entry) => entry.version)).toEqual(["1.0.5", "1.0.4"]);
    expect(versions[0].markdown).toContain("## 移动端\n\n- 支持应用内更新");
    expect(versions[0].markdown).not.toContain("总述");
    expect(versions[0].markdown).toContain(FENCE + "\nadb install -r a.apk\n" + FENCE);
  });

  it("代码围栏内的版本标题仍是代码", () => {
    const raw = "# LakexLocalNote v2.0.0\n" + FENCE + "\n# LakexLocalNote v1.0.0\n" + FENCE;
    expect(parseReleaseNotes(raw)).toEqual([{ version: "2.0.0", markdown: FENCE + "\n# LakexLocalNote v1.0.0\n" + FENCE }]);
  });

  it("空文档返回空数组", () => {
    expect(parseReleaseNotes("")).toEqual([]);
  });
});
