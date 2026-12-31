/**
 * 助手回复上方的思考状态。供应商返回思考正文时，点开后再渲染 Markdown。
 *
 * A2（261231）：生成中的状态行按**真实计时**每秒刷新（只让这一段重渲染，不进流式合帧）；
 * 停止 / 失败 / 卸载 / 切会话时定时器随组件清理，不伪造思考阶段。
 */
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Atom, ChevronRight } from "lucide-react";
import { MarkdownView } from "../../components/ui/markdown/MarkdownView";

export interface AiThinkingBlockProps {
  /** 思考正文（没有就不渲染展开区）。 */
  reasoning: string;
  /** 静态行文案（已完成 / 无 liveLabel 时使用；null = 该消息没有思考输出，整块不渲染）。 */
  label: string | null;
  live?: boolean;
  /** A2：live 时的文案前缀（如「正在深度思考」/「生成中」）；提供后按真实耗时每秒刷新。 */
  liveLabel?: string;
  /** A2：live 计时起点（epoch ms，通常 = 助手占位消息 createdAt）；缺省 / 非法 = 挂载时刻。 */
  startedAt?: number | null;
}

/** 真实计时行：只在本组件内 1Hz 重渲染（父消息 / Markdown 正文不跟着每秒重渲染）。 */
function LiveThinkingSummary({ base, startedAt, icon }: { base: string; startedAt?: number | null; icon: ReactNode }) {
  const start = useMemo(() => (startedAt != null && Number.isFinite(startedAt) ? startedAt : Date.now()), [startedAt]);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [start]);
  const seconds = Math.max(0, Math.floor((now - start) / 1000));
  return <>{icon}{base}（{seconds} 秒）</>;
}

export function AiThinkingBlock({ reasoning, label, live = false, liveLabel, startedAt }: AiThinkingBlockProps) {
  const [open, setOpen] = useState(false);
  const ticking = live && Boolean(liveLabel);
  if (!label && !ticking) return null;
  const icon = <Atom size={14} className="aiw-think__icon" aria-hidden="true" />;
  const summary = ticking && liveLabel
    ? <LiveThinkingSummary base={liveLabel} startedAt={startedAt} icon={icon} />
    : <>{icon}{label}</>;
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
