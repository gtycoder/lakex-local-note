/**
 * AI 写作 · 会话操作菜单（A9/A1 共用）：左栏行 ⋯ / 右键使用同一套表面与动作。
 * 261231 第三轮反馈：A8 的主区顶行标题 + ⋯ 已移除，本组件只服务左栏。
 *
 * 与知识库目录右键同一套「context-menu 表面 + 15px lucide + span + 分隔线 + danger」；
 * 重命名 = NamePromptDialog；删除 = 行内确认气泡（写清后果：对话与全部消息一并删除，无法恢复）。
 */
import { useEffect, useState } from "react";
import { Pencil, Pin, PinOff, Trash } from "lucide-react";
import { Menu, Popover } from "../../components/ui/Overlay";
import { NamePromptDialog } from "../../components/app/NamePromptDialog";
import { usePopoverPosition } from "../../hooks/usePopoverPosition";

export interface AiWritingConversationMenuTarget {
  id: string;
  title: string;
  at: { x: number; y: number };
}

export interface AiWritingConversationMenuProps {
  /** 菜单打开时的目标会话与触发点；null = 菜单关闭。 */
  target: AiWritingConversationMenuTarget | null;
  /** 目标会话当前是否已置顶（决定菜单项文案）。 */
  pinned: boolean;
  /** 侧栏收起时把菜单/弹窗一并收起。 */
  hidden?: boolean;
  onDismissMenu: () => void;
  onTogglePin: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onDelete: (id: string) => void;
}

export function AiWritingConversationMenu({
  target, pinned, hidden = false, onDismissMenu, onTogglePin, onRename, onDelete,
}: AiWritingConversationMenuProps) {
  const [editing, setEditing] = useState<{ id: string; title: string } | null>(null);
  const [confirm, setConfirm] = useState<{ id: string; at: { x: number; y: number } } | null>(null);
  useEffect(() => {
    if (!hidden) return;
    setEditing(null);
    setConfirm(null);
  }, [hidden]);
  const menuPos = usePopoverPosition({ open: !hidden && Boolean(target), at: target?.at ?? null, gap: 4, margin: 6 });
  const confirmPos = usePopoverPosition({ open: !hidden && Boolean(confirm), at: confirm?.at ?? null, gap: 4, margin: 6 });

  return (
    <>
      <Menu
        surfaceClassName="context-menu"
        open={!hidden && Boolean(target)}
        onDismiss={onDismissMenu}
        style={menuPos.style ?? undefined}
        surfaceRef={menuPos.surfaceRef}
        label="对话操作"
      >
        <button type="button" role="menuitem" className="ln-menu__item" onClick={() => { if (target) onTogglePin(target.id); onDismissMenu(); }}>
          {pinned ? <PinOff size={15} aria-hidden="true" /> : <Pin size={15} aria-hidden="true" />}
          <span>{pinned ? "取消置顶" : "置顶"}</span>
        </button>
        <button type="button" role="menuitem" className="ln-menu__item" onClick={() => { if (target) setEditing({ id: target.id, title: target.title }); onDismissMenu(); }}>
          <Pencil size={15} aria-hidden="true" />
          <span>重命名</span>
        </button>
        <div className="context-menu-sep" role="separator" />
        <button type="button" role="menuitem" className="danger" onClick={() => { if (target) setConfirm({ id: target.id, at: target.at }); onDismissMenu(); }}>
          <Trash size={15} aria-hidden="true" />
          <span>删除</span>
        </button>
      </Menu>

      {!hidden && editing && (
        <NamePromptDialog
          key={editing.id}
          open
          title="重命名对话"
          inputLabel="对话名称"
          initialValue={editing.title}
          submitText="确定"
          onSubmit={(title) => { onRename(editing.id, title); setEditing(null); }}
          onClose={() => setEditing(null)}
        />
      )}

      <Popover open={!hidden && Boolean(confirm)} onDismiss={() => setConfirm(null)} style={confirmPos.style ?? undefined} surfaceRef={confirmPos.surfaceRef} label="删除对话">
        <div className="aiw-confirm">
          <p className="aiw-confirm__title">删除这个对话？</p>
          <p className="aiw-confirm__text">对话和其中的全部消息将一并删除，无法恢复。</p>
          <div className="aiw-confirm__actions">
            <button type="button" className="ln-btn ln-btn--ghost" onClick={() => setConfirm(null)}>取消</button>
            <button
              type="button"
              className="ln-btn ln-btn--primary ln-btn--danger"
              onClick={() => { const id = confirm?.id; setConfirm(null); if (id) onDelete(id); }}
            >
              删除
            </button>
          </div>
        </div>
      </Popover>
    </>
  );
}
