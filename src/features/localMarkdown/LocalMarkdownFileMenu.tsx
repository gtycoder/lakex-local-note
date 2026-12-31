/**
 * 本地 Markdown 顶栏「更多选项」菜单（261230，模仿 Obsidian 文件菜单）：
 * - 复制路径（绝对/相对）、在文件列表中显示当前文件、使用默认应用打开、在访达/资源管理器中显示、
 *   重命名、将文件移动到…（已打开目录的文件夹列表）、删除文件（移到系统回收站）。
 * - 暂不提供：收藏 / 合并 / 添加笔记属性 / 版本历史（本地 Markdown 无对应数据模型），
 *   导出 PDF（需要打印样式/资源内嵌链路，后续讨论）；文内查找与只读大纲已由顶栏/工作区提供（261231）。
 * - 浮层与菜单行全部复用 Overlay/Submenu 与 ln-menu__item；本组件只组装菜单内容。
 */
import { Submenu } from "../../components/ui/Overlay";
import type {
  LocalMarkdownDirectoryInfo,
  LocalMarkdownState,
  LocalMarkdownTreeNode,
} from "../../core/localMarkdown";

export interface LocalMarkdownFileRef {
  kind: "directory" | "temp";
  name: string;
  displayPath: string;
  directoryId?: string;
  relPath?: string;
  tempFileId?: string;
}

export interface LocalMarkdownMoveDestination {
  key: string;
  directoryId: string;
  parentRelPath: string;
  label: string;
}

/** 本机是否为 macOS / iOS（决定「在访达中显示」还是「在资源管理器中显示」）。 */
export function isMacLikePlatform(): boolean {
  return typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
}

/** 当前文件的磁盘绝对路径（复制路径 / 失败提示用）；拿不到返回 null。 */
export function localMarkdownAbsolutePath(state: LocalMarkdownState | null, file: LocalMarkdownFileRef): string | null {
  if (file.kind === "temp") {
    const item = file.tempFileId ? state?.tempFiles.find((entry) => entry.id === file.tempFileId) : undefined;
    if (item?.path) return item.path;
    return /^(?:\/|[a-zA-Z]:[\\/])/.test(file.displayPath) ? file.displayPath : null;
  }
  const directory = file.directoryId ? state?.directories.find((entry) => entry.id === file.directoryId) : undefined;
  if (!directory || !file.relPath) return null;
  const windows = directory.path.includes("\\") && !directory.path.includes("/");
  const sep = windows ? "\\" : "/";
  const rel = windows ? file.relPath.replace(/\//g, "\\") : file.relPath;
  return directory.path.replace(/[\\/]+$/, "") + sep + rel;
}

/** 可移动目标：所有已打开目录的根 + 其下非 assets 文件夹；排除当前文件所在文件夹（原地移动无意义）。 */
export function localMarkdownMoveDestinations(
  directories: readonly LocalMarkdownDirectoryInfo[],
  trees: Record<string, LocalMarkdownTreeNode[]>,
  file: LocalMarkdownFileRef,
): LocalMarkdownMoveDestination[] {
  if (file.kind !== "directory" || !file.directoryId || !file.relPath) return [];
  const currentParent = file.relPath.includes("/") ? file.relPath.slice(0, file.relPath.lastIndexOf("/")) : "";
  const multiple = directories.length > 1;
  const destinations: LocalMarkdownMoveDestination[] = [];
  const walk = (directoryId: string, directoryName: string, nodes: LocalMarkdownTreeNode[]): void => {
    for (const node of nodes) {
      if (node.type !== "directory" || node.assetDir) continue;
      destinations.push({
        key: directoryId + ":" + node.relPath,
        directoryId,
        parentRelPath: node.relPath,
        label: multiple ? directoryName + " / " + node.relPath : node.relPath,
      });
      walk(directoryId, directoryName, node.children ?? []);
    }
  };
  for (const directory of directories) {
    destinations.push({
      key: directory.id + ":",
      directoryId: directory.id,
      parentRelPath: "",
      label: multiple ? directory.name + " / 根目录" : directory.name + "（根目录）",
    });
    walk(directory.id, directory.name, trees[directory.id] ?? []);
  }
  return destinations.filter((dest) => !(dest.directoryId === file.directoryId && dest.parentRelPath === currentParent));
}

export interface LocalMarkdownFileMenuProps {
  absolutePath: string | null;
  relativePath: string | null;
  moveDestinations: LocalMarkdownMoveDestination[];
  onCopyPath: (kind: "absolute" | "relative") => void;
  onRevealInFileList: () => void;
  onOpenExternal: () => void;
  onRevealInFolder: () => void;
  onRename: () => void;
  onMove: (destination: LocalMarkdownMoveDestination) => void;
  onDelete: () => void;
  onClose: () => void;
}

export function LocalMarkdownFileMenu({
  absolutePath, relativePath, moveDestinations,
  onCopyPath, onRevealInFileList, onOpenExternal, onRevealInFolder, onRename, onMove, onDelete, onClose,
}: LocalMarkdownFileMenuProps) {
  const run = (action: () => void) => () => { action(); onClose(); };
  return (
    <>
      <Submenu label={<span>复制路径</span>}>
        <button type="button" className="ln-menu__item" role="menuitem" disabled={!absolutePath} onClick={run(() => onCopyPath("absolute"))}>复制绝对路径</button>
        {relativePath !== null && (
          <button type="button" className="ln-menu__item" role="menuitem" onClick={run(() => onCopyPath("relative"))}>复制相对路径</button>
        )}
      </Submenu>
      <button type="button" className="ln-menu__item" role="menuitem" onClick={run(onRevealInFileList)}>在文件列表中显示当前文件</button>
      <div className="context-menu-sep" role="separator" />
      <button type="button" className="ln-menu__item" role="menuitem" disabled={!absolutePath} onClick={run(onOpenExternal)}>使用默认应用打开</button>
      <button type="button" className="ln-menu__item" role="menuitem" disabled={!absolutePath} onClick={run(onRevealInFolder)}>{isMacLikePlatform() ? "在访达中显示" : "在资源管理器中显示"}</button>
      <div className="context-menu-sep" role="separator" />
      <button type="button" className="ln-menu__item" role="menuitem" onClick={run(onRename)}>重命名</button>
      {moveDestinations.length > 0 && (
        <Submenu label={<span>将文件移动到…</span>}>
          <div className="mdstudio-file-menu__move-list">
            {moveDestinations.map((dest) => (
              <button key={dest.key} type="button" className="ln-menu__item" role="menuitem" title={dest.label} onClick={run(() => onMove(dest))}>
                <span className="ln-ellipsis mdstudio-file-menu__move-label">{dest.label}</span>
              </button>
            ))}
          </div>
        </Submenu>
      )}
      <div className="context-menu-sep" role="separator" />
      <button type="button" className="ln-menu__item ln-menu__item--danger" role="menuitem" onClick={run(onDelete)}>删除文件</button>
    </>
  );
}
