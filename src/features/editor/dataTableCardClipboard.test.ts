// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { createDataTableValue, DATA_TABLE_CARD_NAME } from "./dataTableCard/initValues";
import { normalizeClipboardHtml } from "./clipboardHtml";
import {
  dataTableClipboardHtml,
  dataTableClipboardText,
  dataTableClipboardValuesFromRange,
  insertDataTableClipboardPayload,
  parseDataTableClipboardPayload,
  serializeDataTableClipboardPayload,
} from "./dataTableCardClipboard";

function fixture() {
  const base = createDataTableValue("grid");
  base.records[0].values[base.fields[0].id] = "hello world";
  const value = { ...base, $name: DATA_TABLE_CARD_NAME, $htmlStr: "" };
  document.body.innerHTML = '<div id="host"><ne-card id="card-1" data-card-name="customBlock"><div class="lake-data-table"><div class="lake-data-table__viewbar">筛选 排序</div><table class="lake-data-table__table"><tbody><tr><td>hello world</td></tr></tbody></table><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="></div></ne-card></div>';
  const host = document.getElementById("host")!;
  const card = document.getElementById("card-1")!;
  const editor = { kernel: { document: { getNodeById: (id: string) => id === "card-1" ? { attrs: { value } } : null } } };
  return { value, host, card, editor };
}

function rangeAround(node: Node): Range {
  const range = document.createRange();
  range.setStartBefore(node);
  range.setEndAfter(node);
  return range;
}

describe("261222 dataTable card internal clipboard", () => {
  it("整张数据表卡选区 → 返回完整卡值（不是被 img 拐走）", () => {
    const { value, host, card, editor } = fixture();
    const values = dataTableClipboardValuesFromRange(host, rangeAround(card), editor);
    expect(values).toEqual([value]);
    expect(dataTableClipboardHtml(values!)).toContain("<table>");
    expect(dataTableClipboardHtml(values!)).toContain("hello world");
    expect(dataTableClipboardText(values!)).toContain("hello world");
  });

  it("混有别的内容的选区不吞内容（返回 null）", () => {
    const { host, card, editor } = fixture();
    const p = document.createElement("ne-p");
    p.textContent = "另一个段落";
    host.appendChild(p);
    const range = document.createRange();
    range.setStartBefore(card);
    range.setEndAfter(p);
    expect(dataTableClipboardValuesFromRange(host, range, editor)).toBeNull();
  });

  it("内部 payload 往返：序列号/解析都带同卡值；坏版本/坏卡拒绝", () => {
    const { value } = fixture();
    const raw = serializeDataTableClipboardPayload([value]);
    expect(JSON.parse(raw)).toEqual({ version: 1, cards: [value] });
    expect(parseDataTableClipboardPayload(raw)).toEqual({ version: 1, cards: [value] });
    expect(parseDataTableClipboardPayload("not json")).toBeNull();
    expect(parseDataTableClipboardPayload(JSON.stringify({ version: 2, cards: [value] }))).toBeNull();
    expect(parseDataTableClipboardPayload(JSON.stringify({ version: 1, cards: [{ foo: 1 }] }))).toBeNull();
  });

  it("内部粘贴用内核 insertCard('customBlock', 原卡值, true) 重建，且不改原值", () => {
    const { value } = fixture();
    const execCommand = vi.fn(() => "new-card-id");
    const payload = parseDataTableClipboardPayload(serializeDataTableClipboardPayload([value]))!;
    expect(insertDataTableClipboardPayload({ execCommand }, payload)).toBe(true);
    expect(execCommand).toHaveBeenCalledWith("insertCard", "customBlock", value, true);
    expect(execCommand).toHaveBeenCalledTimes(1);
  });

  it("兜底归一化也不再把含图片的数据表卡压成单张图片", () => {
    fixture();
    const frag = rangeAround(document.getElementById("card-1")!).cloneContents();
    const html = normalizeClipboardHtml(frag, document);
    expect(html).toContain("<table");
    expect(html).toContain("hello world");
    expect(html).toContain("<img");
  });
});

describe("261222 数据表剪贴板接线", () => {
  it("EditorTab 复制/粘贴读写内部 MIME；block copy bridge 对数据表走整卡 copy", () => {
    const editor = readFileSync(path.resolve(process.cwd(), "src/features/editor/EditorTab.tsx"), "utf8");
    expect(editor).toContain("DATA_TABLE_CLIPBOARD_MIME");
    expect(editor).toContain("dataTableClipboardValuesFromRange(host, range, editorRef.current)");
    expect(editor).toContain("insertDataTableClipboardPayload(editorRef.current, tablePayload)");
    expect(editor).toContain('event.target.closest("input, textarea, select")');
    const bridge = readFileSync(path.resolve(process.cwd(), "src/features/editor/blockCopyBridge.ts"), "utf8");
    expect(bridge).toContain('singleBlock.querySelector(".lake-data-table")');
    expect(bridge).toContain("copyRangeThroughCopyEvent(range, selection)");
  });
});
