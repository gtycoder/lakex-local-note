// @vitest-environment jsdom
/**
 * AI 写作操作条：「复制为 Lake」（261110 需求 #3）。
 *
 * 用户原话：「AI 写作所有的输出提供转为 lake 的功能，类似文档的 AI 弹窗里的输出。」
 * 口径与文档 AI 弹窗一致：**每条**助手回答（有 content 时）都带按钮、lake 文字徽标、
 * 成功勾 1200ms 后复原，流式中不出现。
 */
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AiWritingMessage } from "../../core/aiWriting";
import type { AiWritingStream } from "./useAiWriting";
import { AiMessageView, type AiMessageViewProps } from "./AiMessageView";

const previewMock = vi.hoisted(() => ({ openImagePreview: vi.fn() }));
vi.mock("../editor/imagePreview", () => ({ openImagePreview: previewMock.openImagePreview }));

// jsdom 没有 ResizeObserver（A10 重试确认气泡的 usePopoverPosition 会用到）。
class ResizeObserverStub { observe() { /* noop */ } unobserve() { /* noop */ } disconnect() { /* noop */ } }
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverStub;

const MESSAGE: AiWritingMessage = {
  id: "m1",
  conversationId: "c1",
  role: "assistant",
  content: "## 标题\n\n正文一段。",
  reasoning: null,
  durationMs: 1200,
  stopped: false,
  error: null,
  sortOrder: 1,
  createdAt: "2026-11-10T00:00:00.000Z",
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot> | null = null;

function props(overrides: Partial<AiMessageViewProps> = {}): AiMessageViewProps {
  return {
    message: { ...MESSAGE },
    stream: null,
    busy: false,
    onRegenerate: vi.fn(),
    onEditPrompt: vi.fn(async () => true),
    onCopy: vi.fn(),
    onCopyAsLake: vi.fn(() => Promise.resolve(true)),
    onPublish: vi.fn(),
    onSaveQuickNote: vi.fn(),
    ...overrides,
  };
}

function render(overrides: Partial<AiMessageViewProps> = {}): AiMessageViewProps {
  const value = props(overrides);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => { root!.render(<AiMessageView {...value} />); });
  return value;
}

const lakeButton = (): HTMLButtonElement | null =>
  document.querySelector<HTMLButtonElement>('[aria-label="复制为 Lake"]');
const badgeText = (): string | null =>
  lakeButton()?.querySelector(".aiw-lake-badge")?.textContent ?? null;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  act(() => { root?.unmount(); });
  host?.remove();
  root = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ["enabled", "已深度思考"],
  ["disabled", "已思考"],
  [undefined, "已思考"],
] as const)("按当轮记录的模式 %s 显示状态、耗时与回复完成时间", (thinkingMode, label) => {
  render({ message: { ...MESSAGE, thinkingMode } });
  expect(host.querySelector(".aiw-think__label")?.textContent).toBe(label + "（用时 1.20 秒）");
  expect(host.querySelector(".aiw-think__toggle")).toBeNull();
  expect(host.querySelector(".aiw-avatar")).toBeNull();
  expect(host.querySelector("time")?.dateTime).toBe("2026-11-10T00:00:01.200Z");
});

describe("AiMessageView · 复制为 Lake", () => {
  it("有 content 的助手消息带「复制为 Lake」按钮：aria-label/title 与 lake 徽标", () => {
    render();
    const button = lakeButton();
    expect(button).toBeTruthy();
    expect(button!.getAttribute("title")).toBe("复制为 Lake");
    expect(button!.className).toContain("ln-iconbtn--compact");
    expect(badgeText()).toBe("lake");
  });

  it("点击调用注入的回调，成功显示勾，1200ms 后复原为 lake 徽标", async () => {
    const onCopyAsLake = vi.fn(() => Promise.resolve(true));
    render({ onCopyAsLake });
    expect(badgeText()).toBe("lake");

    await act(async () => {
      lakeButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(onCopyAsLake).toHaveBeenCalledTimes(1);
    expect(onCopyAsLake).toHaveBeenCalledWith(MESSAGE.content);
    expect(lakeButton()!.classList.contains("is-selected")).toBe(true);
    expect(badgeText()).toBeNull();

    act(() => { vi.advanceTimersByTime(1200); });
    expect(lakeButton()!.classList.contains("is-selected")).toBe(false);
    expect(badgeText()).toBe("lake");
  });

  it("复制失败（回调返回 false）静默：不显示勾、不复原计时", async () => {
    render({ onCopyAsLake: vi.fn(() => Promise.resolve(false)) });
    await act(async () => {
      lakeButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      await Promise.resolve();
    });
    expect(lakeButton()!.classList.contains("is-selected")).toBe(false);
    expect(badgeText()).toBe("lake");
  });

  it("该条正在流式时不出现「复制为 Lake」（操作条空闲才渲染）", () => {
    const stream: AiWritingStream = { messageId: MESSAGE.id, content: "流式输出中" };
    render({ stream, busy: true });
    expect(lakeButton()).toBeNull();
  });

  it("没有 content 的助手消息不出现「复制为 Lake」", () => {
    render({ message: { ...MESSAGE, content: "" } });
    expect(lakeButton()).toBeNull();
  });

  it("标题和普通列表完成后沿用流式正文的 DOM", () => {
    const content = "# 标题\n\n- **第一条**\n- 第二条";
    const value = render({ message: { ...MESSAGE, content: "" }, stream: { messageId: MESSAGE.id, content }, busy: true });
    const preview = host.querySelector(".md-preview");
    expect(preview).not.toBeNull();
    act(() => { root!.render(<AiMessageView {...value} message={{ ...MESSAGE, content }} stream={null} busy={false} />); });
    expect(host.querySelector(".md-preview")).toBe(preview);
    expect(preview?.querySelectorAll("li")).toHaveLength(2);
  });


});

describe("AiMessageView · 用户消息的随发图片（261116 Phase 1）", () => {
  const userMessage = (attachRefs?: AiWritingMessage["attachRefs"]): AiWritingMessage => ({
    ...MESSAGE,
    id: "u1",
    role: "user",
    content: "看这两张图",
    attachRefs,
  });

  it("用户气泡下方渲染缩略图（资源服务器直链，data 不转 base64）", () => {
    render({ message: userMessage([{ noteId: "n1", filename: "a.png" }, { noteId: "n2", filename: "b.jpg", name: "封面" }]) });
    const images = [...document.querySelectorAll<HTMLImageElement>(".aiw-bubble-attach__img")];
    expect(images.length).toBe(2);
    expect(images[0].getAttribute("src")).toContain("127.0.0.1");
    expect(images[0].getAttribute("src")).toContain("/n1/a.png");
    expect(images[1].getAttribute("alt")).toBe("封面");
    expect(document.querySelector(".aiw-msg--user .aiw-bubble")?.textContent).toBe("看这两张图");
  });

  it("历史轮缩略图可点开大图：传全尺寸档（不带 w）且定位到该张", () => {
    previewMock.openImagePreview.mockReset();
    render({ message: userMessage([{ noteId: "n1", filename: "a.png" }, { noteId: "n2", filename: "b.jpg" }]) });
    const buttons = [...document.querySelectorAll<HTMLButtonElement>(".aiw-bubble-attach__preview")];
    expect(buttons.length).toBe(2);
    act(() => { buttons[1].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(previewMock.openImagePreview).toHaveBeenCalledTimes(1);
    const [images, index] = previewMock.openImagePreview.mock.calls[0];
    expect(index).toBe(1);
    expect(images.length).toBe(2);
    expect(String(images[1].src)).not.toContain("w=");
    expect(String(images[0].src)).toContain("/n1/a.png");
  });

  it("本机图片附件：历史里显示缩略图且可点开大图（261116 用户反馈）", () => {
    previewMock.openImagePreview.mockReset();
    render({ message: userMessage([{ kind: "local", token: "loc-img", name: "cat.png", size: 2048, mimeType: "image/png" }]) });
    const img = document.querySelector<HTMLImageElement>(".aiw-bubble-attach__img");
    expect(img).toBeTruthy();
    expect(img!.getAttribute("src")).toContain("/ai-local/loc-img");
    const button = document.querySelector<HTMLButtonElement>(".aiw-bubble-attach__preview")!;
    act(() => { button.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(previewMock.openImagePreview).toHaveBeenCalledTimes(1);
    const [images] = previewMock.openImagePreview.mock.calls[0];
    expect(String(images[0].src)).toContain("/ai-local/loc-img");
  });

  it("本机文件附件 = 文件名 chip（渲染层没有字节，不画缩略图）", () => {
    render({ message: userMessage([{ kind: "local", token: "loc-1", name: "main.ts", size: 2048, mimeType: "text/plain" }]) });
    expect(document.querySelector(".aiw-bubble-attach__img")).toBeNull();
    const chip = document.querySelector(".aiw-bubble-file");
    expect(chip).toBeTruthy();
    expect(chip!.textContent).toContain("main.ts");
    expect(chip!.textContent).toContain("2.0 KB");
  });

  it("没有附件的用户消息不渲染附件区", () => {
    render({ message: userMessage() });
    expect(document.querySelector(".aiw-bubble-attach")).toBeNull();
  });
});

describe("AiMessageView · A2 生成中真实计时", () => {
  it("正在深度思考（N 秒）→ 首段正文到达切「生成中（N 秒）」→ 完成态用落库耗时并停表", () => {
    vi.setSystemTime(new Date("2026-12-31T00:00:00.000Z"));
    const liveMessage: AiWritingMessage = {
      ...MESSAGE,
      id: "m-live",
      content: "",
      thinkingMode: "enabled",
      createdAt: "2026-12-31T00:00:00.000Z",
    };
    const value = render({ message: liveMessage, stream: { messageId: "m-live", content: "" }, busy: true });
    const label = () => host.querySelector(".aiw-think__label")?.textContent;
    expect(label()).toBe("正在深度思考（0 秒）");
    act(() => { vi.advanceTimersByTime(1000); });
    expect(label()).toBe("正在深度思考（1 秒）");

    act(() => { root!.render(<AiMessageView {...value} stream={{ messageId: "m-live", content: "正文" }} busy />); });
    expect(label()).toBe("生成中（1 秒）");

    act(() => {
      root!.render(<AiMessageView {...value} message={{ ...liveMessage, content: "正文", durationMs: 4200 }} stream={null} busy={false} />);
    });
    expect(label()).toBe("已深度思考（用时 4.20 秒）");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("非推理回答显示「生成中（N 秒）」，不出现思考段", () => {
    vi.setSystemTime(new Date("2026-12-31T00:00:00.000Z"));
    const liveMessage: AiWritingMessage = {
      ...MESSAGE,
      id: "m-live2",
      content: "",
      thinkingMode: undefined,
      createdAt: "2026-12-31T00:00:00.000Z",
    };
    render({ message: liveMessage, stream: { messageId: "m-live2", content: "" }, busy: true });
    expect(host.querySelector(".aiw-think__label")?.textContent).toBe("生成中（0 秒）");
  });
});

describe("AiMessageView · A3 最新回复标记", () => {
  it("isLatest=true 时根节点带 aiw-msg--latest（操作条常显）；历史消息不带", () => {
    render({ isLatest: true });
    expect(host.querySelector(".aiw-msg--assistant")!.className).toContain("aiw-msg--latest");
    act(() => { root!.unmount(); });
    host.remove();
    render({ isLatest: false });
    expect(host.querySelector(".aiw-msg--assistant")!.className).not.toContain("aiw-msg--latest");
  });
});

describe("AiMessageView · A4 资料超预算脚注", () => {
  it("docsNotice=true 且有正文时显示「部分资料内容超出范围，未纳入」；默认不显示", () => {
    render({ docsNotice: true });
    expect(host.querySelector(".aiw-msg__docs-note")?.textContent).toBe("部分资料内容超出范围，未纳入");
    act(() => { root!.unmount(); });
    host.remove();
    render({ docsNotice: false });
    expect(host.querySelector(".aiw-msg__docs-note")).toBeNull();
  });
});

describe("AiMessageView · A5 快捷改写 / 追问", () => {
  it("仅最新助手回复显示 3 个改写 + 2 个追问；点击只回调写入输入框，不自动发送", () => {
    const onQuickAction = vi.fn();
    render({ isLatest: true, onQuickAction });
    const chips = [...host.querySelectorAll<HTMLButtonElement>(".aiw-quick__chip")];
    expect(chips.map((chip) => chip.textContent)).toEqual(["更简洁", "扩写", "改成要点或表格", "再具体一点", "举个例子"]);
    expect(chips.every((chip) => chip.className.includes("ln-chip"))).toBe(true);
    act(() => { chips[0].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(onQuickAction).toHaveBeenCalledTimes(1);
    expect(onQuickAction.mock.calls[0][0]).toContain("更简洁");
    expect(host.querySelector(".aiw-msg--assistant")!.className).toContain("aiw-msg--latest");
  });

  it("历史消息（isLatest=false）、生成中、无正文时不显示", () => {
    render({ isLatest: false, onQuickAction: vi.fn() });
    expect(host.querySelector(".aiw-quick")).toBeNull();
    act(() => { root!.unmount(); });
    host.remove();

    render({ isLatest: true, busy: true, onQuickAction: vi.fn() });
    expect(host.querySelector(".aiw-quick")).toBeNull();
    act(() => { root!.unmount(); });
    host.remove();

    render({ isLatest: true, message: { ...MESSAGE, content: "" }, onQuickAction: vi.fn() });
    expect(host.querySelector(".aiw-quick")).toBeNull();
  });
});

describe("AiMessageView · A10 重新生成语义", () => {
  it("操作按钮 tooltip / aria 写清「重新生成（新对话分支）」", () => {
    render();
    const button = host.querySelector<HTMLButtonElement>('button[aria-label="重新生成（新对话分支）"]');
    expect(button).toBeTruthy();
    expect(button!.getAttribute("title")).toBe("重新生成（新对话分支）");
  });
});

describe("AiMessageView · A10 重试（确认后覆盖当前回复）", () => {
  const retryButton = (): HTMLButtonElement | null => host.querySelector<HTMLButtonElement>('button[title^="重试（覆盖当前回复"]');
  const confirmSurface = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="dialog"][aria-label="重试确认"]');

  it("最新助手回复同时保留「重新生成（新对话分支）」+ 新增「重试」；点击只开确认，不静默覆盖", () => {
    const onRetryInPlace = vi.fn();
    render({ isLatest: true, canRetryInPlace: true, onRetryInPlace });
    expect(host.querySelector('button[aria-label="重新生成（新对话分支）"]')).toBeTruthy();
    const retry = retryButton()!;
    expect(retry).toBeTruthy();
    expect(retry.textContent).toBe("重试");
    expect(retry.getAttribute("title")).toBe("重试（覆盖当前回复，原回复不保留）");
    expect(retry.getAttribute("aria-label")).toBe("重试（覆盖当前回复，原回复不保留）");
    expect(retry.getAttribute("aria-expanded")).toBe("false");
    expect(onRetryInPlace).not.toHaveBeenCalled();

    act(() => { retry.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    const surface = confirmSurface()!;
    expect(surface).toBeTruthy();
    expect(surface.querySelector(".aiw-confirm__title")?.textContent).toBe("覆盖当前回复？");
    expect(surface.textContent).toContain("重试会重新生成这条回复并覆盖当前内容，原回复不保留。");
    const buttons = [...surface.querySelectorAll<HTMLButtonElement>("button")];
    expect(buttons.map((button) => button.textContent)).toEqual(["取消", "重试"]);
    expect(buttons[1].className).toContain("ln-btn--danger");
    expect(retry.getAttribute("aria-expanded")).toBe("true");
    expect(onRetryInPlace).not.toHaveBeenCalled();

    // 取消：不执行覆盖；确认气泡关闭
    act(() => { buttons[0].dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(onRetryInPlace).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(250); });
    expect(confirmSurface()).toBeNull();
  });

  it("确认后才回调整条消息 id（由 controller 删旧回复 + 同会话重生成）", () => {
    const onRetryInPlace = vi.fn();
    render({ isLatest: true, canRetryInPlace: true, onRetryInPlace });
    act(() => { retryButton()!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    const surface = confirmSurface()!;
    const confirm = [...surface.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "重试")!;
    act(() => { confirm.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); });
    expect(onRetryInPlace).toHaveBeenCalledTimes(1);
    expect(onRetryInPlace).toHaveBeenCalledWith(MESSAGE.id);
    act(() => { vi.advanceTimersByTime(250); });
    expect(confirmSurface()).toBeNull();
  });

  it("停止后的回答也可重试；生成中 / 非最新 / 无回调不显示", () => {
    const onRetryInPlace = vi.fn();
    render({ isLatest: true, canRetryInPlace: true, onRetryInPlace, message: { ...MESSAGE, stopped: true, content: "已生成的一部分" } });
    expect(retryButton()).toBeTruthy();
    act(() => { root!.unmount(); });
    host.remove();

    render({ isLatest: true, canRetryInPlace: true, onRetryInPlace, busy: true });
    expect(retryButton()).toBeNull();
    act(() => { root!.unmount(); });
    host.remove();

    render({ isLatest: false, canRetryInPlace: true, onRetryInPlace });
    expect(retryButton()).toBeNull();
    act(() => { root!.unmount(); });
    host.remove();

    render({ isLatest: true, canRetryInPlace: false, onRetryInPlace });
    expect(retryButton()).toBeNull();
    act(() => { root!.unmount(); });
    host.remove();

    render({ isLatest: true, canRetryInPlace: true });
    expect(retryButton()).toBeNull();
  });
});
