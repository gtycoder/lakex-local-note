import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { decodeImportText, describeImportFile, importKindOf } from "./documentImportScan.js";

const roots: string[] = [];
function tempRoot(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lake-import-scan-"));
  roots.push(dir);
  return dir;
}
afterEach(() => { for (const dir of roots.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });

/** 最小 OOXML 夹具（[Content_Types] + rels + 单文档/单表），避免把二进制样例进仓库。 */
function writeZip(file: string, entries: Record<string, string>): void {
  const data = Object.fromEntries(Object.entries(entries).map(([name, content]) => [name, strToU8(content)]));
  fs.writeFileSync(file, Buffer.from(zipSync(data)));
}

const DOCX_FIXTURE: Record<string, string> = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  "word/document.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Hello docx import</w:t></w:r></w:p></w:body></w:document>`,
};

const XLSX_FIXTURE: Record<string, string> = {
  "[Content_Types].xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`,
  "_rels/.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
  "xl/workbook.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
  "xl/worksheets/sheet1.xml": `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>姓名</t></is></c><c r="B1" t="inlineStr"><is><t>城市</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>张三</t></is></c><c r="B2" t="inlineStr"><is><t>杭州</t></is></c></row></sheetData></worksheet>`,
};

describe("261108 文档导入：文件识别与解码", () => {
  it("扩展名 → kind", () => {
    expect(importKindOf("a.md")).toBe("markdown");
    expect(importKindOf("A.MARKDOWN")).toBe("markdown");
    expect(importKindOf("a.docx")).toBe("docx");
    expect(importKindOf("a.xlsx")).toBe("xlsx");
    expect(importKindOf("a.csv")).toBe("csv");
    expect(importKindOf("a.txt")).toBe("other");
  });

  it("UTF-8 优先；非法 UTF-8 按 GBK 兜底（中文 CSV）", () => {
    expect(decodeImportText(Buffer.from("姓名,城市", "utf8"))).toEqual({ text: "姓名,城市", encoding: "utf-8" });
    const gbk = Buffer.from([0xd0, 0xd5, 0xc3, 0xfb]); // 姓名（GBK）
    expect(decodeImportText(gbk)).toEqual({ text: "姓名", encoding: "gbk" });
  });

  it("CSV → 单表工作簿；不支持/缺失文件逐条给原因", async () => {
    const root = tempRoot();
    const csv = path.join(root, "people.csv");
    fs.writeFileSync(csv, "姓名,城市\n张三,杭州\n", "utf8");
    const entry = await describeImportFile(csv);
    expect(entry).toMatchObject({ kind: "csv", supported: true });
    expect(entry.workbook?.sheetOrder).toEqual(["s1"]);
    const sheet = entry.workbook?.sheets as Record<string, { cellData?: Record<string, Record<string, { v?: unknown }>> }>;
    expect(sheet.s1?.cellData?.["1"]?.["0"]?.v).toBe("张三");

    const other = path.join(root, "a.txt");
    fs.writeFileSync(other, "x");
    expect(await describeImportFile(other)).toMatchObject({ kind: "other", supported: false });
    expect((await describeImportFile(path.join(root, "missing.csv"))).error).toContain("无法读取文件");
  });

  it("docx → HTML / xlsx → usheet 工作簿：经 CPU 任务回退链解析，结果与警告语义不变", async () => {
    const root = tempRoot();
    const docx = path.join(root, "sample.docx");
    writeZip(docx, DOCX_FIXTURE);
    const word = await describeImportFile(docx);
    expect(word).toMatchObject({ kind: "docx", supported: true, html: "<p>Hello docx import</p>" });
    expect(word.warnings).toBeUndefined();
    expect(word.error).toBeUndefined();

    const xlsx = path.join(root, "sample.xlsx");
    writeZip(xlsx, XLSX_FIXTURE);
    const excel = await describeImportFile(xlsx);
    expect(excel).toMatchObject({ kind: "xlsx", supported: true });
    expect(excel.error).toBeUndefined();
    expect(excel.warnings?.[0]).toContain("Excel 只导入单元格值");
    expect(excel.workbook?.sheetOrder).toEqual(["s1"]);
    const sheet = excel.workbook?.sheets as Record<string, { cellData?: Record<string, Record<string, { v?: unknown }>> }>;
    expect(sheet.s1?.cellData?.["0"]?.["0"]?.v).toBe("姓名");
    expect(sheet.s1?.cellData?.["1"]?.["1"]?.v).toBe("杭州");
  });

  it("已取消的 signal：describeImportFile 抛 AbortError（取消不吞进 entry.error）", async () => {
    const root = tempRoot();
    const docx = path.join(root, "cancel.docx");
    writeZip(docx, DOCX_FIXTURE);
    const controller = new AbortController();
    controller.abort();
    await expect(describeImportFile(docx, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
    const markdown = path.join(root, "cancel.md");
    fs.writeFileSync(markdown, "# x");
    await expect(describeImportFile(markdown, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  });
});
