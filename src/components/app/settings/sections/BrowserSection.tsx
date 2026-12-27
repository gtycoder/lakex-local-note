// 261112 R2-S7：设置页「browser」分组（纯搬移自 SettingsPanel.tsx；只改文件位置，不改任何设置项/文案）。
import type { SettingsPanelContext } from "../useSettingsPanelScope";
import { Group, Switch, Block, Item } from "../../../ui/settingsPrimitives";
import { Globe, ExternalLink } from "lucide-react";
import { settingText } from "../../../model/settingsCatalog";

export function BrowserSection({ c }: { c: SettingsPanelContext }) {
  const { openWeb, setWeb, webRun, webStatus, webText } = c;
  return (
    <>
              <>
              <Group title="浏览器端" icon={<Globe size={16} />}>
                <Switch itemId="browser-enabled" checked={webStatus?.enabled ?? false} disabled={!webStatus || webRun.busy} onChange={(checked) => void setWeb(checked)} />
                <Block name="用途" desc="通过本机浏览器访问当前数据，不向局域网开放。" />
                <Block name="范围" desc="浏览器端与桌面端共用同一份数据；系统文件操作需在桌面端完成。" />
                {webStatus?.enabled && (
                  <Item itemId="browser-open" desc={settingText.browserOpenDesc(webStatus.url)}>
                    <button className="ln-btn ln-btn--outlined" onClick={() => void openWeb()}><ExternalLink size={14} /> 打开浏览器</button>
                  </Item>
                )}
                {webText && <Block desc={webText} />}
              </Group>
              </>
    </>
  );
}
