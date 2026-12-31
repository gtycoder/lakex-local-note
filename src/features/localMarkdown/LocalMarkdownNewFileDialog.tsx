/** 顶层「新建 Markdown」弹窗（F7）：选择已打开目录的根目录 + 文件名；存储位置在弹窗里明确显示，不绕过授权根。 */
import { useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { NativeDialog } from "../../components/ui/Overlay";
import type { LocalMarkdownDirectoryInfo } from "../../core/localMarkdown";

export interface LocalMarkdownNewFileDialogProps {
  open: boolean;
  directories: readonly LocalMarkdownDirectoryInfo[];
  initialDirectoryId?: string;
  busy: boolean;
  error: string | null;
  onSubmit: (directoryId: string, name: string) => void | Promise<void>;
  onClose: () => void;
}

/** 预览用文件名：与主进程同口径，缺扩展名补 .md（仅展示，最终以主进程校验为准）。 */
export function previewMarkdownFileName(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return /\.(md|markdown)$/i.test(trimmed) ? trimmed : trimmed + ".md";
}

export function joinDirectoryPreviewPath(directoryPath: string, name: string): string {
  const base = directoryPath.replace(/[\\/]+$/, "");
  const relative = name.replace(/^[\\/]+/, "");
  return base + "/" + relative;
}

export function LocalMarkdownNewFileDialog({ open, directories, initialDirectoryId, busy, error, onSubmit, onClose }: LocalMarkdownNewFileDialogProps) {
  const [directoryId, setDirectoryId] = useState<string>(() => initialDirectoryId && directories.some((d) => d.id === initialDirectoryId) ? initialDirectoryId : directories[0]?.id ?? "");
  const [name, setName] = useState("未命名");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const selectedDirectory = directories.find((directory) => directory.id === directoryId) ?? directories[0] ?? null;
  const previewName = previewMarkdownFileName(name);
  const previewPath = selectedDirectory && previewName ? joinDirectoryPreviewPath(selectedDirectory.path, previewName) : "";
  const trimmed = name.trim();
  const submit = (): void => {
    if (!trimmed || busy || !selectedDirectory) return;
    void onSubmit(selectedDirectory.id, trimmed);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  };
  return (
    <NativeDialog open={open} onDismiss={() => { if (!busy) onClose(); }} label="新建 Markdown 文件" className="mdstudio-newfile-dialog" initialFocus={inputRef}>
      <div className="ln-dialog__head"><span className="ln-dialog__title">新建 Markdown 文件</span></div>
      <div className="ln-dialog__body mdstudio-newfile">
        <label className="mdstudio-newfile__field">
          <span className="mdstudio-newfile__label">保存位置</span>
          <select className="ln-select ln-select--native mdstudio-newfile__select" aria-label="保存位置" value={selectedDirectory?.id ?? ""} onChange={(event) => setDirectoryId(event.target.value)} disabled={busy}>
            {directories.map((directory) => (
              <option key={directory.id} value={directory.id}>{directory.name}（{directory.path}）</option>
            ))}
          </select>
        </label>
        <label className="mdstudio-newfile__field">
          <span className="mdstudio-newfile__label">文件名</span>
          <span className="ln-input">
            <input ref={inputRef} className="ln-input__field" value={name} placeholder="例如：读书笔记" aria-label="文件名" spellCheck={false} autoComplete="off" disabled={busy} onChange={(event) => setName(event.target.value)} onKeyDown={onKeyDown} />
          </span>
        </label>
        <p className="mdstudio-newfile__hint" data-newfile-preview>{previewPath ? "将创建：" + previewPath : "请选择保存位置并输入文件名"}</p>
        <p className="mdstudio-newfile__hint">创建在所选目录的根目录，未写扩展名时自动补 .md；如需建在子目录，可在目录行的 + 新建。</p>
        {error && <p className="mdstudio-newfile__error" role="alert">{error}</p>}
      </div>
      <div className="ln-dialog__actions">
        <button type="button" className="ln-btn ln-btn--ghost" disabled={busy} onClick={onClose}>取消</button>
        <button type="button" className="ln-btn ln-btn--primary" disabled={busy || !trimmed || !selectedDirectory} onClick={submit}>{busy ? "创建中…" : "创建并打开"}</button>
      </div>
    </NativeDialog>
  );
}
