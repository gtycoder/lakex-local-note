// Adapted from https://github.com/deepseek-ai/chat-demo (MIT), cdf9617. See public/vendor/deepseek-chat-demo/LICENSE.
import { memo, useEffect, useState } from "react";

type Mermaid = typeof import("mermaid").default;
let pending: Promise<Mermaid> | undefined;
let queue: Promise<void> = Promise.resolve();
let nextId = 0;

async function renderDiagram(code: string, cancelled: () => boolean): Promise<string | undefined> {
  // 图表中允许链接文字。图片节点与样式 URL 可能在 Mermaid 的临时渲染容器发起请求。
  if (/\b(?:img|image)["']?\s*:|\burl\s*\(/i.test(code)) return undefined;
  const result = queue.then(async () => {
    if (cancelled()) return;
    pending ??= import("mermaid").then((module) => module.default).catch((error: unknown) => {
      pending = undefined;
      throw error;
    });
    const mermaid = await pending;
    if (cancelled()) return;
    // Mermaid 的配置为全局状态，同一时刻仅渲染一个图。
    const previous = mermaid.mermaidAPI.getSiteConfig();
    try {
      mermaid.initialize({
        securityLevel: "strict",
        startOnLoad: false,
        suppressErrorRendering: true,
        htmlLabels: false,
        secure: ["secure", "securityLevel", "startOnLoad", "suppressErrorRendering", "htmlLabels", "maxTextSize", "maxEdges"],
      });
      const source = code.replace(/<((?:img|image)\s+)/gi, "&lt;$1");
      const { svg } = await mermaid.render("lake-markdown-diagram-" + nextId++, source);
      // 图片上下文禁用 SVG 脚本和外部资源，保持正文 DOM 与图表隔离。
      return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    } finally {
      mermaid.initialize(previous);
    }
  });
  queue = result.then(() => undefined, () => undefined);
  return result;
}

export const MarkdownDiagram = memo(function MarkdownDiagram({ code }: { code: string }) {
  const [result, setResult] = useState<{ code: string; url?: string }>();
  useEffect(() => {
    let cancelled = false;
    void renderDiagram(code, () => cancelled).then(
      (url) => { if (!cancelled) setResult({ code, url }); },
      () => { if (!cancelled) setResult({ code }); },
    );
    return () => { cancelled = true; };
  }, [code]);
  if (result?.code === code && result.url) {
    return <img className="md-diagram" src={result.url} alt="Mermaid 图表" />;
  }
  if (result?.code === code) {
    return <pre><code>{code}</code></pre>;
  }
  return <p role="status">正在渲染图表…</p>;
});
