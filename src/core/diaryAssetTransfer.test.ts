import { describe, expect, it } from "vitest";
import { planDiaryAssetTransfer } from "./diaryAssetTransfer";

describe("日记转小记资产计划", () => {
  it("正文只复制本日记真正引用的文件，保留普通文字、外链、其它文档引用及查询参数", () => {
    const source = [
      '<p>普通文字 unreferenced.pdf，外链不能变成本地附件</p>',
      '<a href="https://example.test/journal/unused.pdf">外链</a>',
      '<a href="https://example.test/?redirect=/journal/unused.pdf">外链查询</a>',
      '<img src="http://127.0.0.1:19876/journal/cover.png?w=256&t=session">',
      '<img src="http://127.0.0.1:19876/elsewhere/cover.png">',
      '<img src="/journal/raw 名.pdf">',
      '<img src="/JOURNAL/unused.pdf">',
    ].join("");
    const result = planDiaryAssetTransfer(source, "journal", "quick", new Set(["unreferenced.pdf", "unused.pdf", "raw 名.pdf", "cover.png"]));
    expect(result.filenames).toEqual(["raw 名.pdf", "cover.png"]);
    expect(result.missing).toEqual([]);
    expect(result.body).toBe(source
      .replace("/journal/cover.png?w=256", "/quick-notes/quick/cover.png?w=256")
      .replace('"/journal/raw 名.pdf"', '"/quick-notes/quick/raw 名.pdf"'));
  });

  it("单编码和双编码的附件含空格、中文、百分号都能原样复制，缺失项按文件名报告", () => {
    const filename = "夹具 100%.pdf";
    const raw = JSON.stringify({ src: "lake-asset://journal/" + encodeURIComponent(filename) });
    const encoded = encodeURIComponent(raw);
    const twice = encodeURIComponent(encoded);
    const missing = encodeURIComponent(JSON.stringify({ src: "/journal/" + encodeURIComponent("缺少.png") }));
    const result = planDiaryAssetTransfer(encoded + ";" + twice + ";" + missing, "journal", "quick", new Set([filename]));
    const target = raw.replace("lake-asset://journal/", "lake-asset://quick-notes/quick/");
    expect(result.body).toBe(encodeURIComponent(target) + ";" + encodeURIComponent(encodeURIComponent(target)) + ";" + missing);
    expect(result.filenames).toEqual([filename]);
    expect(result.missing).toEqual(["缺少.png"]);
  });
});
