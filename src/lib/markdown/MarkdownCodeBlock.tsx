// Adapted from https://github.com/deepseek-ai/chat-demo (MIT), cdf9617. See public/vendor/deepseek-chat-demo/LICENSE.
import { Fragment, memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TokenStream } from "prismjs";
import { ensureHighlight, getHighlightLang } from "./codeHighlight";
import { MarkdownDiagram } from "./MarkdownDiagram";

function renderHighlightedLines(tokens: TokenStream): ReactNode[][] {
  const lines: ReactNode[][] = [[]];
  const append = (value: TokenStream, style?: string) => {
    if (Array.isArray(value)) {
      for (const token of value) append(token, style);
    } else if (typeof value !== "string") {
      append(value.content, "md-token--" + value.type);
    } else {
      value.split("\n").forEach((part, index) => {
        if (index > 0) lines.push([]);
        const line = lines[lines.length - 1];
        if (part) line.push(style ? <span key={line.length} className={style}>{part}</span> : <Fragment key={line.length}>{part}</Fragment>);
      });
    }
  };
  append(tokens);
  return lines;
}

type Highlight = Awaited<ReturnType<typeof ensureHighlight>>;

export const MarkdownCodeBlock = memo(function MarkdownCodeBlock({ code, lang, streaming }: {
  code: string;
  lang?: string | null;
  streaming: boolean;
}) {
  const language = getHighlightLang(lang?.toLowerCase() ?? "");
  const diagram = lang?.toLowerCase() === "mermaid";
  const [showDiagram, setShowDiagram] = useState(true);
  const [loaded, setLoaded] = useState<{ language: string; engine: Highlight }>();
  const [copied, setCopied] = useState(false);
  const copyTimer = useRef<ReturnType<typeof setTimeout>>();
  const displayDiagram = diagram && showDiagram && !streaming;
  useEffect(() => {
    if (streaming || !language || displayDiagram) return;
    let active = true;
    void ensureHighlight(language).then(
      (engine) => { if (active) setLoaded({ language, engine }); },
      () => undefined,
    );
    return () => { active = false; };
  }, [language, streaming, displayDiagram]);
  useEffect(() => () => clearTimeout(copyTimer.current), []);

  const lines = useMemo(() => {
    const grammar = !streaming && language && loaded?.language === language ? loaded.engine.languages[language] : undefined;
    return grammar && loaded
      ? renderHighlightedLines(loaded.engine.tokenize(code, grammar))
      : code.split("\n");
  }, [code, language, loaded, streaming]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopied(false), 1200);
    } catch { /* 剪贴板不可用时仍可选择正文手动复制。 */ }
  };

  return (
    <div className="md-code">
      <div className="md-code__header">
        {lang && <span className="md-code__language">{lang}</span>}
        {diagram && !streaming && (
          <button type="button" className="md-code__mode" aria-pressed={showDiagram} onClick={() => setShowDiagram(!showDiagram)}>
            {showDiagram ? "查看源码" : "查看图表"}
          </button>
        )}
        <button type="button" className="md-code__copy" onClick={() => void copy()} aria-label={copied ? "已复制代码" : "复制代码"}>
          {copied ? "已复制" : "复制代码"}
        </button>
      </div>
      {displayDiagram ? <MarkdownDiagram code={code} /> : (
        <pre><code>{lines.map((line, index) => <span key={index} className="md-code__line">{line}</span>)}</code></pre>
      )}
    </div>
  );
});
