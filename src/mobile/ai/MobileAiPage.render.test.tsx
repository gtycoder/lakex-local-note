// @vitest-environment jsdom
/** AI 页安全休眠：隐藏释放 DOM；草稿/滚动经 session 恢复；空闲且安全才 onSleep。 */
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  const initial = () => ({ mode: "chat", enabled: true, settings: null, messages: [] as unknown[], busy: false, corpus: [] as unknown[], sendIds: [] as string[], conversationId: null as string | null });
  let state = initial();
  const listeners = new Set<() => void>();
  return {
    listeners,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    getSnapshot() { return state; },
    set(patch: Record<string, unknown>) { state = { ...state, ...patch }; listeners.forEach((listener) => listener()); },
    reset() { state = initial(); listeners.clear(); },
  };
});

vi.mock("./aiChatStore", () => ({
  subscribe: mocks.subscribe,
  getSnapshot: mocks.getSnapshot,
  init: vi.fn(),
  send: vi.fn(async () => ({ ok: true })),
  stop: vi.fn(async () => undefined),
  newConversation: vi.fn(async () => undefined),
  openConversation: vi.fn(async () => true),
  listConversations: vi.fn(async () => []),
  readConversationDetail: vi.fn(async () => null),
  deleteConversation: vi.fn(async () => undefined),
  clearAllConversations: vi.fn(async () => undefined),
  canChooseCorpus: () => false,
  selectCorpus: vi.fn(),
  forkQuestion: vi.fn(async () => ({ ok: false, reason: "" })),
  retry: vi.fn(async () => ({ ok: false, reason: "" })),
  promptText: (message: { text: string }) => message.text,
}));
vi.mock("../bridge", () => ({ bridge: {} }));
vi.mock("./AiMarkdown", () => ({ AiMarkdown: () => null }));
vi.mock("./AiMessageImages", () => ({ AiMessageImages: () => null }));
vi.mock("./AiHistoryPage", () => ({ AiHistoryPage: () => null }));
vi.mock("./AiImageSheet", () => ({ AiImageSheet: () => null }));
vi.mock("./AiCorpusSheet", () => ({ AiCorpusSheet: () => null }));
vi.mock("../settings/DefaultNotebookPickerSheet", () => ({ DefaultNotebookPickerSheet: () => null }));
vi.mock("../ui/pickFile", () => ({ pickLocalFiles: vi.fn(async () => []), pickLocalFile: vi.fn(async () => null) }));

import { MobileAiPage } from "./MobileAiPage";
import { AI_PAGE_SLEEP_IDLE_MS } from "./aiPageLifecycle";
import { readAiPageSession, resetAiPageSession } from "./aiPageSession";

const onSleep = vi.fn();
let host: HTMLDivElement;
let root: Root;

const renderPage = async (open: boolean): Promise<void> => {
  await act(async () => {
    root.render(<MobileAiPage open={open} embedded onClose={() => undefined} onSleep={onSleep} />);
  });
};

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  mocks.reset();
  resetAiPageSession();
  Object.defineProperty(HTMLElement.prototype, "scrollHeight", { configurable: true, value: 1200 });
  Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, value: 300 });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete (HTMLElement.prototype as { scrollHeight?: number }).scrollHeight;
  delete (HTMLElement.prototype as { clientHeight?: number }).clientHeight;
  vi.useRealTimers();
});

describe("MobileAiPage 安全休眠与状态恢复", () => {
  it("隐藏即不渲染 DOM；草稿与阅读位置经 session 恢复（卸载重进仍保留）", async () => {
    await renderPage(true);
    const textarea = host.querySelector<HTMLTextAreaElement>('textarea[aria-label="向 AI 提问"]')!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(textarea, "还没发出去的草稿");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const body = host.querySelector<HTMLElement>(".ai-body")!;
    await act(async () => {
      body.scrollTop = 180;
      body.dispatchEvent(new Event("scroll", { bubbles: true }));
    });
    expect(readAiPageSession()).toMatchObject({ draft: "还没发出去的草稿", scrollTop: 180, atBottom: false });

    await renderPage(false);
    expect(host.querySelector(".mobile-ai-page")).toBeNull();
    expect(onSleep).not.toHaveBeenCalled();

    await renderPage(true);
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="向 AI 提问"]')!.value).toBe("还没发出去的草稿");
    expect(host.querySelector<HTMLElement>(".ai-body")!.scrollTop).toBe(180);

    // 模拟空闲休眠卸载后重新进入：草稿仍从 session 恢复。
    await act(async () => root.unmount());
    root = createRoot(host);
    await renderPage(true);
    expect(host.querySelector<HTMLTextAreaElement>('textarea[aria-label="向 AI 提问"]')!.value).toBe("还没发出去的草稿");
    expect(host.querySelector<HTMLElement>(".ai-body")!.scrollTop).toBe(180);
  });

  it("活跃流期间不触达空闲休眠；流结束后按阈值 onSleep", async () => {
    vi.useFakeTimers();
    mocks.set({ busy: true });
    await renderPage(false);
    await act(async () => { vi.advanceTimersByTime(AI_PAGE_SLEEP_IDLE_MS * 2); });
    expect(onSleep).not.toHaveBeenCalled();
    await act(async () => { mocks.set({ busy: false }); });
    await act(async () => { vi.advanceTimersByTime(AI_PAGE_SLEEP_IDLE_MS - 1); });
    expect(onSleep).not.toHaveBeenCalled();
    await act(async () => { vi.advanceTimersByTime(1); });
    expect(onSleep).toHaveBeenCalledTimes(1);
  });

  it("未发送附件不丢：隐藏时仍保持挂载（不触发休眠），重新可见后附件仍在", async () => {
    vi.useFakeTimers();
    await renderPage(true);
    // 直接走 session 的滚动写入也不影响安全判据；通过附件选择器验证：pickLocalFiles 返回文件后加入待发列表。
    const pick = await import("../ui/pickFile");
    (pick.pickLocalFiles as ReturnType<typeof vi.fn>).mockResolvedValueOnce([new File(["x"], "note.txt", { type: "text/plain" })]);
    const more = host.querySelector<HTMLButtonElement>('button[aria-label="添加附件"]')!;
    await act(async () => { more.click(); });
    const pickButton = [...host.querySelectorAll<HTMLButtonElement>(".mb-actionsheet__item")].find((button) => (button.textContent ?? "").includes("从本机选择文件"))!;
    await act(async () => {
      pickButton.click();
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(host.textContent).toContain("note.txt");
    await renderPage(false);
    await act(async () => { vi.advanceTimersByTime(AI_PAGE_SLEEP_IDLE_MS * 2); });
    expect(onSleep).not.toHaveBeenCalled();
    await renderPage(true);
    expect(host.textContent).toContain("note.txt");
    // 清掉附件后（重新打开并移除）才会恢复可休眠。
    const remove = host.querySelector<HTMLButtonElement>('button[aria-label^="移除 "]')!;
    await act(async () => { remove.click(); });
    await renderPage(false);
    await act(async () => { vi.advanceTimersByTime(AI_PAGE_SLEEP_IDLE_MS); });
    expect(onSleep).toHaveBeenCalledTimes(1);
  });
});
