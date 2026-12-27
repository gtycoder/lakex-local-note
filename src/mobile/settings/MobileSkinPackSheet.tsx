/**
 * 移动端「皮肤管理」Sheet（按需懒加载）：内置 6 套（不可卸载）+ 已安装自定义皮肤（使用/复制 JSON/卸载）
 * + JSON 文件/粘贴导入 + 表单设计器。只复用 MobileSheet / Field / PickerSheet / mb-* 原语；
 * 校验器（skinPackSchema）经 store 动态加载，保证不进入 mobile entry 静态图。
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { ClipboardPaste } from "lucide-react";
import { MobileSheet } from "../ui/MobileSheet";
import { PickerSheet } from "../ui/PickerSheet";
import { Field } from "../ui/settingsPrimitives";
import { showToast } from "../ui/toastBus";
import { themesForPlatform, themeById, themeShortLabel } from "../../lib/themes";
import type { ThemeMode } from "../../lib/settings";
import {
  exportAllSkinPacksJson, exportInstalledSkinPackJson, installSkinPackBundleFromJson, installSkinPackFromJson,
  installSkinPackObject, listInstalledSkinPacks,
  subscribeSkinPacks, uninstallSkinPack, type InstalledSkinPack,
} from "../../lib/skinPackStore";
import {
  SKIN_PACK_BUNDLE_FORMAT, SKIN_PACK_BUNDLE_MAX_BYTES, SKIN_PACK_MAX_NAME, parseSkinPackBundleJson,
  parseSkinPackJson, readableInk, skinPackFromDesign, type SkinPackPreview,
} from "../../lib/skinPackSchema";
import {
  evaluateSkinPackContrast, evaluateSkinPackObjectContrast, formatContrastSummary, formatContrastWarning,
} from "../../lib/skinPackContrast";
import { readClipboardText } from "../native/clipboardText";
import "./skinPackUi.css";

type SheetTab = "list" | "import" | "design";
const TABS: Array<{ id: SheetTab; label: string }> = [
  { id: "list", label: "已安装" }, { id: "import", label: "导入" }, { id: "design", label: "设计" },
];

interface DesignState {
  id: string;
  name: string;
  base: string;
  accent: string;
  canvas: string;
  surface: string;
  text: string;
  controlRadius: string;
  cardRadius: string;
}

function initialDesign(): DesignState {
  const theme = themeById("light");
  return {
    id: "my-skin", name: "我的皮肤", base: "light", accent: theme.preview.accent, canvas: theme.preview.bg,
    surface: theme.preview.panel, text: theme.preview.text, controlRadius: "8", cardRadius: "12",
  };
}

function Swatches({ preview }: { preview: SkinPackPreview }) {
  return (
    <span className="mb-skinpacks-swatches" aria-hidden="true">
      {[preview.bg, preview.panel, preview.accent, preview.text].map((color, index) => (
        <svg key={index} className="mb-skinpacks-swatch" viewBox="0 0 14 24" preserveAspectRatio="none">
          <rect width="14" height="24" fill={color} />
        </svg>
      ))}
    </span>
  );
}

export interface MobileSkinPackSheetProps {
  open: boolean;
  currentTheme: string;
  currentOled: boolean;
  onSelect: (theme: ThemeMode, oled: boolean) => void;
  onClose: () => void;
}

export default function MobileSkinPackSheet({ open, currentTheme, currentOled, onSelect, onClose }: MobileSkinPackSheetProps) {
  const [packs, setPacks] = useState<InstalledSkinPack[]>(() => listInstalledSkinPacks());
  const [tab, setTab] = useState<SheetTab>("list");
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [jsonText, setJsonText] = useState("");
  const [design, setDesign] = useState<DesignState>(initialDesign);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const themes = themesForPlatform("mobile");

  useEffect(() => subscribeSkinPacks(() => setPacks(listInstalledSkinPacks())), []);
  // 管理面板打开时预热自定义皮肤应用 chunk，选中后立刻生效（不进入 mobile entry）。
  useEffect(() => { void import("../../lib/skinPackCustomTheme").catch(() => undefined); }, []);

  const selectTab = (next: SheetTab) => {
    setTab(next); setErrors([]); setNotice(""); setPendingId(null);
  };
  const setField = (key: keyof DesignState, value: string) => setDesign((prev) => ({ ...prev, [key]: value }));
  const chooseBase = (base: string) => {
    const theme = themeById(base);
    setDesign((prev) => ({
      ...prev, base, accent: theme.preview.accent, canvas: theme.preview.bg, surface: theme.preview.panel, text: theme.preview.text,
    }));
  };
  const chooseTheme = (id: string) => {
    onSelect(id as ThemeMode, false);
    onClose();
  };

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > SKIN_PACK_BUNDLE_MAX_BYTES) {
      setErrors([`文件过大（${file.size} 字节，上限 ${SKIN_PACK_BUNDLE_MAX_BYTES} 字节）`]);
      return;
    }
    try {
      setJsonText(await file.text());
      setErrors([]);
    } catch {
      setErrors(["读取文件失败，请重试或直接粘贴 JSON"]);
    }
  };

  const pasteJson = async () => {
    setErrors([]); setNotice("");
    const text = await readClipboardText();
    if (!text.trim()) {
      setNotice("剪贴板里没有文本；也可长按输入框手动粘贴");
      textareaRef.current?.focus();
      return;
    }
    setJsonText(text);
    setNotice("已从剪贴板粘贴");
  };

  const copyAllJson = async () => {
    setErrors([]); setNotice("");
    const text = await exportAllSkinPacksJson();
    if (!text) { setNotice("还没有可导出的自定义皮肤包"); return; }
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制全部 ${packs.length} 套皮肤包的 JSON 备份`);
    } catch {
      setErrors(["复制失败，请检查剪贴板权限"]);
    }
  };

  const runBundleImport = async () => {
    setBusy(true); setErrors([]); setNotice("");
    const result = await installSkinPackBundleFromJson(jsonText);
    setBusy(false);
    if (!result.ok) { setErrors(result.errors); return; }
    setJsonText(""); setTab("list"); setPendingId(null);
    showToast(`已批量导入 ${result.packs.length} 套皮肤包（新增 ${result.added}，覆盖 ${result.updated}）`);
    if (result.packs.some((pack) => pack.id === currentTheme)) onSelect(currentTheme as ThemeMode, currentOled);
  };

  const runImport = async () => {
    try {
      const parsed: unknown = JSON.parse(jsonText);
      if (parsed && typeof parsed === "object" && (parsed as { format?: unknown }).format === SKIN_PACK_BUNDLE_FORMAT) {
        await runBundleImport();
        return;
      }
    } catch { /* 非法 JSON 交给单包校验给出统一报错 */ }
    setBusy(true); setErrors([]); setNotice("");
    const result = await installSkinPackFromJson(jsonText);
    setBusy(false);
    if (!result.ok) { setErrors(result.errors); return; }
    setJsonText("");
    showToast(`已安装并切换使用：${result.pack.name}`);
    chooseTheme(result.pack.id);
  };

  const runDesign = async () => {
    setBusy(true); setErrors([]); setNotice("");
    const pack = skinPackFromDesign({
      ...design,
      controlRadius: Number(design.controlRadius),
      cardRadius: Number(design.cardRadius),
    });
    const result = await installSkinPackObject(pack);
    setBusy(false);
    if (!result.ok) { setErrors(result.errors); return; }
    showToast(`已保存并应用：${result.pack.name}`);
    chooseTheme(result.pack.id);
  };

  const removePack = async (pack: InstalledSkinPack) => {
    setBusy(true); setErrors([]); setNotice("");
    const result = await uninstallSkinPack(pack.id);
    setBusy(false);
    if (!result.ok) { setErrors([result.error]); return; }
    setPendingId(null);
    if (result.fallback) {
      onSelect(result.fallback, false);
      setNotice(`已卸载「${pack.name}」，已回退到内置皮肤「${themeShortLabel(themeById(result.fallback))}」`);
    } else {
      setNotice(`已卸载「${pack.name}」`);
    }
  };

  const copyJson = async (pack: InstalledSkinPack) => {
    const text = exportInstalledSkinPackJson(pack.id);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      showToast(`已复制「${pack.name}」的 JSON`);
    } catch {
      setErrors(["复制失败，请检查剪贴板权限"]);
    }
  };

  const previewStyle = {
    "--sp-canvas": design.canvas,
    "--sp-panel": design.surface,
    "--sp-accent": design.accent,
    "--sp-text": design.text,
    "--sp-ctl-rad": `${Number(design.controlRadius) || 0}px`,
    "--sp-card-rad": `${Number(design.cardRadius) || 0}px`,
  } as CSSProperties;
  const colorFields: Array<{ key: "accent" | "canvas" | "surface" | "text"; label: string }> = [
    { key: "accent", label: "主色" }, { key: "canvas", label: "画布色" },
    { key: "surface", label: "表面色" }, { key: "text", label: "文字色" },
  ];
  const designContrast = evaluateSkinPackContrast(
    { bg: design.canvas, panel: design.surface, accent: design.accent, text: design.text },
    { textOnAccent: readableInk(design.accent) },
  );
  const importContrast = useMemo(() => {
    if (!jsonText.trim()) return [];
    const single = parseSkinPackJson(jsonText);
    if (single.ok) return [{ pack: single.pack, report: evaluateSkinPackObjectContrast(single.pack) }];
    const bundle = parseSkinPackBundleJson(jsonText);
    if (!bundle.ok) return [];
    return bundle.packs.map((pack) => ({ pack, report: evaluateSkinPackObjectContrast(pack) }));
  }, [jsonText]);
  const importContrastEntries = importContrast.length > 1
    ? importContrast.filter((entry) => entry.report.warnings.length > 0)
    : importContrast;

  return (
    <MobileSheet open={open} title="皮肤管理" onClose={onClose}>
      <div className="mb-skinpacks">
      <div className="mb-segment mb-skinpacks-tabs" role="tablist" aria-label="皮肤管理分区">
        {TABS.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={tab === item.id}
            className={"mb-segment__item" + (tab === item.id ? " is-active" : "")}
            onClick={() => selectTab(item.id)}>{item.label}</button>
        ))}
      </div>
      {errors.length > 0 && (
        <div className="mb-skinpacks-errors" role="alert">
          <strong>皮肤包校验/安装失败</strong>
          {errors.map((error, index) => <div key={index}>{error}</div>)}
        </div>
      )}
      {notice && <p className="mb-skinpacks-note" role="status">{notice}</p>}
      {tab === "list" && (
        <div className="mb-skinpacks-pane">
          <div className="mb-skinpacks-section">
            <div className="mb-skinpacks-section__title">内置皮肤（不可卸载）</div>
            {themes.map((theme) => {
              const active = currentTheme === theme.id && !(theme.id === "dark" && currentOled);
              return (
                <div key={theme.id} className="mb-skinpacks-row">
                  <div className="mb-skinpacks-row__top">
                    <Swatches preview={theme.preview} />
                    <div className="mb-skinpacks-row__main">
                      <div className="mb-skinpacks-row__name">{theme.label}</div>
                      <div className="mb-skinpacks-row__meta">{theme.id} · 内置</div>
                    </div>
                    <button type="button" className="mb-btn mb-btn--outlined" disabled={active}
                      onClick={() => chooseTheme(theme.id)}>{active ? "使用中" : "使用"}</button>
                  </div>
                </div>
              );
            })}
            <div className="mb-skinpacks-section__title">纯黑（OLED）档仍在「皮肤」行切换。</div>
          </div>
          <div className="mb-skinpacks-section">
            <div className="mb-skinpacks-section__title">已安装的自定义皮肤（仅保存在本机，不参与同步）</div>
            {packs.length === 0 ? (
              <div className="mb-skinpacks-empty">还没有自定义皮肤包。到「导入」粘贴/选择 .lakex-skin.json，或到「设计」用表单创建一套。</div>
            ) : packs.map((pack) => (
              <div key={pack.id} className="mb-skinpacks-row">
                <div className="mb-skinpacks-row__top">
                  <Swatches preview={pack.preview} />
                  <div className="mb-skinpacks-row__main">
                    <div className="mb-skinpacks-row__name">{pack.name}</div>
                    <div className="mb-skinpacks-row__meta">{pack.id} · 基于「{themeShortLabel(themeById(pack.base))}」</div>
                  </div>
                  {currentTheme === pack.id && <span className="mb-skinpacks-badge">使用中</span>}
                </div>
                <div className="mb-skinpacks-row__actions">
                  <button type="button" className="mb-btn mb-btn--outlined" disabled={currentTheme === pack.id || busy}
                    onClick={() => chooseTheme(pack.id)}>使用</button>
                  <button type="button" className="mb-btn mb-btn--secondary" disabled={busy}
                    onClick={() => void copyJson(pack)}>复制 JSON</button>
                  {pendingId === pack.id ? (
                    <>
                      <button type="button" className="mb-btn mb-btn--primary mb-btn--danger" disabled={busy}
                        onClick={() => void removePack(pack)}>确认卸载</button>
                      <button type="button" className="mb-btn mb-btn--ghost" disabled={busy}
                        onClick={() => setPendingId(null)}>取消</button>
                    </>
                  ) : (
                    <button type="button" className="mb-btn mb-btn--danger" disabled={busy}
                      onClick={() => setPendingId(pack.id)}>卸载</button>
                  )}
                </div>
              </div>
            ))}
            {packs.length > 0 && (
              <div className="mb-skinpacks-actions">
                <button type="button" className="mb-btn mb-btn--secondary" disabled={busy}
                  onClick={() => void copyAllJson()}>导出全部</button>
              </div>
            )}
          </div>
        </div>
      )}
      {tab === "import" && (
        <div className="mb-skinpacks-pane">
          <div className="mb-form__desc">
            选择 .lakex-skin.json / .lakex-skin-bundle.json 文件或粘贴 JSON。仅接受声明式 v1 皮肤包或合集（最多 24 套，同 id 覆盖）；
            不执行脚本、不联网；可选 css 仅限颜色、表面、边线颜色、圆角、阴影与焦点等视觉属性，并自动限定在皮肤作用域内。
          </div>
          <input ref={fileRef} type="file" accept=".json,.lakex-skin.json,.lakex-skin-bundle.json,application/json" hidden
            aria-label="选择皮肤包 JSON 文件" onChange={(event) => void onFile(event)} />
          <div className="mb-skinpacks-actions">
            <button type="button" className="mb-btn mb-btn--secondary" onClick={() => fileRef.current?.click()}>选择 JSON 文件</button>
            <button type="button" className="mb-btn mb-btn--secondary" disabled={busy}
              onClick={() => void pasteJson()}><ClipboardPaste size={16} aria-hidden="true" /> 粘贴</button>
          </div>
          <div className="mb-input mb-input--multiline mb-input--code">
            <textarea ref={textareaRef} rows={9} spellCheck={false} aria-label="皮肤包 JSON 内容" value={jsonText}
              placeholder='{"format":"lakex-skin","version":1,"id":"amber-dusk",...}'
              onChange={(event) => setJsonText(event.target.value)} />
          </div>
          {importContrastEntries.length > 0 && (
            <div aria-live="polite">
              {importContrastEntries.map(({ pack, report }) => {
                const warning = formatContrastWarning(report);
                return (
                  <div key={pack.id} className={"mb-set-item__desc" + (warning ? " mb-set-item__desc--warn" : "")}>
                    <strong>{importContrast.length > 1 ? `${pack.name}：` : ""}</strong>
                    {formatContrastSummary(report)}
                    {warning ? `。${warning}` : ""}
                  </div>
                );
              })}
            </div>
          )}
          <div className="mb-skinpacks-actions">
            <button type="button" className="mb-btn mb-btn--ghost" disabled={!jsonText || busy}
              onClick={() => { setJsonText(""); setErrors([]); }}>清空</button>
            <button type="button" className="mb-btn mb-btn--secondary" disabled={!jsonText.trim() || busy}
              onClick={() => void runBundleImport()}>批量导入</button>
            <button type="button" className="mb-btn mb-btn--primary" disabled={!jsonText.trim() || busy}
              onClick={() => void runImport()}>{busy ? "导入中…" : "导入并安装"}</button>
          </div>
        </div>
      )}
      {tab === "design" && (
        <div className="mb-skinpacks-pane">
          <Field name="名称" desc="显示在皮肤列表与设置摘要中">
            <span className="mb-input"><input aria-label="名称" maxLength={SKIN_PACK_MAX_NAME} value={design.name}
              onChange={(event) => setField("name", event.target.value)} /></span>
          </Field>
          <Field name="标识（slug）" desc="3–32 位小写字母/数字/连字符，不能与内置皮肤冲突">
            <span className="mb-input"><input aria-label="标识" maxLength={32} placeholder="my-skin" value={design.id}
              onChange={(event) => setField("id", event.target.value)} /></span>
          </Field>
          <Field name="基础皮肤" desc="自定义外观叠加在内置 base 之上">
            <PickerSheet label="基础皮肤" value={design.base}
              options={themes.map((theme) => ({ value: theme.id as string, label: theme.label }))}
              onChange={chooseBase} />
          </Field>
          {colorFields.map((field) => (
            <Field key={field.key} name={field.label} desc="hex（#rrggbb）/ rgb() / hsl() 合法颜色">
              <span className="mb-skinpacks-color-row">
                <svg className="mb-skinpacks-swatch-preview" viewBox="0 0 32 32" aria-hidden="true">
                  <rect width="32" height="32" fill={design[field.key]} />
                </svg>
                <span className="mb-input"><input aria-label={field.label} value={design[field.key]} placeholder="#rrggbb"
                  onChange={(event) => setField(field.key, event.target.value)} /></span>
              </span>
            </Field>
          ))}
          <Field name="控件圆角（px）" desc="0–32，作用于按钮/输入/卡片小件">
            <span className="mb-input"><input aria-label="控件圆角" type="number" inputMode="numeric" min={0} max={32}
              value={design.controlRadius} onChange={(event) => setField("controlRadius", event.target.value)} /></span>
          </Field>
          <Field name="卡片圆角（px）" desc="0–64，作用于卡片/面板">
            <span className="mb-input"><input aria-label="卡片圆角" type="number" inputMode="numeric" min={0} max={64}
              value={design.cardRadius} onChange={(event) => setField("cardRadius", event.target.value)} /></span>
          </Field>
          <div className="mb-skinpacks-preview" style={previewStyle} aria-label="皮肤预览">
            <div className="mb-skinpacks-preview__panel">
              <div className="mb-skinpacks-preview__title">皮肤预览</div>
              <div className="mb-skinpacks-preview__text">正文文字 · 卡片表面 · {design.base}</div>
              <div className="mb-skinpacks-preview__row">
                <span className="mb-skinpacks-preview__btn">主按钮</span>
                <span className="mb-skinpacks-preview__input">输入框</span>
              </div>
            </div>
            <div className="mb-set-item__desc">{formatContrastSummary(designContrast)}</div>
            {designContrast.warnings.length > 0 && (
              <div className="mb-set-item__desc mb-set-item__desc--warn" role="status">{formatContrastWarning(designContrast)}</div>
            )}
          </div>
          <div className="mb-skinpacks-actions">
            <button type="button" className="mb-btn mb-btn--primary" disabled={busy}
              onClick={() => void runDesign()}>{busy ? "保存中…" : "保存并应用"}</button>
          </div>
        </div>
      )}
      </div>
    </MobileSheet>
  );
}
