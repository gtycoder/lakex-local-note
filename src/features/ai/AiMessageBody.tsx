import { MarkdownView } from "../../components/ui/markdown/MarkdownView";

export function AiMessageBody({ text, streaming }: { text: string; streaming?: boolean }) {
  return <MarkdownView source={text} streaming={streaming} />;
}
