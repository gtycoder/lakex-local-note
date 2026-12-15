import type { ReactNode } from "react";
import { DesktopRecoveryBoundary } from "../../components/ui/DesktopRecoveryBoundary";
import { EditorLoadingSkeleton } from "./EditorLoadingSkeleton";

export function EditorErrorBoundary({ noteId, children, hidden, onClose }: {
  noteId: string; children: ReactNode; hidden?: boolean; onClose?: () => void;
}) {
  return <DesktopRecoveryBoundary scope={noteId} title="该类型编辑器渲染出错" hidden={hidden} onClose={onClose} loading={<EditorLoadingSkeleton />}>
    {children}
  </DesktopRecoveryBoundary>;
}
