// Adapted from https://github.com/deepseek-ai/chat-demo (MIT), cdf9617. See public/vendor/deepseek-chat-demo/LICENSE.
import { memo, useEffect, useMemo, useState } from "react";

type Katex = typeof import("katex").default;
let katex: Katex | undefined;
let pending: Promise<Katex> | undefined;

function loadKatex(): Promise<Katex> {
  pending ??= Promise.all([
    import("katex"),
    import("katex/contrib/mhchem"),
    import("katex/dist/katex.min.css"),
  ]).then(([module]) => (katex = module.default)).catch((error: unknown) => {
    pending = undefined;
    throw error;
  });
  return pending;
}

export const MarkdownMath = memo(function MarkdownMath({ value, display = false }: { value: string; display?: boolean }) {
  const [engine, setEngine] = useState(katex);
  useEffect(() => {
    if (engine) return;
    let active = true;
    void loadKatex().then((loaded) => { if (active) setEngine(loaded); }, () => undefined);
    return () => { active = false; };
  }, [engine]);

  const html = useMemo(() => {
    try {
      return engine?.renderToString(value, { displayMode: display, trust: false, throwOnError: true, strict: false });
    } catch {
      return undefined;
    }
  }, [engine, value, display]);
  const Tag = display ? "div" : "span";
  const className = display ? "md-math-block" : undefined;
  // HTML 只来自 trust=false 的 KaTeX 输出；无效公式仍由 React 渲染为文本。
  return html
    ? <Tag className={className} dangerouslySetInnerHTML={{ __html: html }} />
    : <Tag className={className}>{value}</Tag>;
});
