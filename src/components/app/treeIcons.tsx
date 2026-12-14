/** 目录节点图标（单一来源）：Sidebar 原目录树与「置顶」区共用，避免两套图标映射。 */
import { Book, Database, File, Folder, FolderOpen, PenLine, PenTool, Table } from "lucide-react";
import type { TreeNodeType } from "../../lib/types";
import { NodeIconGlyph } from "../ui/NodeIconGlyph";

/** `size` 默认 16（目录行）；文档标题的图标位也走这里（261214 用户定稿「图标用同一套」），传更大的尺寸即可。 */
export function nodeIcon(type: TreeNodeType, open: boolean, customIcon?: string | null, kind?: string, size = 16) {
  if (customIcon) return <span className="tree-node-custom-icon"><NodeIconGlyph value={customIcon} /></span>;
  if (type === "notebook") return <Book size={size} />;
  if (type === "group") return open ? <FolderOpen size={size} /> : <Folder size={size} />;
  if (kind === "usheet") return <Table size={size} />;
  if (kind === "bitable") return <Database size={size} />;
  if (kind === "board") return <PenTool size={size} />;
  if (kind === "ink") return <PenLine size={size} />;
  return <File size={size} />;
}
