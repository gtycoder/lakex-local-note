/**
 * 本地 Markdown 编辑器 IPC（261228 新功能，独立于 Lake store / 同步 / 数据库）。
 * 通道全部 local_md_*；文件操作由 LocalMarkdownService 校验目录/临时条目授权，
 * 渲染层只拿目录 id + 相对路径，或临时文件 id。
 */
import { BrowserWindow, dialog } from "electron";
import type { IpcRegistrar } from "./registrar.js";
import { LocalMarkdownService } from "../localMarkdownService.js";
import type {
  LocalMarkdownCreateResult,
  LocalMarkdownImportAssetResult,
  LocalMarkdownOpenDirectoryResult,
  LocalMarkdownOpenTempResult,
  LocalMarkdownState,
  LocalMarkdownTarget,
  LocalMarkdownTreeNode,
} from "../../src/core/localMarkdown.js";

export interface LocalMarkdownIpcDeps {
  service?: LocalMarkdownService;
  /** 未注入 service 时用于构造持久化文件（userData/local-markdown.json）。 */
  stateFile?: string;
  showOpenDialog?: typeof dialog.showOpenDialog;
}

function focusedWindow(): BrowserWindow | null {
  return BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0] ?? null;
}

async function showDialog(show: typeof dialog.showOpenDialog, options: Electron.OpenDialogOptions): Promise<Electron.OpenDialogReturnValue> {
  const win = focusedWindow();
  return win ? show(win, options) : show(options);
}

export function registerLocalMarkdownIpc(ipc: IpcRegistrar, deps: LocalMarkdownIpcDeps = {}): void {
  if (!deps.service && !deps.stateFile) throw new Error("registerLocalMarkdownIpc 需要 service 或 stateFile");
  const service = deps.service ?? new LocalMarkdownService(deps.stateFile!);
  const showOpenDialog = deps.showOpenDialog ?? dialog.showOpenDialog;

  ipc.handle("local_md_get_state", (): LocalMarkdownState => service.getState());
  ipc.handle("local_md_list_directory", (directoryId: string): LocalMarkdownTreeNode[] => service.listDirectory(directoryId));
  ipc.handle("local_md_close_directory", (directoryId: string): LocalMarkdownState => service.closeDirectory(directoryId));

  ipc.handle("local_md_open_directory_dialog", async (): Promise<LocalMarkdownOpenDirectoryResult | null> => {
    const result = await showDialog(showOpenDialog, {
      title: "打开本地 Markdown 目录",
      buttonLabel: "打开目录",
      properties: ["openDirectory"],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const info = service.openDirectory(result.filePaths[0]);
    return { state: service.getState(), directoryId: info.id, tree: service.listDirectory(info.id) };
  });

  ipc.handle("local_md_open_temp_files_dialog", async (): Promise<LocalMarkdownOpenTempResult | null> => {
    const result = await showDialog(showOpenDialog, {
      title: "打开 Markdown 文件（登记到临时文件，不移动原文件）",
      buttonLabel: "打开",
      properties: ["openFile", "multiSelections"],
      filters: [
        { name: "Markdown", extensions: ["md", "markdown"] },
        { name: "所有文件", extensions: ["*"] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const registered = service.registerTempFiles(result.filePaths);
    return { state: registered.state, added: registered.added };
  });

  ipc.handle("local_md_create_file", (directoryId: string, parentRelPath: string, name: string): LocalMarkdownCreateResult =>
    service.createFile(directoryId, parentRelPath, name));
  ipc.handle("local_md_remove_temp_file", (tempFileId: string): LocalMarkdownState => service.removeTempFile(tempFileId));
  ipc.handle("local_md_read_file", (target: LocalMarkdownTarget) => service.readFile(target));
  ipc.handle("local_md_write_file", (target: LocalMarkdownTarget, content: string, expectedSha256: string | null) =>
    service.writeFile(target, content, expectedSha256));
  ipc.handle("local_md_read_asset", (target: LocalMarkdownTarget, url: string) => service.readAsset(target, url));
  ipc.handle("local_md_import_asset", (target: LocalMarkdownTarget, name: string, data: Uint8Array | ArrayBuffer): LocalMarkdownImportAssetResult =>
    service.importAsset(target, name, data));
}
