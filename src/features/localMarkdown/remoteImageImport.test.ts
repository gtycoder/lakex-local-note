/**
 * 本地 Markdown 远程图片自动落地（261230）：纯逻辑护栏。
* 覆盖 URL 判定、Markdown 扫描（顺序 / 去重 / 跳过围栏代码块与行内代码 / 尖括号与协议相对）、
 * 保存兜底替换（title / 空 alt / 部分失败 / 无效返回 / shouldSkip / 冷却闸）与失败重试冷却闸。
(大小写 scheme 与反斜杠转义语法亦覆盖。)
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  REMOTE_IMAGE_URL_RE,
  collectRemoteMarkdownImages,
  createRemoteImageRetryGate,
  materializeRemoteImages,
} from "./remoteImageImport";

type ImportRemote = (url: string, alt?: string) => Promise<string>;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("REMOTE_IMAGE_URL_RE", () => {
  it("识别 http(s) 与协议相对地址，拒绝本地相对路径 / data / 非 http 协议", () => {
    for (const url of ["http://example.com/a.png", "https://example.com/a.png", "//cdn.example.com/a.png", "HTTPS://EXAMPLE.COM/A.PNG"]) {
      expect(REMOTE_IMAGE_URL_RE.test(url), url).toBe(true);
    }
    for (const url of ["assets/a.png", "./a.png", "/local/a.png", "data:image/png;base64,AAAA", "ftp://example.com/a.png", "https:/example.com/a.png", ""]) {
      expect(REMOTE_IMAGE_URL_RE.test(url), url).toBe(false);
    }
  });
});

describe("collectRemoteMarkdownImages", () => {
  it("按正文出现顺序收集远程图片：去重、去 alt 首尾空白、空 alt、尖括号、协议相对与大写 scheme；忽略 title / 链接 / 裸 URL / 本地图片", () => {
    const content = [
      '![示意图](https://example.com/a.png "标题")',
      "![](//cdn.example.com/pic.jpg)",
      "![  带空格  ](<https://example.com/b.png> '标题')",
      "![重复](https://example.com/a.png)",
      "![本地](assets/local.png)",
      "[链接](https://example.com/link.png)",
      "https://example.com/bare.png",
      "![data](data:image/png;base64,AAAA)",
      "![大写协议](HTTPS://EXAMPLE.COM/UP.PNG)",
    ].join("\n");
    expect(collectRemoteMarkdownImages(content)).toEqual([
      { url: "https://example.com/a.png", alt: "示意图" },
      { url: "//cdn.example.com/pic.jpg", alt: "" },
      { url: "https://example.com/b.png", alt: "带空格" },
      { url: "HTTPS://EXAMPLE.COM/UP.PNG", alt: "大写协议" },
    ]);
  });

  it("跳过 ``` 与 ~~~ 围栏代码块：关闭行需同字符且不短于开启围栏，块外图片照常收集", () => {
    const content = [
      "![before](https://example.com/before.png)",
      "```md",
      "![in-backtick](https://example.com/in-backtick.png)",
      "~~~",
      "![still-in-backtick](https://example.com/still-in-backtick.png)",
      "````",
      "![between](https://example.com/between.png)",
      "~~~",
      "![in-tilde](https://example.com/in-tilde.png)",
      "```",
      "![still-in-tilde](https://example.com/still-in-tilde.png)",
      "~~~~",
      "![after](https://example.com/after.png)",
    ].join("\n");
    expect(collectRemoteMarkdownImages(content).map((item) => item.url)).toEqual([
      "https://example.com/before.png",
      "https://example.com/between.png",
      "https://example.com/after.png",
    ]);
  });

  it("跳过多反引号行内代码，同一行代码外的图片照常收集", () => {
    const content = [
      "行内 `![a](https://example.com/inline.png)` 之后 ![b](https://example.com/after-inline.png)",
      "多反引号 `` `![c](https://example.com/multi.png)` `` 之后 `![d](https://example.com/d.png)`",
      "多个代码段 `x` 与 `![e](https://example.com/e.png)` 和 ![f](https://example.com/f.png)",
    ].join("\n");
    expect(collectRemoteMarkdownImages(content).map((item) => item.url)).toEqual([
      "https://example.com/after-inline.png",
      "https://example.com/f.png",
    ]);
  });

  it("未闭合围栏：从开启行到文末全部跳过", () => {
    const content = [
      "![before](https://example.com/before.png)",
      "```",
      "![inside](https://example.com/inside.png)",
      "",
      "![also-inside](https://example.com/also-inside.png)",
    ].join("\n");
    expect(collectRemoteMarkdownImages(content).map((item) => item.url)).toEqual(["https://example.com/before.png"]);
  });

  it("反斜杠转义的图片语法（\\![...]）不收集，正常图片照常收集", () => {
    const content = [
      "\\![转义](https://example.com/escaped.png)",
      "正常 ![保留](https://example.com/real.png)",
    ].join("\n");
    expect(collectRemoteMarkdownImages(content)).toEqual([{ url: "https://example.com/real.png", alt: "保留" }]);
  });
});

describe("createRemoteImageRetryGate", () => {
  it("默认冷却 30s：冷却期内拒绝、到期（>=）放行；clear 立即放行；不同 URL 互不影响", () => {
    const gate = createRemoteImageRetryGate();
    const url = "https://example.com/a.png";
    expect(gate.canAttempt(url, 1_000)).toBe(true);
    gate.markFailed(url, 1_000);
    expect(gate.canAttempt(url, 1_000)).toBe(false);
    expect(gate.canAttempt(url, 30_999)).toBe(false);
    expect(gate.canAttempt(url, 31_000)).toBe(true);
    expect(gate.canAttempt("https://example.com/b.png", 1_000)).toBe(true);
    gate.markFailed(url, 2_000);
    expect(gate.canAttempt(url, 31_999)).toBe(false);
    expect(gate.canAttempt(url, 32_000)).toBe(true);
    gate.clear(url);
    expect(gate.canAttempt(url, 2_000)).toBe(true);
  });

  it("自定义冷却时长与默认 Date.now() 时钟", () => {
    let now = 50_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const gate = createRemoteImageRetryGate(500);
    const url = "//cdn.example.com/a.png";
    gate.markFailed(url);
    expect(gate.canAttempt(url)).toBe(false);
    now += 499;
    expect(gate.canAttempt(url)).toBe(false);
    now += 1;
    expect(gate.canAttempt(url)).toBe(true);
    gate.markFailed(url);
    now += 500;
    expect(gate.canAttempt(url)).toBe(true);
    gate.clear(url);
    expect(gate.canAttempt(url)).toBe(true);
  });
});

describe("materializeRemoteImages", () => {
  it("没有远程图片（空内容 / 纯文本 / 仅本地图片 / 链接 / 裸 URL / 代码）原样返回且不调用下载", async () => {
    const importRemote = vi.fn<ImportRemote>(async () => "assets/a.png");
    const cases = [
      "",
      "# 纯文本\n\n正文",
      "![本地](assets/a.png)",
      "[链接](https://example.com/a.png)",
      "https://example.com/a.png",
      "```\n![代码块](https://example.com/a.png)\n```",
      "行内 `![代码](https://example.com/a.png)`",
    ];
    for (const content of cases) {
      const result = await materializeRemoteImages(content, importRemote);
      expect(result, content).toEqual({ content, changed: false, failed: 0 });
    }
    expect(importRemote).not.toHaveBeenCalled();
  });

  it("基础替换：保留 title / 空 alt / 尖括号 / 协议相对；按正文顺序调用 importRemote 并去首尾空白", async () => {
    const content = [
      "# 标题",
      "",
      '![示意图](https://example.com/a.png "标题")',
      "",
      "![](//cdn.example.com/pic.jpg)",
      "",
      "![尖括号](<https://example.com/b.png> '单引号标题')",
      "",
      "![括号标题](https://example.com/c.png (括号标题))",
      "",
      "![带空格](  https://example.com/d.png  )",
    ].join("\n");
    const paths: Record<string, string> = {
      "https://example.com/a.png": "assets/note/示意图.png",
      "//cdn.example.com/pic.jpg": "assets/note/pic.jpg",
      "https://example.com/b.png": "assets/note/b.png",
      "https://example.com/c.png": "assets/note/c.png",
      "https://example.com/d.png": "assets/note/d.png",
    };
    const calls: Array<[string, string | undefined]> = [];
    const importRemote = vi.fn<ImportRemote>(async (url, alt) => {
      calls.push([url, alt]);
      return paths[url] ?? "";
    });
    const failures: Array<[string, string]> = [];
    const result = await materializeRemoteImages(content, importRemote, {
      onFailed: (url, message) => failures.push([url, message]),
    });
    expect(calls).toEqual([
      ["https://example.com/a.png", "示意图"],
      ["//cdn.example.com/pic.jpg", undefined],
      ["https://example.com/b.png", "尖括号"],
      ["https://example.com/c.png", "括号标题"],
      ["https://example.com/d.png", "带空格"],
    ]);
    expect(failures).toEqual([]);
    expect(result).toEqual({
      content: [
        "# 标题",
        "",
        '![示意图](assets/note/示意图.png "标题")',
        "",
        "![](assets/note/pic.jpg)",
        "",
        "![尖括号](assets/note/b.png '单引号标题')",
        "",
        "![括号标题](assets/note/c.png (括号标题))",
        "",
        "![带空格](assets/note/d.png)",
      ].join("\n"),
      changed: true,
      failed: 0,
    });
  });

  it("同一 URL 只下载一次，替换所有出现处并保留各处 alt/title", async () => {
    const content = [
      '![示意图](https://example.com/a.png "标题")',
      "![第二张](https://example.com/a.png)",
      "![第三张](<https://example.com/a.png> '另一个标题')",
    ].join("\n\n");
    const importRemote = vi.fn<ImportRemote>(async () => "assets/note/示意图.png");
    const result = await materializeRemoteImages(content, importRemote);
    expect(importRemote).toHaveBeenCalledTimes(1);
    expect(importRemote).toHaveBeenCalledWith("https://example.com/a.png", "示意图");
    expect(result).toEqual({
      content: [
        '![示意图](assets/note/示意图.png "标题")',
        "![第二张](assets/note/示意图.png)",
        "![第三张](assets/note/示意图.png '另一个标题')",
      ].join("\n\n"),
      changed: true,
      failed: 0,
    });
  });

  it("大写 HTTPS scheme 的远程图片照常收集、下载并替换", async () => {
    const content = '![大写](HTTPS://EXAMPLE.COM/BIG.PNG "标题")';
    const importRemote = vi.fn<ImportRemote>(async (url, alt) => {
      expect(url).toBe("HTTPS://EXAMPLE.COM/BIG.PNG");
      expect(alt).toBe("大写");
      return "assets/note/big.png";
    });
    const result = await materializeRemoteImages(content, importRemote);
    expect(importRemote).toHaveBeenCalledTimes(1);
    expect(result).toEqual({
      content: '![大写](assets/note/big.png "标题")',
      changed: true,
      failed: 0,
    });
  });

  it("反斜杠转义的 \\![...](https://...) 不被下载或替换，正文原样保留；正常图片照常替换", async () => {
    const escapedOnly = "\\![转义](https://example.com/escaped.png)";
    const skippedImport = vi.fn<ImportRemote>(async () => "assets/note/escaped.png");
    const untouched = await materializeRemoteImages(escapedOnly, skippedImport);
    expect(untouched).toEqual({ content: escapedOnly, changed: false, failed: 0 });
    expect(skippedImport).not.toHaveBeenCalled();

    const mixed = "\\![转义](https://example.com/escaped.png) 与 ![正常](https://example.com/real.png)";
    const importRemote = vi.fn<ImportRemote>(async () => "assets/note/real.png");
    const result = await materializeRemoteImages(mixed, importRemote);
    expect(importRemote).toHaveBeenCalledTimes(1);
    expect(importRemote).toHaveBeenCalledWith("https://example.com/real.png", "正常");
    expect(result).toEqual({
      content: "\\![转义](https://example.com/escaped.png) 与 ![正常](assets/note/real.png)",
      changed: true,
      failed: 0,
    });
  });

  it("多个不同 URL 按正文出现顺序串行下载（前一张完成后再开始下一张）", async () => {
    const content = "![一](https://example.com/1.png)\n\n![二](https://example.com/2.png)\n\n![三](//cdn.example.com/3.png)";
    const events: string[] = [];
    let active = 0;
    let maxActive = 0;
    const importRemote = vi.fn<ImportRemote>(async (url, alt) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      events.push(`start:${alt}:${url}`);
      await new Promise((resolve) => setTimeout(resolve, 1));
      events.push(`end:${alt}:${url}`);
      active -= 1;
      return `assets/note/${alt}.png`;
    });
    const result = await materializeRemoteImages(content, importRemote);
    expect(maxActive).toBe(1);
    expect(events).toEqual([
      "start:一:https://example.com/1.png",
      "end:一:https://example.com/1.png",
      "start:二:https://example.com/2.png",
      "end:二:https://example.com/2.png",
      "start:三://cdn.example.com/3.png",
      "end:三://cdn.example.com/3.png",
    ]);
    expect(result).toEqual({
      content: "![一](assets/note/一.png)\n\n![二](assets/note/二.png)\n\n![三](assets/note/三.png)",
      changed: true,
      failed: 0,
    });
  });

  it("下载失败：保留原远程 URL、changed=false、onFailed(url, message) 并计 failed", async () => {
    const content = "![缺图](https://example.com/missing.png)";
    const importRemote = vi.fn<ImportRemote>(async () => {
      throw new Error("HTTP 404");
    });
    const failures: Array<[string, string]> = [];
    const result = await materializeRemoteImages(content, importRemote, {
      onFailed: (url, message) => failures.push([url, message]),
    });
    expect(result).toEqual({ content, changed: false, failed: 1 });
    expect(failures).toEqual([["https://example.com/missing.png", "HTTP 404"]]);
    expect(importRemote).toHaveBeenCalledTimes(1);
  });

  it("shouldSkip：插件下载中的 URL 跳过且不计失败、不回调 onFailed，其余 URL 照常替换", async () => {
    const content = "![一](https://example.com/inflight.png)\n\n![二](https://example.com/ready.png)";
    const importRemote = vi.fn<ImportRemote>(async (_url, alt) => `assets/note/${alt ?? ""}.png`);
    const onFailed = vi.fn<(url: string, message: string) => void>();
    const result = await materializeRemoteImages(content, importRemote, {
      shouldSkip: (url) => url === "https://example.com/inflight.png",
      onFailed,
    });
    expect(importRemote).toHaveBeenCalledTimes(1);
    expect(importRemote).toHaveBeenCalledWith("https://example.com/ready.png", "二");
    expect(onFailed).not.toHaveBeenCalled();
    expect(result).toEqual({
      content: "![一](https://example.com/inflight.png)\n\n![二](assets/note/二.png)",
      changed: true,
      failed: 0,
    });

    const allSkippedImport = vi.fn<ImportRemote>(async () => "assets/note/a.png");
    const allSkipped = await materializeRemoteImages("![一](https://example.com/a.png)", allSkippedImport, {
      shouldSkip: () => true,
    });
    expect(allSkipped).toEqual({ content: "![一](https://example.com/a.png)", changed: false, failed: 0 });
    expect(allSkippedImport).not.toHaveBeenCalled();
  });

  it("非 Error 失败值也转成消息字符串；同一失败 URL 出现多次只下载并提示一次", async () => {
    const content = "![一](https://example.com/a.png)\n\n![二](https://example.com/a.png)";
    const importRemote = vi.fn<ImportRemote>(async () => {
      throw "网络不可用";
    });
    const failures: Array<[string, string]> = [];
    const result = await materializeRemoteImages(content, importRemote, {
      onFailed: (url, message) => failures.push([url, message]),
    });
    expect(result).toEqual({ content, changed: false, failed: 1 });
    expect(importRemote).toHaveBeenCalledTimes(1);
    expect(failures).toEqual([["https://example.com/a.png", "网络不可用"]]);
  });

  it("部分失败：成功项照常替换，失败项保留原 URL，failed 只计失败项", async () => {
    const content = "![一](https://example.com/ok.png)\n\n![二](https://example.com/bad.png)\n\n![三](//cdn.example.com/ok2.png)";
    const importRemote = vi.fn<ImportRemote>(async (url, alt) => {
      if (url === "https://example.com/bad.png") throw new Error("下载失败");
      return `assets/note/${alt ?? ""}.png`;
    });
    const failures: Array<[string, string]> = [];
    const result = await materializeRemoteImages(content, importRemote, {
      onFailed: (url, message) => failures.push([url, message]),
    });
    expect(result).toEqual({
      content: "![一](assets/note/一.png)\n\n![二](https://example.com/bad.png)\n\n![三](assets/note/三.png)",
      changed: true,
      failed: 1,
    });
    expect(failures).toEqual([["https://example.com/bad.png", "下载失败"]]);
    expect(importRemote).toHaveBeenCalledTimes(3);
  });

  it.each([
    ["空字符串", ""],
    ["纯空白", "   "],
    ["原 URL", "https://example.com/a.png"],
    ["其它 http 地址", "https://cdn.example.com/remote.png"],
    ["协议相对地址", "//cdn.example.com/remote.png"],
    ["大写协议远程地址", "HTTPS://CDN.EXAMPLE.COM/REMOTE.PNG"],
  ])("无效返回值（%s）视为失败：保留原 URL 并提示未返回本地附件路径", async (_label, returned) => {
    const content = "![示意图](https://example.com/a.png)";
    const importRemote = vi.fn<ImportRemote>(async () => returned);
    const failures: Array<[string, string]> = [];
    const result = await materializeRemoteImages(content, importRemote, {
      onFailed: (url, message) => failures.push([url, message]),
    });
    expect(result).toEqual({ content, changed: false, failed: 1 });
    expect(failures).toEqual([["https://example.com/a.png", "未返回本地附件路径"]]);
  });

  it("有效返回值去首尾空白后写入；成功不触发 onFailed", async () => {
    const content = "![示意图](https://example.com/a.png)";
    const importRemote = vi.fn<ImportRemote>(async () => "  assets/note/示意图.png \n");
    const onFailed = vi.fn<(url: string, message: string) => void>();
    const result = await materializeRemoteImages(content, importRemote, { onFailed });
    expect(result).toEqual({ content: "![示意图](assets/note/示意图.png)", changed: true, failed: 0 });
    expect(onFailed).not.toHaveBeenCalled();
  });

  it("冷却闸：失败后冷却期内跳过下载并计 failed，到期后重试成功并清除失败标记", async () => {
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const gate = createRemoteImageRetryGate(1_000);
    const content = "![缺图](https://example.com/a.png)";
    const failures: Array<[string, string]> = [];
    const failing = vi.fn<ImportRemote>(async () => {
      throw new Error("下载失败");
    });
    const first = await materializeRemoteImages(content, failing, {
      gate,
      onFailed: (url, message) => failures.push([url, message]),
    });
    expect(first).toEqual({ content, changed: false, failed: 1 });
    expect(failing).toHaveBeenCalledTimes(1);
    expect(failures).toEqual([["https://example.com/a.png", "下载失败"]]);
    expect(gate.canAttempt("https://example.com/a.png")).toBe(false);

    const cooling = vi.fn<ImportRemote>(async () => "assets/a.png");
    const second = await materializeRemoteImages(content, cooling, { gate });
    expect(second).toEqual({ content, changed: false, failed: 1 });
    expect(cooling).not.toHaveBeenCalled();
    // 冷却期跳过不重复提示（onFailed 只在本次真实下载失败时回调）。
    expect(failures).toEqual([["https://example.com/a.png", "下载失败"]]);

    now += 1_000;
    const third = await materializeRemoteImages(content, async () => "assets/a.png", { gate });
    expect(third).toEqual({ content: "![缺图](assets/a.png)", changed: true, failed: 0 });
    expect(gate.canAttempt("https://example.com/a.png")).toBe(true);
  });

  it("代码块与行内代码不替换：代码中的远程图片原样保留，代码外正常替换", async () => {
    const content = [
      "```md",
      "![代码](https://example.com/code.png)",
      "```",
      "",
      "行内 `![行内](https://example.com/inline.png)` 与 ![正文](https://example.com/body.png)",
      "",
      "~~~",
      "![波浪](https://example.com/tilde.png)",
      "~~~",
    ].join("\n");
    const importRemote = vi.fn<ImportRemote>(async () => "assets/note/body.png");
    const result = await materializeRemoteImages(content, importRemote);
    expect(importRemote).toHaveBeenCalledTimes(1);
    expect(importRemote).toHaveBeenCalledWith("https://example.com/body.png", "正文");
    expect(result).toEqual({
      content: [
        "```md",
        "![代码](https://example.com/code.png)",
        "```",
        "",
        "行内 `![行内](https://example.com/inline.png)` 与 ![正文](assets/note/body.png)",
        "",
        "~~~",
        "![波浪](https://example.com/tilde.png)",
        "~~~",
      ].join("\n"),
      changed: true,
      failed: 0,
    });
  });
});
