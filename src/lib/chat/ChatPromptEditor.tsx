// Adapted from the DeepSeek chat-demo message editor (MIT), cdf9617.
import { useState } from "react";
import { isImeConfirming } from "../../core/ime";

export function ChatPromptEditor({ initialText, fieldClass, cancelClass, submitClass, enterSends, onCancel, onSubmit }: {
  initialText: string;
  fieldClass: string;
  cancelClass: string;
  submitClass: string;
  enterSends?: boolean;
  onCancel: () => void;
  onSubmit: (text: string) => Promise<boolean>;
}) {
  const [draft, setDraft] = useState(initialText);
  const [busy, setBusy] = useState(false);
  const text = draft.trim();
  const submit = async () => {
    if (!text || busy) return;
    setBusy(true);
    try {
      if (await onSubmit(text)) onCancel();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="chat-prompt-edit">
      <textarea className={fieldClass} aria-label="编辑提问" autoFocus rows={2} value={draft} disabled={busy}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (isImeConfirming(event)) return;
          if (event.key === "Escape" && !busy) onCancel();
          if (enterSends && event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            void submit();
          }
        }}
      />
      <div className="chat-prompt-edit__actions">
        <button type="button" className={cancelClass} onClick={onCancel} disabled={busy}>取消</button>
        <button type="button" className={submitClass} onClick={() => void submit()} disabled={!text || busy}>发送为分支</button>
      </div>
    </div>
  );
}
