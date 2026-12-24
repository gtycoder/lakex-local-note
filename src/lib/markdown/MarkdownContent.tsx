// Adapted from https://github.com/deepseek-ai/chat-demo (MIT), cdf9617. See public/vendor/deepseek-chat-demo/LICENSE.
import { createElement, Fragment, memo, useMemo, type ReactNode } from "react";
import type { Definition, Parent, PhrasingContent, RootContent, Table } from "mdast";
import { MarkdownCodeBlock } from "./MarkdownCodeBlock";
import { MarkdownMath } from "./MarkdownMath";
import { parseMarkdown } from "./parseMarkdown";
import { unwrapMarkdownFence } from "./unwrapMarkdownFence";
import { useThrottledMarkdown } from "./useThrottledMarkdown";

type References = ReadonlyMap<string, Definition>;

function definitions(ast: Parent): References {
  const links = new Map<string, Definition>();
  const walk = (node: Parent) => {
    for (const child of node.children) {
      if (child.type === "definition" && !links.has(child.identifier)) links.set(child.identifier, child);
      if ("children" in child) walk(child);
    }
  };
  walk(ast);
  return links;
}

function link(url: string | undefined, title: string | null | undefined, label: ReactNode): ReactNode {
  if (!url || !/^https?:\/\//i.test(url)) return label;
  return <a href={url} title={title || undefined} target="_blank" rel="noopener noreferrer">{label}</a>;
}

function text(value: string): ReactNode {
  if (!value.includes("\n")) return value;
  return value.split("\n").map((line, index) => <Fragment key={index}>{index > 0 && <br />}{line}</Fragment>);
}

function html(value: string): ReactNode {
  return /^<br\s*\/?>$/i.test(value) ? <br /> : value;
}

const Inline = memo(function Inline({ nodes, links }: { nodes: readonly PhrasingContent[]; links: References }) {
  return nodes.map((node, index) => {
    let content: ReactNode;
    switch (node.type) {
      case "text": content = text(node.value); break;
      case "html": content = html(node.value); break;
      case "break": content = <br />; break;
      case "inlineCode": content = <code>{node.value}</code>; break;
      case "inlineMath": content = <MarkdownMath value={node.value} />; break;
      case "strong": content = <strong><Inline nodes={node.children} links={links} /></strong>; break;
      case "emphasis": content = <em><Inline nodes={node.children} links={links} /></em>; break;
      case "delete": content = <del><Inline nodes={node.children} links={links} /></del>; break;
      case "link": content = link(node.url, node.title, <Inline nodes={node.children} links={links} />); break;
      case "image": content = link(node.url, node.title, node.alt || node.url); break;
      case "linkReference": {
        const target = links.get(node.identifier);
        content = link(target?.url, target?.title, <Inline nodes={node.children} links={links} />);
        break;
      }
      case "imageReference": {
        const target = links.get(node.identifier);
        content = link(target?.url, target?.title, node.alt || target?.url);
        break;
      }
      case "footnoteReference": content = "[^" + (node.label ?? node.identifier) + "]"; break;
      default: content = null;
    }
    return <Fragment key={index}>{content}</Fragment>;
  });
});

function TableView({ node, links }: { node: Table; links: References }) {
  const [head, ...rows] = node.children;
  const alignment = (index: number) => node.align?.[index] ? "md-align-" + node.align[index] : undefined;
  return (
    <div className="md-table-wrap">
      <table className="md-table">
        <thead><tr>{head?.children.map((cell, index) => (
          <th scope="col" key={index} className={alignment(index)}><Inline nodes={cell.children} links={links} /></th>
        ))}</tr></thead>
        <tbody>{rows.map((row, index) => (
          <tr key={index}>{head?.children.map((_, column) => {
            const cell = row.children[column];
            return <td key={column} className={alignment(column)}>{cell && <Inline nodes={cell.children} links={links} />}</td>;
          })}</tr>
        ))}</tbody>
      </table>
    </div>
  );
}

const Block = memo(function Block({ node, links, streaming }: { node: RootContent; links: References; streaming: boolean }) {
  switch (node.type) {
    case "heading":
      return node.children.length ? createElement("h" + node.depth, null, <Inline nodes={node.children} links={links} />) : null;
    case "paragraph":
      return <p><Inline nodes={node.children} links={links} /></p>;
    case "code":
      return <MarkdownCodeBlock code={node.value} lang={node.lang} streaming={streaming} />;
    case "math":
      return <MarkdownMath value={node.value} display />;
    case "thematicBreak":
      return <hr />;
    case "html":
      return <p>{html(node.value)}</p>;
    case "blockquote":
      return <blockquote>{node.children.map((child, index) => <Block key={index} node={child} links={links} streaming={streaming} />)}</blockquote>;
    case "table":
      return <TableView node={node} links={links} />;
    case "list": {
      const items = node.children.map((item, index) => (
        <li key={index} className={typeof item.checked === "boolean" ? "md-task-item" : undefined}>
          {typeof item.checked === "boolean" && <span role="img" aria-label={item.checked ? "已完成" : "未完成"}>{item.checked ? "☑ " : "☐ "}</span>}
          {item.children.map((child, childIndex) => child.type === "paragraph" && !item.spread
            ? <Inline key={childIndex} nodes={child.children} links={links} />
            : <Block key={childIndex} node={child} links={links} streaming={streaming} />)}
        </li>
      ));
      return node.ordered ? <ol start={node.start === 1 ? undefined : node.start ?? undefined}>{items}</ol> : <ul>{items}</ul>;
    }
    case "footnoteDefinition":
      return <blockquote><p>[^{node.label ?? node.identifier}]</p>{node.children.map((child, index) => (
        <Block key={index} node={child} links={links} streaming={streaming} />
      ))}</blockquote>;
    default:
      return null;
  }
});

export const MarkdownContent = memo(function MarkdownContent({ source, className, streaming = false }: {
  source: string;
  className?: string;
  streaming?: boolean;
}) {
  const shown = useThrottledMarkdown(source, streaming, { paceBursts: true });
  // 261224：模型整篇套 ```markdown 时按展示 Markdown 解析；正文里真正的语言代码块不动。
  const display = useMemo(() => unwrapMarkdownFence(shown), [shown]);
  const parsed = useMemo(() => {
    if (!display.trim()) return undefined;
    try {
      const ast = parseMarkdown(display);
      return { ast, links: definitions(ast) };
    } catch {
      return undefined;
    }
  }, [display]);
  if (!display.trim()) return null;
  return (
    <div className={className}>
      {parsed ? parsed.ast.children.map((node, index) => (
        <Block key={index} node={node} links={parsed.links} streaming={streaming} />
      )) : <p>{text(display)}</p>}
    </div>
  );
});
