/**
 * 小记卡片预览解析器（零内核）的回归。fixture 全部取自**真实内核输出**（260919 采样），
 * 这样内核方言变了、或我们误加白名单外的格式，测试会先报出来。
 */
import { describe, expect, it } from "vitest";
import { hasUnsupportedNodes, parseQuickNotePreview, parsePreviewRuns, quickNoteStartsWithMedia, toggleTaskInBody } from "./quickNotePreviewParser";

describe("小记预览解析（白名单块）", () => {
  it("段落与标题", () => {
    const nodes = parseQuickNotePreview(
      `<p data-lake-id="a" id="a" class="ne-p"><span data-lake-id="b" id="b">普通段落</span></p>`
      + `<h1 data-lake-id="c" id="c"><span data-lake-id="d" id="d">标题行</span></h1>`,
    );
    expect(nodes).toEqual([
      { kind: "paragraph", runs: [{ text: "普通段落" }] },
      { kind: "heading", level: 1, runs: [{ text: "标题行" }] },
    ]);
  });

  it("无序/有序列表（真实内核标记）", () => {
    const ul = `<ul list="uc020389f"><li fid="u2d32d06c" data-lake-id="uf74b4c47" id="uf74b4c47"><span data-lake-id="u88174976" id="u88174976">无序项</span></li></ul>`;
    const ol = `<ol list="ubccfa543"><li fid="u2d32d06c" data-lake-id="ude138a9c" id="ude138a9c"><span data-lake-id="u0837082c" id="u0837082c">有序项</span></li></ol>`;
    expect(parseQuickNotePreview(ul)).toEqual([
      { kind: "list", ordered: false, depth: 0, items: [{ parts: [{ kind: "text", runs: [{ text: "无序项" }] }], task: false, checked: false }] },
    ]);
    expect(parseQuickNotePreview(ol)).toEqual([
      { kind: "list", ordered: true, depth: 0, items: [{ parts: [{ kind: "text", runs: [{ text: "有序项" }] }], task: false, checked: false }] },
    ]);
  });

  it("待办：checkbox 卡 → task+checked，且不在文本里留痕", () => {
    const task = (state: string, text: string) =>
      `<ul list="ua5ce7fa1" class="lake-list"><li fid="u2d32d06c" data-lake-id="u61b54cd0" id="u61b54cd0" class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:${state}"></card><span data-lake-id="u3a5d9e09" id="u3a5d9e09">${text}</span></li></ul>`;
    expect(parseQuickNotePreview(task("false", "待办项"))).toEqual([
      { kind: "list", ordered: false, depth: 0, items: [{ parts: [{ kind: "text", runs: [{ text: "待办项" }] }], task: true, checked: false, checkboxIndex: 0 }] },
    ]);
    expect(parseQuickNotePreview(task("true", "已完成"))).toEqual([
      { kind: "list", ordered: false, depth: 0, items: [{ parts: [{ kind: "text", runs: [{ text: "已完成" }] }], task: true, checked: true, checkboxIndex: 0 }] },
    ]);
  });

  it("引用（blockquote 里仍是块）与分割线（块卡 hr）", () => {
    const quote = `<blockquote data-lake-id="ued5abf7c" id="ued5abf7c"><p data-lake-id="x" id="x"><span>引用项</span></p></blockquote>`;
    expect(parseQuickNotePreview(quote)).toEqual([
      { kind: "quote", nodes: [{ kind: "paragraph", runs: [{ text: "引用项" }] }] },
    ]);
    const hr = `<card type="block" name="hr" value="data:%7B%22id%22%3A%22BtU4L%22%7D"></card>`;
    expect(parseQuickNotePreview(hr)).toEqual([{ kind: "divider" }]);
  });

  it("媒体卡（图片/附件）→ media 节点，带文件名用于匹配资源", () => {
    const image = `<p data-lake-id="p" id="p"><card type="inline" name="image" value="data:${encodeURIComponent(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/abc/1789_aaa.png" }))}"></card></p>`;
    expect(parseQuickNotePreview(image)).toEqual([
      { kind: "media", cardName: "image", filename: "1789_aaa.png", label: null },
    ]);
    const file = `<card type="inline" name="file" value="data:${encodeURIComponent(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/abc/1789_bbb.pdf" }))}"></card>`;
    expect(parseQuickNotePreview(file)).toEqual([
      { kind: "media", cardName: "file", filename: "1789_bbb.pdf", label: null },
    ]);
  });

  it("视频卡用 url、音频卡用 audioId（真实内核字段名不同，只读 src 会让整卡显示「资源缺失」）", () => {
    // 真实采样：video 块卡 {status,name,url,…}；audio 卡 {status,audioId,fileName,fileSize,…}
    const video = `<card type="block" name="video" value="data:${encodeURIComponent(JSON.stringify({ status: "uploaded", name: "viaCommand.mp4", url: "http://127.0.0.1:19876/quick-notes/abc/1789800324039_669d327b.mp4" }))}"></card>`;
    expect(parseQuickNotePreview(video)).toEqual([
      { kind: "media", cardName: "video", filename: "1789800324039_669d327b.mp4", label: "viaCommand.mp4" },
    ]);
    const audio = `<card type="inline" name="audio" value="data:${encodeURIComponent(JSON.stringify({ status: "transcoded", audioId: "http://127.0.0.1:19876/quick-notes/abc/1789800348953_835be104.mp3", fileName: "probe2.mp3", fileSize: 8586 }))}"></card>`;
    expect(parseQuickNotePreview(audio)).toEqual([
      { kind: "media", cardName: "audio", filename: "1789800348953_835be104.mp3", label: "probe2.mp3" },
    ]);
    // 附件卡带原始展示名（磁盘名在 src 里）：文件条显示 name，匹配资源仍用 src 末段
    const pdf = `<card type="inline" name="file" value="data:${encodeURIComponent(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/abc/1789800370840_0eff2c68.pdf", name: "报告.pdf", ext: "pdf" }))}"></card>`;
    expect(parseQuickNotePreview(pdf)).toEqual([
      { kind: "media", cardName: "file", filename: "1789800370840_0eff2c68.pdf", label: "报告.pdf" },
    ]);
  });

  it("段落里文字与行内卡混排：按出现顺序拆开，卡片不再被整段丢掉", () => {
    // 真实采样：「先打字再点图片/附件」的内核正文就是这个形状（卡插进当前段落）
    const card = (name: string, file: string) => `<card type="inline" name="${name}" value="data:${encodeURIComponent(JSON.stringify({ src: `http://127.0.0.1:19876/quick-notes/abc/${file}` }))}"></card>`;
    const body = `<p data-lake-id="p" id="p"><span>附件展示验证</span>${card("image", "1789_img.png")}${card("file", "1789_doc.pdf")}</p>`
      + `<p data-lake-id="q" id="q">${card("image", "1789_only.png")}</p>`;
    expect(parseQuickNotePreview(body)).toEqual([
      { kind: "paragraph", runs: [{ text: "附件展示验证" }] },
      { kind: "media", cardName: "image", filename: "1789_img.png", label: null },
      { kind: "media", cardName: "file", filename: "1789_doc.pdf", label: null },
      { kind: "media", cardName: "image", filename: "1789_only.png", label: null },
    ]);
  });

  it("行内叶卡：日期/表情/状态标签留在段落 runs 中按序混排，不触发内核兜底", () => {
    const card = (name: string, value: unknown) => `<card type="inline" name="${name}" value="data:${encodeURIComponent(JSON.stringify(value))}"></card>`;
    const body = `<p><span>今天</span>${card("dateCard", { date: "1789123456000", time: "09:30", reminderType: 1 })}`
      + `${card("label", { label: "设置&amp;状态", colorIndex: 2 })}${card("unicodeEmoji", { emoji: "😀" })}<span>完成</span></p>`;
    const nodes = parseQuickNotePreview(body);
    expect(nodes).toEqual([{ kind: "paragraph", runs: [
      { text: "今天" },
      { text: "", card: { kind: "date", date: 1789123456000, time: "09:30", reminder: true } },
      { text: "", card: { kind: "label", label: "设置&状态", colorIndex: 2 } },
      { text: "", card: { kind: "emoji", emoji: "😀" } },
      { text: "完成" },
    ] }]);
    expect(hasUnsupportedNodes(nodes)).toBe(false);
  });

  it("列表项里的行内叶卡合并进同一段文字 runs；未知卡仍触发兜底", () => {
    const card = (name: string, value: unknown) => `<card type="inline" name="${name}" value="data:${encodeURIComponent(JSON.stringify(value))}"></card>`;
    const date = card("dateCard", { date: 1789123456000 });
    const body = `<ul class="lake-list"><li class="lake-list-node"><span>前</span>${date}<span>后</span></li></ul>`;
    const nodes = parseQuickNotePreview(body);
    const list = nodes[0] as { kind: "list"; items: Array<{ parts: Array<{ kind: string }> }> };
    expect(list.items[0].parts).toEqual([{ kind: "text", runs: [
      { text: "前" },
      { text: "", card: { kind: "date", date: 1789123456000 } },
      { text: "后" },
    ] }]);
    expect(hasUnsupportedNodes(nodes)).toBe(false);
    expect(hasUnsupportedNodes(parseQuickNotePreview(`<ul><li>前${card("calendar", {})}</li></ul>`))).toBe(true);
  });

  it("行内标记：加粗/斜体/下划线/行内代码/链接", () => {
    expect(parsePreviewRuns(`<strong><span>加粗</span></strong>普通<em>斜</em>`)).toEqual([
      { text: "加粗", bold: true },
      { text: "普通" },
      { text: "斜", italic: true },
    ]);
    expect(parsePreviewRuns(`<u>下划线</u><code>code</code>`)).toEqual([
      { text: "下划线", underline: true },
      { text: "code", code: true },
    ]);
    expect(parsePreviewRuns(`<a href="https://example.com">链接</a>`)).toEqual([
      { text: "链接", link: "https://example.com" },
    ]);
  });

  it("白名单外的块 → 占位（不改写原文，也不吞掉后续内容）", () => {
    const body = `<table data-lake-id="t" id="t"><tr><td>表格</td></tr></table>`
      + `<card type="block" name="codeblock" value="data:x"></card>`
      + `<p data-lake-id="p" id="p"><span>后面的段落</span></p>`;
    expect(parseQuickNotePreview(body)).toEqual([
      { kind: "unsupported", label: "table" },
      { kind: "unsupported", label: "codeblock" },
      { kind: "paragraph", runs: [{ text: "后面的段落" }] },
    ]);
  });

  it("展开态工具栏的样式：删除线 / 字号 / 颜色 / 背景 / 对齐 / 行高 / 缩进（真实内核标记）", () => {
    // 删除线
    expect(parsePreviewRuns(`<del><span data-lake-id="a" id="a">样式A</span></del>`)).toEqual([
      { text: "样式A", strike: true },
    ]);
    // 字号（class）+ 颜色/背景（style 在同层 span 上）
    expect(parsePreviewRuns(`<span data-lake-id="b" id="b" class="lake-fontsize-18">字号</span>`)).toEqual([
      { text: "字号", fontSize: 18 },
    ]);
    expect(parsePreviewRuns(`<span data-lake-id="c" id="c" style="color: #FF0000">颜色</span>`)).toEqual([
      { text: "颜色", color: "#FF0000" },
    ]);
    expect(parsePreviewRuns(`<span data-lake-id="d" id="d" style="background-color: #FFFF00">背景</span>`)).toEqual([
      { text: "背景", background: "#FFFF00" },
    ]);
    // 嵌套：字号里套颜色 ⇒ 两者都要保留
    expect(parsePreviewRuns(`<span class="lake-fontsize-22"><span style="color: #1890FF">两样</span></span>`)).toEqual([
      { text: "两样", fontSize: 22, color: "#1890FF" },
    ]);
    // 261227 文字渐变：内核序列化成 `color: c1,c2`（不是 CSS 渐变函数）；首色作降级，第二色单独存。
    expect(parsePreviewRuns(`<span style="color: rgb(255, 111, 4),rgb(243, 48, 171)">渐变</span>`)).toEqual([
      { text: "渐变", color: "rgb(255, 111, 4)", gradientEnd: "rgb(243, 48, 171)" },
    ]);
    expect(parsePreviewRuns(`<span style="color: rgba(255, 111, 4, 0.5),rgba(243, 48, 171, 0.5)">透明渐变</span>`)).toEqual([
      { text: "透明渐变", color: "rgba(255, 111, 4, 0.5)", gradientEnd: "rgba(243, 48, 171, 0.5)" },
    ]);
    // 渐变 + 背景色也是真实形状；背景/下划线/删除线时按内核 CSS 只显示首色（渲染层验证）。
    expect(parsePreviewRuns(`<span style="color: rgb(255, 111, 4),rgb(243, 48, 171); background-color: #73D13D">渐变底色</span>`)).toEqual([
      { text: "渐变底色", color: "rgb(255, 111, 4)", gradientEnd: "rgb(243, 48, 171)", background: "#73D13D" },
    ]);
    // 内层普通颜色覆盖外层渐变时，不残留外层第二色。
    expect(parsePreviewRuns(`<span style="color: #111111,#222222"><span style="color: #333333">内层</span></span>`)).toEqual([
      { text: "内层", color: "#333333" },
    ]);
    // 段级：对齐 + 行高
    expect(parseQuickNotePreview(`<p data-lake-id="e" id="e" class="lake-lineheight-2" style="text-align: center"><span>行高</span></p>`)).toEqual([
      { kind: "paragraph", runs: [{ text: "行高" }], align: "center", lineHeight: 2 },
    ]);
    // 列表项也能带段级样式；缩进层级来自 `<ul data-lake-indent="1">`
    expect(parseQuickNotePreview(`<ul list="u1" data-lake-indent="1" class="lake-list"><li fid="u2" data-lake-id="f" id="f" class="lake-lineheight-2" style="text-align: center"><span>缩进项</span></li></ul>`)).toEqual([
      { kind: "list", ordered: false, depth: 1, items: [{ parts: [{ kind: "text", runs: [{ text: "缩进项" }] }], task: false, checked: false, align: "center", lineHeight: 2 }] },
    ]);
  });

  it("待办勾选：按序号翻转 checkbox 值（toggleTaskInBody 纯函数）", () => {
    const cb = (state: string) => `<card type="inline" name="checkbox" value="data:${state}"></card>`;
    const body = `<ul class="lake-list"><li class="lake-list-node lake-list-task">${cb("false")}<span>甲</span></li><li class="lake-list-node lake-list-task">${cb("false")}<span>乙</span></li></ul>`;
    const one = toggleTaskInBody(body, 1, true);
    expect(one).toContain('value="data:true"');
    expect((one.match(/data:false/g) || []).length).toBe(1);
    // 只动指定序号那一个
    expect(one.indexOf('data:true')).toBeGreaterThan(one.indexOf("乙</span>") - 200);
    expect(toggleTaskInBody(one, 1, false)).toBe(body);
    expect(toggleTaskInBody(body, 9, true)).toBe(body);
  });

  it("空/异常输入不抛错", () => {
    expect(parseQuickNotePreview("")).toEqual([]);
    expect(parseQuickNotePreview("<p>未闭合").length).toBeLessThanOrEqual(1);
    expect(parseQuickNotePreview("<").length).toBeLessThanOrEqual(1);
  });
});
describe("被当文本粘进来的卡片标记（261121 用户现场：动图/图片显示成超长链接）", () => {
  /** 真实形态：整段标记被实体化成文本，且**没有闭合标签**，后面紧跟用户自己的话。 */
  const escaped = '&lt;card type="inline" name="image" value="data:%7B%22src%22%3A%22http%3A%2F%2F127.0.0.1%3A19876%2Fquick-notes%2F942bc3ee%2F1795168158555_c41feec8.gif%22%2C%22width%22%3A144%2C%22height%22%3A85%7D"&gt;目录栏展开是加了动效吗？';

  it("还原成图片卡：媒体节点 + 后续文字仍是段落，不再出现整段标记", () => {
    const nodes = parseQuickNotePreview(`<p data-lake-id="p1" id="p1" class="ne-p"><span>${escaped}</span></p>`);
    expect(nodes.some((node) => node.kind === "media")).toBe(true);
    const media = nodes.find((node) => node.kind === "media") as { filename: string | null; cardName: string };
    expect(media.cardName).toBe("image");
    expect(media.filename).toBe("1795168158555_c41feec8.gif");
    // 文字部分保留（且不含 <card 标记）
    const text = nodes.filter((node) => node.kind === "paragraph")
      .flatMap((node) => (node as { runs: Array<{ text: string }> }).runs.map((run) => run.text))
      .join("");
    expect(text).toContain("目录栏展开是加了动效吗");
    expect(text).not.toContain("card");
    expect(text).not.toContain("data:");
  });

  it("列表项里的实体化卡片：必须渲染成 media（不再只留文字）", () => {
    const body = `<ul list="u1"><li data-lake-id="l1" id="l1"><span>${escaped}</span></li></ul>`;
    const nodes = parseQuickNotePreview(body);
    const list = nodes[0] as { kind: "list"; items: Array<{ parts: Array<{ kind: string }> }> };
    expect(list.kind).toBe("list");
    // 261218 方案 A：旧期望「只留文字」放过了退化 —— 列表项里的卡片必须与段落一样产出 media。
    expect(list.items[0].parts.some((part) => part.kind === "media")).toBe(true);
    const all = JSON.stringify(nodes);
    expect(all).not.toContain("data:%7B");
    expect(all).not.toContain("&lt;card");
  });

  it("不带 name= 的 &lt;card&gt; 原样保留（不误判成卡片）", () => {
    const nodes = parseQuickNotePreview('<p class="ne-p"><span>这里写 &lt;card&gt; 只是举例</span></p>');
    // 预览会把实体解码成可见文字（<card> 本身），但不变成媒体节点
    expect(JSON.stringify(nodes)).toContain("这里写 <card> 只是举例");
    expect(nodes.some((node) => node.kind === "media")).toBe(false);
  });
});
/**
 * 261218 方案 A：列表项内联图片卡（真实用户现场）。
 * 真实 qnote 第 3 个待办项 = checkbox + span + <card image>（image value 编码后 711 字符）：
 * 旧 parseListItems 只 parsePreviewRuns 整段 li，而 parsePreviewRuns 用 slice(lt, lt+400) 限窗
 * ⇒ 长卡开标签匹配失败、整段 markup 变文字（超长链接）；短卡则被静默丢掉。
 * fixture 按真实 qnote 原样内联（不读生产数据文件）。
 */
describe("列表项内联媒体卡（261218 方案 A）", () => {
  const LONG_IMAGE_VALUE = "data:" + encodeURIComponent(JSON.stringify({
    src: "http://127.0.0.1:19876/quick-notes/54aea0af-8afc-4dc0-a7d4-18ec48ecd78a/1797586503148_83baac9e.png",
    taskId: "u6fbee8e5-1899-4b70-8709-bfb59b2292c", clientId: "u6e506d68-9bd2-4", originalType: "binary",
    width: 851, height: 212, linkTarget: "_blank", name: "1797586503148_83baac9e.png", size: 70032,
    from: "paste", originWidth: 1702, originHeight: 424, ratio: 1, status: "done", style: "none",
    showTitle: false, title: "", rotation: 0, crop: [0, 0, 1, 1], id: "ubce2b167",
  }));
  const TEXT = "文档表格视图，需要和多维表能力保持一致，能粘贴图片，其他的也要对齐。";
  const longCardBody = `<ul list="ua6000de7" class="lake-list"><li fid="ub5779d8c" data-lake-id="u817ac0e9" id="u817ac0e9" class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:true"></card><span data-lake-id="ucce7dda1" id="ucce7dda1">${TEXT}</span><card type="inline" name="image" value="${LONG_IMAGE_VALUE}"></card></li></ul>`;

  it("真实 711 字符长卡：li 的 parts = [text, media]（旧实现整段变文字）", () => {
    expect(LONG_IMAGE_VALUE.length).toBeGreaterThan(400); // 超过旧 parsePreviewRuns 的 400 字符限窗
    const nodes = parseQuickNotePreview(longCardBody);
    expect(nodes).toEqual([{
      kind: "list", ordered: false, depth: 0,
      items: [{
        parts: [
          { kind: "text", runs: [{ text: TEXT }] },
          { kind: "media", cardName: "image", filename: "1797586503148_83baac9e.png", label: "1797586503148_83baac9e.png", width: 851, height: 212 },
        ],
        task: true, checked: true, checkboxIndex: 0,
      }],
    }]);
    const serialized = JSON.stringify(nodes);
    expect(serialized).not.toContain("data:%7B");
    expect(serialized).not.toContain("<card");
    expect(hasUnsupportedNodes(nodes)).toBe(false);
  });

  it("多待办项：含图项仍保留自己的 checkboxIndex（序号按原顺序）", () => {
    const body = `<ul class="lake-list">`
      + `<li class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:false"></card><span>甲</span></li>`
      + `<li class="lake-list-node lake-list-task"><card type="inline" name="checkbox" value="data:false"></card><span>乙</span><card type="inline" name="image" value="${LONG_IMAGE_VALUE}"></card></li>`
      + `</ul>`;
    const list = parseQuickNotePreview(body)[0] as { kind: "list"; items: Array<{ checkboxIndex?: number; parts: Array<{ kind: string }> }> };
    expect(list.items.map((item) => item.checkboxIndex)).toEqual([0, 1]);
    expect(list.items[1].parts.map((part) => part.kind)).toEqual(["text", "media"]);
  });

  it("行内未知卡仍产 unsupported ⇒ hasUnsupportedNodes 递归到列表项（触发内核兜底）", () => {
    const body = `<ul class="lake-list"><li class="lake-list-node"><span>前</span><card type="inline" name="calendar" value="data:%7B%7D"></card></li></ul>`;
    const nodes = parseQuickNotePreview(body);
    const list = nodes[0] as { kind: "list"; items: Array<{ parts: Array<{ kind: string }> }> };
    expect(list.items[0].parts.map((part) => part.kind)).toEqual(["text", "unsupported"]);
    expect(hasUnsupportedNodes(nodes)).toBe(true);
  });

  it("标题里的行内卡也拆开：heading 文字 + media 兄弟节点（不落成文字）", () => {
    const nodes = parseQuickNotePreview(`<h2 data-lake-id="h" id="h"><span>看图</span><card type="inline" name="image" value="data:${encodeURIComponent(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/q1/a.png" }))}"></card></h2>`);
    expect(nodes).toEqual([
      { kind: "heading", level: 2, runs: [{ text: "看图" }] },
      { kind: "media", cardName: "image", filename: "a.png", label: null },
    ]);
  });

  it("引用里的行内卡同样按 media 解析（递归 parseQuickNotePreview）", () => {
    const nodes = parseQuickNotePreview(`<blockquote><p><span>引用文字</span><card type="inline" name="image" value="data:${encodeURIComponent(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/q1/b.png" }))}"></card></p></blockquote>`);
    expect(nodes).toEqual([{ kind: "quote", nodes: [
      { kind: "paragraph", runs: [{ text: "引用文字" }] },
      { kind: "media", cardName: "image", filename: "b.png", label: null },
    ] }]);
  });

  it("parsePreviewRuns 防漏：长 <card> 开标签不再原样落进文字（400 字符限窗回归）", () => {
    const runs = parsePreviewRuns(`<span>前文</span><card type="inline" name="image" value="${LONG_IMAGE_VALUE}"></card><span>后文</span>`);
    expect(runs).toEqual([{ text: "前文" }, { text: "后文" }]);
    expect(JSON.stringify(runs)).not.toContain("data:%7B");
    expect(JSON.stringify(runs)).not.toContain("<card");
  });
});
describe("图片卡显示尺寸（261121：拖动缩小后预览不再留大空白）", () => {
  it("卡片 width/height 进 media 节点；无尺寸的老卡不带字段（回落资源元数据）", () => {
    const card = (value: string) => `<p class="ne-p"><card type="inline" name="image" value="data:${encodeURIComponent(value)}"></card></p>`;
    const resized = parseQuickNotePreview(card(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/n/a.png", width: 144, height: 85 })));
    expect(resized[0]).toMatchObject({ kind: "media", cardName: "image", width: 144, height: 85 });
    const legacy = parseQuickNotePreview(card(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/n/b.png" })));
    expect(legacy[0]).toMatchObject({ kind: "media" });
    expect((legacy[0] as { width?: number }).width).toBeUndefined();
  });

  it("非法尺寸（0 / 负数 / 字符串）不落字段", () => {
    const card = (value: string) => `<p class="ne-p"><card type="inline" name="image" value="data:${encodeURIComponent(value)}"></card></p>`;
    for (const bad of [{ width: 0, height: 0 }, { width: -3, height: 10 }, { width: "144", height: 85 }]) {
      const nodes = parseQuickNotePreview(card(JSON.stringify({ src: "http://127.0.0.1:19876/quick-notes/n/c.png", ...bad })));
      expect((nodes[0] as { width?: number }).width).toBeUndefined();
    }
  });
});
describe("首块媒体判定（261122 真机：列表卡封面把图片提到标题上方，正文顺序反了）", () => {
  const card = (name: string, value = "{}") => `<card type="inline" name="${name}" value="data:${encodeURIComponent(value)}"></card>`;

  it("文字在前、图片在后 ⇒ false（不画封面，图片留在正文原位）", () => {
    const body = `<p class="ne-p"><span>测试标题</span></p>${card("image", JSON.stringify({ src: "a.png" }))}`;
    expect(quickNoteStartsWithMedia(body)).toBe(false);
  });

  it("图片卡第一 ⇒ true", () => {
    expect(quickNoteStartsWithMedia(card("image", JSON.stringify({ src: "a.png" })) + `<p class="ne-p"><span>后文</span></p>`)).toBe(true);
  });

  it("转义卡片（&lt;card …&gt;）与裸 <img> 也按首块判定", () => {
    // 真实形态：textContent 被当成 HTML 渲染后只剩 &lt;/&gt; 转义，引号原样（见 restoreEscapedCards）。
    const escaped = '&lt;card type="inline" name="image" value="data:%7B%7D"&gt;&lt;/card&gt;<p>x</p>';
    expect(quickNoteStartsWithMedia(escaped)).toBe(true);
    // 裸 <img> 在段首也算首块媒体（早期粘贴产物）；文字段在前的 <p><img></p> 属于段落内容，不画封面。
    expect(quickNoteStartsWithMedia('<img src="a.png"><p>x</p>')).toBe(true);
    expect(quickNoteStartsWithMedia('<p>x</p><img src="a.png">')).toBe(false);
  });

  it("空正文 / 纯文字 ⇒ false", () => {
    expect(quickNoteStartsWithMedia("")).toBe(false);
    expect(quickNoteStartsWithMedia(null)).toBe(false);
    expect(quickNoteStartsWithMedia('<p class="ne-p"><span>只有文字</span></p>')).toBe(false);
  });
});
