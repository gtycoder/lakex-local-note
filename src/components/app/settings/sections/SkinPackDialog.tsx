/**
 * 桌面端「皮肤管理」弹窗（懒加载）：内置皮肤列表（不可卸载）+ 已安装自定义皮肤（使用/复制 JSON/卸载）
 * + JSON 导入 + 表单设计器。只复用现有 NativeDialog / AdaptiveSelect / ln-* 原语；校验与存储走 skinPack lib。
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from "react";
import { ClipboardPaste, Copy, X } from "lucide-react";
import { NativeDialog } from "../../../ui/Overlay";
import { AdaptiveSelect } from "../../../ui/AdaptiveSelect";
import { LAKE_THEMES, isLakeThemeId, themeById, type LakeThemeId } from "../../../../lib/themes";
import type { ThemeMode } from "../../../../lib/settings";
import {
  exportAllSkinPacksJson, exportInstalledSkinPackJson, installSkinPackBundleFromJson, installSkinPackFromJson, installSkinPackObject, listInstalledSkinPacks,
  subscribeSkinPacks, uninstallSkinPack, type InstalledSkinPack,
} from "../../../../lib/skinPackStore";
import {
  SKIN_PACK_BUNDLE_FORMAT, SKIN_PACK_BUNDLE_MAX_BYTES, SKIN_PACK_MAX_NAME, parseSkinPackBundleJson,
  parseSkinPackJson, readableInk, skinPackFromDesign, type SkinPackPreview,
} from "../../../../lib/skinPackSchema";
import {
  evaluateSkinPackContrast, evaluateSkinPackObjectContrast, formatContrastSummary, formatContrastWarning,
} from "../../../../lib/skinPackContrast";

type DialogTab = "list" | "import" | "design";
const TABS: Array<{ id: DialogTab; label: string }> = [
  { id: "list", label: "皮肤" },
  { id: "import", label: "导入" },
  { id: "design", label: "设计" },
];

interface DesignState {
  id: string;
  name: string;
  base: LakeThemeId;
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

function pickerHex(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#000000";
}

function Swatches({ preview }: { preview: SkinPackPreview }) {
  return (
    <span className="skin-pack-swatches" aria-hidden="true">
      {[preview.bg, preview.panel, preview.accent, preview.text].map((color, index) => (
        <svg key={index} className="skin-pack-swatch" viewBox="0 0 16 26" preserveAspectRatio="none">
          <rect width="16" height="26" fill={color} />
        </svg>
      ))}
    </span>
  );
}

export interface SkinPackDialogProps {
  currentTheme: string;
  onSelectTheme: (theme: ThemeMode) => void;
  onClose: () => void;
}

export default function SkinPackDialog({ currentTheme, onSelectTheme, onClose }: SkinPackDialogProps) {
  const [packs, setPacks] = useState<InstalledSkinPack[]>(() => listInstalledSkinPacks());
  const [tab, setTab] = useState<DialogTab>("list");
  const [errors, setErrors] = useState<string[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [jsonText, setJsonText] = useState("");
  const [design, setDesign] = useState<DesignState>(initialDesign);
  const fileRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => subscribeSkinPacks(() => setPacks(listInstalledSkinPacks())), []);

  const selectTab = (next: DialogTab) => {
    setTab(next); setErrors([]); setNotice(""); setPendingId(null);
  };
  const setField = (key: keyof DesignState, value: string) => setDesign((prev) => ({ ...prev, [key]: value }));
  const chooseBase = (value: string) => {
    const base: LakeThemeId = isLakeThemeId(value) ? value : "light";
    const theme = themeById(base);
    setDesign((prev) => ({
      ...prev, base, accent: theme.preview.accent, canvas: theme.preview.bg, surface: theme.preview.panel, text: theme.preview.text,
    }));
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
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) { setNotice("剪贴板里没有文本"); return; }
      setJsonText(text);
      setNotice("已从剪贴板粘贴");
    } catch {
      setErrors(["无法读取剪贴板：请点输入框后按 ⌘V 手动粘贴"]);
      textareaRef.current?.focus();
    }
  };

  const copyAllJson = async () => {
    setErrors([]); setNotice("");
    const text = await exportAllSkinPacksJson();
    if (!text) { setNotice("还没有可导出的自定义皮肤包"); return; }
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`已复制全部 ${packs.length} 套皮肤包的 JSON 备份`);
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
    setNotice(`已批量导入 ${result.packs.length} 套皮肤包（新增 ${result.added}，覆盖 ${result.updated}），共 ${result.total} 套`);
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
    setJsonText(""); setTab("list"); setPendingId(null);
    setNotice(`已安装「${result.pack.name}」并切换使用`);
    onSelectTheme(result.pack.id);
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
    setTab("list"); setPendingId(null);
    setNotice(`已保存并应用「${result.pack.name}」`);
    onSelectTheme(result.pack.id);
  };

  const removePack = async (pack: InstalledSkinPack) => {
    setBusy(true); setErrors([]); setNotice("");
    const result = await uninstallSkinPack(pack.id);
    setBusy(false);
    if (!result.ok) { setErrors([result.error]); return; }
    setPendingId(null);
    if (result.fallback) onSelectTheme(result.fallback);
    setNotice(result.fallback ? `已卸载「${pack.name}」，已回退到内置皮肤「${themeById(result.fallback).label}」` : `已卸载「${pack.name}」`);
  };

  const copyJson = async (pack: InstalledSkinPack) => {
    const text = exportInstalledSkinPackJson(pack.id);
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setNotice(`已复制「${pack.name}」的皮肤包 JSON`);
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
    { key: "accent", label: "主色" },
    { key: "canvas", label: "画布色" },
    { key: "surface", label: "表面色" },
    { key: "text", label: "文字色" },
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
    <NativeDialog label="皮肤管理" onDismiss={onClose} className="skin-pack-dialog">
      <header className="ln-dialog__head">
        <h2 className="ln-dialog__title">皮肤管理</h2>
        <button type="button" className="ln-iconbtn ln-iconbtn--compact" aria-label="关闭" onClick={onClose}><X size={15} aria-hidden="true" /></button>
      </header>
      <div className="ln-dialog__body skin-pack-dialog__body">
        <div className="ln-segment skin-pack-tabs" role="tablist" aria-label="皮肤管理分区">
          {TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id}
              className={"ln-segment__item" + (tab === item.id ? " is-active" : "")}
              onClick={() => selectTab(item.id)}>{item.label}</button>
          ))}
        </div>
        {notice && <p className="skin-pack-notice" role="status">{notice}</p>}
        {errors.length > 0 && (
          <div className="skin-pack-errors" role="alert">
            <strong>皮肤包校验/安装失败</strong>
            <ul>{errors.map((error, index) => <li key={index}>{error}</li>)}</ul>
          </div>
        )}
        {tab === "list" && (
          <>
            <section className="skin-pack-section" aria-label="内置皮肤">
              <div className="skin-pack-section__head">
                <h3>内置皮肤</h3>
                <span className="skin-pack-hint">7 套内置皮肤保留为不可卸载皮肤</span>
              </div>
              <ul className="skin-pack-list">
                {LAKE_THEMES.map((theme) => (
                  <li key={theme.id} className="skin-pack-row">
                    <Swatches preview={theme.preview} />
                    <div className="skin-pack-row__main">
                      <div className="skin-pack-row__name">{theme.label}</div>
                      <div className="skin-pack-row__meta">{theme.id} · {theme.deferred ? "按需样式" : "随入口加载"}</div>
                    </div>
                    <span className="skin-pack-badge">内置</span>
                    <button type="button" className="ln-btn ln-btn--outlined ln-btn--compact"
                      disabled={currentTheme === theme.id} onClick={() => onSelectTheme(theme.id)}>
                      {currentTheme === theme.id ? "使用中" : "使用"}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
            <section className="skin-pack-section" aria-label="已安装的自定义皮肤">
              <div className="skin-pack-section__head">
                <h3>已安装的自定义皮肤</h3>
                <span className="skin-pack-hint">仅保存在本机，不参与同步</span>
              </div>
              {packs.length === 0 ? (
                <div className="skin-pack-empty">还没有自定义皮肤包。到「导入」粘贴或选择 .lakex-skin.json，或到「设计」用表单创建一套。</div>
              ) : (
                <ul className="skin-pack-list">
                  {packs.map((pack) => (
                    <li key={pack.id} className="skin-pack-row skin-pack-row--custom">
                      <Swatches preview={pack.preview} />
                      <div className="skin-pack-row__main">
                        <div className="skin-pack-row__name">{pack.name}</div>
                        <div className="skin-pack-row__meta">{pack.id} · 基于「{themeById(pack.base).label}」</div>
                      </div>
                      {currentTheme === pack.id && <span className="skin-pack-badge skin-pack-badge--on">使用中</span>}
                      <div className="skin-pack-row__actions">
                        <button type="button" className="ln-btn ln-btn--outlined ln-btn--compact"
                          disabled={currentTheme === pack.id || busy} onClick={() => onSelectTheme(pack.id)}>使用</button>
                        <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact" disabled={busy}
                          onClick={() => void copyJson(pack)}><Copy size={13} aria-hidden="true" /> 复制 JSON</button>
                        {pendingId === pack.id ? (
                          <>
                            <button type="button" className="ln-btn ln-btn--primary ln-btn--danger ln-btn--compact"
                              disabled={busy} onClick={() => void removePack(pack)}>确认卸载</button>
                            <button type="button" className="ln-btn ln-btn--ghost ln-btn--compact"
                              disabled={busy} onClick={() => setPendingId(null)}>取消</button>
                          </>
                        ) : (
                          <button type="button" className="ln-btn ln-btn--danger-text ln-btn--compact"
                            disabled={busy} onClick={() => setPendingId(pack.id)}>卸载</button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
              {packs.length > 0 && (
                <div className="skin-pack-actions">
                  <button type="button" className="ln-btn ln-btn--outlined ln-btn--compact" disabled={busy}
                    onClick={() => void copyAllJson()}><Copy size={13} aria-hidden="true" /> 导出全部</button>
                </div>
              )}
            </section>
          </>
        )}
        {tab === "import" && (
          <div className="skin-pack-pane">
            <p className="skin-pack-hint">
              选择 .lakex-skin.json / .lakex-skin-bundle.json 文件，或粘贴 JSON。仅接受声明式 v1 皮肤包或合集（最多 24 套，同 id 覆盖）；
              不执行脚本、不联网；可选 css 仅限颜色、表面、边线颜色、圆角、阴影与焦点等视觉属性，并自动限定在皮肤作用域内。
            </p>
            <input ref={fileRef} className="skin-pack-file" type="file" accept=".json,.lakex-skin.json,.lakex-skin-bundle.json,application/json"
              aria-label="选择皮肤包 JSON 文件" onChange={(event) => void onFile(event)} />
            <textarea ref={textareaRef} className="skin-pack-textarea" rows={11} spellCheck={false} aria-label="皮肤包 JSON 内容"
              placeholder='{"format":"lakex-skin","version":1,"id":"amber-dusk",...}'
              value={jsonText} onChange={(event) => setJsonText(event.target.value)} />
            {importContrastEntries.length > 0 && (
              <div className="skin-pack-hint" aria-live="polite">
                {importContrastEntries.map(({ pack, report }) => (
                  <p key={pack.id} className="skin-pack-hint">
                    <strong>{importContrast.length > 1 ? `${pack.name}：` : ""}</strong>
                    {formatContrastSummary(report)}
                    {report.warnings.length > 0 && <>。<strong>{formatContrastWarning(report)}</strong></>}
                  </p>
                ))}
              </div>
            )}
            <div className="skin-pack-actions">
              <button type="button" className="ln-btn ln-btn--outlined" disabled={!jsonText || busy}
                onClick={() => { setJsonText(""); setErrors([]); }}>清空</button>
              <button type="button" className="ln-btn ln-btn--ghost" disabled={busy}
                onClick={() => void pasteJson()}><ClipboardPaste size={13} aria-hidden="true" /> 粘贴</button>
              <button type="button" className="ln-btn ln-btn--outlined" disabled={!jsonText.trim() || busy}
                onClick={() => void runBundleImport()}>批量导入</button>
              <button type="button" className="ln-btn ln-btn--primary" disabled={!jsonText.trim() || busy}
                onClick={() => void runImport()}>{busy ? "导入中…" : "导入并安装"}</button>
            </div>
          </div>
        )}
        {tab === "design" && (
          <div className="skin-pack-design">
            <div className="skin-pack-form">
              <label className="skin-pack-field"><span>名称</span>
                <input className="ln-text-field" value={design.name} maxLength={SKIN_PACK_MAX_NAME}
                  onChange={(event) => setField("name", event.target.value)} /></label>
              <label className="skin-pack-field"><span>标识（slug）</span>
                <input className="ln-text-field" value={design.id} maxLength={32} placeholder="my-skin"
                  onChange={(event) => setField("id", event.target.value)} /></label>
              <label className="skin-pack-field"><span>基础皮肤</span>
                <AdaptiveSelect label="基础皮肤" value={design.base}
                  options={LAKE_THEMES.map((theme) => ({ value: theme.id, label: theme.label }))}
                  onChange={chooseBase} /></label>
              {colorFields.map((field) => (
                <label key={field.key} className="skin-pack-field"><span>{field.label}</span>
                  <span className="skin-pack-color-row">
                    <input className="skin-pack-color" type="color" aria-label={`${field.label}取色器`}
                      value={pickerHex(design[field.key])} onChange={(event) => setField(field.key, event.target.value)} />
                    <input className="ln-text-field" aria-label={field.label} value={design[field.key]}
                      placeholder="#rrggbb" onChange={(event) => setField(field.key, event.target.value)} />
                  </span>
                </label>
              ))}
              <label className="skin-pack-field"><span>控件圆角（px）</span>
                <input className="ln-text-field" type="number" min={0} max={32} step={1} value={design.controlRadius}
                  onChange={(event) => setField("controlRadius", event.target.value)} /></label>
              <label className="skin-pack-field"><span>卡片圆角（px）</span>
                <input className="ln-text-field" type="number" min={0} max={64} step={1} value={design.cardRadius}
                  onChange={(event) => setField("cardRadius", event.target.value)} /></label>
              <p className="skin-pack-hint">保存后会安装为自定义皮肤包并立即应用；标识不能与内置皮肤（light/dark/warm/chat/paper/night/proof）冲突。</p>
            </div>
            <div className="skin-pack-preview" style={previewStyle} aria-label="皮肤预览">
              <div className="skin-pack-preview__panel">
                <div className="skin-pack-preview__title">皮肤预览</div>
                <div className="skin-pack-preview__text">正文文字 · 卡片表面 · {design.base}</div>
                <div className="skin-pack-preview__row">
                  <span className="skin-pack-preview__btn">主按钮</span>
                  <span className="skin-pack-preview__input">输入框</span>
                </div>
              </div>
              <div className="skin-pack-hint">
                <div>{formatContrastSummary(designContrast)}</div>
                {designContrast.warnings.length > 0 && <div role="status"><strong>{formatContrastWarning(designContrast)}</strong></div>}
              </div>
              <div className="skin-pack-actions">
                <button type="button" className="ln-btn ln-btn--primary" disabled={busy}
                  onClick={() => void runDesign()}>{busy ? "保存中…" : "保存并应用"}</button>
              </div>
            </div>
          </div>
        )}
      </div>
    </NativeDialog>
  );
}
