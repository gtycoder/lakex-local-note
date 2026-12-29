/**
 * Lakex `.ne-icon` 节点（261229）：引用隐藏 sprite 的 `#md-icon-*`，与 Lakex 工具栏/插入面板同构。
 * 单独成文件是为了让 `LocalMarkdownToolbar`、`LocalMarkdownBlockHandle` 与 `LocalMarkdownInsertPanel` 共用而不互相 import。
 */
import { LOCAL_MD_LAKEX_ICON_META, type LocalMdLakexIconKey } from "./lakexToolbarIcons";

export function LakexIcon({ icon, className, size }: { icon: LocalMdLakexIconKey; className?: string; size?: 18 }) {
  const meta = LOCAL_MD_LAKEX_ICON_META[icon];
  return (
    <div className={"ne-icon ne-icon-kitchen ne-icon-" + icon + (size === 18 ? " mdstudio-lakex-icon--18" : "") + (className ? " " + className : "")} data-name={meta.dataName}>
      <svg className="ne-icon-symbol" aria-hidden="true"><use xlinkHref={"#md-" + meta.symbol} /></svg>
    </div>
  );
}
