/**
 * 助手回复上方的思考状态。供应商返回思考正文时，点开后再渲染 Markdown。
 */
import { useState } from "react";
import { Atom, ChevronRight } from "lucide-react";
import { MarkdownView } from "../../components/ui/markdown/MarkdownView";

export interface AiThinkingBlockProps {
  /** 思考正文（没有就不渲染展开区）。 */
  reasoning: string;
  /** 行文案（null = 该消息没有思考输出，整块不渲染）。 */
  label: string | null;
  live?: boolean;
}

export function AiThinkingBlock({ reasoning, label, live = false }: AiThinkingBlockProps) {
  const [open, setOpen] = useState(false);
  if (!label) return null;
  const summary = <><Atom size={14} className="aiw-think__icon" aria-hidden="true" />{label}</>;
  if (!reasoning) return <div className="aiw-think__label" role={live ? "status" : undefined}>{summary}</div>;
  return (
    <div className="aiw-think-block">
      <button
        type="button"
        className="ln-btn ln-btn--ghost ln-btn--compact aiw-think__label aiw-think__toggle"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {summary}
        <ChevronRight size={12} className={"aiw-think__chevron" + (open ? " is-open" : "")} aria-hidden="true" />
      </button>
      {open && (
        <div className="aiw-think"><MarkdownView source={reasoning} /></div>
      )}
    </div>
  );
}
