// @vitest-environment jsdom
/**
 * AI 写作输入卡（261116 chat-demo 定稿）交互：
 * ① 提示词库点卡片直接写入输入框（261110 定稿的既有能力，不许被造型改写弄丢）；
 * ② 底部一行：深度思考药丸（默认开、可关）+ 提示词 / 请选择文档药丸；
 * ③ 添加附件：对话写作 = 菜单（文档资产图片 / 本机文件）；多文档 = 只开所选文档选图器；
 * ④ 生成中同格变停止（红底圆形），且忙态禁用深度思考。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ listNoteImageAssets: vi.fn(), listAllNoteImages: vi.fn(), listQuickNotes: vi.fn(async () => []), openImagePreview: vi.fn() }));
vi.mock("../../lib/native", () => ({ native: { listNoteImageAssets: h.listNoteImageAssets, listAllNoteImages: h.listAllNoteImages, listQuickNotes: h.listQuickNotes } }));
vi.mock("../editor/imagePreview", () => ({ openImagePreview: h.openImagePreview }));

import { AiComposer } from "./AiComposer";
import { AI_WRITING_PROMPT_CARDS } from "./aiWritingPrompts";
import type { TreeNode } from "../../lib/types";

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;

// jsdom 没有 ResizeObserver（浮层定位 hook 会用到）：与其它 render 用例同一份最小桩。
class ResizeObserverStub {
  observe() { /* noop */ }
  unobserve() { /* noop */ }
  disconnect() { /* noop */ }
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub;

const flush = (ms = 20) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

interface RenderOptions {
  input?: string;
  promptText?: string | null;
  busy?: boolean;
  thinking?: boolean;
  mode?: "chat" | "docs";
  docRefs?: Array<{ kind: "note" | "quick-note"; id: string; title: string }>;
  treeNodes?: TreeNode[];
  attachRefs?: Array<{ noteId: string; filename: string; name?: string } | { kind: "local"; token: string; name: string; size: number; mimeType: string; pages?: number }>;
  thinkingUnsupported?: boolean;
  model?: string;
  modelOptions?: string[];
  modelListLoading?: boolean;
  onLoadModels?: () => void;
  onSelectModel?: (model: string) => void;
  onOpenSettings?: () => void;
  attachRestoreHint?: boolean;
  focusSignal?: number;
  onAddAttachments?: (refs: readonly unknown[]) => void;
  onRemoveAttachment?: (asset: unknown) => void;
  onPickLocalFiles?: () => void;
  onPasteImages?: (files: File[]) => void;
}

async function renderComposer(options: RenderOptions = {}) {
  const { input = "", promptText = null, busy = false, mode = "chat", attachRefs = [], docRefs = [], treeNodes = [], thinkingUnsupported = false, model, modelOptions, modelListLoading = false, onLoadModels, onSelectModel, onOpenSettings, attachRestoreHint = false, focusSignal, onAddAttachments = vi.fn(), onRemoveAttachment = vi.fn(), onPickLocalFiles = vi.fn(), onPasteImages = vi.fn() } = options;
  /** 允许用例显式传 thinking: undefined（= 供应商不支持思考）；未传属性才默认 true。 */
  const thinking = "thinking" in options ? options.thinking : true;
  const onInput = vi.fn();
  const onSetPrompt = vi.fn();
  const onThinkingChange = vi.fn();
  const onSend = vi.fn();
  const onStop = vi.fn();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(
      <AiComposer
        mode={mode}
        input={input}
        busy={busy}
        promptText={promptText}
        docRefs={docRefs}
        attachRefs={attachRefs}
        treeNodes={treeNodes}
        thinking={thinking}
        thinkingUnsupported={thinkingUnsupported}
        model={model}
        modelOptions={modelOptions}
        modelListLoading={modelListLoading}
        onLoadModels={onLoadModels}
        onSelectModel={onSelectModel}
        onOpenSettings={onOpenSettings}
        attachRestoreHint={attachRestoreHint}
        focusSignal={focusSignal}
        onInput={onInput}
        onSend={onSend}
        onStop={onStop}
        onThinkingChange={onThinkingChange}
        onSetPrompt={onSetPrompt}
        onSetDocRefs={() => {}}
        onAddAttachments={onAddAttachments}
        onRemoveAttachment={onRemoveAttachment}
        onPickLocalFiles={onPickLocalFiles}
        onPasteImages={onPasteImages}
      />,
    );
  });
  return { onInput, onSetPrompt, onThinkingChange, onSend, onStop, onAddAttachments, onRemoveAttachment, onPickLocalFiles, onPasteImages, onLoadModels, onSelectModel, onOpenSettings };
}

function buttonByLabel(label: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>('button[aria-label="' + label + '"]');
}

function clickPromptTool(): void {
  const tool = [...document.querySelectorAll("button")].find((b) => (b.textContent || "").includes("提示词"));
  expect(tool).toBeTruthy();
  tool!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

function clickCard(title: string): void {
  const card = [...document.querySelectorAll('[role="menuitem"]')].find((b) => (b.textContent || "").includes(title));
  expect(card, "提示词卡片：" + title).toBeTruthy();
  card!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
}

afterEach(() => {
  act(() => { root?.unmount(); });
  host?.remove();
  root = null;
});

describe("AiComposer · 底部一行（261116 chat-demo）", () => {
  it("深度思考药丸：默认开（is-on + aria-pressed），点击可关", async () => {
    const { onThinkingChange } = await renderComposer({ thinking: true });
    const pill = buttonByLabel("深度思考")!;
    expect(pill).toBeTruthy();
    expect(pill.className).toContain("ln-pill");
    expect(pill.className).toContain("is-on");
    expect(pill.getAttribute("aria-pressed")).toBe("true");
    expect(pill.textContent).toContain("深度思考");
    pill.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    expect(onThinkingChange).toHaveBeenCalledWith(false);
  });

  it("深度思考关闭态：没有 is-on，aria-pressed=false", async () => {
    const { onThinkingChange } = await renderComposer({ thinking: false });
    const pill = buttonByLabel("深度思考")!;
    expect(pill.className).not.toContain("is-on");
    expect(pill.getAttribute("aria-pressed")).toBe("false");
    pill.click();
    expect(onThinkingChange).toHaveBeenCalledWith(true);
  });

  it("提示词药丸：仍是右下角弹层的锚（点击后出现提示词卡片）", async () => {
    await renderComposer();
    expect(document.querySelectorAll('[role="menuitem"]').length).toBe(0);
    await act(async () => { clickPromptTool(); });
    await flush();
    expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0);
  });

  it("docs 模式才有「请选择文档」药丸；chat 模式没有", async () => {
    await renderComposer({ mode: "docs" });
    expect([...document.querySelectorAll(".ln-pill")].some((b) => (b.textContent || "").includes("请选择文档"))).toBe(true);
    act(() => { root!.unmount(); });
    host.remove();
    await renderComposer({ mode: "chat" });
    expect([...document.querySelectorAll(".ln-pill")].some((b) => (b.textContent || "").includes("请选择文档"))).toBe(false);
  });

  it.each(["chat", "docs"] as const)("%s 无资料即可选择两种附件来源", async (mode) => {
    h.listAllNoteImages.mockResolvedValue({ items: [], hasMore: false, scannedNotes: 0, totalNotes: 0 });
    const { onPickLocalFiles } = await renderComposer({ mode });
    const attach = buttonByLabel("添加附件")!;
    expect(attach.disabled).toBe(false);
    expect(attach.getAttribute("aria-expanded")).toBe("false");
    act(() => { attach.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    await flush();
    expect(attach.getAttribute("aria-expanded")).toBe("true");
    expect(document.body.textContent).toContain("从文档里选附件");
    expect(document.body.textContent).toContain("从电脑选择文件");
    const local = [...document.querySelectorAll("button")].find((b) => (b.textContent || "").includes("从电脑选择文件"))!;
    act(() => { local.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(onPickLocalFiles).toHaveBeenCalledTimes(1);
  });

  it("PDF 本机附件 chip：文件类型图标 + 「大小 / N 页」（复用现有 chip，不新增节点）", async () => {
    const ref = { kind: "local" as const, token: "loc-pdf", name: "report.pdf", size: 1024, mimeType: "application/pdf", pages: 3 };
    await renderComposer({ attachRefs: [ref] });
    const chip = document.querySelector(".aiw-attach-chip")!;
    expect(chip.textContent).toContain("report.pdf");
    expect(chip.textContent).toContain("1.0 KB / 3 页");
    // 复用 FileKindIcon（PDF 类型图标为文件页图标），不新增图标组件
    expect(chip.querySelector(".bt-file-icon--pdf")).toBeTruthy();
  });

  it("已挂附件 = 缩略图 chip + 单删（删除回调带原引用）", async () => {
    const ref = { noteId: "note-1", filename: "a.png", name: "a.png" };
    const { onRemoveAttachment } = await renderComposer({ attachRefs: [ref] });
    const chip = document.querySelector(".aiw-attach-chip");
    expect(chip).toBeTruthy();
    expect(chip!.querySelector("img")?.getAttribute("src")).toContain("note-1/a.png");
    const remove = buttonByLabel("移除附件：a.png")!;
    act(() => { remove.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(onRemoveAttachment).toHaveBeenCalledWith(ref);
  });

  it("已选图片 chip 可点开大图：传全尺寸档（不带 w）且定位到该张", async () => {
    h.openImagePreview.mockReset();
    const a = { noteId: "n1", filename: "a.png" };
    const b = { noteId: "n1", filename: "b.png" };
    await renderComposer({ attachRefs: [a, b] });
    const previews = [...document.querySelectorAll<HTMLButtonElement>(".aiw-attach-chip__preview")];
    expect(previews.length).toBe(2);
    act(() => { previews[1].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(h.openImagePreview).toHaveBeenCalledTimes(1);
    const [images, index] = h.openImagePreview.mock.calls[0];
    expect(index).toBe(1);
    expect(images.length).toBe(2);
    expect(String(images[1].src)).not.toContain("w=");
    expect(String(images[0].src)).toContain("/n1/a.png");
  });

  it("本机图片附件：chips 显示缩略图（/ai-local/token?w=128）且可点开大图（全尺寸档）", async () => {
    h.openImagePreview.mockReset();
    const local = { kind: "local" as const, token: "loc-1", name: "cat.png", size: 2048, mimeType: "image/png" };
    await renderComposer({ attachRefs: [local] });
    const thumb = document.querySelector<HTMLImageElement>(".aiw-attach-chip__preview img");
    expect(thumb).toBeTruthy();
    expect(thumb!.getAttribute("src")).toContain("/ai-local/loc-1");
    expect(thumb!.getAttribute("src")).toContain("w=128");
    const preview = document.querySelector<HTMLButtonElement>(".aiw-attach-chip__preview")!;
    act(() => { preview.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(h.openImagePreview).toHaveBeenCalledTimes(1);
    const [images, index] = h.openImagePreview.mock.calls[0];
    expect(index).toBe(0);
    expect(String(images[0].src)).toContain("/ai-local/loc-1");
    expect(String(images[0].src)).not.toContain("w=");
  });

  it("发送 = 圆形主色按钮；忙态同格变停止（红底圆形），且深度思考被禁用", async () => {
    await renderComposer({ busy: false, input: "", thinking: true });
    const send = buttonByLabel("发送")!;
    expect(send).toBeTruthy();
    expect(send.className).toContain("aiw-send-circle");
    expect(send.className).not.toContain("aiw-send-circle--stop");
    // 空输入不可发送（disabled 45% 由 CSS 的 --lake-disabled-opacity 给）
    expect(send.disabled).toBe(true);
    expect(buttonByLabel("停止生成")).toBeNull();

    act(() => { root!.unmount(); });
    host.remove();
    await renderComposer({ busy: true, input: "写点什么", thinking: true });
    const stop = buttonByLabel("停止生成")!;
    expect(stop).toBeTruthy();
    expect(stop.className).toContain("aiw-send-circle");
    expect(stop.className).toContain("aiw-send-circle--stop");
    expect(buttonByLabel("发送")).toBeNull();
    // 忙态不让改档（避免半途换 thinking 造成同一会话两种请求）
    expect(buttonByLabel("深度思考")!.disabled).toBe(true);
    // 旧的「↩ 发送」提示已随 chat-demo 造型移除
    expect(document.querySelector(".aiw-composer__hint")).toBeNull();
  });
});

describe("AiComposer · 生成中的「停止」（261111 用户报错位/颜色）", () => {
  it("停止按钮是圆形、居中、图标不被 gap 推偏（文案为空）", async () => {
    await renderComposer({ busy: true });
    const stop = buttonByLabel("停止生成")!;
    expect(stop.className).toContain("aiw-send-circle--stop");
    expect((stop.textContent || "").trim()).toBe("");
  });
});

describe("AiComposer · 提示词库点卡片直接写入输入框", () => {
  it("空输入：点卡片 ⇒ 完整提示词进入输入框，并清掉旧 chip", async () => {
    const { onInput, onSetPrompt } = await renderComposer({ input: "" });
    await act(async () => { clickPromptTool(); });
    await flush();
    await act(async () => { clickCard(AI_WRITING_PROMPT_CARDS[0].title); });
    await flush();
    expect(onInput).toHaveBeenCalledTimes(1);
    expect(onInput).toHaveBeenCalledWith(AI_WRITING_PROMPT_CARDS[0].prompt);
    expect(onSetPrompt).toHaveBeenCalledWith(null);
  });

  it("已有文字：换行追加，不覆盖用户已输入的内容", async () => {
    const { onInput } = await renderComposer({ input: "这是我已经写的内容" });
    await act(async () => { clickPromptTool(); });
    await flush();
    await act(async () => { clickCard(AI_WRITING_PROMPT_CARDS[1].title); });
    await flush();
    expect(onInput).toHaveBeenCalledWith("这是我已经写的内容\n" + AI_WRITING_PROMPT_CARDS[1].prompt);
  });

  it("输入卡控件仍是 kit 原语（药丸/圆钮之外不新造按钮视觉）", async () => {
    await renderComposer({ promptText: AI_WRITING_PROMPT_CARDS[0].prompt });
    // 提示词 chip 的关闭钮 = .ln-iconbtn 原语
    const close = buttonByLabel("移除提示词");
    expect(close?.className).toContain("ln-iconbtn");
  });

  it("点击后面板关闭（不再停留在打开态）", async () => {
    await renderComposer();
    await act(async () => { clickPromptTool(); });
    await flush();
    expect(document.querySelectorAll('[role="menuitem"]').length).toBeGreaterThan(0);
    await act(async () => { clickCard(AI_WRITING_PROMPT_CARDS[0].title); });
    await flush();
    // 261208 D1：菜单关闭后有 150ms 退场相位（.is-leaving）才真正卸载 ⇒ 等它播完再断言"没了"。
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
    expect(document.querySelectorAll('[role="menuitem"]').length).toBe(0);
  });
});

describe("AiComposer · 粘贴图片（第三方剪贴板）", () => {
  it("粘贴 image/* → 拦截默认并回传 File[]（纯文本粘贴不受影响）", async () => {
    const file = new File([new Uint8Array([137, 80, 78, 71])], "粘贴截图.png", { type: "image/png" });
    const { onPasteImages } = await renderComposer();
    const area = document.querySelector("textarea")!;
    const imageEvent = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(imageEvent, "clipboardData", {
      value: { items: [{ kind: "file", type: "image/png", getAsFile: () => file }] },
    });
    act(() => { area.dispatchEvent(imageEvent); });
    expect(onPasteImages).toHaveBeenCalledWith([file]);
    expect(imageEvent.defaultPrevented).toBe(true);

    const textEvent = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(textEvent, "clipboardData", {
      value: { items: [{ kind: "string", type: "text/plain", getAsFile: () => null }] },
    });
    act(() => { area.dispatchEvent(textEvent); });
    expect(onPasteImages).toHaveBeenCalledTimes(1);
    expect(textEvent.defaultPrevented).toBe(false);
  });
});

describe("AiComposer · A4 已选资料 chip 可展开", () => {
  const treeNodes = [
    { id: "nb1", parentId: null, nodeType: "notebook", title: "产品笔记", noteFileId: null },
    { id: "t1", parentId: "nb1", nodeType: "note", title: "需求文档", noteFileId: "n1" },
    { id: "t2", parentId: "nb1", nodeType: "note", title: "项目复盘", noteFileId: "n2" },
  ] as unknown as TreeNode[];
  const docRefs = [
    { kind: "note" as const, id: "n1", title: "需求文档：一个非常非常长的标题用来验证单行省略" },
    { kind: "quick-note" as const, id: "q1", title: "一条小记" },
  ];

  it("点击「N 篇文档」chip 展开：类型图标 / 标题 / 篇数 / 所在笔记本 + 更换文档（输入阶段不显示字数截断）", async () => {
    await renderComposer({ mode: "docs", docRefs, treeNodes });
    const chip = document.querySelector(".aiw-doc-chip")!;
    expect(chip.textContent).toContain("2 篇文档");
    expect(document.querySelector(".aiw-docs")).toBeNull();
    const toggle = document.querySelector<HTMLButtonElement>(".aiw-doc-chip__toggle")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => { toggle.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    await flush();
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    const pop = document.querySelector(".aiw-docs")!;
    expect(pop).toBeTruthy();
    expect(pop.textContent).toContain("2 篇");
    expect(pop.textContent).toContain("需求文档：一个非常非常长的标题用来验证单行省略");
    expect(pop.textContent).toContain("产品笔记");
    expect(pop.textContent).toContain("一条小记");
    expect(pop.textContent).toContain("小记");
    expect(pop.querySelectorAll(".aiw-docs__row").length).toBe(2);
    // 长标题省略走 kit .ln-ellipsis；类型图标是既有 lucide（文档 FileText / 小记 Feather）
    expect(pop.querySelector(".aiw-docs__name")!.className).toContain("ln-ellipsis");
    expect(pop.querySelectorAll(".aiw-docs__icon").length).toBe(2);
    // 输入阶段只展示现有数据，没有字数 / 截断宣传
    expect(pop.textContent).not.toContain("字");
    expect(pop.textContent).not.toContain("截断");

    const replace = [...pop.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "更换文档")!;
    await act(async () => { replace.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    await flush(260);
    expect(document.querySelector(".aiw-docs")).toBeNull();
    expect(document.body.textContent).toContain("快捷选择文档组");
  });

  it("chat 模式不渲染资料 chip（纯对话判据 = caps.docs）", async () => {
    await renderComposer({ mode: "chat", docRefs, treeNodes });
    expect(document.querySelector(".aiw-doc-chip")).toBeNull();
    expect(document.querySelector(".aiw-docs")).toBeNull();
  });
});

describe("AiComposer · 261231 第三轮模型选择器（右侧发送组、附件左侧）", () => {
  const modelButton = (): HTMLButtonElement | null => document.querySelector<HTMLButtonElement>(".aiw-model-pill");
  const modelMenu = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="menu"][aria-label="选择模型"]');
  const openModelMenu = async () => {
    await act(async () => { modelButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    await flush();
  };

  it("模型药丸在右侧发送组、附件左侧（不在提示词后）；左组 = 深度思考 → 提示词 → 请选择文档；文本=当前模型名 + 下拉箭头；A6 只读行已移除", async () => {
    const onSelectModel = vi.fn();
    const onLoadModels = vi.fn();
    const onOpenSettings = vi.fn();
    await renderComposer({
      mode: "docs", thinking: true, model: "deepseek-v4-pro",
      modelOptions: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat"],
      onSelectModel, onLoadModels, onOpenSettings,
    });
    // A6 只读行（底部第二行）已移除：不再有 .aiw-composer__meta / .aiw-provider
    expect(document.querySelector(".aiw-composer__meta")).toBeNull();
    expect(document.querySelector(".aiw-provider")).toBeNull();
    const labelOf = (button: HTMLButtonElement) => button.getAttribute("aria-label") || (button.textContent ?? "").trim();
    const tools = [...document.querySelectorAll<HTMLButtonElement>(".aiw-composer__tools > button")];
    expect(tools.map(labelOf)).toEqual(["深度思考", "提示词", "请选择文档"]);
    const send = [...document.querySelectorAll<HTMLButtonElement>(".aiw-composer__send > button")];
    expect(send.map(labelOf)).toEqual(["模型：deepseek-v4-pro", "添加附件", "发送"]);
    const pill = modelButton()!;
    expect(send[0]).toBe(pill); // 模型药丸 = 右侧发送组第一个（附件与发送在它之后）
    expect(pill.closest(".aiw-composer__tools")).toBeNull(); // 不再留在「提示词」后
    expect(pill.nextElementSibling?.getAttribute("aria-label")).toBe("添加附件");
    expect(pill.className).toContain("ln-pill");
    expect(pill.textContent).toContain("deepseek-v4-pro");
    // 模型名走 ln-ellipsis（超长省略、不换行）；下拉箭头固定在尾部
    expect(pill.querySelector(".aiw-model-pill__name")?.className).toContain("ln-ellipsis");
    expect(pill.querySelector(".aiw-model-pill__chevron")).toBeTruthy();
    expect(pill.getAttribute("title")).toContain("默认模型在设置");
    expect(pill.disabled).toBe(false);
    // 仍在底部控制行同一行（不新起行）
    expect(document.querySelectorAll(".aiw-composer__bar").length).toBe(1);
    expect(document.querySelector(".aiw-composer__bar")?.contains(pill)).toBe(true);
    expect(tools[tools.length - 1].compareDocumentPosition(pill) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("点击打开既有 Overlay 菜单：懒加载触发、同供应商选项 + 选中勾、选中回调并关菜单；底部「管理模型…」进设置", async () => {
    const onSelectModel = vi.fn();
    const onLoadModels = vi.fn();
    const onOpenSettings = vi.fn();
    await renderComposer({
      model: "deepseek-v4-pro",
      modelOptions: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat"],
      modelListLoading: true,
      onSelectModel, onLoadModels, onOpenSettings,
    });
    await openModelMenu();
    expect(onLoadModels).toHaveBeenCalledTimes(1);
    const menu = modelMenu()!;
    expect(menu).toBeTruthy();
    expect(menu.className).toContain("ln-menu");
    expect(menu.className).toContain("aiw-models");
    expect(menu.textContent).toContain("正在获取模型列表…");
    expect(menu.textContent).toContain("默认模型在设置");
    const items = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
    expect(items.map((item) => (item.textContent ?? "").trim())).toEqual(["deepseek-flash", "deepseek-v4-pro", "deepseek-chat"]);
    expect(items.map((item) => item.getAttribute("aria-checked"))).toEqual(["false", "true", "false"]);
    expect(items[1].className).toContain("is-selected");
    expect(items[1].querySelector(".aiw-models__check")).toBeTruthy();
    expect(items[0].querySelector(".aiw-models__check")).toBeNull();

    // 选一项：只回调 + 关菜单（不自动发送；不改设置）
    await act(async () => { items[0].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(onSelectModel).toHaveBeenCalledTimes(1);
    expect(onSelectModel).toHaveBeenCalledWith("deepseek-flash");
    await flush(250);
    expect(modelMenu()).toBeNull();

    // 再开 → 底部管理模型…进设置
    await openModelMenu();
    const management = [...modelMenu()!.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find((item) => (item.textContent ?? "").includes("管理模型"));
    expect(management).toBeTruthy();
    expect(modelMenu()!.querySelector(".context-menu-sep")).toBeTruthy();
    await act(async () => { management!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
    await flush(250);
    expect(modelMenu()).toBeNull();
  });

  it("选项始终包含当前模型（即使列表缺省）；不可用 / 忙碌时禁用；无 onSelectModel 的旧调用不渲染药丸", async () => {
    // 当前值不在 controller 给的列表里也补进来
    await renderComposer({ model: "custom-model", modelOptions: ["static-a"], onSelectModel: vi.fn() });
    await openModelMenu();
    expect([...document.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].map((item) => (item.textContent ?? "").trim())).toEqual(["static-a", "custom-model"]);
    act(() => { root!.unmount(); });
    host.remove();

    // 未配置模型（model 为空）⇒ 禁用药丸 + 文案「未配置模型」
    await renderComposer({ model: "", onSelectModel: vi.fn() });
    const unconfigured = modelButton()!;
    expect(unconfigured.textContent).toContain("未配置模型");
    expect(unconfigured.disabled).toBe(true);
    act(() => { root!.unmount(); });
    host.remove();

    // 生成中 ⇒ 禁用（与深度思考同口径）；点击不打开菜单
    const onLoadModels = vi.fn();
    await renderComposer({ busy: true, model: "deepseek-v4-pro", modelOptions: ["deepseek-v4-pro"], onLoadModels, onSelectModel: vi.fn() });
    expect(modelButton()!.disabled).toBe(true);
    await openModelMenu();
    expect(modelMenu()).toBeNull();
    expect(onLoadModels).not.toHaveBeenCalled();
    act(() => { root!.unmount(); });
    host.remove();

    // 旧调用（未传 onSelectModel）：不渲染模型药丸、不新增行；未传 thinkingUnsupported 不支持提示也不出现
    await renderComposer({ model: "deepseek-v4-pro" });
    expect(modelButton()).toBeNull();
    act(() => { root!.unmount(); });
    host.remove();
    await renderComposer();
    expect(modelButton()).toBeNull();
    expect(document.querySelector(".aiw-composer__meta")).toBeNull();
  });

  it("当前供应商不支持思考：保留禁用的深度思考药丸 + 原因；支持时是正常开关", async () => {
    await renderComposer({ thinking: undefined, thinkingUnsupported: true });
    const pill = buttonByLabel("深度思考（当前供应商不支持）")!;
    expect(pill).toBeTruthy();
    expect(pill.disabled).toBe(true);
    expect(pill.getAttribute("title")).toBe("当前供应商不支持深度思考");
    act(() => { root!.unmount(); });
    host.remove();
    await renderComposer({ thinking: true, thinkingUnsupported: true });
    expect(buttonByLabel("深度思考")).toBeTruthy();
    expect(buttonByLabel("深度思考（当前供应商不支持）")).toBeNull();
  });
});

describe("AiComposer · A1 草稿附件提示 + A5 聚焦", () => {
  it("attachRestoreHint=true 显示「请重新添加附件」；默认不显示", async () => {
    await renderComposer({ attachRestoreHint: true });
    expect(document.querySelector(".aiw-draft-hint")?.textContent).toContain("请重新添加附件");
    act(() => { root!.unmount(); });
    host.remove();
    await renderComposer({ attachRestoreHint: false });
    expect(document.querySelector(".aiw-draft-hint")).toBeNull();
  });

  it("focusSignal 变化后聚焦输入框并把光标放到末尾（快捷改写/追问写入后可继续改）", async () => {
    await renderComposer({ input: "已有草稿", focusSignal: 1 });
    const area = document.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(document.activeElement).toBe(area);
    expect(area.selectionStart).toBe(4);
    expect(area.selectionEnd).toBe(4);
  });
});
