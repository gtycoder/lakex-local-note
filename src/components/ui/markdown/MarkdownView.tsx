import type { ComponentProps } from "react";
import { MarkdownContent } from "../../../lib/markdown/MarkdownContent";
import "./markdown.css";

export function MarkdownView({ className, ...props }: ComponentProps<typeof MarkdownContent>) {
  return <MarkdownContent {...props} className={"md-preview" + (className ? " " + className : "")} />;
}
