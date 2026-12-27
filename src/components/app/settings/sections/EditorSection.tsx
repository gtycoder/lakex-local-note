// 261112 R2-S7：设置页「editor」分组（纯搬移自 SettingsPanel.tsx；只改文件位置，不改任何设置项/文案）。
import { useEffect } from "react";
import type { SettingsPanelContext } from "../useSettingsPanelScope";
import { Group, Field, Switch } from "../../../ui/settingsPrimitives";
import { Type, Files, Paperclip, Home, LayoutGrid } from "lucide-react";
import { useHiddenDesktopSpaces } from "../../../../hooks/useHiddenDesktopSpaces";
import { DEFAULT_SPACE } from "../../../model/defaultSpace";
import { AdaptiveSelect } from "../../../ui/AdaptiveSelect";
import { fontSizeOptions, MAX_OPEN_TAB_OPTIONS } from "../../../../lib/settings";
import { normalizeNoteInsertPosition } from "../../../../core/treeRules";
import { isDefaultSpace, saveDefaultSpace, DEFAULT_SPACE_OPTIONS } from "../../../model/defaultSpace";

export function EditorSection({ c }: { c: SettingsPanelContext }) {
  const { defaultSpace, onChange, setDefaultSpace, settings } = c;
  // 261114 用户点单：仅「日记 / AI 写作」可关闭（关闭 = 隐藏一级入口，数据与落点都保留）。
  const { hidden, toggle } = useHiddenDesktopSpaces();
  const isHidden = (value: string) => (hidden as readonly string[]).includes(value);
  const visibleDefaultOptions = DEFAULT_SPACE_OPTIONS.filter((option) => !isHidden(option.value));
  // 默认空间被关闭 ⇒ 落点回知识库（否则下次启动会指向一个不可进入的空间）。
  useEffect(() => {
    if (isHidden(defaultSpace)) {
      setDefaultSpace(DEFAULT_SPACE);
      saveDefaultSpace(DEFAULT_SPACE);
    }
  }, [defaultSpace, hidden, setDefaultSpace]);
  return (
    <>
              <>
                <Group title="编辑器" icon={<Type size={16} />}>
                  <Field itemId="editor-font-size">
                    {/* 261116 用户裁决「做吧，都做」：闭态方向键会逐档触发写盘，属该设置项既有语义（逐档预览重排已接受）。 */}
                    <AdaptiveSelect label="正文字号" value={String(settings.fontSize)} onChange={(v) => onChange({ fontSize: Number(v) })} options={fontSizeOptions().map((fs) => ({ value: String(fs), label: `${fs} px` }))} />
                  </Field>
                  <Switch itemId="editor-outline-enhance" checked={settings.outlineEnhance} onChange={(checked) => onChange({ outlineEnhance: checked })} />
                  <Switch itemId="editor-toolbar" checked={settings.showToolbar} onChange={(checked) => onChange({ showToolbar: checked })} />
                  <Switch itemId="editor-floating-toolbar" checked={settings.floatingToolbar} onChange={(checked) => onChange({ floatingToolbar: checked })} />
                  <Field itemId="editor-new-note-position">
                    <AdaptiveSelect
                      label="新建文档位置"
                      value={settings.newNotePosition}
                      onChange={(v) => onChange({ newNotePosition: normalizeNoteInsertPosition(v) })}
                      options={[{ value: "top", label: "顶部新增" }, { value: "bottom", label: "末尾追加" }]}
                    />
                  </Field>
                </Group>
                <Group title="标签页" icon={<Files size={16} />}>
                  <Field itemId="editor-max-open-tabs">
                    {/* 261116 推广：≤5 档、只影响下次开标签时的淘汰上限，逐档写盘无害。 */}
                    <AdaptiveSelect label="最大同时打开标签数" value={String(settings.maxOpenTabs)} onChange={(v) => onChange({ maxOpenTabs: Number(v) })} options={MAX_OPEN_TAB_OPTIONS.map((n) => ({ value: String(n), label: n + " 个" }))} />
                  </Field>
                  <Switch itemId="editor-clear-tabs-on-exit" checked={settings.clearTabsOnExit} onChange={(checked) => onChange({ clearTabsOnExit: checked })} />
                </Group>
                <Group title="附件" icon={<Paperclip size={16} />}>
                  <Field itemId="editor-max-attachment">
                    {/* 261116 推广：3 档、只改本机上传校验，逐档写盘无害。 */}
                    <AdaptiveSelect label="附件大小上限" value={String(settings.maxAttachmentBytes / (1024 * 1024))} onChange={(v) => onChange({ maxAttachmentBytes: Number(v) * 1024 * 1024 })} options={[
                      { value: "25", label: "25 MiB" }, { value: "50", label: "50 MiB" }, { value: "100", label: "100 MiB" },
                    ]} />
                  </Field>
                </Group>
                <Group title="空间" icon={<LayoutGrid size={16} />}>
                  <Switch itemId="space-ai-writing" checked={!isHidden("ai-writing")} onChange={(checked) => toggle("ai-writing", checked)} />
                  <Switch itemId="space-diary" checked={!isHidden("diary")} onChange={(checked) => toggle("diary", checked)} />
                </Group>
                <Group title="启动" icon={<Home size={16} />}>
                  <Field itemId="editor-default-space">
                    {/* 261116 推广：≤5 档、只写本机 localStorage 偏好；逐档经过空间不产生加载副作用。 */}
                    <AdaptiveSelect label="默认空间" value={defaultSpace} onChange={(v) => { if (!isDefaultSpace(v)) return; setDefaultSpace(v); saveDefaultSpace(v); }} options={visibleDefaultOptions} />
                  </Field>
                </Group>
              </>
    </>
  );
}
