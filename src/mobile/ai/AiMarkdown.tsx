import { MarkdownContent } from "../../lib/markdown/MarkdownContent";

export function AiMarkdown({ text, streaming }: { text: string; streaming?: boolean }) {
  return <MarkdownContent source={text} className="ai-md" streaming={streaming} />;
}
