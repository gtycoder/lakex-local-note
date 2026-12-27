// 261112 R2-S7：设置页「appearance」分组（纯搬移自 SettingsPanel.tsx；只改文件位置，不改任何设置项/文案）。
// 261116 用户点单：主题从「4 个分段按钮」改成**下拉**（AdaptiveSelect）——以后新增主题只需往
//   LAKE_THEMES 加一项，这里零改动；值仍是 LAKE_THEMES 的 id（light / dark / warm / chat）。
// 261227：下拉选项 = 内置皮肤（themesForPlatform("desktop")）+ 已安装自定义皮肤包；
//   新增「皮肤管理」入口（懒加载 SkinPackDialog：导入/设计/列表/卸载/复制 JSON）。
import { Suspense, lazy, useEffect, useState } from "react";
import type { SettingsPanelContext } from "../useSettingsPanelScope";
import { Group, Item } from "../../../ui/settingsPrimitives";
import { AdaptiveSelect } from "../../../ui/AdaptiveSelect";
import { Monitor } from "lucide-react";
import { DEFAULT_THEME_ID, isThemeSelectableId, themesForPlatform } from "../../../../lib/themes";
import { listInstalledSkinPacks, subscribeSkinPacks, type InstalledSkinPack } from "../../../../lib/skinPackStore";
import { applyTheme } from "../../../../lib/theme";

// 皮肤管理弹窗（含校验器/设计器）按需加载，不进入设置面板首屏 chunk。
const SkinPackDialog = lazy(() => import("./SkinPackDialog"));

export function AppearanceSection({ c }: { c: SettingsPanelContext }) {
  const { onChange, settings } = c;
  const [packs, setPacks] = useState<InstalledSkinPack[]>(() => listInstalledSkinPacks());
  const [managerOpen, setManagerOpen] = useState(false);
  useEffect(() => subscribeSkinPacks(() => {
    setPacks(listInstalledSkinPacks());
    // 覆盖当前激活包 / 卸载后重读运行时记录，立即重挂或回退（桌面 lifecycle 的 [theme] effect 不会因同 id 重跑）。
    applyTheme(settings.theme);
  }), [settings.theme]);
  const options = [
    ...themesForPlatform("desktop").map((theme) => ({ value: theme.id, label: theme.label })),
    ...packs.map((pack) => ({ value: pack.id, label: pack.name })),
  ];
  return (
    <>
      <Group title="外观" icon={<Monitor size={16} />}>
        <Item itemId="appearance-theme" name="皮肤">
          <AdaptiveSelect
            label="皮肤"
            value={settings.theme}
            options={options}
            onChange={(value) => onChange({ theme: isThemeSelectableId(value) ? value : DEFAULT_THEME_ID })}
          />
        </Item>
        <Item itemId="appearance-skin-packs" name="皮肤管理" desc="导入、设计或卸载自定义皮肤包；7 套内置皮肤不可卸载。">
          <button type="button" className="ln-btn ln-btn--outlined" onClick={() => setManagerOpen(true)}>管理皮肤…</button>
        </Item>
      </Group>
      {managerOpen && (
        <Suspense fallback={null}>
          <SkinPackDialog
            currentTheme={settings.theme}
            onSelectTheme={(theme) => onChange({ theme })}
            onClose={() => setManagerOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
}