// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({
  attachSelectionClipboard: vi.fn(() => vi.fn()),
  attachTableCopy: vi.fn(() => vi.fn()),
  attachImagePreviewClick: vi.fn(() => vi.fn()),
  extractImagesFromContent: vi.fn(() => [{ src: "https://x/a.png" }]),
  attachFileCardClick: vi.fn(() => vi.fn()),
  createCardHoverResidueCleaner: vi.fn(() => vi.fn()),
  upgradePastedHtml: vi.fn((html: string) => html + "!"),
  installMediaCardCategoryRouter: vi.fn(() => vi.fn()),
  openAssetEntry: vi.fn(),
}));
vi.mock("./imagePreview", () => ({ attachImagePreviewClick: m.attachImagePreviewClick, extractImagesFromContent: m.extractImagesFromContent }));
vi.mock("./selectionClipboard", () => ({ attachSelectionClipboard: m.attachSelectionClipboard, attachTableCopy: m.attachTableCopy }));
vi.mock("../attachment/attachmentPreviewController", () => ({ attachFileCardClick: m.attachFileCardClick, createCardHoverResidueCleaner: m.createCardHoverResidueCleaner }));
vi.mock("./clipboardHtml", () => ({ upgradePastedHtml: m.upgradePastedHtml }));
vi.mock("./mediaCardRouting", () => ({ installMediaCardCategoryRouter: m.installMediaCardCategoryRouter }));
vi.mock("../attachment/openAssetEntry", () => ({ openAssetEntry: m.openAssetEntry }));

import { attachEditorHostSurface } from "./editorHostSurface";

beforeEach(() => { vi.clearAllMocks(); });

describe("editorHostSurface（D-03 共享挂载器）", () => {
  it("默认安装统一清单，并在 dispose 时逐段清理", () => {
    const host = document.createElement("div");
    const editor = {} as never;
    const getDocument = vi.fn(() => "<p>hi</p>");
    const detach = attachEditorHostSurface({ host, editor, getDocument });
    expect(m.attachTableCopy).toHaveBeenCalledWith(host, expect.any(Function));
    expect(m.createCardHoverResidueCleaner).toHaveBeenCalledWith(host);
    expect(m.attachFileCardClick).toHaveBeenCalled();
    expect(m.installMediaCardCategoryRouter).toHaveBeenCalledWith(editor);
    expect(m.attachSelectionClipboard).not.toHaveBeenCalled(); // EditorTab 自己的 copy 管线：需显式传
    const args = m.attachImagePreviewClick.mock.calls[0] as unknown[];
    expect(args[0]).toBe(host);
    expect(args[2]).toEqual({ tap: false });
    expect((args[1] as () => unknown)()).toEqual([{ src: "https://x/a.png" }]);
    expect(m.extractImagesFromContent).toHaveBeenCalledWith("<p>hi</p>");
    detach();
    expect(m.attachTableCopy.mock.results[0].value).toHaveBeenCalled();
    expect(m.attachImagePreviewClick.mock.results[0].value).toHaveBeenCalled();
  });

  it("显式选项可以设掉旧行为（EditorTab 自有 paste handler 等）", () => {
    const host = document.createElement("div");
    attachEditorHostSurface({
      host,
      withPasteUpgrade: false,
      withCardBlurGuard: false,
      withTableCopy: false,
      withImagePreview: false,
      withFileCard: false,
      withHoverCleaner: false,
    });
    expect(m.attachTableCopy).not.toHaveBeenCalled();
    expect(m.attachImagePreviewClick).not.toHaveBeenCalled();
    expect(m.attachFileCardClick).not.toHaveBeenCalled();
    expect(m.createCardHoverResidueCleaner).not.toHaveBeenCalled();
    expect(m.attachSelectionClipboard).not.toHaveBeenCalled();
  });

  it("可选共享桥与 tap 预览：只有显式传了才挂", () => {
    const host = document.createElement("div");
    const deleteSelection = vi.fn();
    attachEditorHostSurface({ host, tapToPreview: true, selectionClipboard: { deleteSelection } });
    expect(m.attachSelectionClipboard).toHaveBeenCalledWith(host, { deleteSelection });
    const args = m.attachImagePreviewClick.mock.calls[0] as unknown[];
    expect(args[2]).toEqual({ tap: true });
    expect(m.attachTableCopy).not.toHaveBeenCalled(); // selectionClipboard 自己先挂，不能再重复一份被它抢掉
  });

  it("selectionClipboard 把正文 getter 交给它自有的表格复制", () => {
    const host = document.createElement("div");
    const deleteSelection = vi.fn();
    const getDocument = vi.fn(() => "<p>x</p>");
    attachEditorHostSurface({ host, getDocument, selectionClipboard: { deleteSelection } });
    expect(m.attachSelectionClipboard).toHaveBeenCalledWith(host, { deleteSelection, getDocument });
  });
});
